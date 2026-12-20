import type { OrderStatus } from '@/types/database'

/**
 * 주문 채널 공통 정의 — `orders.channel` 에 저장되는 값과 화면 라벨.
 *
 * 수집 경로는 두 가지다.
 *   1) API 실시간 수집: 스마트스토어(네이버 커머스API) + 카페24(Admin API)
 *   2) 엑셀·CSV 일괄 업로드: 11번가, ESM PLUS(지마켓·옥션), 쿠팡, 직접 입력
 *
 * 두 경로가 같은 채널 코드를 쓰고, 목록 화면(`/orders`)의 배지·필터도 이 표를
 * 그대로 읽는다. 채널 이름은 쇼핑몰에서 쓰는 이름으로 적는다(내부 코드 노출 금지).
 */

export type ChannelId = 'naver' | 'cafe24' | '11st' | 'esm' | 'gmarket' | 'auction' | 'coupang' | 'manual'

export const CHANNEL_IDS: readonly ChannelId[] = [
  'naver',
  'cafe24',
  '11st',
  'esm',
  'gmarket',
  'auction',
  'coupang',
  'manual',
]

export const CHANNEL_LABEL: Record<ChannelId, string> = {
  naver: '스마트스토어',
  cafe24: '카페24',
  '11st': '11번가',
  esm: 'ESM PLUS',
  gmarket: '지마켓',
  auction: '옥션',
  coupang: '쿠팡',
  manual: '직접 등록',
}

/** 목록 배지 색 — 채널은 상태가 아니라 출처라서 모두 옅은 회색 계열로 둔다. */
export const CHANNEL_STYLE: Record<ChannelId, string> = {
  naver: 'bg-green-50 text-green-700 ring-green-200',
  cafe24: 'bg-sky-50 text-sky-700 ring-sky-200',
  '11st': 'bg-red-50 text-red-700 ring-red-200',
  esm: 'bg-amber-50 text-amber-800 ring-amber-200',
  gmarket: 'bg-lime-50 text-lime-700 ring-lime-200',
  auction: 'bg-orange-50 text-orange-700 ring-orange-200',
  coupang: 'bg-blue-50 text-blue-700 ring-blue-200',
  manual: 'bg-gray-100 text-gray-600 ring-gray-200',
}

export function isChannelId(value: unknown): value is ChannelId {
  return typeof value === 'string' && (CHANNEL_IDS as readonly string[]).includes(value)
}

/**
 * `/orders` 엑셀·CSV 업로드 탭의 채널 목록 — 화면(드롭다운)과 샘플 양식이 같은 목록을 쓴다.
 * 스마트스토어(naver)도 내려받은 엑셀 업로드를 지원한다(API 수집과 같은 채널 코드).
 */
export const IMPORT_CHANNEL_OPTIONS: Array<{ id: ChannelId; label: string }> = [
  { id: 'naver', label: CHANNEL_LABEL.naver },
  { id: '11st', label: CHANNEL_LABEL['11st'] },
  { id: 'esm', label: 'ESM PLUS (지마켓·옥션)' },
  { id: 'gmarket', label: CHANNEL_LABEL.gmarket },
  { id: 'auction', label: CHANNEL_LABEL.auction },
  { id: 'coupang', label: CHANNEL_LABEL.coupang },
  { id: 'manual', label: '직접 등록 (표준 양식)' },
]

/** 저장값 → 화면 라벨. 모르는 값·null 은 '—'. */
export function channelLabel(value: string | null | undefined): string {
  return isChannelId(value) ? CHANNEL_LABEL[value] : '—'
}

/**
 * 채널 이름 표기 흔들림을 코드로 모은다 — 엑셀 '채널' 열, API 파라미터, 사람 입력.
 * (`스마트스토어`/`네이버`, `지마켓`/`G마켓`, `11번가`/`11ST` …)
 */
const CHANNEL_ALIASES: Record<string, ChannelId> = {
  naver: 'naver',
  스마트스토어: 'naver',
  네이버: 'naver',
  네이버스마트스토어: 'naver',
  cafe24: 'cafe24',
  카페24: 'cafe24',
  '11st': '11st',
  ㅣㅣst: '11st',
  '11번가': '11st',
  esm: 'esm',
  esmplus: 'esm',
  이에스엠: 'esm',
  gmarket: 'gmarket',
  지마켓: 'gmarket',
  g마켓: 'gmarket',
  auction: 'auction',
  옥션: 'auction',
  coupang: 'coupang',
  쿠팡: 'coupang',
  manual: 'manual',
  직접등록: 'manual',
  직접입력: 'manual',
  기타: 'manual',
}

