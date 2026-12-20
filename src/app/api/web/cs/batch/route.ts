import { batchUpdateCsTickets, csBatchSchema } from '@/app/api/agent/_lib/cs-tickets'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { parseCsBody, readCsJson, requireCsActor } from '../_lib'

/**
 * POST /api/web/cs/batch {ids, status?, assignee_name?}
 *
 * 목록에서 선택한 상담을 일괄 상태 변경/일괄 완료 처리한다.
 * 3만 원 초과 환불 티켓은 승인 카드(cs_refund) 승인 전에는 완료로 바꾸지 않고
 * `skipped` 로 돌려준다(화면이 몇 건 건너뛰었는지 보여 준다).
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const body = await readCsJson(request)
    const input = parseCsBody(csBatchSchema, body, '일괄 변경 값이 올바르지 않습니다')
    const result = await batchUpdateCsTickets(actor, input)
    return ok(result)
  } catch (err) {
    return errorResponse(err)
  }
}
