import { csLinkOrderSchema, linkCsTicketOrder } from '@/app/api/agent/_lib/cs-tickets'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { assertCsId, parseCsBody, readCsJson, requireCsActor } from '../../../_lib'

/**
 * POST /api/web/cs/tickets/{id}/order {order_id} | {order_number} | {}
 *
 * 주문/송장 대조 패널의 "주문 연결"·"연결 해제". 주문을 연결하면 주문번호·수령자·
 * 연락처·송장·채널을 티켓 스냅샷에 복사한다. 본문이 비면 연결 해제.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const { id } = await params
    const body = await readCsJson(request)
    const input = parseCsBody(csLinkOrderSchema, body, '주문 연결 값이 올바르지 않습니다')
    const result = await linkCsTicketOrder(actor, assertCsId(id), input)
    return ok(result)
  } catch (err) {
    return errorResponse(err)
  }
}
