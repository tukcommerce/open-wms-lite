import type { SupabaseClient } from '@supabase/supabase-js'
import type { OrderStatus } from '@/types/database'
import { decodeText, parseDelimited } from './parsers/csv'
import { isHtmlTable, readHtmlTable } from './parsers/html'
import { isCfb, readXls } from './parsers/xls'
import { readXlsx } from './parsers/xlsx'
import {
  parseChannelName,
  type ChannelId,
  type ImportResult,
  type ImportRowError,
  type OrderDuplicateEntry,
  type OrderDuplicatesSummary,
} from './types'
import { saveChannelOrder } from './upsert'

/**
 * 11번가 · ESM PLUS(지마켓·옥션) · 쿠팡 등 오픈마켓 주문 **엑셀/CSV 일괄 업로드**.
 *
 * 이 채널들은 Open API 가 막혀 있거나(11번가 셀러오피스: 서버 IP TLS 차단) 계정마다
 * 앱 승인이 필요해, 셀러오피스에서 내려받은 주문 파일을 그대로 올리는 경로를 쓴다.
 *
 * 처리 순서
 *   1) 파일 형식 판별 — xlsx / xls(BIFF8) / HTML 표(확장자만 xls) / CSV·TSV
 *   2) 인코딩 — UTF-8(BOM) · UTF-16 · EUC-KR(CP949)
 *   3) 헤더 자동 매핑 — 채널마다 다른 한국어 열 이름을 표준 필드로
 *   4) 행 검증 — 주문번호·상품명·수량이 없으면 그 행만 오류로 표시
 *   5) 적재 — `order_number` 기준 중복 건너뜀, 신규는 orders + order_items
 *      (같은 주문번호의 여러 품목 행은 한 주문의 품목으로 묶는다)
 */

export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_IMPORT_ROWS = 2000

export type OrderFileFormat = 'csv' | 'xlsx' | 'xls' | 'html'

export interface ParsedTable {
  format: OrderFileFormat
  headers: string[]
  rows: string[][]
}

/**
 * 업로드 파일 바이트 → 표(행/열)와 형식. 형식은 내용(매직 바이트)으로 판별한다.
 *
 * 주문(`parseOrderFile`)·입고(`src/lib/asn/import.ts`)·상품 마스터
 * (`src/lib/products/import.ts`)가 같은 파서를 쓰도록 분리했다 — 헤더 해석만 각자 다르다.
 *
 * `options.maxBytes` 로 파일 크기 상한만 올릴 수 있다(상품 일괄 등록은 20MB).
 */
export function readTableBytes(
  bytes: Uint8Array,
  options: { maxBytes?: number } = {},
): { format: OrderFileFormat; table: string[][] } {
  const maxBytes = options.maxBytes ?? MAX_FILE_BYTES
  if (bytes.length === 0) throw new Error('EMPTY_FILE: 빈 파일입니다')
  if (bytes.length > maxBytes) {
    const mb = maxBytes / 1024 / 1024
    const label = Number.isInteger(mb) ? `${mb}MB` : `${mb.toFixed(1)}MB`
    throw new Error(`FILE_TOO_LARGE: 파일이 너무 큽니다(최대 ${label})`)
  }

  const isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04

  let table: string[][]
  let format: OrderFileFormat

  if (isZip) {
    format = 'xlsx'
    table = readXlsx(bytes)
  } else if (isCfb(bytes)) {
    format = 'xls'
    table = readXls(bytes)
  } else if (isHtmlTable(bytes)) {
    format = 'html'
    table = readHtmlTable(bytes)
  } else {
    format = 'csv'
    table = parseDelimited(decodeText(bytes))
  }

  if (table.length === 0) throw new Error('EMPTY_TABLE: 표에서 값을 찾지 못했습니다')

  return { format, table }
}

