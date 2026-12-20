/**
 * 화면 목록 페이지 계산 — 입고 품목·재고 목록 등 공용.
 *
 * PostgREST 는 요청당 기본 1,000행까지만 돌려주므로, 대량 목록은 서버에서
 * `.range(from, to)` 로 페이지 단위를 읽고 화면에는 한 페이지만 그린다.
 */

export interface PageInfo {
  /** 1부터 */
  page: number
  perPage: number
  total: number
  totalPages: number
  /** 0부터 — slice(from, to + 1) 에 그대로 쓴다 */
  from: number
  to: number
  /** 화면 표기: 1–100 */
  firstIndex: number
  lastIndex: number
}

/** URL 의 page(문자열·숫자) → 안전한 페이지 구간. 범위 밖이면 1 또는 마지막 페이지로 맞춘다. */
export function paginate(
  total: number,
  pageInput: string | number | null | undefined,
  perPage = 100,
): PageInfo {
  const size = Math.max(1, Math.floor(perPage))
  const safeTotal = Math.max(0, Math.floor(total))
  const totalPages = Math.max(1, Math.ceil(safeTotal / size))
  const parsed = typeof pageInput === 'number' ? pageInput : Number.parseInt(String(pageInput ?? '1'), 10)
  const requested = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 1
  const page = Math.min(Math.max(1, requested), totalPages)
  const from = (page - 1) * size
  const to = Math.min(from + size - 1, Math.max(0, safeTotal - 1))
  return {
    page,
    perPage: size,
    total: safeTotal,
    totalPages,
    from,
    to,
    firstIndex: safeTotal === 0 ? 0 : from + 1,
    lastIndex: safeTotal === 0 ? 0 : to + 1,
  }
}

/** 페이지 번호 창 — 1 … 현재-2 ~ 현재+2 … 마지막 (최대 7개). */
export function pageNumbers(current: number, totalPages: number): Array<number | '…'> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1)
  const set = new Set<number>([1, totalPages, current - 1, current, current + 1])
  const sorted = [...set].filter((n) => n >= 1 && n <= totalPages).sort((a, b) => a - b)
  const out: Array<number | '…'> = []
  let prev = 0
  for (const n of sorted) {
    if (prev && n - prev > 1) out.push('…')
    out.push(n)
    prev = n
  }
  return out
}
