import { z } from 'zod'
import { writeAudit } from '../../_lib/audit'
import { createApproval } from '../../_lib/approvals'
import { withAgent } from '../../_lib/auth'
import { beginIdempotency, completeIdempotency, failIdempotency, idempotencyKeyFrom } from '../../_lib/idempotency'
import { holdOrder } from '../../_lib/order-actions'
import { ok } from '../../_lib/response'
import { parseBody, uuid } from '../../_lib/validate'
import { loadOrder } from '../../_lib/warehouse'

const schema = z
  .object({
    order_id: uuid,
    /** hold = 보류(즉시) · release = 보류 해제(승인 카드 생성) */
    action: z.enum(['hold', 'release']).default('hold'),
    reason: z.string().trim().min(1).max(500).optional(),
    idempotency_key: z.string().trim().min(8).max(255).optional(),
  })
  .refine((b) => b.action !== 'hold' || Boolean(b.reason), {
    message: '보류에는 사유(reason)가 필요합니다',
    path: ['reason'],
  })

/**
 * POST /api/agent/orders/hold {order_id, action, reason}
 *
 * 이상 주문 보류/해제 (REQ-001·FEAT-002).
 *   - hold    : 저위험이라 즉시 실행. `hold_reason`·`held_at`·`held_by` 를 남기고
 *               `status='hold'`, `held_from_status` 에 직전 상태를 보관한다.
 *   - release : 승인 카드(agent_approvals.action_type='hold_release')를 만든다.
 *               승인되면 `held_from_status` 로 복귀한다.
 */
export const POST = withAgent(async (request, ctx) => {
  const body = await parseBody(request, schema)
  const action = body.action === 'release' ? 'orders.hold_release' : 'orders.hold'
  const claim = await beginIdempotency(ctx, idempotencyKeyFrom(request, body), action, body)
  if (claim.replay) return ok({ ...claim.replay, idempotent_replay: true })

  try {
    const order = await loadOrder(ctx, body.order_id)

    if (body.action === 'release') {
      const approval = await createApproval(ctx, {
        action_type: 'hold_release',
        target_type: 'order',
        target_id: order.id,
        payload: { order_id: order.id },
        reason: body.reason ?? `보류 해제 요청 (${order.order_number})`,
      })
      const data = {
        executed: false,
        status: 'pending_approval',
        order: { id: order.id, order_number: order.order_number, status: order.status },
        approval,
        audit_id: null,
      }
      await completeIdempotency(ctx, claim, data)
      return ok(data)
    }

    const held = await holdOrder(ctx, order, body.reason as string)
    const audit_id = await writeAudit(ctx, {
      action: 'orders.hold',
      target_table: 'orders',
      target_id: order.id,
      payload: { order_id: order.id, reason: held.hold_reason, held_from_status: held.held_from_status },
      before_state: { status: order.status },
      after_state: { status: 'hold', hold_reason: held.hold_reason, held_at: held.held_at },
      idempotency_key: claim.key,
    })

    const data = {
      executed: true,
      status: 'held',
      order: {
        id: held.id,
        order_number: held.order_number,
        status: held.status,
        hold_reason: held.hold_reason,
        held_at: held.held_at,
        held_from_status: held.held_from_status,
      },
      approval: null,
      audit_id,
    }
    await completeIdempotency(ctx, claim, data)
    return ok(data)
  } catch (err) {
    await failIdempotency(ctx, claim)
    throw err
  }
})
