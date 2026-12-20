import { z } from 'zod'
import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { holdOrder } from '@/app/api/agent/_lib/order-actions'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { loadOrder } from '@/app/api/agent/_lib/warehouse'
import { currentSessionActor } from '@/lib/web-actor'

/**
 * POST /api/web/orders/hold {order_id, reason} — 주문 상세의 "보류" (쿠키 세션).
 *
 * 보류는 저위험(태깅)이라 즉시 실행한다. **해제**는 승인 카드를 거친다
 * (`/api/web/orders/hold/release`). 규칙은 `/api/agent/orders/hold` 와 같다 —
 * 같은 `holdOrder` 함수를 쓴다.
 */

const schema = z.object({
  order_id: z.uuid(),
  reason: z.string().trim().min(2, '보류 사유를 두 글자 이상 적어 주세요').max(500),
})

export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await currentSessionActor()
    if (!actor) throw new ApiError(401, 'UNAUTHORIZED', '로그인이 필요합니다')

    let body: unknown
    try {
      body = await request.json()
    } catch {
      throw new ApiError(400, 'VALIDATION_ERROR', 'JSON 본문이 필요합니다')
    }
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      throw new ApiError(400, 'VALIDATION_ERROR', '보류 요청이 올바르지 않습니다', {
        fieldErrors: z.flattenError(parsed.error).fieldErrors,
      })
    }

    const order = await loadOrder(actor, parsed.data.order_id)
    const before = { status: order.status, hold_reason: order.hold_reason ?? null }
    const updated = await holdOrder(actor, order, parsed.data.reason)

    const audit_id = await writeAudit(actor, {
      action: 'orders.hold',
      target_table: 'orders',
      target_id: order.id,
      payload: { source: 'web.order_detail', order_number: order.order_number, reason: parsed.data.reason },
      before_state: before,
      after_state: { status: updated.status, hold_reason: updated.hold_reason, held_from_status: updated.held_from_status ?? null },
    })

    return ok({ order: updated, audit_id })
  } catch (err) {
    return errorResponse(err)
  }
}
