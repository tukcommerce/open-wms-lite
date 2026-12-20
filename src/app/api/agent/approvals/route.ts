import { z } from 'zod'
import { APPROVAL_ACTIONS, createApproval, listApprovals } from '../_lib/approvals'
import { withAgent } from '../_lib/auth'
import { beginIdempotency, completeIdempotency, failIdempotency, idempotencyKeyFrom } from '../_lib/idempotency'
import { ok } from '../_lib/response'
import { parseBody, parseQuery } from '../_lib/validate'

const query = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'expired']).optional(),
  action_type: z.enum(APPROVAL_ACTIONS).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

const schema = z.object({
  action_type: z.enum(APPROVAL_ACTIONS),
  payload: z.record(z.string(), z.unknown()),
  reason: z.string().trim().min(1, '승인 사유(reason)는 필수입니다').max(1000),
  target_type: z.string().trim().min(1).max(32).optional(),
  target_id: z.uuid().nullish(),
  expires_in_minutes: z.number().int().min(1).max(1440).optional(),
  idempotency_key: z.string().trim().min(8).max(255).optional(),
})

/**
 * GET  /api/agent/approvals?status=&action_type=&limit=
 *      만료된 pending 카드를 먼저 정리하고 창고의 카드를 최신순으로 돌려준다.
 * POST /api/agent/approvals {action_type, payload, reason}
 *      승인 카드를 만든다(실행은 아직). adjust_stock | force_ship | hold_release.
 *      요청자가 서비스 토큰이면 requested_by = null(무인 에이전트 요청).
 */
export const GET = withAgent(async (request, ctx) => {
  const { status, action_type, limit } = parseQuery(request, query)
  return ok(await listApprovals(ctx, { status, action_type, limit }))
})

export const POST = withAgent(async (request, ctx) => {
  const body = await parseBody(request, schema)
  const claim = await beginIdempotency(ctx, idempotencyKeyFrom(request, body), 'approvals.request', body)
  if (claim.replay) return ok({ ...claim.replay, idempotent_replay: true })

  try {
    const approval = await createApproval(ctx, {
      action_type: body.action_type,
      payload: body.payload,
      reason: body.reason,
      target_type: body.target_type,
      target_id: body.target_id ?? null,
      expires_in_minutes: body.expires_in_minutes,
    })
    const data = { approval }
    await completeIdempotency(ctx, claim, data, 201)
    return ok(data, 201)
  } catch (err) {
    await failIdempotency(ctx, claim)
    throw err
  }
})
