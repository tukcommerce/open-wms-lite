import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Header } from '@/components/layout/header'
import { Card } from '@/components/ui/card'
import { PageHead } from '@/components/ui/page-head'
import { OrderStatusBadge } from '@/components/ui/status-badge'
import { loadOrder, loadOrderItems } from '@/app/api/agent/_lib/warehouse'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { CHANNEL_LABEL, CHANNEL_STYLE, isChannelId } from '@/lib/channels/types'
import { formatDateTimeKst } from '@/lib/format/datetime'
import { ORDER_STATUS_LABEL } from '@/lib/labels'
import { currentSessionActor } from '@/lib/web-actor'
import type { Order, OrderStatus } from '@/types/database'
import { OrderActions } from '../order-actions'

export const metadata = { title: '주문 상세' }
export const dynamic = 'force-dynamic'

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await currentSessionActor()
  if (!actor) {
    return (
      <>
        <Header title="주문 상세" showBack />
        <main className="mx-auto max-w-lg p-4">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">로그인이 필요합니다.</p>
        </main>
      </>
    )
  }
  const { id } = await params

  let order: Order
  let items: Awaited<ReturnType<typeof loadOrderItems>> = []
  try {
    order = await loadOrder(actor, id)
    items = await loadOrderItems(actor, order.id)
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound()
    throw err
  }

  const channel = order.channel
  const chStyle = isChannelId(channel) ? CHANNEL_STYLE[channel] : 'bg-gray-100 text-gray-600 ring-gray-200'
  const chLabel = isChannelId(channel) ? CHANNEL_LABEL[channel] : channel ?? '—'

  return (
    <>
      <Header title={`주문 ${order.order_number}`} showBack />
      <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
        <PageHead
          title={`주문 ${order.order_number}`}
          description="주문 상세 — 수령인·품목·송장·보류 정보."
          crumbs={[{ label: '홈', href: '/today' }, { label: '주문 수집', href: '/orders' }, { label: order.order_number }]}
          actions={
            <Link href={`/cs/new?order_number=${encodeURIComponent(order.order_number)}`} className="rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
              이 주문으로 CS 상담 등록
            </Link>
          }
        />

        <Card title="주문 정보">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-gray-500">상태</dt>
              <dd className="mt-1 flex items-center gap-1.5">
                <OrderStatusBadge value={order.status as OrderStatus} />
                {order.held_from_status && <span className="text-[11px] text-gray-500">← {ORDER_STATUS_LABEL[order.held_from_status]}</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">채널</dt>
              <dd className="mt-1">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${chStyle}`}>{chLabel}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">주문 일시</dt>
              <dd className="mt-1 text-gray-800">{formatDateTimeKst(order.created_at)}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">주문자</dt>
              <dd className="mt-1 text-gray-800">{order.customer_name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">수령인</dt>
              <dd className="mt-1 text-gray-800">{order.receiver_name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">연락처</dt>
              <dd className="mt-1 text-gray-800">{order.receiver_phone ?? '—'}</dd>
            </div>
            <div className="col-span-2 sm:col-span-3">
              <dt className="text-xs text-gray-500">주소</dt>
              <dd className="mt-1 text-gray-800">
                {order.receiver_postal_code ? `(${order.receiver_postal_code}) ` : ''}
                {order.receiver_address ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">택배사 · 송장</dt>
              <dd className="mt-1 text-gray-800">{order.carrier ?? '—'} · {order.tracking_number ?? '—'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-gray-500">배송 메모</dt>
              <dd className="mt-1 text-gray-800">{order.shipping_memo ?? '—'}</dd>
            </div>
            {order.status === 'hold' && (
              <div className="col-span-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 sm:col-span-3">
                보류 사유: {order.hold_reason ?? '없음'} · 보류 시각 {formatDateTimeKst(order.held_at)}
              </div>
            )}
          </dl>
          <div className="mt-4 flex items-center gap-2 border-t border-gray-100 pt-4">
            <span className="text-xs text-gray-500">보류/해제</span>
            <OrderActions orderId={order.id} status={order.status as OrderStatus} />
          </div>
        </Card>

        <Card title={`주문 품목 (${items.length})`} flush>
          {items.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">품목이 없습니다.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium text-gray-900">{item.product_name}</p>
                    <p className="text-xs text-gray-500">
                      SKU {item.sku || '—'}
                      {item.channel_product_code ? ` · 판매처 코드 ${item.channel_product_code}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-gray-700">{item.quantity}개</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <p className="text-center text-xs">
          <Link href="/orders" className="text-blue-700 hover:underline">
            ← 주문 수집 목록으로
          </Link>
        </p>
      </main>
    </>
  )
}
