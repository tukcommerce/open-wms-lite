import type { Order, OrderItem } from '@/types/database'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import type { Actor } from './actor'
import { dbError, forbiddenWarehouse, notFound } from './errors'

/**
 * Loaders that enforce the caller's warehouse. A resource that exists in a
 * different warehouse is a 403; a missing one is a 404.
 */

export async function loadOrder(ctx: Actor, orderId: string): Promise<Order> {
  const { data, error } = await ctx.supabase.from('orders').select('*').eq('id', orderId).maybeSingle()
  if (error) throw dbError('주문 조회', error)
  if (!data) throw notFound('ORDER_NOT_FOUND', '주문을 찾을 수 없습니다')
  if (data.warehouse_id !== ctx.warehouseId) throw forbiddenWarehouse()
  return data as Order
}

export async function loadOrderItems(ctx: Actor, orderId: string): Promise<OrderItem[]> {
  try {
    return await fetchAllRows<OrderItem>((from, to) =>
      ctx.supabase
        .from('order_items')
        .select('*')
        .eq('order_id', orderId)
        .order('id', { ascending: true })
        .range(from, to),
    )
  } catch (err) {
    throw dbError('주문 품목 목록 조회', { message: err instanceof Error ? err.message : String(err) })
  }
}
