import { approvalBoard } from '../_lib/approval-board'
import { ApiError } from '../../agent/_lib/errors'
import { errorResponse, ok } from '../../agent/_lib/response'
import { currentSessionActor } from '@/lib/web-actor'

/**
 * GET /api/web/approvals — 승인 카드 보드(대기·결정 완료) + 이 사람의 결정 가능 여부.
 *
 * 인증: **쿠키 세션**(웹 로그인). Bearer 토큰용 `/api/agent/approvals` 와 같은
 * `agent_approvals` 를 같은 창고 범위로 읽지만, 누가 무엇을 결정할 수 있는지를
 * `capability` 로 함께 내려 화면이 1탭 버튼을 바로 그릴 수 있게 한다.
 *
 * `src/middleware.ts` 가 `/api/web` 을 쿠키 리다이렉트 대상에서 제외하므로
 * 비로그인 요청은 401 JSON 이다(HTML 로그인 페이지로 307 되지 않는다).
 */
export async function GET(): Promise<Response> {
  try {
    const actor = await currentSessionActor()
    if (!actor) throw new ApiError(401, 'UNAUTHORIZED', '로그인이 필요합니다')
    const board = await approvalBoard(actor)
    return ok(board)
  } catch (err) {
    return errorResponse(err)
  }
}
