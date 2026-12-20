import type { AgentAuditAction } from '@/types/database'
import type { Actor } from './actor'
import { isMissingColumn } from './errors'

export interface AuditEntry {
  action: AgentAuditAction
  target_table: string
  target_id: string | null
  payload: Record<string, unknown>
  /** Phase 1 — 이전 값/이후 값. 되돌리기(역분개)의 근거. */
  before_state?: Record<string, unknown> | null
  after_state?: Record<string, unknown> | null
  /** 승인 카드로 실행된 쓰기면 그 카드 id. */
  approval_id?: string | null
  idempotency_key?: string | null
}

function baseRow(actor: Actor, entry: AuditEntry) {
  return {
    user_id: actor.user.id,
    warehouse_id: actor.warehouseId,
    action: entry.action,
    target_table: entry.target_table,
    target_id: entry.target_id,
    payload: entry.payload,
  }
}

async function insertAudit(actor: Actor, entry: AuditEntry, extended: boolean) {
  const row: Record<string, unknown> = extended
    ? {
        ...baseRow(actor, entry),
        before_state: entry.before_state ?? null,
        after_state: entry.after_state ?? null,
        approval_id: entry.approval_id ?? null,
        idempotency_key: entry.idempotency_key ?? null,
      }
    : baseRow(actor, entry)
  return actor.supabase.from('agent_audit').insert(row as never).select('id').single()
}

/**
 * Record who did what, where. Best-effort: PostgREST has no transactions,
 * so the business write has already happened when this runs. A failure is
 * logged and surfaced as `audit_id: null` — it never undoes the write.
 *
 * The atomic path for money/stock is the plpgsql functions in
 * `supabase/migrations/20261215000000_wms_agent_phase1.sql`; this stays the
 * application-level trail. (docs/inventory-rules.md → 결정 필요 #12)
 */
export async function writeAudit(actor: Actor, entry: AuditEntry): Promise<string | null> {
  let { data, error } = await insertAudit(actor, entry, true)

  // 확장 칼럼이 아직 없으면(마이그레이션 전) 최소 칼럼으로 다시 남긴다.
  if (error && isMissingColumn(error)) {
    ;({ data, error } = await insertAudit(actor, entry, false))
  }

  if (error || !data) {
    console.error('[agent_audit] insert failed:', error?.message ?? 'no row returned')
    return null
  }
  return data.id as string
}
