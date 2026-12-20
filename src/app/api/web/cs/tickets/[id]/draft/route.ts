import { z } from 'zod'
import { writeAudit } from '@/app/api/agent/_lib/audit'
import { draftReply } from '@/app/api/agent/_lib/cs'
import { getCsTicket, recordCsTicketActivity } from '@/app/api/agent/_lib/cs-tickets'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { assertCsId, parseCsBody, readCsJson, requireCsActor } from '../../../_lib'

/**
 * POST /api/web/cs/tickets/{id}/draft {inquiry?, tone?}
 *
 * 티켓의 주문·송장·검수 문맥을 반영한 CS 답변 초안(cs_drafts)을 만들어
 * 티켓(ticket_id)에 연결한다. **자동 발송은 없다**(status='draft', sent:false).
 */

const DRAFT_CHANNELS = ['naver', 'coupang', '11st', 'gmarket', 'auction', 'cafe24', 'etc'] as const

const schema = z.object({
  inquiry: z.string().trim().max(4000).optional(),
  tone: z.enum(['polite', 'firm']).optional(),
})

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const { id } = await params
    const ticketId = assertCsId(id)
    const body = await readCsJson(request)
    const input = parseCsBody(schema, body, '초안 요청 값이 올바르지 않습니다')
    const ticket = await getCsTicket(actor, ticketId)

    const inquiry = input.inquiry?.trim() || ticket.content.trim() || ticket.title
    const channel = (DRAFT_CHANNELS as readonly string[]).includes(ticket.channel)
      ? (ticket.channel as (typeof DRAFT_CHANNELS)[number])
      : 'etc'

    const result = await draftReply(actor, {
      ticket_id: ticket.id,
      order_id: ticket.order_id,
      channel,
      customer_inquiry: inquiry,
      tone: input.tone ?? 'polite',
      customer_name: ticket.customer_name,
    })

    await recordCsTicketActivity(actor, ticket.id, {
      action_type: 'ai_draft',
      note: `AI 답변 초안 생성 — ${ticket.category} 문의 (${result.persisted ? '초안 저장' : '저장 안 됨'})`,
      metadata: { draft_id: result.draft.id ?? null, persisted: result.persisted, sent: false },
    })

    await writeAudit(actor, {
      action: 'cs.ticket.draft',
      target_table: 'cs_tickets',
      target_id: ticket.id,
      payload: { draft_id: result.draft.id ?? null, persisted: result.persisted, sent: false },
    })

    return ok(result, 201)
  } catch (err) {
    return errorResponse(err)
  }
}
