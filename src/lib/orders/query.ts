import type { OrderStatus } from '@/types/database'
import { CHANNEL_LABEL, isChannelId, type ChannelId } from '@/lib/channels/types'

/**
 * 주문 목록의 필터·검색·페이지 규칙.
 *
 * Supabase(PostgREST)는 요청당 기본 1,000행까지만 돌려준다. 목록은 서버가 페이지 단위로
 * `.range(from, to)` 만 읽고, 전체 건수는 `count: 'exact'` 로 따로 센다.
 *
 * 채널 필터는 채널 묶음 단위다 — ESM PLUS 는 실제 저장값이 gmarket/auction 으로 나뉘므로
 * 한 칩이 두 값을 함께 고른다.
 */

export const ORDERS_PAGE_SIZE = 50

export type OrdersStatusFilter = 'all' | OrderStatus

const STATUS_KEYS: readonly OrdersStatusFilter[] = [
  'all',
  'pending',
  'picking',
  'packing',
  'shipped',
  'completed',
  'hold',
]

/** 목록 채널 필터 — 'all' | 채널 코드 | 묶음(esm·other). */
export type OrdersChannelFilter = 'all' | ChannelId | 'esm' | 'other'

export const ORDERS_CHANNEL_FILTERS: Array<{ key: OrdersChannelFilter; label: string }> = [
  { key: 'all', label: '전체 채널' },
  { key: 'naver', label: CHANNEL_LABEL.naver },
  { key: 'cafe24', label: CHANNEL_LABEL.cafe24 },
  { key: '11st', label: CHANNEL_LABEL['11st'] },
  { key: 'esm', label: '지마켓·옥션' },
  { key: 'other', label: '쿠팡·기타' },
]

const CHANNEL_FILTER_KEYS: readonly string[] = ORDERS_CHANNEL_FILTERS.map((filter) => filter.key)

/** 필터 → 실제 `orders.channel` 값들. 'all' 은 조건 없음(null). */
export function channelFilterValues(filter: OrdersChannelFilter): string[] | null {
  if (filter === 'all') return null
  if (filter === 'esm') return ['esm', 'gmarket', 'auction']
  if (filter === 'other') return ['coupang', 'manual']
  return [filter]
}

/**
 * 검색어 정리 — PostgREST `or` 식은 쉼표·괄호가 구분자이고 `%` 는 와일드카드다.
 * 사용자가 그 글자를 넣으면 식이 깨지거나 전체가 매치되므로 공백으로 바꾼다.
 */
export function sanitizeSearch(term: unknown): string {
  if (typeof term !== 'string') return ''
  return term
    .replace(/[,()%\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface OrdersQuery {
  status: OrdersStatusFilter
  q: string
  page: number
  channel: OrdersChannelFilter
  /** 판매 계정 필터(seller_accounts.id). 빈 문자열 = 전체. */
  seller_account_id: string
  /** YYYY-MM-DD (KST) — 이 날 **접수된** 주문만. 빈 문자열 = 날짜 필터 없음 */
  date: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function parseSellerAccountFilter(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return UUID_RE.test(trimmed) ? trimmed : ''
}

function validDate(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!DATE_RE.test(trimmed)) return ''
  const parsed = new Date(`${trimmed}T00:00:00+09:00`)
  if (Number.isNaN(parsed.getTime())) return ''
  // 2026-02-31 처럼 굴러가는 날짜를 거른다.
  const back = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(parsed)
  return back === trimmed ? trimmed : ''
}

/** URL 쿼리 → 안전한 조회 조건. 모르는 상태·채널·날짜·숫자가 아닌 페이지는 기본값으로 돌린다. */
export function parseOrdersQuery(
  sp:
    | {
        status?: string
        q?: string
        page?: string
        channel?: string
        seller_account_id?: string
        date?: string
      }
    | undefined,
): OrdersQuery {
  const rawStatus = sp?.status ?? 'all'
  const status = (STATUS_KEYS as readonly string[]).includes(rawStatus)
    ? (rawStatus as OrdersStatusFilter)
    : 'all'

  const rawChannel = sp?.channel ?? 'all'
  const channel = (CHANNEL_FILTER_KEYS as readonly string[]).includes(rawChannel)
    ? (rawChannel as OrdersChannelFilter)
    : 'all'

  const parsedPage = Number.parseInt(sp?.page ?? '1', 10)
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1

  return {
    status,
    q: sanitizeSearch(sp?.q),
    page,
    channel: isChannelId(rawChannel) ? rawChannel : channel,
    seller_account_id: parseSellerAccountFilter(sp?.seller_account_id),
    date: validDate(sp?.date),
  }
}

/** 필터·검색·페이지·날짜를 URL 로. 기본값은 주소에서 뺀다. */
export function buildOrdersHref(params: OrdersQuery): string {
  const search = new URLSearchParams()
  if (params.status !== 'all') search.set('status', params.status)
  if (params.channel !== 'all') search.set('channel', params.channel)
  if (params.seller_account_id) search.set('seller_account_id', params.seller_account_id)
  if (params.q) search.set('q', params.q)
  if (params.date) search.set('date', params.date)
  if (params.page > 1) search.set('page', String(params.page))
  const qs = search.toString()
  return qs ? `/orders?${qs}` : '/orders'
}

/** 이 페이지가 읽을 행 범위(0부터). */
export function pageRange(page: number, size: number = ORDERS_PAGE_SIZE): { from: number; to: number } {
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1
  const from = (safePage - 1) * size
  return { from, to: from + size - 1 }
}

/** 전체 건수 → 마지막 페이지 번호(최소 1). */
export function lastPage(total: number, size: number = ORDERS_PAGE_SIZE): number {
  if (!Number.isFinite(total) || total <= 0) return 1
  return Math.max(1, Math.ceil(total / size))
}

/** "1–50 / 1,240건" 표시용 구간. */
export function pageWindow(page: number, total: number, size: number = ORDERS_PAGE_SIZE) {
  if (total <= 0) return { first: 0, last: 0, total: 0 }
  const { from } = pageRange(page, size)
  return { first: from + 1, last: Math.min(from + size, total), total }
}
