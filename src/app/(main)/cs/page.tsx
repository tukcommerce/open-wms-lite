import Link from 'next/link'
import { ApprovalQueue, type ApprovalQueueItem } from '@/components/approvals/approval-queue'
import { Header } from '@/components/layout/header'
import { Card } from '@/components/ui/card'
import { Kpi } from '@/components/ui/kpi'
import { PageHead } from '@/components/ui/page-head'
import { listCsTickets, countCsTicketsByStatus, type CsStatusCounts } from '@/app/api/agent/_lib/cs-tickets'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { approvalBoard } from '@/app/api/web/_lib/approval-board'
import {
  CS_CATEGORIES,
  CS_CHANNELS,
  CS_CHANNEL_LABEL,
  CS_STATUSES,
  CS_STATUS_LABEL,
  formatCsDueRemaining,
} from '@/lib/cs/constants'
import {
  CS_DUE_FILTERS,
  CS_PAGE_SIZE,
  buildCsHref,
  csLastPage,
  csPageRange,
  csPageWindow,
  parseCsQuery,
  type CsListQuery,
} from '@/lib/cs/query'
import { currentSessionActor } from '@/lib/web-actor'
import type { CsTicket } from '@/types/database'
import { CsBoard } from './cs-board'

export const metadata = { title: 'CS 관리' }
export const dynamic = 'force-dynamic'

interface CsSearchParams {
  status?: string
  category?: string
  channel?: string
  due?: string
  q?: string
  from?: string
  to?: string
  page?: string
}

