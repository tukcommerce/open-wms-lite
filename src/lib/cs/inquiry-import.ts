import type { CsChannel, CsClaimType, CsTicketCategory, CsTicketPriority } from '@/types/database'
import { CS_CATEGORIES, CS_CHANNELS, CS_CLAIM_TYPES, CS_PRIORITIES } from '@/lib/cs/constants'

/**
 * 문의 일괄 가져오기 — 엑셀/CSV 표를 CS 티켓 입력으로 바꾼다.
 *
 * 셀러오피스·이벗 등에서 내려받은 문의 목록(또는 직접 만든 표)을 그대로 올릴 수 있게
 * 헤더 이름을 관대하게 찾는다(제목/문의제목, 문의내용/내용/상담내용, 주문번호 …).
 * 파일 읽기(파서)는 `lib/channels/excel-orders.ts` 의 readTableBytes 를 그대로 쓴다.
 */

export const INQUIRY_MAX_ROWS = 2000

export interface InquiryParsedTable {
  headers: string[]
  rows: string[][]
}

export interface InquiryTicketInput {
  line: number
  title: string
  content: string
  category: CsTicketCategory
  priority: CsTicketPriority
  channel?: CsChannel
  customer_name?: string | null
  customer_phone?: string | null
  order_number?: string | null
  assignee_name?: string | null
  claim_type?: CsClaimType | null
  claim_reason?: string | null
  refund_amount: number
  due_at?: string | null
}

export interface InquiryMapResult {
  tickets: InquiryTicketInput[]
  errors: Array<{ row: number; reason: string }>
  totalRows: number
}

type Field =
  | 'title'
  | 'content'
  | 'category'
  | 'priority'
  | 'channel'
  | 'customer_name'
  | 'customer_phone'
  | 'order_number'
  | 'assignee_name'
  | 'claim_type'
  | 'claim_reason'
  | 'refund_amount'
  | 'due_at'

const ALIASES: Record<Field, string[]> = {
  title: ['제목', '문의제목', '상담제목', 'title', 'subject'],
  content: ['문의내용', '내용', '상담내용', '문의', '질문', 'content', 'message', 'body'],
  category: ['분류', '카테고리', '유형', '문의유형', 'category'],
  priority: ['우선순위', '긴급도', 'priority'],
  channel: ['채널', '판매처', '마켓', 'channel'],
  customer_name: ['고객명', '주문자', '주문자명', '고객', '구매자', 'customer', 'customer_name', 'buyer'],
  customer_phone: ['연락처', '전화번호', '휴대폰', '고객연락처', 'phone', 'tel'],
  order_number: ['주문번호', '주문번호(상품주문번호)', '상품주문번호', 'order_number', 'order_no', 'order_id'],
  assignee_name: ['담당자', '담당', 'assignee'],
  claim_type: ['클레임유형', '클레임', 'claim_type'],
  claim_reason: ['클레임사유', '사유', '접수사유', 'claim_reason'],
  refund_amount: ['환불금액', '환불', '금액', 'refund', 'refund_amount'],
  due_at: ['마감', '마감시각', '마감일시', 'due', 'due_at'],
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '').replace(/[()[\]{}·._-]/g, '')
}

function mapHeaders(headers: string[]): Partial<Record<Field, number>> {
  const map: Partial<Record<Field, number>> = {}
  const normalized = headers.map(norm)
  for (const field of Object.keys(ALIASES) as Field[]) {
    for (const alias of ALIASES[field]) {
      const key = norm(alias)
      const idx = normalized.findIndex((h) => h === key)
      if (idx >= 0) {
        map[field] = idx
        break
      }
    }
  }
  // 한 번 더: 부분 포함 매칭(예: '주문번호(11번가)').
  for (const field of Object.keys(ALIASES) as Field[]) {
    if (map[field] !== undefined) continue
    for (const alias of ALIASES[field]) {
      const key = norm(alias)
      if (key.length < 2) continue
      const idx = normalized.findIndex((h) => h.includes(key))
      if (idx >= 0) {
        map[field] = idx
        break
      }
    }
  }
  return map
}

function cell(row: string[], map: Partial<Record<Field, number>>, field: Field): string {
  const idx = map[field]
  if (idx === undefined) return ''
  return (row[idx] ?? '').trim()
}

const CATEGORY_ALIASES: Record<string, CsTicketCategory> = {
  배송: '배송문의',
  배송조회: '배송문의',
  배송지연: '배송문의',
  반품: '반품',
  교환: '교환',
  환불: '환불',
  상품: '상품문의',
  상품문의: '상품문의',
  파손: '파손오배송',
  오배송: '파손오배송',
  파손오배송: '파손오배송',
  불량: '파손오배송',
  누락: '파손오배송',
  취소: '취소',
  기타: '기타',
}

export function parseInquiryCategory(value: string): CsTicketCategory {
  const trimmed = value.trim()
  if ((CS_CATEGORIES as readonly string[]).includes(trimmed)) return trimmed as CsTicketCategory
  return CATEGORY_ALIASES[norm(trimmed)] ?? '기타'
}

export function parseInquiryPriority(value: string): CsTicketPriority {
  const key = norm(value)
  if (!key) return 'normal'
  if ((CS_PRIORITIES as readonly string[]).includes(key)) return key as CsTicketPriority
  if (key === '긴급' || key === 'urgent' || key === 'veryhigh') return 'urgent'
  if (key === '높음' || key === 'high') return 'high'
  if (key === '낮음' || key === 'low') return 'low'
  return 'normal'
}

