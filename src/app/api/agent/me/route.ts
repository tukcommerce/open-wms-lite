import { withAgent } from '../_lib/auth'
import { loadUserSummary } from '../_lib/me'
import { ok } from '../_lib/response'

/** GET /api/agent/me — caller's profile and warehouse. Works without a warehouse. */
export const GET = withAgent(
  async (_request, ctx) => {
    if (!ctx.user.id) {
      // 설정에서 발급한 에이전트 토큰 — 사람 계정이 아니라 창고만 묶여 있다.
      let warehouse: { name: string | null; address: string | null } = { name: null, address: null }
      const { data } = await ctx.supabase
        .from('warehouses')
        .select('name, address')
        .eq('id', ctx.warehouseId)
        .maybeSingle()
      if (data) warehouse = data as typeof warehouse
      return ok({
        id: null,
        email: null,
        full_name: '에이전트 토큰',
        role: ctx.role,
        warehouse_id: ctx.warehouseId,
        warehouse_name: warehouse.name,
        warehouse_address: warehouse.address,
        service_token: true,
      })
    }
    return ok(await loadUserSummary(ctx.supabase, ctx.user.id))
  },
  { requireWarehouse: false },
)