export default async function CsPage({ searchParams }: { searchParams: Promise<CsSearchParams> }) {
  const actor = await currentSessionActor()
  if (!actor) {
    return (
      <>
        <Header title="CS 관리" />
        <main className="mx-auto max-w-lg p-4">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">로그인이 필요합니다. 다시 로그인한 뒤 시도해 주세요.</p>
        </main>
      </>
    )
  }

  const query = parseCsQuery(await searchParams)
  const { from: offset } = csPageRange(query.page, CS_PAGE_SIZE)
  const now = new Date()

  let tickets: CsTicket[] = []
  let total = 0
  let counts: CsStatusCounts = { all: 0, open: 0, in_progress: 0, waiting_customer: 0, waiting_approval: 0, resolved: 0, closed: 0 }
  let approvalItems: ApprovalQueueItem[] = []
  let loadError: string | null = null

  try {
    const [listResult, countResult, board] = await Promise.all([
      listCsTickets(actor, {
        status: query.status === 'all' ? undefined : query.status,
        category: query.category === 'all' ? undefined : query.category,
        channel: query.channel === 'all' ? undefined : query.channel,
        due: query.due === 'all' ? undefined : query.due,
        q: query.q || undefined,
        from: query.from || undefined,
        to: query.to || undefined,
        limit: CS_PAGE_SIZE,
        offset,
      }),
      countCsTicketsByStatus(actor, {
        category: query.category === 'all' ? undefined : query.category,
        channel: query.channel === 'all' ? undefined : query.channel,
        due: query.due === 'all' ? undefined : query.due,
        q: query.q || undefined,
        from: query.from || undefined,
        to: query.to || undefined,
      }),
      approvalBoard(actor, now),
    ])
    tickets = listResult.tickets
    total = listResult.count
    counts = countResult
    approvalItems = board.pending.map((card) => ({
      id: card.id,
      action_type: card.action_type,
      action_label: card.action_label,
      reason: card.reason,
      target_label: card.target_label,
      target_id: card.target_id,
      amount: (() => {
        const after = card.diff.find((d) => d.label === '환불 금액')?.after
        const n = after ? Number(String(after).replace(/[^0-9]/g, '')) : 0
        return n > 0 ? n : null
      })(),
      requester_label: card.requester_label,
      expires_at: card.expires_at,
      time_left: formatCsDueRemaining(card.expires_at, now).replace(' 남음', ''),
      can_decide: card.capability.can_decide,
      capability_message: card.capability.message,
      diff: card.diff,
      ticket_id: card.target_type === 'cs_ticket' ? card.target_id : null,
    }))
  } catch (err) {
    loadError = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'CS 상담 목록을 불러오지 못했습니다'
  }

  const totalPages = csLastPage(total, CS_PAGE_SIZE)
  const windowInfo = csPageWindow(query.page, total, CS_PAGE_SIZE)

  const statusChipHref = (status: CsListQuery['status']) => buildCsHref({ ...query, status, page: 1 })

  return (
    <>
      <Header title="CS 관리" />
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <PageHead
          title="CS 관리"
          description="상담 티켓을 한 곳에서 — 분류·상태·마감 시계, 3만 원 초과 환불 승인 게이트, 빠른 조치, AI 답변 초안."
          crumbs={[{ label: '홈', href: '/today' }, { label: 'CS 관리' }]}
          actions={
            <>
              <Link href="/cs/import" className="rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
                문의 일괄 가져오기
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

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="미처리" value={counts.open} unit="건" tone={counts.open > 0 ? 'warn' : 'neutral'} href="/cs?status=open" />
          <Kpi
            label="처리중"
            value={counts.in_progress + counts.waiting_customer}
            unit="건"
            tone="info"
            hint={`처리중 ${counts.in_progress} · 고객회신대기 ${counts.waiting_customer}`}
          />
          <Kpi label="승인대기" value={counts.waiting_approval} unit="건" tone={counts.waiting_approval > 0 ? 'danger' : 'neutral'} href="/cs?status=waiting_approval" />
          <Kpi label="완료" value={counts.resolved + counts.closed} unit="건" tone="success" hint={`완료 ${counts.resolved} · 종결 ${counts.closed}`} />
        </div>

        {approvalItems.length > 0 && (
          <Card
            title={`승인 대기 카드 (${approvalItems.length})`}
            description="3만 원 초과 환불 · 예외 보상 · 보류 해제는 승인 카드로 한 번 더 확인합니다. 대표(admin)만 승인할 수 있습니다."
          >
            <ApprovalQueue items={approvalItems} />
          </Card>
        )}

        {/* 상태 칩 */}
        <div className="flex flex-wrap gap-1.5">
          <Link
            href={statusChipHref('all')}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset ${
              query.status === 'all' ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50'
            }`}
          >
            전체 <span className="tabular-nums opacity-70">{counts.all}</span>
          </Link>
          {CS_STATUSES.map((s) => (
            <Link
              key={s}
              href={statusChipHref(s)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset ${
                query.status === s ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50'
              }`}
            >
              {CS_STATUS_LABEL[s]} <span className="tabular-nums opacity-70">{counts[s]}</span>
            </Link>
          ))}
        </div>

        {/* 필터 */}
        <form method="get" action="/cs" className="grid gap-2 rounded-2xl border border-gray-200 bg-white p-3 sm:grid-cols-12">
          {query.status !== 'all' && <input type="hidden" name="status" value={query.status} />}
          <input
            name="q"
            defaultValue={query.q}
            placeholder="주문번호 · 고객명 · 연락처 · 송장 · 제목 · 내용 검색"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:col-span-4"
          />
          <select name="category" defaultValue={query.category} aria-label="분류" className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm sm:col-span-2">
            <option value="all">분류 전체</option>
            {CS_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select name="channel" defaultValue={query.channel} aria-label="채널" className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm sm:col-span-2">
            <option value="all">채널 전체</option>
            {CS_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {CS_CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
          <select name="due" defaultValue={query.due} aria-label="마감" className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm sm:col-span-2">
            {CS_DUE_FILTERS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
          <input type="date" name="from" defaultValue={query.from} aria-label="시작일" className="rounded-lg border border-gray-300 px-2 py-2 text-sm sm:col-span-1" />
          <input type="date" name="to" defaultValue={query.to} aria-label="종료일" className="rounded-lg border border-gray-300 px-2 py-2 text-sm sm:col-span-1" />
          <div className="flex gap-1.5 sm:col-span-12">
            <button type="submit" className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800">
              조회
            </button>
            <Link href="/cs" className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50">
              초기화
            </Link>
            <span className="ml-auto self-center text-xs text-gray-500">
              {windowInfo.total === 0 ? '0건' : `${windowInfo.first}–${windowInfo.last} / ${windowInfo.total.toLocaleString('ko-KR')}건`}
            </span>
          </div>
        </form>

        <Card flush>
          <CsBoard tickets={tickets} />
        </Card>

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-1.5">
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - query.page) <= 2)
              .map((p, idx, arr) => (
                <span key={p} className="flex items-center gap-1.5">
                  {idx > 0 && p - arr[idx - 1] > 1 && <span className="text-xs text-gray-400">…</span>}
                  <Link
                    href={`${buildCsHref({ ...query, page: p })}`}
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
      </main>
    </>
  )
}