/** 업로드 파일 바이트 → 표. 형식은 내용(매직 바이트)으로 판별한다. */
export function parseOrderFile(input: { filename?: string; bytes: Uint8Array }): ParsedTable {
  const { format, table } = readTableBytes(input.bytes)

  const headerIndex = findHeaderRow(table)
  if (headerIndex < 0) {
    throw new Error('HEADER_NOT_FOUND: 주문 내역 헤더(주문번호·상품명 등)를 찾지 못했습니다')
  }

  const headers = table[headerIndex].map((value) => value.trim())
  const rows = table
    .slice(headerIndex + 1)
    .map((row) => {
      const cells = [...row]
      while (cells.length < headers.length) cells.push('')
      return cells.slice(0, headers.length).map((value) => value.trim())
    })
    .filter((row) => row.some((value) => value !== ''))

  if (rows.length > MAX_IMPORT_ROWS) {
    throw new Error(`TOO_MANY_ROWS: 한 번에 ${MAX_IMPORT_ROWS}행까지 올릴 수 있습니다 (${rows.length}행)`)
  }

  return { format, headers, rows }
}

/* ── 헤더 매핑 ───────────────────────────────────────────────────────────── */

export type OrderField =
  | 'orderNumber'
  | 'productOrderNumber'
  | 'sku'
  | 'productName'
  | 'quantity'
  | 'customerName'
  | 'receiverName'
  | 'receiverPhone'
  | 'postalCode'
  | 'address'
  | 'addressDetail'
  | 'memo'
  | 'status'
  | 'channel'
  | 'weight'
  | 'marketCode'
  | 'addressCity'

const FIELD_ALIASES: Record<OrderField, string[]> = {
  orderNumber: ['주문번호', '주문no', 'orderno', '주문id', '마켓주문번호', '주문일련번호', '주문번호마켓', '주문'],
  productOrderNumber: [
    '상품주문번호',
    '주문상품번호',
    '주문상세번호',
    '상품주문no',
    '주문상세no',
    '상세번호',
    '판매자주문번호',
    '주문품번',
  ],
  // **우리 SKU** 후보 — 판매자·자체 코드가 먼저다. 판매처 상품번호는 marketCode 로 보낸다
  // (3차 QA: 11번가 상품번호가 SKU 자리를 차지해 창고 재고와 이어지지 않았다).
  sku: [
    '판매자상품코드',
    '판매자상품코드sku',
    '자체상품코드',
    '자체상품코드sku',
    '판매자코드',
    '판매자관리코드',
    'sku',
    '상품코드',
    '관리코드',
    '자체코드',
    '상품코드sku',
    '상품관리코드',
    '품번',
  ],
  /** 판매처 상품번호(11번가 상품번호·ESM 상품번호 등) — 바코드/보조 매칭에 쓴다. */
  marketCode: ['상품번호', '상품no', '판매상품번호', '마켓상품번호', '상품id'],
  productName: ['상품명', '상품이름', '품명', '상품', '상품명옵션', '상품명옵션명', '옵션상품명'],
  quantity: ['수량', '주문수량', '구매수량', '판매수량', '개수', 'qty'],
  customerName: ['주문자명', '주문자', '구매자명', '주문자이름', '고객명', '주문자이름명'],
  receiverName: [
    '수취인명',
    '수령자명',
    '수령인명',
    '받는사람명',
    '받는분명',
    '수령인',
    '수취인',
    '받는사람',
    '받는분',
    '받는이',
    '받는이명',
    '받는분성명',
    '수령인성명',
    '수취인성명',
    '배송지수령인',
  ],
  receiverPhone: [
    '수취인휴대폰',
    '수취인휴대폰번호',
    '수취인휴대전화',
    '수취인연락처',
    // 스마트스토어 기본 주문서 헤더 — 수취인연락처1(첫 번째 연락처)
    '수취인연락처1',
    '수취인전화번호',
    '수령자휴대폰',
    '수령자휴대폰번호',
    '수령인휴대폰',
    '수령인휴대폰번호',
    '수령자연락처',
    '수령자전화번호',
    '수령인연락처',
    '받는사람연락처',
    '받는분연락처',
    '배송지연락처',
    '받는분전화',
    '받는분전화번호',
    '받는분휴대폰',
    '받는분휴대폰번호',
    '받는이연락처',
    '받는이전화',
    '휴대폰',
    '휴대폰번호',
    '휴대전화번호',
    '핸드폰',
    '핸드폰번호',
    '연락처',
    '전화번호',
    '전화',
  ],
  postalCode: [
    '우편번호',
    '수취인우편번호',
    '수령자우편번호',
    '수령인우편번호',
    '받는사람우편번호',
    '배송지우편번호',
    '우편번호5자리',
    '우편번호5',
    'zipcode',
    'zip',
  ],
  // 주소는 한 열로 오는 경우와 시/도·구/동·도로명으로 **나뉘어** 오는 경우가 모두 있다.
  // 나뉜 경우는 `composeAddress` 가 이어 붙인다(3차 QA: 11번가 주문서 주소 본문 누락).
  address: [
    '주소',
    // 스마트스토어 기본 주문서 헤더 — 통합배송지 / 상세배송지
    '통합배송지',
    '배송지주소',
    '수령자주소',
    '수령인주소',
    '수취인주소',
    '받는사람주소',
    '받는분주소',
    '배송주소',
    '도로명주소',
    '기본주소',
    '주소도로명',
    '배송지',
  ],
  addressDetail: ['상세주소', '상세배송지', '배송지상세주소', '주소상세', '상세주소1', '상세'],
  addressCity: ['시도', '시도명', '도시', '시군구', '시군구명', '구군', '읍면동', '동', '읍면'],
  // ESM PLUS(지마켓·옥션) 주문서 — '배송시 요구사항'
  memo: ['배송메모', '배송메시지', '배송메세지', '배송시요구사항', '배송요청사항', '요청사항', '배달메모', '배송요청', '고객요청사항'],
  status: ['주문상태', '주문상태명', '배송상태', '배송상태명', '진행상태', '주문진행상태', '상태'],
  channel: ['채널', '판매채널', '마켓', '마켓명', '판매처', '주문채널'],
  weight: ['상품중량', '중량', '무게', '배송중량', '총중량', '상품무게'],
}

