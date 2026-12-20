import { createCsTicket, createCsTicketSchema, listCsTickets } from '@/app/api/agent/_lib/cs-tickets'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { parseCsQuery } from '@/lib/cs/query'
import { parseCsBody, readCsJson, requireCsActor } from '../_lib'

/**
 * GET  /api/web/cs/tickets — CS 상담 목록 (필터·검색·페이지, 쿠키 세션)
 * POST /api/web/cs/tickets — CS 상담 등록
 *
 * 화면(/cs)의 서버 컴포넌트는 같은 `listCsTickets` 를 직접 부르고, 이 라우트는
 * 클라이언트 상호작용·외부 호출용이다. 창고는 세션 프로필로 고정된다.
 */

export async function GET(request: Request): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const url = new URL(request.url)
    const sp = Object.fromEntries(url.searchParams.entries())
    const query = parseCsQuery(sp)
    const limit = Math.min(Math.max(Number.parseInt(sp.limit ?? '30', 10) || 30, 1), 200)
    const offset = Math.max(Number.parseInt(sp.offset ?? '0', 10) || 0, 0)
    const result = await listCsTickets(actor, {
      status: query.status === 'all' ? undefined : query.status,
      category: query.category === 'all' ? undefined : query.category,
      channel: query.channel === 'all' ? undefined : query.channel,
      q: query.q || undefined,
      from: query.from || undefined,
      to: query.to || undefined,
      limit,
      offset,
    })
    return ok({ ...result, query })
  } catch (err) {
    return errorResponse(err)
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const body = await readCsJson(request)
    const input = parseCsBody(createCsTicketSchema, body, 'CS 상담 등록 값이 올바르지 않습니다')
    const result = await createCsTicket(actor, input)
    return ok(result, 201)
  } catch (err) {
    return errorResponse(err)
  }
}
