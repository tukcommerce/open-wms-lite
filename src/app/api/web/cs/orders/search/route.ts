import { searchCsOrders } from '@/app/api/agent/_lib/cs-tickets'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { requireCsActor } from '../../_lib'

/**
 * GET /api/web/cs/orders/search?q=주문번호/고객명/연락처/송장번호
 * CS 상세의 주문/송장 대조 패널에서 미연결 티켓에 주문을 연결할 때 쓴다.
 */
export async function GET(request: Request): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const url = new URL(request.url)
    const q = (url.searchParams.get('q') ?? '').trim()
    const limit = Math.min(Math.max(Number.parseInt(url.searchParams.get('limit') ?? '10', 10) || 10, 1), 30)
    const rows = await searchCsOrders(actor, q, limit)
    return ok({ query: q, count: rows.length, orders: rows })
  } catch (err) {
    return errorResponse(err)
  }
}