export function parseInquiryChannel(value: string): CsChannel | undefined {
  const key = norm(value)
  if (!key) return undefined
  if ((CS_CHANNELS as readonly string[]).includes(value.trim())) return value.trim() as CsChannel
  if (key.includes('스마트스토어') || key.includes('네이버') || key === 'naver' || key === 'smartstore') return 'naver'
  if (key.includes('쿠팡') || key === 'coupang') return 'coupang'
  if (key.includes('11번가') || key === '11st') return '11st'
  if (key.includes('지마켓') || key === 'gmarket') return 'gmarket'
  if (key.includes('옥션') || key === 'auction') return 'auction'
  if (key.includes('카페24') || key === 'cafe24') return 'cafe24'
  if (key.includes('esm')) return 'esm'
  return 'other'
}

function parseClaimType(value: string): CsClaimType | null {
  const key = norm(value)
  if (!key) return null
  if ((CS_CLAIM_TYPES as readonly string[]).includes(key)) return key as CsClaimType
  if (key.includes('반품')) return 'return'
  if (key.includes('교환')) return 'exchange'
  if (key.includes('환불')) return 'refund'
  if (key.includes('취소')) return 'cancel'
  if (key.includes('누락')) return 'missing'
  if (key.includes('파손') || key.includes('불량')) return 'damaged'
  return 'other'
}

function parseRefundAmount(value: string): number {
  const cleaned = value.replace(/[^0-9.-]/g, '')
  if (!cleaned) return 0
  const n = Number(cleaned)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.min(Math.floor(n), 1_000_000_000)
}

/** 'YYYY-MM-DD HH:mm' / ISO → ISO(UTC). 비었거나 잘못된 값이면 null. */
export function parseDueAt(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}T23:59:00+09:00`)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(trimmed)) {
    const d = new Date(`${trimmed.replace(' ', 'T').slice(0, 16)}:00+09:00`)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  const d = new Date(trimmed)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** 표 → 문의 티켓 입력. 제목이 없으면 '내용'의 앞부분으로 제목을 대신한다. */
export function mapInquiryTable(table: InquiryParsedTable): InquiryMapResult {
  const map = mapHeaders(table.headers)
  const errors: Array<{ row: number; reason: string }> = []
  const tickets: InquiryTicketInput[] = []

  if (map.title === undefined && map.content === undefined) {
    return {
      tickets: [],
      errors: [{ row: 1, reason: '제목 또는 문의내용 열을 찾지 못했습니다. 샘플 양식을 확인해 주세요' }],
      totalRows: table.rows.length,
    }
  }

  table.rows.forEach((row, index) => {
    const line = index + 1
    const content = cell(row, map, 'content')
    const rawTitle = cell(row, map, 'title')
    const title = (rawTitle || content.split(/[\r\n]/)[0] || '').slice(0, 120).trim()
    if (!title) {
      errors.push({ row: line, reason: '제목과 문의내용이 모두 비어 있습니다' })
      return
    }
    const ticket: InquiryTicketInput = {
      line,
      title,
      content: (content || rawTitle).slice(0, 5000),
      category: parseInquiryCategory(cell(row, map, 'category')),
      priority: parseInquiryPriority(cell(row, map, 'priority')),
      customer_name: cell(row, map, 'customer_name') || null,
      customer_phone: cell(row, map, 'customer_phone') || null,
      order_number: cell(row, map, 'order_number') || null,
      assignee_name: cell(row, map, 'assignee_name') || null,
      claim_type: parseClaimType(cell(row, map, 'claim_type')),
      claim_reason: cell(row, map, 'claim_reason') || null,
      refund_amount: parseRefundAmount(cell(row, map, 'refund_amount')),
      due_at: parseDueAt(cell(row, map, 'due_at')),
    }
    const channel = parseInquiryChannel(cell(row, map, 'channel'))
    if (channel) ticket.channel = channel
    tickets.push(ticket)
  })

  return { tickets, errors, totalRows: table.rows.length }
}

/* ── 샘플 CSV ─────────────────────────────────────────────────────────── */

export const INQUIRY_SAMPLE_HEADERS = [
  '제목',
  '문의내용',
  '분류',
  '고객명',
  '연락처',
  '주문번호',
  '채널',
  '우선순위',
  '환불금액',
  '마감',
] as const

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function buildInquirySampleCsv(): string {
  const rows = [
    ['배송 언제 오나요?', '어제 주문했는데 송장이 아직 없어요. 언제 출고되나요?', '배송문의', '김주문', '010-1234-5678', 'TEST-0001', '스마트스토어', '보통', '0', ''],
    ['파손 상품 교환 요청', '받은 크림 용기가 깨져서 왔습니다. 사진 첨부합니다.', '파손오배송', '이수취', '010-2222-3333', 'TEST-0002', '스마트스토어', '높음', '0', ''],
    ['환불 요청', '단순 변심으로 환불 원합니다. 45,000원 결제했습니다.', '환불', '박주문', '010-4444-5555', 'TEST-0003', '11번가', '보통', '45000', ''],
  ]
  const lines = [INQUIRY_SAMPLE_HEADERS.join(','), ...rows.map((row) => row.map(csvCell).join(','))]
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
