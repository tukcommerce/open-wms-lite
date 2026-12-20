import type { Order, OrderItem } from '@/types/database'
import type { Actor } from './actor'
import { dbError } from './errors'
import { channelFilterValues, type OrdersChannelFilter } from '@/lib/orders/query'

export interface ListOrdersOptions {
  status?: string
  channel?: OrdersChannelFilter | string
  q?: string
  /** 채널 필터 1개 값(naver|cafe24|11st|esm|gmarket|auction|coupang|manual|hold ...) */
  seller_account_id?: string
  limit?: number
  offset?: number
}

export interface OrderListItem extends Order {
  items: OrderItem[]
}

function escapeLike(term: string): string {
  return term.replace(/[/,()%\\]/g, ' ').trim()
}

/** 주문 목록(최신순) + 품목. 기본 30건, 최대 100건. */
export async function listOrders(actor: Actor, options: ListOrdersOptions = {}) {
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 30), 1), 100)
  const offset = Math.max(Math.floor(options.offset ?? 0), 0)

  let query = actor.supabase
    .from('orders')
    .select('*', { count: 'exact' })
    .eq('warehouse_id', actor.warehouseId)

  const allowedStatuses = ['pending', 'picking', 'packing', 'shipped', 'completed', 'hold']
  if (options.status && allowedStatuses.includes(options.status)) query = query.eq('status', options.status)

  if (options.channel && options.channel !== 'all') {
    const values = channelFilterValues(options.channel as OrdersChannelFilter)
    if (values && values.length === 1) query = query.eq('channel', values[0])
    else if (values) query = query.in('channel', values)
  }
  if (options.seller_account_id) query = query.eq('seller_account_id', options.seller_account_id)

  if (options.q) {
    const cleaned = escapeLike(options.q)
    if (cleaned) {
      const pattern = `%${cleaned}%`
      query = query.or(
        [
          `order_number.ilike.${pattern}`,
          `customer_name.ilike.${pattern}`,
          `receiver_name.ilike.${pattern}`,
          `receiver_phone.ilike.${pattern}`,
          `tracking_number.ilike.${pattern}`,
        ].join(','),
      )
    }
  }

  query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1)
  const { data, error, count } = await query
  if (error) throw dbError('주문 목록 조회', error)

  const rows = (data ?? []) as Order[]
  const ids = rows.map((row) => row.id)
  let itemsByOrder = new Map<string, OrderItem[]>()
  if (ids.length > 0) {
    const { data: itemRows, error: itemError } = await actor.supabase
      .from('order_items')
      .select('*')
      .in('order_id', ids)
      .order('id', { ascending: true })
    if (itemError) throw dbError('주문 품목 조회', itemError)
    itemsByOrder = new Map<string, OrderItem[]>()
    for (const item of (itemRows ?? []) as OrderItem[]) {
      const list = itemsByOrder.get(item.order_id) ?? []
      list.push(item)
      itemsByOrder.set(item.order_id, list)
    }
  }

  const orders: OrderListItem[] = rows.map((row) => ({ ...row, items: itemsByOrder.get(row.id) ?? [] }))
  return { count: count ?? orders.length, limit, offset, orders }
}