/** 자유 입력 채널명 → 채널 코드. 모르는 값은 null. */
export function parseChannelName(value: unknown): ChannelId | null {
  if (typeof value !== 'string') return null
  const key = value.replace(/[\s()[\]{}·._-]/g, '').toLowerCase()
  if (!key) return null
  return CHANNEL_ALIASES[key] ?? CHANNEL_ALIASES[value.trim()] ?? null
}

/** API 실시간 수집이 붙은 채널 — 스마트스토어 · 카페24. (나머지는 엑셀/CSV 업로드) */
export type ApiChannel = 'naver' | 'cafe24'
/** 환경변수 기본 자격 증명 경로(기존 단일 채널 호환). */
export const API_CHANNELS: readonly ApiChannel[] = ['naver', 'cafe24']
/** 요청에서 고를 수 있는 API 수집 채널. */
export const SYNC_CHANNELS: readonly ApiChannel[] = ['naver', 'cafe24']
export const API_CHANNEL_LABEL: Record<ApiChannel, string> = {
  naver: CHANNEL_LABEL.naver,
  cafe24: CHANNEL_LABEL.cafe24,
}

/** 채널 하나의 수집 결과 상태. `limited` = API 미제공(엑셀 업로드로 수집). */
export type SyncStatus = 'ok' | 'unconfigured' | 'limited' | 'error'

export interface ChannelSyncSummary {
  /** naver·cafe24·11st(API 채널), esm·coupang·manual(엑셀 전용 계정 안내). */
  channel: ChannelId
  /** 다계정 수집 — 어느 판매 계정으로 수집했는지(계정 미지정 경로면 없음). */
  seller_account_id?: string | null
  account_label?: string | null
  status: SyncStatus
  /** 조회 구간(YYYY-MM-DD, KST) */
  from: string
  to: string
  /** 채널에서 읽은 주문(상품주문) 수 */
  total: number
  /** 새로 만든 주문 수 */
  synced: number
  /** 이미 있어 건너뛴 수 */
  skipped: number
  /** 기존 주문의 빈 수취인·품목을 채운 수 */
  backfilled: number
  /** 처리하지 못한 수 */
  failed: number
  /** 화면에 그대로 보여 줄 한국어 한 줄 */
  message: string
}

/** 엑셀/CSV 업로드 결과 — 화면·API 공통. */
export interface ImportRowError {
  /** 파일 기준 행 번호(헤더 제외, 1부터) */
  row: number
  reason: string
}

export interface OrderDuplicateEntry {
  order_number: string
  /** file = 파일 안에서 여러 번, db = 이미 orders 에 있음, both = 둘 다 */
  source: 'file' | 'db' | 'both'
  /** 파일 안에서 같은 주문번호가 나온 횟수(파일 내 중복일 때) */
  file_rows?: number
  /** 파일 안에서 그 주문번호가 있던 행 번호(헤더 제외 1부터) */
  file_lines?: number[]
  /** 이미 DB 에 있던 주문의 현재 상태 */
  existing_status?: string | null
}

/** 업로드 결과의 주문번호 중복 요약 — 숫자만이 아니라 주문번호 목록을 보여 준다. */
export interface OrderDuplicatesSummary {
  /** 중복으로 잡힌 주문번호 총 건수(파일 내 ∪ DB) */
  total: number
  /** 미리보기 최대 건수(20) */
  preview_limit: number
  /** 미리보기 주문번호(최대 20건) */
  order_numbers: string[]
  preview: OrderDuplicateEntry[]
  /** 파일 내부에서 같은 주문번호가 여러 행 나온 경우 */
  in_file: { count: number; order_numbers: string[]; extra_rows: number }
  /** 이미 DB(orders)에 있어 건너뛴 주문 */
  in_db: { count: number; order_numbers: string[] }
  /** 미리보기(20건)에 안 들어간 나머지 건수 */
  truncated: boolean
}

export interface ImportResult {
  channel: ChannelId
  /** 파일에서 읽은 데이터 행 수 */
  total: number
  imported: number
  skipped: number
  failed: number
  errors: ImportRowError[]
  /** 채널 주문상태 원문 → WMS 상태 매핑 요약(감사 로그·화면 안내용) */
  statuses: Record<string, OrderStatus>
  /** 중복 주문번호 목록(파일 내 중복 · 이미 등록됨) — 화면 표시용 */
  duplicates?: OrderDuplicatesSummary
  /** 창고 상품(SKU) 자동 매칭 결과 — 업로드 응답에서만 채운다. */
  sku_matching?: {
    matched: number
    /** 1순위 마스터 매칭 규칙으로 자동 연결된 건수 */
    matched_by_rule?: number
    unmatched: number
    unmatched_items: Array<{
      product_name: string
      seller_code: string | null
      market_code: string | null
      quantity: number
      reason: string
    }>
    total_weight_filled: number
    products_considered: number
    rules_considered?: number
  }
}
