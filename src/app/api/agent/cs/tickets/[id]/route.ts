import { getCsTicketDetail, updateCsTicket, updateCsTicketSchema } from '../../../_lib/cs-tickets'
import { authenticate } from '../../../_lib/auth'
import { ApiError } from '../../../_lib/errors'
import { errorResponse, ok } from '../../../_lib/response'
import { parseBody } from '../../../_lib/validate'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assertId(id: string): string {
  if (!UUID_RE.test(id)) throw new ApiError(400, 'VALIDATION_ERROR', 'id 는 UUID 형식이어야 합니다')
  return id
}

/**
 * GET   /api/agent/cs/tickets/{id} — 티켓 상세(타임라인·주문·초안·승인 카드·반품)
 * PATCH /api/agent/cs/tickets/{id} — 상태·분류·담당자·환불 금액 등 수정
 *
 * 3만 원 초과 환불을 resolved/closed 로 바꾸려면 cs_refund 승인 카드가 approved 여야 한다
 * (아니면 409 CS_APPROVAL_REQUIRED).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const ctx = await authenticate(request)
    const { id } = await params
    return ok(await getCsTicketDetail(ctx, assertId(id)))
  } catch (err) {
    return errorResponse(err)
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const ctx = await authenticate(request)
    const { id } = await params
    const body = await parseBody(request, updateCsTicketSchema)
    return ok(await updateCsTicket(ctx, assertId(id), body))
  } catch (err) {
    return errorResponse(err)
  }
}
