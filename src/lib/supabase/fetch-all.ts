/**
 * PostgREST 1,000행 상한 해소 — `.range()` 청크로 끝까지 읽는 전수 조회 헬퍼.
 *
 * Supabase(PostgREST)는 db-max-rows 기본값(1,000) 때문에 `.limit()` 을 걸지 않은
 * 단일 select 도 1,000행에서 조용히 잘라 돌려준다. `.limit(2000)` 처럼 큰 값을
 * 줘도 서버 상한이 1,000이면 그대로 1,000행만 온다.
 *
 * 그래서 집계·전체 목록이 필요한 곳은 `(from, to) => builder.range(from, to)` 를
 * 넘겨 이 헬퍼로 1,000행씩(또는 지정한 청크) 끝까지 읽는다.
 * **호출부는 반드시 고유 키(`order('id')`)로 정렬해야** 페이지 사이에 행이 겹치거나
 * 빠지지 않는다.
 *
 * 예)
 *   const rows = await fetchAllRows<InventoryRow>((from, to) =>
 *     supabase.from('inventory').select('id, quantity').order('id').range(from, to),
 *   )
 */

/** PostgREST 기본 상한과 같은 크기 — 요청당 최대 1,000행. */
export const FETCH_ALL_CHUNK_SIZE = 1000
/** 무한 루프 방지 안전 상한(청크 수) — 1,000 × 500 = 50만행. */
const DEFAULT_MAX_CHUNKS = 500

export interface FetchRangeResult<T> {
  data: T[] | null
  error: { message: string; code?: string } | null
}

export type FetchRange<T> = (from: number, to: number) => PromiseLike<FetchRangeResult<T>>

export async function fetchAllRows<T>(
  fetchRange: FetchRange<T>,
  options: { chunkSize?: number; maxChunks?: number } = {},
): Promise<T[]> {
  const chunkSize = Math.max(1, Math.min(Math.floor(options.chunkSize ?? FETCH_ALL_CHUNK_SIZE), 1000))
  const maxChunks = Math.max(1, Math.floor(options.maxChunks ?? DEFAULT_MAX_CHUNKS))
  const all: T[] = []

  for (let chunk = 0; chunk < maxChunks; chunk++) {
    const from = chunk * chunkSize
    const to = from + chunkSize - 1
    const { data, error } = await fetchRange(from, to)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as T[]
    all.push(...rows)
    // 요청 크기보다 적게 오면 마지막 페이지(또는 빈 페이지)다.
    if (rows.length < chunkSize) break
  }

  return all
}

/** 실패해도 빈 배열로 이어 가야 하는 곳(알림 재계산 등)용 안전 래퍼. */
export async function fetchAllRowsOrEmpty<T>(fetchRange: FetchRange<T>): Promise<T[]> {
  try {
    return await fetchAllRows(fetchRange)
  } catch (err) {
    console.warn('[fetch-all] 전수 조회 실패:', err instanceof Error ? err.message : String(err))
    return []
  }
}
