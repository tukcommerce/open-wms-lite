import { sanitizeSearch } from '@/lib/orders/query'
import { CS_CATEGORIES, CS_CHANNELS, CS_STATUSES } from '@/lib/cs/constants'
import type { CsChannel, CsTicketCategory, CsTicketStatus } from '@/types/database'

/**
 * CS 관리 목록의 필터·검색·페이지 규칙.
 *
 * 이벗매니저의 "31일 단위로만 조회" 하드 리밋을 없앴다 — 기간은 비워 두면 전체,
 * 시작·종료 날짜를 주면 그 구간(Asia/Seoul 하루 경계)으로 거른다. 길이 제한은 없다.
 * 검색은 주문번호 · 고객명 · 연락처 · 송장번호(주문 스냅샷/반품 회수) · 제목 · 내용을
 * 한 번에 훑는다.
 */

export const CS_PAGE_SIZE = 30

export type CsStatusFilter = 'all' | CsTicketStatus
export type CsCategoryFilter = 'all' | CsTicketCategory
export type CsChannelFilter = 'all' | CsChannel
/** 마감 필터 — overdue(기한 초과) · soon(4시간 이내 임박) · risk(둘 다) */
export type CsDueFilter = 'all' | 'overdue' | 'soon' | 'risk'

export const CS_DUE_FILTERS: ReadonlyArray<{ key: CsDueFilter; label: string }> = [
  { key: 'all', label: '마감 전체' },
  { key: 'risk', label: '임박·초과' },
  { key: 'overdue', label: '기한 초과' },
  { key: 'soon', label: '마감 임박(4시간)' },
]

export interface CsListQuery {
  status: CsStatusFilter
  category: CsCategoryFilter
  channel: CsChannelFilter
  due: CsDueFilter
  q: string
  /** YYYY-MM-DD (포함) 또는 빈 문자열 */
  from: string
  /** YYYY-MM-DD (포함) 또는 빈 문자열 */
  to: string
  page: number
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function validDate(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!DATE_RE.test(trimmed)) return ''
  const parsed = new Date(`${trimmed}T00:00:00+09:00`)
  if (Number.isNaN(parsed.getTime())) return ''
  // 2026-02-31 처럼 굴러가는 날짜를 거른다.
  const back = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed)
  return back === trimmed ? trimmed : ''
}

export function parseCsQuery(
  sp:
    | {
        status?: string
        category?: string
        channel?: string
        due?: string
        q?: string
        from?: string
        to?: string
        page?: string
      }
    | undefined,
): CsListQuery {
  const rawStatus = sp?.status ?? 'all'
  const status = (['all', ...CS_STATUSES] as readonly string[]).includes(rawStatus)
    ? (rawStatus as CsStatusFilter)
    : 'all'

  const rawCategory = sp?.category ?? 'all'
  const category = (['all', ...CS_CATEGORIES] as readonly string[]).includes(rawCategory)
    ? (rawCategory as CsCategoryFilter)
    : 'all'

  const rawChannel = sp?.channel ?? 'all'
  const channel = (['all', ...CS_CHANNELS] as readonly string[]).includes(rawChannel)
    ? (rawChannel as CsChannelFilter)
    : 'all'

  const rawDue = sp?.due ?? 'all'
  const due = (['all', 'overdue', 'soon', 'risk'] as readonly string[]).includes(rawDue)
    ? (rawDue as CsDueFilter)
    : 'all'

  let from = validDate(sp?.from)
  let to = validDate(sp?.to)
  if (from && to && from > to) [from, to] = [to, from]

  const parsedPage = Number.parseInt(sp?.page ?? '1', 10)
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1

  return {
    status,
    category,
    channel,
    due,
    q: sanitizeSearch(sp?.q),
    from,
    to,
    page,
  }
}

export function buildCsHref(params: Partial<CsListQuery>): string {
  const search = new URLSearchParams()
  if (params.status && params.status !== 'all') search.set('status', params.status)
  if (params.category && params.category !== 'all') search.set('category', params.category)
  if (params.channel && params.channel !== 'all') search.set('channel', params.channel)
  if (params.due && params.due !== 'all') search.set('due', params.due)
  if (params.q) search.set('q', params.q)
  if (params.from) search.set('from', params.from)
  if (params.to) search.set('to', params.to)
  if (params.page && params.page > 1) search.set('page', String(params.page))
  const qs = search.toString()
  return qs ? `/cs?${qs}` : '/cs'
}

/** 검색어 → PostgREST or 식. 검색 대상 7개 컬럼. 빈 검색어면 null. */
export function csSearchOr(q: string): string | null {
  const cleaned = sanitizeSearch(q)
  if (!cleaned) return null
  const pattern = `%${cleaned}%`
  return [
    'title',
    'content',
    'order_number',
    'customer_name',
    'customer_phone',
    'receiver_name',
    'order_tracking_number',
    'return_tracking_number',
  ]
    .map((column) => `${column}.ilike.${pattern}`)
    .join(',')
}

export function csPageRange(page: number, size: number = CS_PAGE_SIZE): { from: number; to: number } {
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1
  const from = (safePage - 1) * size
  return { from, to: from + size - 1 }
}

export function csLastPage(total: number, size: number = CS_PAGE_SIZE): number {
  if (!Number.isFinite(total) || total <= 0) return 1
  return Math.max(1, Math.ceil(total / size))
}

export function csPageWindow(page: number, total: number, size: number = CS_PAGE_SIZE) {
  if (total <= 0) return { first: 0, last: 0, total: 0 }
  const { from } = csPageRange(page, size)
  return { first: from + 1, last: Math.min(from + size, total), total }
}
