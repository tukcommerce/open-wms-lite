import { csActionSchema, executeCsAction } from '@/app/api/agent/_lib/cs-actions'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { assertCsId, parseCsBody, readCsJson, requireCsActor } from '../../../_lib'

/**
 * POST /api/web/cs/tickets/{id}/action — CS 조치 명령 (쿠키 세션)
 *
 *   { action: 'hold', reason: '주소오류' }                 발송보류 → 주문 hold + hold_reason
 *   { action: 'release_hold' }                             보류해제 → hold 주문 pending 복귀
 *   { action: 'resend_missing', note? }                    누락재발송 → {원주문}-R1 파생 주문
 *   { action: 'pre_exchange', note? }                      선교환발송 → {원주문}-E1 파생 주문
 *
 * 어떤 조치든 주문/파생 주문 반영 + cs_ticket_logs 타임라인 + agent_audit(cs.ticket.action) 이
 * 함께 남는다. 규칙 위반(이미 보류·출고완료 보류 시도·보류 아닌데 해제·연결 주문 없음)은 409.
 */

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const { id } = await params
    const body = await readCsJson(request)
    const input = parseCsBody(csActionSchema, body, 'CS 조치 요청 값이 올바르지 않습니다')
    const result = await executeCsAction(actor, assertCsId(id), input)
    return ok(result)
  } catch (err) {
    return errorResponse(err)
  }
}
