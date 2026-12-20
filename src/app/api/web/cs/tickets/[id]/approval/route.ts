import { createApproval } from '@/app/api/agent/_lib/approvals'
import {
  csApprovalRequestSchema,
  getCsTicket,
  updateCsTicket,
} from '@/app/api/agent/_lib/cs-tickets'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { CS_REFUND_APPROVAL_THRESHOLD, isRefundApprovalRequired } from '@/lib/cs/constants'
import { assertCsId, parseCsBody, readCsJson, requireCsActor } from '../../../_lib'

/**
 * POST /api/web/cs/tickets/{id}/approval {kind: 'cs_refund'|'cs_exception', reason?, amount?}
 *
 * 3만 원 초과 환불은 `cs_refund`, 예외 보상은 `cs_exception` 승인 카드를 만든다.
 * 승인 권한은 대표(admin)만 — `/approvals` 에서 1탭으로 승인·반려한다.
 * 웹 화면에서 만든 카드는 `requested_by: null · requested_via: 'web'` 이라
 * 단일 관리자 알파에서 운영자 본인도 바로 승인할 수 있다.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const { id } = await params
    const ticketId = assertCsId(id)
    const body = await readCsJson(request)
    const input = parseCsBody(csApprovalRequestSchema, body, '승인 요청 값이 올바르지 않습니다')
    const ticket = await getCsTicket(actor, ticketId)

    if (input.kind === 'cs_refund') {
      const amount = input.amount ?? ticket.refund_amount
      if (!isRefundApprovalRequired(amount)) {
        throw new ApiError(400, 'VALIDATION_ERROR', '30,000원 이하 환불은 승인 카드 없이 처리합니다', {
          refund_amount: amount,
          threshold: CS_REFUND_APPROVAL_THRESHOLD,
        })
      }
      // 요청 금액이 티켓에 적힌 환불 금액과 다르면 먼저 티켓에 반영한다(승인 화면·재요청 금액 일치).
      if (amount !== ticket.refund_amount) {
        await updateCsTicket(actor, ticket.id, { refund_amount: amount, actor_name: null })
      }
      const approval = await createApproval(actor, {
        action_type: 'cs_refund',
        payload: { ticket_id: ticket.id, refund_amount: amount },
        reason:
          input.reason?.trim() ||
          `3만 원 초과 환불 승인 — ${ticket.title}`,
        target_type: 'cs_ticket',
        target_id: ticket.id,
        requested_by: null,
        requested_via: 'web',
      })
      return ok({
        approval,
        next_step: '승인 화면(/approvals)에서 대표가 승인하면 티켓이 완료되고 반품 접수(returns)가 연결됩니다.',
      })
    }

    const amount = input.amount ?? 0
    const approval = await createApproval(actor, {
      action_type: 'cs_exception',
      payload: { ticket_id: ticket.id, amount, note: input.reason?.trim() ?? null },
      reason: input.reason?.trim() || `예외 보상 승인 — ${ticket.title}`,
      target_type: 'cs_ticket',
      target_id: ticket.id,
      requested_by: null,
      requested_via: 'web',
    })
    return ok({
      approval,
      next_step: '승인 화면(/approvals)에서 대표가 승인하면 예외 보상이 확정되고 티켓이 완료됩니다.',
    })
  } catch (err) {
    return errorResponse(err)
  }
}
