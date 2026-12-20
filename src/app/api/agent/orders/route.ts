import { z } from 'zod'
import { listOrders } from '../_lib/orders'
import { withAgent } from '../_lib/auth'
import { ok } from '../_lib/response'
import { parseQuery } from '../_lib/validate'

const query = z.object({
  status: z.enum(['pending', 'picking', 'packing', 'shipped', 'completed', 'hold']).optional(),
  channel: z.string().trim().max(32).optional(),
  q: z.string().trim().max(100).optional(),
  seller_account_id: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
})

/**
 * GET /api/agent/orders?status=&channel=&q=&limit=&offset=
 * 주문 목록(최신순) — 주문번호·고객명·수령인·연락처·송장번호 부분 검색. 품목 포함.
 */
export const GET = withAgent(async (request, ctx) => {
  const parsed = parseQuery(request, query)
  return ok(await listOrders(ctx, parsed))
})
