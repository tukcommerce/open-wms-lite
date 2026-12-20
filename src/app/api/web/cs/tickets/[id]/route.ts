import { getCsTicketDetail, updateCsTicket, updateCsTicketSchema } from '@/app/api/agent/_lib/cs-tickets'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { assertCsId, parseCsBody, readCsJson, requireCsActor } from '../../_lib'

/**
 * GET   /api/web/cs/tickets/{id} — CS 상담 상세(티켓·타임라인·주문·초안·승인 카드)
 * PATCH /api/web/cs/tickets/{id} — 분류·상태·담당자·반품/환불 정보·메모 수정
 *
 * 3만 원 초과 환불을 resolved/closed 로 바꾸려면 cs_refund 승인 카드가 approved 여야
 * 한다(아니면 409 CS_APPROVAL_REQUIRED).
 */

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const { id } = await params
    const detail = await getCsTicketDetail(actor, assertCsId(id))
    return ok(detail)
  } catch (err) {
    return errorResponse(err)
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const { id } = await params
    const body = await readCsJson(request)
    const input = parseCsBody(updateCsTicketSchema, body, 'CS 상담 수정 값이 올바르지 않습니다')
    const result = await updateCsTicket(actor, assertCsId(id), input)
    return ok(result)
  } catch (err) {
    return errorResponse(err)
  }
}
