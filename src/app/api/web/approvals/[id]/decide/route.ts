import { z } from 'zod'
import { decideAsSessionUser } from '../../../_lib/approval-board'
import { ApiError } from '../../../../agent/_lib/errors'
import { errorResponse, ok } from '../../../../agent/_lib/response'
import { currentSessionActor } from '@/lib/web-actor'

const schema = z.object({
  decision: z.enum(['approve', 'reject']),
  decision_note: z.string().trim().max(1000).optional(),
  note: z.string().trim().max(1000).optional(),
})

/**
 * POST /api/web/approvals/{id}/decide {decision: 'approve'|'reject', decision_note?}
 *
 * 웹 화면의 1탭 승인/반려. 인증은 **쿠키 세션**이고, 결정 규칙은 Bearer 경로
 * (`/api/agent/approvals/{id}/decide`)와 완전히 같다 — 업무 분리, 역할표, 만료,
 * 승인 시 즉시 실행, 감사 기록.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await currentSessionActor()
    if (!actor) throw new ApiError(401, 'UNAUTHORIZED', '로그인이 필요합니다')

    const { id } = await params
    let body: unknown
    try {
      body = await request.json()
    } catch {
      throw new ApiError(400, 'VALIDATION_ERROR', 'JSON 본문이 필요합니다')
    }
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'decision 은 approve 또는 reject 여야 합니다', {
        fieldErrors: z.flattenError(parsed.error).fieldErrors,
      })
    }

    const note = parsed.data.decision_note ?? parsed.data.note ?? null
    const result = await decideAsSessionUser(actor, {
      approvalId: id,
      decision: parsed.data.decision,
      note,
    })
    return ok(result)
  } catch (err) {
    return errorResponse(err)
  }
}