/** 비교용 정규화 — 공백·괄호·기호를 지우고 소문자로. */
export function normalizeHeader(value: string): string {
  return value
    .replace(/[\s()[\]{}<>·:;.,_\-/\\'"*#]/g, '')
    .toLowerCase()
}

export type HeaderMap = Partial<Record<OrderField, number>>

/**
 * 헤더 행 → 필드별 열 위치.
 *
 * **별칭 우선순위**를 열 순서보다 먼저 본다 — 예전에는 열 순서가 먼저라
 * 11번가 주문서에서 `상품번호`(판매처 번호)가 `판매자상품코드`보다 앞에 있으면
 * SKU 자리를 차지해 창고 재고와 이어지지 않았다.
 *   ① 별칭 목록 순서대로 정확히 같은 헤더
 *   ② 그래도 없으면 별칭으로 시작하는 헤더
 */
export function mapHeaders(headers: string[]): HeaderMap {
  const map: HeaderMap = {}
  const normalized = headers.map(normalizeHeader)

  for (const field of Object.keys(FIELD_ALIASES) as OrderField[]) {
    const aliases = FIELD_ALIASES[field].map(normalizeHeader)
    let index = -1
    for (const alias of aliases) {
      index = normalized.findIndex((header) => header === alias)
      if (index >= 0) break
    }
    if (index < 0) {
      for (const alias of aliases) {
        index = normalized.findIndex((header) => header !== '' && header.startsWith(alias))
        if (index >= 0) break
      }
    }
    if (index >= 0 && map[field] === undefined) map[field] = index
  }
  return map
}

/** 표에서 헤더 행을 찾는다 — 상위 10행 중 매핑이 가장 많이 잡히는 행. */
function findHeaderRow(table: string[][]): number {
  let bestIndex = -1
  let bestScore = 0
  const limit = Math.min(table.length, 10)
  for (let index = 0; index < limit; index++) {
    const map = mapHeaders(table[index])
    const score = Object.keys(map).length
    if (score > bestScore) {
      bestScore = score
      bestIndex = index
    }
  }
  // 주문번호·상품명 중 최소 하나는 잡혀야 주문 표로 본다.
  return bestScore >= 2 ? bestIndex : -1
}

/* ── 상태 매핑 ───────────────────────────────────────────────────────────── */

const STATUS_RULES: Array<{ pattern: RegExp; status: OrderStatus }> = [
  // 그대로 출고하면 안 되는 주문을 먼저 본다.
  { pattern: /취소|cancel|주문무효/, status: 'hold' },
  { pattern: /반품|return/, status: 'hold' },
  { pattern: /교환|exchange/, status: 'hold' },
  { pattern: /배송보류|보류|hold|주소불명|미수령/, status: 'hold' },
  // 4차 QA: 업로드한 신규 주문은 **피킹/패킹 가능한 pending** 으로 넣는다.
  // 예전에는 '배송준비중'을 packing 으로 옮겨 피킹(/waves 주문 피킹·차수) 대상에서 빠졌다(피킹리스트 경로 끊김).
  // 이미 나간 주문 — 배송완료·발송완료·배송중만 shipped, 구매확정·거래완료만 completed.
  // 결제완료·입금완료는 '완료'가 들어 있어도 아직 출고 전이다(pending).
  { pattern: /결제완료|입금완료|paymentcomplete/, status: 'pending' },
  { pattern: /구매확정|거래완료|completed|^완료$/, status: 'completed' },
  { pattern: /배송완료|발송완료|출고완료|배송중|발송중|shipped|shipping|delivered/, status: 'shipped' },
  // 그 밖의 상태(배송준비중·출고지시·상품준비중·주문접수·신규·빈 값 …)는 모두 pending.
]

/** 마켓 주문상태 문구(한국어·영어) → WMS 상태. 모르는 문구는 pending. */
export function mapOrderStatus(raw: string | null | undefined): OrderStatus {
  if (!raw) return 'pending'
  const text = raw.replace(/\s+/g, '').toLowerCase()
  for (const rule of STATUS_RULES) {
    if (rule.pattern.test(text)) return rule.status
  }
  return 'pending'
}

/* ── 행 → 주문 ───────────────────────────────────────────────────────────── */

export interface MappedOrder {
  /** 파일 기준 행 번호(헤더 다음 = 1) */
  line: number
  orderNumber: string
  channel: ChannelId
  customerName: string | null
  receiver: { name: string | null; phone: string | null; address: string | null; postal_code: string | null }
  shippingMemo: string | null
  status: OrderStatus
  rawStatus: string | null
  holdReason: string | null
  /** 주문서에 적힌 무게 합(g). 없으면 0 — 창고 상품 unit_weight 로 채울 수 있다. */
  totalWeight: number
  items: Array<{
    /** 판매자상품코드·자체상품코드(우리 SKU 후보) */
    sku: string | null
    /** 판매처 상품번호(11번가 상품번호 등) */
    marketCode: string | null
    productName: string
    quantity: number
    /** 주문서에 적힌 품목 무게(g) — 있으면 매칭 시 덮어쓰지 않는다. */
    weight: number | null
    /** 창고 상품 매칭 결과(업로드 라우트가 채운다). */
    productId?: string | null
    unitWeight?: number | null
    matchedBy?: string | null
    /** 매칭된 창고 상품의 로케이션(inventory.location). */
    location?: string | null
  }>
}

export interface FileDuplicateOrder {
  order_number: string
  /** 파일 안에서 이 주문번호가 나온 횟수(행 수) */
  rows: number
  /** 그 행 번호들(헤더 제외 1부터) */
  lines: number[]
}

export interface MapResult {
  orders: MappedOrder[]
  errors: ImportRowError[]
  /** 상태 문구 → WMS 상태 요약 */
  statuses: Record<string, OrderStatus>
  /** 파일 안에서 같은 주문번호가 여러 행 나온 경우(같은 주문으로 묶임) */
  fileDuplicates: FileDuplicateOrder[]
}

function cell(row: string[], map: HeaderMap, field: OrderField): string {
  const index = map[field]
  if (index === undefined) return ''
  return (row[index] ?? '').trim()
}

/**
 * 엑셀 숫자 셀의 지수 표기를 원래 정수 문자열로 되돌린다.
 *
 * ESM(지마켓·옥션) `.xlsx` 주문서는 숫자형 `주문번호` 셀을 `2.5782936E9` 같은
 * 과학적 표기법으로 저장한다. 그대로 쓰면 주문번호가 `2.5782936E9` 가 되어
 * 중복 판정·송장·검색이 모두 어긋난다. `Number()` 로 바꾸면 자릿수 오차가 날 수
 * 있으므로 지수만큼 소수점을 옮기는 **문자열 연산**으로 정확히 펼친다.
 *
 *   expandExponentialNumber('2.5782936E9')  → '2578293600'
 *   expandExponentialNumber('2.578310965E9') → '2578310965'
 *   expandExponentialNumber('010-1234-5678') → 그대로
 */
export function expandExponentialNumber(raw: string): string {
  const text = (raw ?? '').trim()
  const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text)
  if (!match) return text
  const sign = match[1] === '-' ? '-' : ''
  const intPart = match[2]
  const fracPart = match[3] ?? ''
  const exponent = Number.parseInt(match[4], 10)
  if (!Number.isFinite(exponent) || Math.abs(exponent) > 100) return text
  const digits = (intPart + fracPart).replace(/^0+(?=\d)/, '')
  const pointIndex = intPart.length + exponent
  let out: string
  if (pointIndex <= 0) out = `0.${"0".repeat(-pointIndex)}${digits}`
  else if (pointIndex >= digits.length) out = digits + '0'.repeat(pointIndex - digits.length)
  else out = `${digits.slice(0, pointIndex)}.${digits.slice(pointIndex)}`
  return sign + out
}

/** 지수 표기로 저장된 식별자(주문번호·상품주문번호·SKU·판매처 상품번호)를 정수 문자열로. */
function identifierCell(row: string[], map: HeaderMap, field: OrderField): string {
  return expandExponentialNumber(cell(row, map, field))
}

/**
 * 무게 문자열 → g.
 *   `1.2 kg` → 1200, `500g` → 500, `0.35` → 350(=kg 표기 없는 소수는 kg 로 본다? 아니다 — g 로 본다)
 * 숫자만 있으면 **g** 로 읽는다(국내 주문서 관행). kg 표기가 있으면 ×1000.
 */
export function parseWeightGrams(value: string | null | undefined): number | null {
  const raw = (value ?? '').trim()
  if (!raw) return null
  const match = raw.replace(/,/g, '').match(/([0-9]+(?:\.[0-9]+)?)/)
  if (!match) return null
  const number = Number(match[1])
  if (!Number.isFinite(number) || number <= 0) return null
  const isKg = /kg|킬로|킬로그램/i.test(raw)
  return Math.round(isKg ? number * 1000 : number)
}

/** 주소가 나뉘어 오는 주문서의 지역 열 이름 — 앞에서부터 이어 붙인다. */
const ADDRESS_REGION_ALIASES: string[][] = [
  ['시도', '시도명', '도'],
  ['시군구', '시군구명', '구군', '시'],
  ['읍면동', '읍면', '동', '동명'],
  ['도로명', '도로명주소', '길'],
]

/**
 * 주소 조립 — 한 열(`주소`)로 오는 경우와 시/도·구/동·상세로 **나뉘어** 오는 경우를 모두 처리한다.
 *
 * 3차 QA: 11번가 주문서는 주소가 나뉘어 오는데 `주소` 한 열만 찾아 **주소 본문이 비었다**
 * ("주소가 비어 있습니다. 송장을 만들 수 없으니…"). 여기서 지역 열을 순서대로 이어 붙인다.
 */
export function composeAddress(row: string[], map: HeaderMap, headers?: string[]): string | null {
  const parts: string[] = []
  const push = (value: string | null | undefined) => {
    const text = (value ?? '').trim()
    if (!text) return
    const current = parts.join(' ')
    if (current.includes(text)) return
    parts.push(text)
  }

  if (headers && headers.length > 0) {
    const normalized = headers.map(normalizeHeader)
    for (const aliases of ADDRESS_REGION_ALIASES) {
      const index = normalized.findIndex((header) => header !== '' && aliases.includes(header))
      if (index >= 0) push(row[index])
    }
  }
  push(cell(row, map, 'address'))
  push(cell(row, map, 'addressDetail'))

  const joined = parts.join(' ').replace(/\s+/g, ' ').trim()
  return joined === '' ? null : joined
}

function parseQuantity(value: string): number | null {
  const cleaned = value.replace(/[^0-9.-]/g, '')
  if (!cleaned) return null
  const number = Number(cleaned)
  if (!Number.isFinite(number) || number <= 0) return null
  return Math.floor(number)
}

/**
 * 표 → 주문 목록. 같은 주문번호가 여러 행이면(품목 여러 개) 한 주문으로 묶는다.
 * 검증에서 걸린 행은 `errors` 로 돌려주고 적재하지 않는다.
 */
export function mapRows(table: ParsedTable, fallbackChannel: ChannelId): MapResult {
  const map = mapHeaders(table.headers)
  const errors: ImportRowError[] = []
  const statuses: Record<string, OrderStatus> = {}
  const grouped = new Map<string, MappedOrder>()
  const linesByOrder = new Map<string, number[]>()

  table.rows.forEach((row, index) => {
    const line = index + 1
    // 주문번호 = 출고 단위(2026-12-17 확정). 11번가·ESM PLUS의 상품주문번호는 택배사 송장·출고
    // 단위라서 상품주문번호가 있으면 그 값을, 없으면 주문번호를 쓴다(네이버 productOrderId 와 같은 규칙).
    // 주문번호만 있는 파일은 같은 주문번호 여러 행을 한 주문의 품목으로 묶는다.
    const productOrderNumber = identifierCell(row, map, 'productOrderNumber')
    const orderNumber = productOrderNumber || identifierCell(row, map, 'orderNumber')

    if (!orderNumber) {
      errors.push({ row: line, reason: '주문번호(또는 상품주문번호)가 없습니다' })
      return
    }

    const productName = cell(row, map, 'productName')
    if (!productName) {
      errors.push({ row: line, reason: '상품명이 없습니다' })
      return
    }

    const quantityRaw = cell(row, map, 'quantity')
    const quantity = parseQuantity(quantityRaw)
    if (quantity === null) {
      errors.push({ row: line, reason: `수량이 올바르지 않습니다${quantityRaw ? ` (${quantityRaw})` : ' (비어 있음)'}` })
      return
    }

    const rawStatus = cell(row, map, 'status') || null
    const status = mapOrderStatus(rawStatus)
    if (rawStatus) statuses[rawStatus] = status

    const rowChannel = parseChannelName(cell(row, map, 'channel')) ?? fallbackChannel
    const sellerCode = identifierCell(row, map, 'sku') || null
    const marketCode = identifierCell(row, map, 'marketCode') || null
    const weight = parseWeightGrams(cell(row, map, 'weight'))

    const existing = grouped.get(orderNumber)
    if (existing) {
      existing.items.push({ sku: sellerCode, marketCode, productName, quantity, weight })
      existing.totalWeight += (weight ?? 0) * quantity
      linesByOrder.get(orderNumber)?.push(line)
      return
    }
    linesByOrder.set(orderNumber, [line])

    grouped.set(orderNumber, {
      line,
      orderNumber,
      channel: rowChannel,
      customerName: cell(row, map, 'customerName') || cell(row, map, 'receiverName') || null,
      receiver: {
        name: cell(row, map, 'receiverName') || null,
        phone: cell(row, map, 'receiverPhone') || null,
        address: composeAddress(row, map, table.headers),
        postal_code: cell(row, map, 'postalCode') || null,
      },
      shippingMemo: cell(row, map, 'memo') || null,
      status,
      rawStatus,
      holdReason:
        status === 'hold' ? `채널 주문상태: ${rawStatus ?? '보류'}` : null,
      totalWeight: (weight ?? 0) * quantity,
      items: [{ sku: sellerCode, marketCode, productName, quantity, weight }],
    })
  })

  const fileDuplicates: FileDuplicateOrder[] = [...linesByOrder.entries()]
    .filter(([, lines]) => lines.length > 1)
    .map(([orderNumber, lines]) => ({ order_number: orderNumber, rows: lines.length, lines }))

  return { orders: [...grouped.values()], errors, statuses, fileDuplicates }
}

/* ── 적재 ───────────────────────────────────────────────────────────────── */

export const DUPLICATE_PREVIEW_LIMIT = 20

/**
 * 중복 주문번호 요약 — 파일 내부 중복과 이미 DB 에 있던 주문을 **구분**해 돌려준다.
 * 화면은 숫자(중복 건너뜀 N건)뿐 아니라 주문번호 목록(최대 20건 + 전체 건수)을 보여 준다.
 */
export function buildDuplicatesSummary(
  fileDuplicates: readonly FileDuplicateOrder[],
  existingOrders: ReadonlyArray<{ order_number: string; status?: string | null }>,
): OrderDuplicatesSummary {
  const byNumber = new Map<string, OrderDuplicateEntry>()

  for (const item of fileDuplicates) {
    byNumber.set(item.order_number, {
      order_number: item.order_number,
      source: 'file',
      file_rows: item.rows,
      file_lines: item.lines.slice(0, 20),
    })
  }
  for (const row of existingOrders) {
    const prev = byNumber.get(row.order_number)
    if (prev) {
      prev.source = 'both'
      prev.existing_status = row.status ?? null
    } else {
      byNumber.set(row.order_number, {
        order_number: row.order_number,
        source: 'db',
        existing_status: row.status ?? null,
      })
    }
  }

  const entries = [...byNumber.values()]
  const fileNumbers = fileDuplicates.map((item) => item.order_number)
  const dbNumbers = [...new Set(existingOrders.map((row) => row.order_number))]

  return {
    total: entries.length,
    preview_limit: DUPLICATE_PREVIEW_LIMIT,
    order_numbers: entries.slice(0, DUPLICATE_PREVIEW_LIMIT).map((entry) => entry.order_number),
    preview: entries.slice(0, DUPLICATE_PREVIEW_LIMIT),
    in_file: {
      count: fileNumbers.length,
      order_numbers: fileNumbers.slice(0, DUPLICATE_PREVIEW_LIMIT),
      extra_rows: fileDuplicates.reduce((sum, item) => sum + Math.max(0, item.rows - 1), 0),
    },
    in_db: { count: dbNumbers.length, order_numbers: dbNumbers.slice(0, DUPLICATE_PREVIEW_LIMIT) },
    truncated: entries.length > DUPLICATE_PREVIEW_LIMIT,
  }
}

export async function importOrders(
  supabase: SupabaseClient,
  warehouseId: string,
  channel: ChannelId,
  mapped: MapResult,
  totalRows: number,
  options: { sellerAccountId?: string | null } = {},
): Promise<ImportResult> {
  let imported = 0
  let skipped = 0
  let failed = 0
  const errors: ImportRowError[] = [...mapped.errors]
  const existingSkipped: Array<{ order_number: string; status: string | null }> = []

  for (const order of mapped.orders) {
    const saved = await saveChannelOrder(supabase, warehouseId, {
      orderNumber: order.orderNumber,
      channel: order.channel,
      customerName: order.customerName,
      status: order.status,
      receiver: order.receiver,
      shippingMemo: order.shippingMemo,
      holdReason: order.holdReason,
      totalWeight: order.totalWeight,
      sellerAccountId: options.sellerAccountId ?? null,
      items: order.items.map((item) => ({
        sku: item.sku,
        productName: item.productName,
        quantity: item.quantity,
        productId: item.productId ?? null,
        unitWeight: item.weight ?? item.unitWeight ?? null,
        marketCode: item.marketCode,
        location: item.location ?? null,
      })),
    })

    if (saved.outcome === 'created') imported++
    else if (saved.outcome === 'skipped') {
      skipped++
      existingSkipped.push({ order_number: order.orderNumber, status: saved.existing_status ?? null })
    } else {
      failed++
      errors.push({ row: order.line, reason: saved.error ?? '저장하지 못했습니다' })
    }
  }

  return {
    channel,
    total: totalRows,
    imported,
    skipped,
    failed: failed + mapped.errors.length,
    errors: errors.slice(0, 50),
    statuses: mapped.statuses,
    duplicates: buildDuplicatesSummary(mapped.fileDuplicates ?? [], existingSkipped),
  }
}

/* ── 샘플 양식 ───────────────────────────────────────────────────────────── */

export const SAMPLE_HEADERS = [
  '주문번호',
  '상품주문번호',
  '판매자상품코드',
  '상품명',
  '수량',
  '주문자명',
  '수취인명',
  '수취인연락처',
  '우편번호',
  '주소',
  '배송메모',
  '주문상태',
] as const

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/**
 * 표준 샘플 CSV(UTF-8 BOM). 그대로 열어 두 줄을 지우고 채널에서 내려받은 값을
 * 붙여 넣으면 된다. 채널별로 주문번호 형식만 다르게 보여 준다.
 */
export function buildSampleCsv(channel: ChannelId = '11st'): string {
  const samples: Record<string, string[]> = {
    naver: ['2026121600000001', '2026121600000001-01', 'NV2026', '수분크림 50ml', '2', '김주문', '이수취', '010-1234-5678', '04524', '서울시 중구 세종대로 1 3층', '문 앞에 두세요', '결제완료'],
    '11st': ['2026121600000001', '2026121600000001', 'SH12345', '수분크림 50ml', '2', '김주문', '이수취', '010-1234-5678', '04524', '서울시 중구 세종대로 1 3층', '문 앞에 두세요', '배송준비중'],
    esm: ['1234567890', '1234567890', 'JC2026', '비타민C 세트', '1', '박주문', '최수취', '010-2222-3333', '06236', '서울시 강남구 테헤란로 2 101동 1001호', '부재 시 경비실', '배송준비중'],
    gmarket: ['1234567890', '1234567890-01', 'JC2026', '비타민C 세트', '1', '박주문', '최수취', '010-2222-3333', '06236', '서울시 강남구 테헤란로 2', '부재 시 경비실', '상품준비중'],
    auction: ['9876543210', '9876543210-01', 'JC2027', '핸드크림 3종', '3', '이주문', '정수취', '010-4444-5555', '48058', '부산시 해운대구 센텀중앙로 1', '', '배송중'],
    coupang: ['CP20261216001', 'CP20261216001', 'SH98765', '샴푸 1L', '1', '최주문', '한수취', '010-6666-7777', '34126', '대전시 유성구 대학로 1', '문 앞', '결제완료'],
    manual: ['TEST-0001', 'TEST-0001', 'SH00001', '테스트 상품', '1', '테스트', '테스트', '010-0000-0000', '00000', '서울시 어딘가 1', '', '주문접수'],
  }
  const row = samples[channel] ?? samples['11st']
  const lines = [SAMPLE_HEADERS.join(','), row.map(csvCell).join(',')]
  // 두 번째 예시 행 — 중복 건너뜀 동작을 눈으로 확인할 수 있게 다른 주문번호로.
  const row2 = [...row]
  row2[0] = `${row[0]}-B`
  row2[1] = `${row[1]}-B`
  row2[3] = `${row[3]} (예시2)`
  lines.push(row2.map(csvCell).join(','))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** 화면 안내용 — 이 채널 파일을 어디서 받는지. */
export const CHANNEL_IMPORT_HINT: Partial<Record<ChannelId, string>> = {
  naver: '네이버 스마트스토어 센터 → 주문·배송 → 전체 주문발주발송관리 엑셀 다운로드',
  '11st': '11번가 셀러오피스 → 주문관리 → 주문내역 엑셀 다운로드',
  esm: 'ESM PLUS → 주문/배송 → 주문내역 엑셀 다운로드 (지마켓·옥션)',
  gmarket: 'ESM PLUS(지마켓) → 주문내역 엑셀 다운로드',
  auction: 'ESM PLUS(옥션) → 주문내역 엑셀 다운로드',
  coupang: '쿠팡 WING → 주문관리 → 주문서 엑셀 다운로드',
  manual: '직접 만든 표 — 표준 양식(샘플 CSV)을 내려받아 채웁니다',
}

/** 화면에 보여 줄 채널 목록(업로드 탭) — `types.ts` 의 단일 정의를 그대로 쓴다. */
export { IMPORT_CHANNEL_OPTIONS } from './types'
