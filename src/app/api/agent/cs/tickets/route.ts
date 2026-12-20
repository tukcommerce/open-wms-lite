import { z } from 'zod'
import { createCsTicket, createCsTicketSchema, listCsTickets } from '../../_lib/cs-tickets'
import { withAgent } from '../../_lib/auth'
import { ok } from '../../_lib/response'
import { parseBody, parseQuery } from '../../_lib/validate'

const query = z.object({
  status: z.string().trim().max(40).optional(),
  category: z.string().trim().max(20).optional(),
  channel: z.string().trim().max(20).optional(),
  due: z.enum(['overdue', 'soon', 'risk', 'all']).optional(),
  q: z.string().trim().max(100).optional(),
  from: z.string().trim().max(10).optional(),
  to: z.string().trim().max(10).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(30),
  offset: z.coerce.number().int().min(0).default(0),
})

/**
 * GET  /api/agent/cs/tickets — CS 상담 티켓 목록(필터·검색·페이지)
 * POST /api/agent/cs/tickets — CS 상담 티켓 등록 (주문번호로 주문을 자동 연결)
 */
export const GET = withAgent(async (request, ctx) => {
  const q = parseQuery(request, query)
  const result = await listCsTickets(ctx, {
    status: q.status === 'all' ? undefined : q.status,
    category: q.category === 'all' ? undefined : q.category,
    channel: q.channel === 'all' ? undefined : q.channel,
    due: q.due === 'all' ? undefined : q.due,
    q: q.q || undefined,
    from: q.from || undefined,
    to: q.to || undefined,
    limit: q.limit,
    offset: q.offset,
  })
  return ok(result)
})

export const POST = withAgent(async (request, ctx) => {
  const body = await parseBody(request, createCsTicketSchema)
  const result = await createCsTicket(ctx, body)
  return ok(result, 201)
})
