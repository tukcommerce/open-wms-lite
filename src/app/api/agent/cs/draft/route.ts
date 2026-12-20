import { z } from 'zod'
import { withAgent } from '../../_lib/auth'
import { draftReply, draftReplySchema, listDrafts } from '../../_lib/cs'
import { ok } from '../../_lib/response'
import { parseBody, parseQuery } from '../../_lib/validate'

/**
 * CS 답변 초안 (Phase 5, `draft_reply`)
 *
 * POST /api/agent/cs/draft {customer_inquiry, order_id?, channel?, tone?, customer_name?}
 *   주문·출고·송장·검수 맥락을 읽어 답변 초안을 만들고 `cs_drafts` 에 저장한다.
 *   **자동 발송은 없다** — status='draft' 로만 남고, 응답에도 `sent:false` 를 적는다.
 *   같은 내용을 두 번 보내도 고객에게 메시지가 가지 않으므로 멱등키를 요구하지 않는다.
 *
 * GET /api/agent/cs/draft?status=&order_id=&limit=
 *   저장된 초안 목록(최신순). 발송 전 검토용.
 */

const query = z.object({
  status: z.enum(['draft', 'approved', 'sent']).optional(),
  order_id: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const GET = withAgent(async (request, ctx) => {
  const parsed = parseQuery(request, query)
  return ok(await listDrafts(ctx, { status: parsed.status, order_id: parsed.order_id, limit: parsed.limit }))
})

export const POST = withAgent(async (request, ctx) => {
  const body = await parseBody(request, draftReplySchema)
  const result = await draftReply(ctx, {
    order_id: body.order_id ?? null,
    ticket_id: body.ticket_id ?? null,
    channel: body.channel,
    customer_inquiry: body.customer_inquiry,
    tone: body.tone,
    customer_name: body.customer_name ?? null,
  })
  return ok(result, 201)
})
