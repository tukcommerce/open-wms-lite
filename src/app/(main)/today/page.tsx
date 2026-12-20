import Link from 'next/link'
import { Suspense } from 'react'
import { ApprovalQueue, type ApprovalQueueItem } from '@/components/approvals/approval-queue'
import { Header } from '@/components/layout/header'
import { Card } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Kpi } from '@/components/ui/kpi'
import { PageHead } from '@/components/ui/page-head'
import { StatusBadge } from '@/components/ui/status-badge'
import { approvalBoard } from '@/app/api/web/_lib/approval-board'
import { countCsTicketsByStatus, listCsTickets } from '@/app/api/agent/_lib/cs-tickets'
import { seoulDayRange, todayInSeoul } from '@/app/api/agent/_lib/dates'
import { loadOrderStatusCounts } from '@/lib/orders/status-counts'
import { formatCsDueRemaining, csDueState, CS_DUE_STYLE, csStatusLabel } from '@/lib/cs/constants'
import { formatDateTimeKst } from '@/lib/format/datetime'
import { COMMUNITY_URL, STAGES_NOTICE } from '@/lib/site'
import { currentSessionActor } from '@/lib/web-actor'

export const metadata = { title: '오늘 할 일' }
export const dynamic = 'force-dynamic'

/**
 * 오늘 할 일 — 승인 대기 · 마감 임박/초과 CS · 보류 주문 · 오늘 들어온 주문을 한 화면에.
 */
