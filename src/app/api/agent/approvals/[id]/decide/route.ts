import { z } from 'zod'
import { decideApproval } from '../../../_lib/approvals'
import { authenticate } from '../../../_lib/auth'
import { errorResponse } from '../../../_lib/response'
import { ok } from '../../../_lib/response'
import { parseBody } from '../../../_lib/validate'

const schema = z.object({
  decision: z.enum(['approve', 'reject']),
  decision_note: z.string().trim().max(1000).optional(),
  note: z.string().trim().max(1000).optional(),
})

/**
 * POST /api/agent/approvals/{id}/decide {decision: 'approve'|'reject', decision_note?}
 *
 * 업무 분리: 요청자 본인은 결정할 수 없다(403 SELF_APPROVAL).
 * 서비스 토큰(무인 에이전트)도 결정할 수 없다(403 SERVICE_CANNOT_APPROVE).
 * 승인이면 **그 자리에서 실제 작업을 실행**하고 결과를 execution_result 에 남긴다.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await authenticate(request)
    const { id } = await params
    const body = await parseBody(request, schema)

    const result = await decideApproval(ctx, id, body.decision, body.decision_note ?? body.note ?? null)
    return ok(result)
  } catch (err) {
    return errorResponse(err)
  }
}
