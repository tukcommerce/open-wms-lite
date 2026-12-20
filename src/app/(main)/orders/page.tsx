import Link from 'next/link'
import { Header } from '@/components/layout/header'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHead } from '@/components/ui/page-head'
import { OrderStatusBadge } from '@/components/ui/status-badge'
import { loadSellerAccounts } from '@/lib/channels/seller-account-store'
import { CHANNEL_LABEL, CHANNEL_STYLE, isChannelId } from '@/lib/channels/types'
import { SELLER_CHANNEL_LABEL } from '@/lib/channels/seller-accounts'
import { seoulDayRange } from '@/app/api/agent/_lib/dates'
import { formatDateTimeKst } from '@/lib/format/datetime'
import { ORDER_FILTERS, ORDER_STATUS_LABEL } from '@/lib/labels'
import {
  ORDERS_CHANNEL_FILTERS,
  ORDERS_PAGE_SIZE,
  buildOrdersHref,
  channelFilterValues,
  lastPage,
  pageRange,
  pageWindow,
  parseOrdersQuery,
  type OrdersQuery,
} from '@/lib/orders/query'
import { loadOrderStatusCounts } from '@/lib/orders/status-counts'
import { currentSessionActor } from '@/lib/web-actor'
import type { Order, OrderItem, OrderStatus } from '@/types/database'
import { OrderActions } from './order-actions'
import { OrderCollect } from './order-collect'

export const metadata = { title: '주문 수집' }
export const dynamic = 'force-dynamic'

