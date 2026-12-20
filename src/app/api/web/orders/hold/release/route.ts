import { z } from 'zod'
import { createApproval } from '@/app/api/agent/_lib/approvals'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { currentSessionActor } from '@/lib/web-actor'

/**
 * POST /api/web/orders/hold/release {order_id, reason?} — 보류 해제 **요청** (쿠키 세션).
 *
 * 해제는 피킹·출고 흐름으로 되돌리는 일이라 승인 카드(`hold_release`)를 만든다.
 * 실제 해제는 승인 화면(`/approvals`)에서 **다른 사람**이 승인할 때 실행된다
 * (요청자 본인 승인 금지 — `_lib/approvals.ts` 업무 분리 규칙).
 */

const schema = z.object({
  order_id: z.uuid(),
  reason: z.string().trim().max(500).optional(),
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
      throw new ApiError(400, 'VALIDATION_ERROR', '보류 해제 요청이 올바르지 않습니다', {
        fieldErrors: z.flattenError(parsed.error).fieldErrors,
      })
    }

    const approval = await createApproval(actor, {
      action_type: 'hold_release',
      payload: { order_id: parsed.data.order_id },
      reason: parsed.data.reason?.trim() || '주문 상세에서 보류 해제 요청',
      target_type: 'order',
      target_id: parsed.data.order_id,
      // 웹 화면 요청 — 단일 관리자 환경에서 본인 승인 허용(MCP·에이전트 카드는 그대로 분리).
      requested_by: null,
      requested_via: 'web',
    })

    return ok({
      approval,
      next_step: '승인 화면에서 1탭 승인하면 원래 상태로 돌아갑니다.',
    })
  } catch (err) {
    return errorResponse(err)
  }
}
