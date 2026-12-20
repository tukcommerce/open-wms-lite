import { createHash } from 'node:crypto'
import type { AgentIdempotencyKey } from '@/types/database'
import type { Actor } from './actor'
import { ApiError, conflict, dbError, isMissingRelation } from './errors'

/**
 * Write idempotency (FEAT-024 / POL-001).
 *
 * A retried request used to be applied twice — the second `receive` added the
 * stock again, the second `pick` moved it again (docs/agent-api.md "쓰기 재시도").
 * Now every write may carry an `Idempotency-Key`:
 *
 *   1. `(warehouse_id, idempotency_key)` is unique in `agent_idempotency_keys`,
 *      so the INSERT is the atomic claim. Two concurrent duplicates cannot both
 *      win it.
 *   2. The winner stores the response envelope's `data`. A later request with
 *      the same key and the same body gets that stored data back verbatim
 *      (`idempotent_replay: true`), without touching stock or orders.
 *   3. The same key with a *different* body is refused (409
 *      `IDEMPOTENCY_KEY_REUSED`) — that is a client bug, not a retry.
 *   4. A failed attempt releases the key (`status: 'failed'`) so the client may
 *      retry with the same key.
 *
 * Best-effort like `agent_audit`: if the Phase 1 table is not applied yet the
 * call proceeds without idempotency instead of failing every write.
 */

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,255}$/

export interface IdempotencyClaim {
  /** null = 요청에 키가 없었다(멱등 보장 없음, 현행 동작). */
  key: string | null
  requestHash: string
  action: string
  /** 같은 키의 이전 성공 응답. 있으면 작업을 다시 하지 않고 이 값을 돌려준다. */
  replay: Record<string, unknown> | null
}

/** Read the key from the `Idempotency-Key` header, falling back to the body. */
export function idempotencyKeyFrom(request: Request, body: unknown): string | null {
  const header = request.headers.get('idempotency-key')?.trim() ?? ''
  const bodyKey =
    body && typeof body === 'object' && 'idempotency_key' in body
      ? String((body as Record<string, unknown>).idempotency_key ?? '').trim()
      : ''
  const key = header || bodyKey
  if (!key) return null
  if (!KEY_PATTERN.test(key)) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Idempotency-Key 는 8~255자의 영숫자·점·밑줄·콜론·하이픈만 허용합니다',
      { field: 'Idempotency-Key' },
    )
  }
  return key
}

/** Deterministic JSON (sorted keys) so the same body always hashes the same. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
  return `{${entries.join(',')}}`
}

export function hashRequest(body: unknown, key: string | null): string {
  let payload = body
  if (body && typeof body === 'object') {
    const rest = { ...(body as Record<string, unknown>) }
    delete rest.idempotency_key
    payload = rest
  }
  // 키도 해시에 넣는다: 같은 본문이라도 키가 다르면 다른 요청이다.
  return createHash('sha256').update(`${key ?? ''}|${stableStringify(payload)}`).digest('hex')
}

async function findByKey(actor: Actor, key: string): Promise<AgentIdempotencyKey | null> {
  const { data, error } = await actor.supabase
    .from('agent_idempotency_keys')
    .select('*')
    .eq('warehouse_id', actor.warehouseId)
    .eq('idempotency_key', key)
    .maybeSingle()
  if (error) {
    if (isMissingRelation(error)) return null
    throw dbError('멱등키 조회', error)
  }
  return (data as AgentIdempotencyKey | null) ?? null
}

function inspect(row: AgentIdempotencyKey, claim: IdempotencyClaim): IdempotencyClaim {
  if (row.request_hash !== claim.requestHash) {
    throw conflict(
      'IDEMPOTENCY_KEY_REUSED',
      '같은 Idempotency-Key 로 다른 내용의 요청이 들어왔습니다. 새 키를 쓰세요',
      { idempotency_key: claim.key, action: row.action },
    )
  }
  if (row.status === 'completed') {
    return { ...claim, replay: (row.response as Record<string, unknown> | null) ?? { idempotent_replay: true } }
  }
  if (row.status === 'in_progress') {
    throw conflict('IDEMPOTENCY_IN_PROGRESS', '같은 키의 요청이 처리 중입니다. 잠시 후 다시 시도하세요', {
      idempotency_key: claim.key,
    })
  }
  return claim
}

/** Claim the key (or detect a replay). Call before doing the work. */
export async function beginIdempotency(
  actor: Actor,
  key: string | null,
  action: string,
  body: unknown,
): Promise<IdempotencyClaim> {
  const claim: IdempotencyClaim = { key, requestHash: hashRequest(body, key), action, replay: null }
  if (!key) return claim

  const existing = await findByKey(actor, key)
  if (existing) {
    const checked = inspect(existing, claim)
    if (checked.replay) return checked
    // failed 상태 → 같은 키로 재시도 허용
    const { error } = await actor.supabase
      .from('agent_idempotency_keys')
      .update({ status: 'in_progress', request_hash: claim.requestHash, action, response: null, status_code: null, completed_at: null })
      .eq('warehouse_id', actor.warehouseId)
      .eq('idempotency_key', key)
    if (error) throw dbError('멱등키 갱신', error)
    return checked
  }

  const { error } = await actor.supabase.from('agent_idempotency_keys').insert({
    warehouse_id: actor.warehouseId,
    idempotency_key: key,
    action,
    request_hash: claim.requestHash,
    status: 'in_progress',
    created_by: actor.user.id,
  })

  if (error) {
    if (isMissingRelation(error)) {
      console.warn('[agent-idempotency] 테이블 미적용 — 멱등 보장 없이 진행합니다')
      return { ...claim, key: null }
    }
    if (error.code === '23505') {
      // 경쟁에서 졌다: 상대가 만든 행을 다시 읽어 재생/진행중을 판단한다.
      const row = await findByKey(actor, key)
      if (!row) throw conflict('IDEMPOTENCY_IN_PROGRESS', '같은 키의 요청이 처리 중입니다', { idempotency_key: key })
      return inspect(row, claim)
    }
    throw dbError('멱등키 기록', error)
  }

  return claim
}

/** Store the successful response so a retry can be answered without side effects. */
export async function completeIdempotency(
  actor: Actor,
  claim: IdempotencyClaim,
  data: Record<string, unknown>,
  statusCode = 200,
): Promise<void> {
  if (!claim.key) return
  const { error } = await actor.supabase
    .from('agent_idempotency_keys')
    .update({
      status: 'completed',
      status_code: statusCode,
      response: data,
      completed_at: new Date().toISOString(),
    })
    .eq('warehouse_id', actor.warehouseId)
    .eq('idempotency_key', claim.key)
  if (error) console.error('[agent-idempotency] 완료 기록 실패:', error.message)
}

/** Mark the attempt failed so the same key can be retried. */
export async function failIdempotency(actor: Actor, claim: IdempotencyClaim): Promise<void> {
  if (!claim.key) return
  const { error } = await actor.supabase
    .from('agent_idempotency_keys')
    .update({ status: 'failed', completed_at: null })
    .eq('warehouse_id', actor.warehouseId)
    .eq('idempotency_key', claim.key)
  if (error) console.error('[agent-idempotency] 실패 기록 실패:', error.message)
}
