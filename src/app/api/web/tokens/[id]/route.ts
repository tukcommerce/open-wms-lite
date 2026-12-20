import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { requireAdmin, requireSessionActor } from '../../seller-accounts/_lib'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * DELETE /api/web/tokens/{id} — 에이전트 토큰 폐기(대표 admin).
 * 행을 지우지 않고 revoked_at 만 기록한다(감사·추적). 폐기된 토큰은 401.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    requireAdmin(actor)
    const { id } = await params
    if (!UUID_RE.test(id)) throw new ApiError(400, 'VALIDATION_ERROR', 'id 는 UUID 형식이어야 합니다')

    const { data, error } = await actor.supabase
      .from('agent_tokens')
      .select('id, name, token_prefix, revoked_at')
      .eq('id', id)
      .eq('warehouse_id', actor.warehouseId)
      .maybeSingle()
    if (error || !data) throw new ApiError(404, 'NOT_FOUND', '에이전트 토큰을 찾을 수 없습니다')
    if (!data.revoked_at) {
      const { error: updateError } = await actor.supabase
        .from('agent_tokens')
        .update({ revoked_at: new Date().toISOString(), revoked_by: actor.user.id })
        .eq('id', id)
        .eq('warehouse_id', actor.warehouseId)
      if (updateError) throw new ApiError(500, 'DB_ERROR', '에이전트 토큰을 폐기하지 못했습니다')
    }

    const audit_id = await writeAudit(actor, {
      action: 'agent_token.revoke',
      target_table: 'agent_tokens',
      target_id: id,
      payload: { name: data.name, token_prefix: data.token_prefix },
    })

    return ok({ id, revoked: true, audit_id })
  } catch (err) {
    return errorResponse(err)
  }
}
