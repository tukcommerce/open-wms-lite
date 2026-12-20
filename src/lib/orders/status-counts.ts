import type { SupabaseClient } from '@supabase/supabase-js'
import type { OrderStatus } from '@/types/database'

/** 주문 상태별 건수 — 상태마다 head count 를 병렬로 센다. */

export type OrderStatusCountKey = 'all' | OrderStatus

export type OrderStatusCounts = Record<OrderStatusCountKey, number>

export const ORDER_STATUS_COUNT_KEYS: readonly OrderStatusCountKey[] = [
  'all',
  'pending',
  'picking',
  'packing',
  'shipped',
  'completed',
  'hold',
]

export const EMPTY_ORDER_STATUS_COUNTS: OrderStatusCounts = {
  all: 0,
  pending: 0,
  picking: 0,
  packing: 0,
  shipped: 0,
  completed: 0,
  hold: 0,
}

export async function loadOrderStatusCounts(
  supabase: SupabaseClient,
  warehouseId: string,
): Promise<OrderStatusCounts> {
  const entries = await Promise.all(
    ORDER_STATUS_COUNT_KEYS.map(async (key) => {
      let query = supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('warehouse_id', warehouseId)
      if (key !== 'all') query = query.eq('status', key)
      const { count, error } = await query
      if (error) return [key, 0] as const
      return [key, count ?? 0] as const
    }),
  )
  return Object.fromEntries(entries) as OrderStatusCounts
}