export default async function TodayPage() {
  const actor = await currentSessionActor()

  if (!actor) {
    return (
      <>
        <Header title="오늘 할 일" />
        <main className="mx-auto max-w-lg p-4">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            로그인이 필요합니다. 다시 로그인한 뒤 시도해 주세요.
          </p>
        </main>
      </>
    )
  }

  const day = seoulDayRange(todayInSeoul())
  const now = new Date()

  let loadError: string | null = null
  let counts = { all: 0, pending: 0, picking: 0, packing: 0, shipped: 0, completed: 0, hold: 0 }
  let todayOrders = 0
  let csCounts = { all: 0, open: 0, in_progress: 0, waiting_customer: 0, waiting_approval: 0, resolved: 0, closed: 0 }
  let riskTickets: Awaited<ReturnType<typeof listCsTickets>>['tickets'] = []
  let heldOrders: Array<{ id: string; order_number: string; hold_reason: string | null; held_at: string | null; customer_name: string | null }> = []
  let approvalItems: ApprovalQueueItem[] = []
  let recentTickets: Awaited<ReturnType<typeof listCsTickets>>['tickets'] = []

  try {
    const [statusCounts, todayRes, csStatusCounts, riskRes, heldRes, board, recentRes] = await Promise.all([
      loadOrderStatusCounts(actor.supabase, actor.warehouseId),
      actor.supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('warehouse_id', actor.warehouseId)
        .gte('created_at', day.start)
        .lt('created_at', day.end),
      countCsTicketsByStatus(actor, {}),
      listCsTickets(actor, { due: 'risk', limit: 8 }),
      actor.supabase
        .from('orders')
        .select('id, order_number, hold_reason, held_at, customer_name')
        .eq('warehouse_id', actor.warehouseId)
        .eq('status', 'hold')
        .order('held_at', { ascending: false })
        .limit(8),
      approvalBoard(actor, now),
      listCsTickets(actor, { limit: 5 }),
    ])
    counts = statusCounts
    todayOrders = todayRes.count ?? 0
    csCounts = csStatusCounts
    riskTickets = riskRes.tickets
    heldOrders = (heldRes.data ?? []) as typeof heldOrders
    recentTickets = recentRes.tickets

    approvalItems = board.pending.map((card) => {
      const amount = typeof card.diff.find((d) => d.label === '환불 금액')?.after === 'string'
        ? Number(String(card.diff.find((d) => d.label === '환불 금액')?.after).replace(/[^0-9]/g, '')) || null
        : null
      return {
        id: card.id,
        action_type: card.action_type,
        action_label: card.action_label,
        reason: card.reason,
        target_label: card.target_label,
        target_id: card.target_id,
        amount,
        requester_label: card.requester_label,
        expires_at: card.expires_at,
        time_left: formatCsDueRemaining(card.expires_at, now).replace(' 남음', ''),
        can_decide: card.capability.can_decide,
        capability_message: card.capability.message,
        diff: card.diff,
        ticket_id: card.target_type === 'cs_ticket' ? card.target_id : null,
      }
    })
  } catch (err) {
    loadError = err instanceof Error ? err.message : '데이터를 불러오지 못했습니다'
  }

  return (
    <>
      <Header title="오늘 할 일" />
      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHead
          title="오늘 할 일"
          description="승인 대기 · 마감 임박 CS · 보류 주문을 한 화면에 모았습니다."
          crumbs={[{ label: '홈', href: '/today' }, { label: '오늘 할 일' }]}
          actions={
            <>
              <Link href="/orders" className="rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
                주문 수집
              </Link>
              <Link href="/cs/new" className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">
                + 신규 상담
              </Link>
            </>
          }
        />

        {loadError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {loadError} — Supabase SQL Editor 에서 <code>supabase/init.sql</code> 을 실행했는지 확인해 주세요.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Kpi label="오늘 들어온 주문" value={todayOrders} unit="건" tone="info" href="/orders" />
          <Kpi label="보류 주문" value={counts.hold} unit="건" tone={counts.hold > 0 ? 'warn' : 'neutral'} href="/orders?status=hold" />
          <Kpi label="승인 대기" value={approvalItems.length} unit="건" tone={approvalItems.length > 0 ? 'danger' : 'neutral'} hint="3만 원 초과 환불·보류해제" />
          <Kpi
            label="CS 미처리"
            value={csCounts.open}
            unit="건"
            tone={csCounts.open > 0 ? 'warn' : 'neutral'}
            hint={`처리중 ${csCounts.in_progress} · 승인대기 ${csCounts.waiting_approval}`}
            href="/cs?status=open"
          />
          <Kpi label="마감 임박·초과 CS" value={riskTickets.length} unit="건" tone={riskTickets.length > 0 ? 'danger' : 'neutral'} href="/cs?due=risk" />
        </div>

        <Card
          title="승인 대기 카드"
          description="3만 원 초과 환불(cs_refund) · 예외 보상 · 보류 해제는 승인 카드로 한 번 더 확인합니다. 대표(admin)만 환불을 승인할 수 있습니다."
        >
          <Suspense fallback={<p className="text-sm text-gray-500">불러오는 중...</p>}>
            <ApprovalQueue items={approvalItems} />
          </Suspense>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card
            title="마감 임박·기한 초과 CS"
            description="4시간 이내 마감 또는 기한이 지난 아직 안 끝난 상담입니다."
            actions={<Link href="/cs?due=risk" className="text-xs font-medium text-blue-700 hover:underline">전체 보기 →</Link>}
          >
            {riskTickets.length === 0 ? (
              <EmptyState title="마감이 임박한 상담이 없습니다" description="여유가 있을 때 새 문의를 확인해 보세요." action={{ href: '/cs', label: 'CS 관리로 가기' }} />
            ) : (
              <ul className="divide-y divide-gray-100">
                {riskTickets.map((t) => {
                  const due = csDueState(t.due_at, t.status, now)
                  return (
                    <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                      <Link href={`/cs/${t.id}`} className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900 hover:underline">{t.title}</p>
                        <p className="mt-0.5 text-xs text-gray-500">
                          {t.category} · {csStatusLabel(t.status)}
                          {t.order_number ? ` · 주문 ${t.order_number}` : ''}
                        </p>
                      </Link>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${CS_DUE_STYLE[due === 'done' ? 'normal' : due]}`}>
                        {formatCsDueRemaining(t.due_at, now)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>

          <Card
            title="보류 주문"
            description="이상이 있어 출고를 멈춘 주문입니다. 해제는 승인 카드로 확인합니다."
            actions={<Link href="/orders?status=hold" className="text-xs font-medium text-blue-700 hover:underline">전체 보기 →</Link>}
          >
            {heldOrders.length === 0 ? (
              <EmptyState title="보류 중인 주문이 없습니다" description="CS에서 발송보류를 누르거나 주문 수집에서 보류할 수 있습니다." />
            ) : (
              <ul className="divide-y divide-gray-100">
                {heldOrders.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-3 py-2.5">
                    <Link href={`/orders/${o.id}`} className="min-w-0">
                      <p className="truncate text-sm font-medium text-gray-900 hover:underline">{o.order_number}</p>
                      <p className="mt-0.5 text-xs text-gray-500">
                        {o.customer_name ?? '고객명 없음'} · {o.hold_reason ?? '사유 없음'} · {formatDateTimeKst(o.held_at)}
                      </p>
                    </Link>
                    <StatusBadge domain="order" value="hold" />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            title="최근 CS 상담"
            actions={<Link href="/cs" className="text-xs font-medium text-blue-700 hover:underline">CS 관리 →</Link>}
          >
            {recentTickets.length === 0 ? (
              <EmptyState title="아직 CS 상담이 없습니다" description="문의가 들어오면 여기에 모입니다." action={{ href: '/cs/new', label: '신규 상담 등록' }} />
            ) : (
              <ul className="divide-y divide-gray-100">
                {recentTickets.map((t) => (
                  <li key={t.id} className="py-2.5">
                    <Link href={`/cs/${t.id}`} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium text-gray-900 hover:underline">{t.title}</span>
                      <span className="shrink-0 text-xs text-gray-500">{csStatusLabel(t.status)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="주문 상태 요약" actions={<Link href="/orders" className="text-xs font-medium text-blue-700 hover:underline">주문 수집 →</Link>}>
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
              {(
                [
                  ['전체', counts.all],
                  ['대기', counts.pending],
                  ['피킹 중', counts.picking],
                  ['포장 중', counts.packing],
                  ['출고 완료', counts.shipped],
                  ['완료', counts.completed],
                ] as Array<[string, number]>
              ).map(([label, value]) => (
                <div key={label} className="rounded-xl bg-gray-50 px-3 py-2">
                  <dt className="text-[11px] text-gray-500">{label}</dt>
                  <dd className="text-lg font-bold tabular-nums text-gray-900">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>

        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-gray-700">
          <p className="font-semibold text-gray-900">다음 단계 안내</p>
          <p className="mt-1">
            {STAGES_NOTICE}{' '}
            <a href={COMMUNITY_URL} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 underline">
              오픈 WMS 커뮤니티 →
            </a>
          </p>
        </div>
      </main>
    </>
  )
}