interface OrdersSearchParams {
  status?: string
  channel?: string
  q?: string
  date?: string
  seller_account_id?: string
  page?: string
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<OrdersSearchParams> }) {
  const actor = await currentSessionActor()
  if (!actor) {
    return (
      <>
        <Header title="주문 수집" />
        <main className="mx-auto max-w-lg p-4">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">로그인이 필요합니다. 다시 로그인한 뒤 시도해 주세요.</p>
        </main>
      </>
    )
  }

  const query = parseOrdersQuery(await searchParams)
  const { from: offset, to } = pageRange(query.page, ORDERS_PAGE_SIZE)

  const accounts = await loadSellerAccounts(actor.supabase, actor.warehouseId)
  const accountOptions = accounts.map((a) => ({
    id: a.id,
    channel: a.channel,
    account_label: a.account_label,
    is_active: a.is_active,
  }))
  const accountNameById = new Map(accounts.map((a) => [a.id, a.account_label]))

  let orders: Order[] = []
  let total = 0
  let itemsByOrder = new Map<string, OrderItem[]>()
  let counts = { all: 0, pending: 0, picking: 0, packing: 0, shipped: 0, completed: 0, hold: 0 }
  let loadError: string | null = null

  try {
    let dbQuery = actor.supabase
      .from('orders')
      .select('*', { count: 'exact' })
      .eq('warehouse_id', actor.warehouseId)

    if (query.status !== 'all') dbQuery = dbQuery.eq('status', query.status)
    const channelValues = channelFilterValues(query.channel)
    if (channelValues) {
      dbQuery = channelValues.length === 1 ? dbQuery.eq('channel', channelValues[0]) : dbQuery.in('channel', channelValues)
    }
    if (query.seller_account_id) dbQuery = dbQuery.eq('seller_account_id', query.seller_account_id)
    if (query.date) {
      const day = seoulDayRange(query.date)
      dbQuery = dbQuery.gte('created_at', day.start).lt('created_at', day.end)
    }
    if (query.q) {
      const pattern = `%${query.q}%`
      dbQuery = dbQuery.or(
        [
          `order_number.ilike.${pattern}`,
          `customer_name.ilike.${pattern}`,
          `receiver_name.ilike.${pattern}`,
          `receiver_phone.ilike.${pattern}`,
          `tracking_number.ilike.${pattern}`,
        ].join(','),
      )
    }

    const [{ data, error, count }, statusCounts] = await Promise.all([
      dbQuery.order('created_at', { ascending: false }).range(offset, to),
      loadOrderStatusCounts(actor.supabase, actor.warehouseId),
    ])
    if (error) throw new Error(error.message)
    orders = (data ?? []) as Order[]
    total = count ?? orders.length
    counts = statusCounts

    const ids = orders.map((o) => o.id)
    if (ids.length > 0) {
      const { data: itemRows } = await actor.supabase
        .from('order_items')
        .select('*')
        .in('order_id', ids)
        .order('id', { ascending: true })
      itemsByOrder = new Map()
      for (const item of (itemRows ?? []) as OrderItem[]) {
        const list = itemsByOrder.get(item.order_id) ?? []
        list.push(item)
        itemsByOrder.set(item.order_id, list)
      }
    }
  } catch (err) {
    loadError = err instanceof Error ? err.message : '주문 목록을 불러오지 못했습니다'
  }

  const totalPages = lastPage(total, ORDERS_PAGE_SIZE)
  const windowInfo = pageWindow(query.page, total, ORDERS_PAGE_SIZE)

  function statusHref(status: OrdersQuery['status']): string {
    return buildOrdersHref({ ...query, status, page: 1 })
  }
  function pageHref(page: number): string {
    return buildOrdersHref({ ...query, page })
  }

  return (
    <>
      <Header title="주문 수집" />
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <PageHead
          title="주문 수집"
          description="스마트스토어·카페24 API 동기화와 엑셀/CSV 일괄 업로드로 주문을 모읍니다. 같은 주문번호는 두 번 들어가지 않습니다."
          crumbs={[{ label: '홈', href: '/today' }, { label: '주문 수집' }]}
          actions={<OrderCollect accounts={accountOptions} />}
        />

        {loadError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {loadError} — Supabase SQL Editor 에서 <code>supabase/init.sql</code> 을 실행했는지 확인해 주세요.
          </div>
        )}

        {/* 상태 칩 */}
        <div className="flex flex-wrap gap-1.5">
          {ORDER_FILTERS.map((filter) => {
            const active = query.status === filter.key
            const count = counts[filter.key]
            return (
              <Link
                key={filter.key}
                href={statusHref(filter.key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset ${
                  active ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50'
                }`}
              >
                {filter.label}
                <span className={`tabular-nums ${active ? 'text-blue-100' : 'text-gray-400'}`}>{count}</span>
              </Link>
            )
          })}
        </div>

        {/* 필터 검색 */}
        <form method="get" action="/orders" className="grid gap-2 rounded-2xl border border-gray-200 bg-white p-3 sm:grid-cols-12">
          {query.status !== 'all' && <input type="hidden" name="status" value={query.status} />}
          <input
            name="q"
            defaultValue={query.q}
            placeholder="주문번호 · 수령인 · 연락처 · 송장번호 검색"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:col-span-4"
          />
          <select name="channel" defaultValue={query.channel} aria-label="채널" className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm sm:col-span-2">
            {ORDERS_CHANNEL_FILTERS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
          <select name="seller_account_id" defaultValue={query.seller_account_id} aria-label="판매 계정" className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm sm:col-span-2">
            <option value="">판매 계정 전체</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {SELLER_CHANNEL_LABEL[a.channel]} · {a.account_label}
              </option>
            ))}
          </select>
          <input type="date" name="date" defaultValue={query.date} aria-label="주문일" className="rounded-lg border border-gray-300 px-2 py-2 text-sm sm:col-span-2" />
          <div className="flex gap-1.5 sm:col-span-2">
            <button type="submit" className="flex-1 rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white hover:bg-gray-800">
              조회
            </button>
            <Link href="/orders" className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-600 hover:bg-gray-50">
              초기화
            </Link>
          </div>
        </form>

        <Card flush>
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2.5 text-xs text-gray-500">
            <span>
              {windowInfo.total === 0 ? '0건' : `${windowInfo.first}–${windowInfo.last} / ${windowInfo.total.toLocaleString('ko-KR')}건`}
            </span>
            <span>최신 주문순</span>
          </div>

          {orders.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title={query.q || query.date || query.status !== 'all' || query.channel !== 'all' ? '조건에 맞는 주문이 없습니다' : '아직 수집된 주문이 없습니다'}
                description="오른쪽 위 '+ 주문 수집'에서 API 수집이나 엑셀 업로드를 시작해 보세요."
                action={{ href: '/settings', label: '판매 계정 등록하기' }}
              />
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {orders.map((order) => {
                const items = itemsByOrder.get(order.id) ?? []
                const channel = order.channel
                const chStyle = isChannelId(channel) ? CHANNEL_STYLE[channel] : 'bg-gray-100 text-gray-600 ring-gray-200'
                const chLabel = isChannelId(channel) ? CHANNEL_LABEL[channel] : channel ?? '—'
                return (
                  <li key={order.id} className="grid gap-2 px-4 py-3 sm:grid-cols-12 sm:items-start">
                    <div className="min-w-0 sm:col-span-3">
                      <Link href={`/orders/${order.id}`} className="text-sm font-semibold text-gray-900 hover:underline">
                        {order.order_number}
                      </Link>
                      <p className="mt-1 flex flex-wrap items-center gap-1">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${chStyle}`}>{chLabel}</span>
                        {order.seller_account_id && accountNameById.get(order.seller_account_id) ? (
                          <span className="text-[10px] text-gray-500">{accountNameById.get(order.seller_account_id)}</span>
                        ) : null}
                      </p>
                    </div>
                    <div className="min-w-0 text-xs text-gray-600 sm:col-span-3">
                      <p className="font-medium text-gray-800">{order.receiver_name ?? order.customer_name ?? '수령인 없음'}</p>
                      <p>{order.receiver_phone ?? '연락처 없음'}</p>
                      <p className="truncate">{order.receiver_address ?? ''}</p>
                    </div>
                    <div className="min-w-0 text-xs text-gray-600 sm:col-span-3">
                      {items.length > 0 ? (
                        <p className="line-clamp-2">
                          {items.map((i) => `${i.product_name} ${i.quantity}개`).join(', ')}
                        </p>
                      ) : (
                        <p className="text-gray-400">품목 없음</p>
                      )}
                      {order.tracking_number && (
                        <p className="mt-0.5 text-[11px] text-gray-500">
                          송장 {order.tracking_number} {order.carrier ? `(${order.carrier})` : ''}
                        </p>
                      )}
                      {order.shipping_memo && <p className="mt-0.5 text-[11px] text-blue-700">메모: {order.shipping_memo}</p>}
                      {order.status === 'hold' && order.hold_reason && <p className="mt-0.5 text-[11px] font-medium text-amber-800">보류: {order.hold_reason}</p>}
                    </div>
                    <div className="flex flex-col items-start gap-1 sm:col-span-1">
                      <OrderStatusBadge value={order.status as OrderStatus} />
                      <span className="text-[10px] text-gray-400">{formatDateTimeKst(order.created_at).slice(5)}</span>
                    </div>
                    <div className="flex flex-wrap items-start gap-2 sm:col-span-2 sm:justify-end">
                      <OrderActions orderId={order.id} status={order.status as OrderStatus} compact />
                      <Link
                        href={`/cs/new?order_number=${encodeURIComponent(order.order_number)}`}
                        className="rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-[11px] font-medium text-gray-600 hover:bg-gray-100"
                      >
                        CS 상담
                      </Link>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-1.5">
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - query.page) <= 2)
              .map((p, idx, arr) => (
                <span key={p} className="flex items-center gap-1.5">
                  {idx > 0 && p - arr[idx - 1] > 1 && <span className="text-xs text-gray-400">…</span>}
                  <Link
                    href={pageHref(p)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                      p === query.page ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {p}
                  </Link>
                </span>
              ))}
          </div>
        )}

        <p className="text-[11px] text-gray-500">
          상태: {ORDER_STATUS_LABEL.pending} → {ORDER_STATUS_LABEL.picking} → {ORDER_STATUS_LABEL.packing} → {ORDER_STATUS_LABEL.shipped} → {ORDER_STATUS_LABEL.completed}. 보류주문은 해제 승인 후 원래 상태로 돌아갑니다.
        </p>
      </main>
    </>
  )
}
