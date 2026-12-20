'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Toast, useToast } from '@/components/ui/toast'
import {
  CS_CATEGORIES,
  CS_CLAIM_TYPE_LABEL,
  CS_CLAIM_TYPES,
  CS_DUE_STYLE,
  CS_HOLD_REASONS,
  CS_LOG_ACTION_LABEL,
  CS_PRIORITIES,
  CS_PRIORITY_LABEL,
  CS_REFUND_APPROVAL_THRESHOLD,
  CS_RETURN_STATUS_LABEL,
  CS_RETURN_STATUSES,
  CS_STATUS_LABEL,
  CS_STATUS_STYLE,
  csChannelLabel,
  csDueState,
  formatCsDueRemaining,
  isCsDoneStatus,
  isRefundApprovalRequired,
} from '@/lib/cs/constants'
import {
  formatDateTimeKst,
  formatMonthDayTimeKst,
  kstDateTimeLocalToIso,
  toKstDateTimeLocal,
} from '@/lib/format/datetime'
import { carrierLabel, ORDER_STATUS_LABEL } from '@/lib/labels'
import type { AgentApproval, CsTicket, CsTicketLog, CsTicketStatus, Order, OrderItem, Role } from '@/types/database'

export interface CsDraftRow {
  id: string
  ticket_id?: string | null
  channel?: string
  customer_inquiry?: string
  draft_text?: string
  status?: string
  created_at?: string
}

export interface CsDetailProps {
  ticket: CsTicket
  logs: CsTicketLog[]
  drafts: CsDraftRow[]
  approvals: AgentApproval[]
  order: { order: Order; items: OrderItem[] } | null
  returns: Array<Record<string, unknown>>
  ai: { engine: string; model: string }
  currentUser: { id: string | null; role: Role }
  holdLocked?: boolean
}

const APPROVAL_STATUS_LABEL: Record<string, string> = {
  pending: '승인 대기',
  approved: '승인 완료',
  rejected: '반려',
  expired: '만료',
}

function approvalKindLabel(kind: string): string {
  if (kind === 'cs_refund') return 'CS 환불 승인 (3만 원 초과)'
  if (kind === 'cs_exception') return 'CS 예외 보상 승인'
  return '보류 해제 승인'
}

export function CsTicketDetail(props: CsDetailProps) {
  const { ticket, logs, drafts, approvals, order, returns, ai, currentUser } = props
  const router = useRouter()
  const { toast, show } = useToast()

  // 편집 상태
  const [category, setCategory] = useState(ticket.category)
  const [priority, setPriority] = useState(ticket.priority)
  const [assignee, setAssignee] = useState(ticket.assignee_name ?? '')
  const [refundAmount, setRefundAmount] = useState(String(ticket.refund_amount ?? 0))
  const [dueLocal, setDueLocal] = useState(toKstDateTimeLocal(ticket.due_at))
  const [claimType, setClaimType] = useState(ticket.claim_type ?? '')
  const [claimReason, setClaimReason] = useState(ticket.claim_reason ?? '')
  const [returnStatus, setReturnStatus] = useState(ticket.return_status)
  const [returnTracking, setReturnTracking] = useState(ticket.return_tracking_number ?? '')
  const [resolutionNote, setResolutionNote] = useState(ticket.resolution_note ?? '')
  const [saving, setSaving] = useState(false)

  // 조치·메모
  const [holdReason, setHoldReason] = useState<string>('주소오류')
  const [actionNote, setActionNote] = useState('')
  const [memo, setMemo] = useState('')
  const [busy, setBusy] = useState(false)

  // AI 초안
  const [inquiry, setInquiry] = useState(ticket.content || ticket.title)
  const [tone, setTone] = useState<'polite' | 'firm'>('polite')
  const [draftText, setDraftText] = useState(drafts[0]?.draft_text ?? '')
  const [draftMeta, setDraftMeta] = useState<string>('')
  const [drafting, setDrafting] = useState(false)

  // 주문 검색·연결
  const [searchQ, setSearchQ] = useState('')
  const [searchRows, setSearchRows] = useState<Array<{ id: string; order_number: string; customer_name: string | null; receiver_name: string | null; status: string; tracking_number: string | null }>>([])
  const [searching, setSearching] = useState(false)

  // 승인 카드
  const [approvalReason, setApprovalReason] = useState('')
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectNote, setRejectNote] = useState('')

  const now = new Date()
  const due = csDueState(ticket.due_at, ticket.status, now)
  const done = isCsDoneStatus(ticket.status)
  const currentRefund = Math.max(0, Math.floor(Number(refundAmount) || 0))

  async function call<T = Record<string, unknown>>(
    url: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: unknown,
  ): Promise<{ ok: boolean; data?: T; error?: { code?: string; message?: string } }> {
    try {
      const res = await fetch(url, {
        method,
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
      const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: T; error?: { code?: string; message?: string } } | null
      if (!res.ok || !json?.ok) return { ok: false, error: json?.error ?? { message: '처리하지 못했습니다' } }
      return { ok: true, data: json.data }
    } catch {
      return { ok: false, error: { message: '네트워크 오류로 처리하지 못했습니다' } }
    }
  }

  function refresh() {
    router.refresh()
  }

  async function saveFields() {
    setSaving(true)
    const res = await call(`/api/web/cs/tickets/${ticket.id}`, 'PATCH', {
      category,
      priority,
      assignee_name: assignee.trim() || null,
      refund_amount: currentRefund,
      due_at: dueLocal ? kstDateTimeLocalToIso(dueLocal) : null,
      claim_type: claimType || null,
      claim_reason: claimReason.trim() || null,
      return_status: returnStatus,
      return_tracking_number: returnTracking.trim() || null,
      actor_name: null,
    })
    setSaving(false)
    if (!res.ok) {
      show(res.error?.message ?? '저장하지 못했습니다', 'error')
      return
    }
    show('저장했습니다.')
    refresh()
  }

  async function changeStatus(next: CsTicketStatus) {
    if (next === ticket.status) return
    if (isCsDoneStatus(next)) {
      if (isRefundApprovalRequired(currentRefund) && !hasApprovedRefund) {
        show(
          `${currentRefund.toLocaleString('ko-KR')}원 환불은 ${CS_REFUND_APPROVAL_THRESHOLD.toLocaleString('ko-KR')}원을 초과해 대표 승인 카드가 필요합니다. 아래 "환불 승인 요청"을 먼저 눌러 주세요.`,
          'info',
        )
        return
      }
      if (!resolutionNote.trim()) {
        show('완료·종결로 바꾸려면 처리결과를 입력해 주세요.', 'info')
        return
      }
    }
    setBusy(true)
    const res = await call(`/api/web/cs/tickets/${ticket.id}`, 'PATCH', {
      status: next,
      refund_amount: currentRefund,
      resolution_note: isCsDoneStatus(next) ? resolutionNote.trim() : null,
      actor_name: null,
    })
    setBusy(false)
    if (!res.ok) {
      if (res.error?.code === 'CS_APPROVAL_REQUIRED') {
        show(res.error.message ?? '3만 원 초과 환불은 대표 승인 카드 승인 후에 완료 처리할 수 있습니다.', 'info')
      } else {
        show(res.error?.message ?? '상태를 바꾸지 못했습니다', 'error')
      }
      return
    }
    show(`상태를 "${CS_STATUS_LABEL[next]}"(으)로 바꿨습니다.`)
    refresh()
  }

  async function runAction(action: 'hold' | 'release_hold') {
    setBusy(true)
    const res = await call<{ pending_approval?: boolean }>(`/api/web/cs/tickets/${ticket.id}/action`, 'POST', {
      action,
      reason: action === 'hold' ? holdReason : undefined,
      note: actionNote.trim() || undefined,
      actor_name: null,
    })
    setBusy(false)
    if (!res.ok) {
      show(res.error?.message ?? '조치를 실행하지 못했습니다', 'error')
      return
    }
    if (action === 'release_hold') {
      show('보류해제 승인 카드를 만들었습니다. 오늘 할 일의 승인 대기에서 승인하면 원래 상태로 돌아갑니다.')
    } else {
      show('발송보류로 전환했습니다.')
    }
    setActionNote('')
    refresh()
  }

  async function addNote(prefix = '') {
    const text = memo.trim()
    if (!text) {
      show('메모 내용을 입력해 주세요', 'info')
      return
    }
    setBusy(true)
    const res = await call(`/api/web/cs/tickets/${ticket.id}/logs`, 'POST', {
      note: `${prefix}${text}`,
      actor_name: null,
    })
    setBusy(false)
    if (!res.ok) {
      show(res.error?.message ?? '메모를 저장하지 못했습니다', 'error')
      return
    }
    setMemo('')
    show(prefix ? `${prefix}메모를 타임라인에 남겼습니다.` : '메모를 추가했습니다.')
    refresh()
  }

  async function generateDraft() {
    const text = inquiry.trim() || ticket.title
    setDrafting(true)
    const res = await call<{
      draft: { draft_text: string }
      context: { engine: string; model: string; category: string }
      warning: string | null
      persisted: boolean
    }>(`/api/web/cs/tickets/${ticket.id}/draft`, 'POST', { inquiry: text, tone })
    setDrafting(false)
    if (!res.ok || !res.data) {
      show(res.error?.message ?? '초안을 만들지 못했습니다', 'error')
      return
    }
    setDraftText(res.data.draft.draft_text)
    const engineLabel =
      res.data.context.engine === 'template' ? '기본 템플릿(8종 유형)' : `${res.data.context.engine} · ${res.data.context.model}`
    setDraftMeta(`${res.data.context.category} · ${engineLabel}${res.data.persisted ? '' : ' · 저장 안 됨'}`)
    if (res.data.warning) show(res.data.warning, 'info')
    else show('답변 초안을 만들었습니다. 검토 후 복사해 채널에서 발송하세요(자동 발송 없음).')
    refresh()
  }

  async function requestRefundApproval() {
    if (!isRefundApprovalRequired(currentRefund)) {
      show('30,000원 이하 환불은 승인 카드 없이 완료 처리할 수 있습니다.', 'info')
      return
    }
    setBusy(true)
    const res = await call(`/api/web/cs/tickets/${ticket.id}/approval`, 'POST', {
      kind: 'cs_refund',
      amount: currentRefund,
      reason: approvalReason.trim() || undefined,
    })
    setBusy(false)
    if (!res.ok) {
      show(res.error?.message ?? '승인 요청을 만들지 못했습니다', 'error')
      return
    }
    setApprovalReason('')
    show('환불 승인 카드를 만들었습니다. 오늘 할 일의 승인 대기에서 대표가 승인하면 티켓이 완료됩니다.')
    refresh()
  }

  async function decideApproval(id: string, decision: 'approve' | 'reject') {
    if (decision === 'reject' && !rejectNote.trim()) {
      show('반려 사유를 입력해 주세요', 'info')
      return
    }
    setBusy(true)
    const res = await call(`/api/web/approvals/${id}/decide`, 'POST', {
      decision,
      decision_note: decision === 'reject' ? rejectNote.trim() : null,
    })
    setBusy(false)
    if (!res.ok) {
      show(res.error?.message ?? '승인 카드를 처리하지 못했습니다', 'error')
      return
    }
    setRejectingId(null)
    setRejectNote('')
    if (decision === 'approve') show('승인했습니다. 티켓이 완료 처리되었습니다.')
    else show('반려했습니다.')
    refresh()
  }

  async function doSearchOrders() {
    if (!searchQ.trim()) return
    setSearching(true)
    try {
      const res = await fetch(`/api/web/cs/orders/search?q=${encodeURIComponent(searchQ.trim())}`)
      const body = (await res.json().catch(() => null)) as { ok?: boolean; data?: { orders: typeof searchRows }; error?: { message?: string } } | null
      if (!res.ok || !body?.ok) {
        show(body?.error?.message ?? '주문을 검색하지 못했습니다', 'error')
        return
      }
      setSearchRows(body.data?.orders ?? [])
    } catch {
      show('네트워크 오류로 주문을 검색하지 못했습니다', 'error')
    } finally {
      setSearching(false)
    }
  }

  async function linkOrder(orderId: string | null) {
    setBusy(true)
    const res = await call(`/api/web/cs/tickets/${ticket.id}/order`, 'POST', orderId ? { order_id: orderId } : {})
    setBusy(false)
    if (!res.ok) {
      show(res.error?.message ?? '주문을 연결하지 못했습니다', 'error')
      return
    }
    show(orderId ? '주문을 연결했습니다.' : '주문 연결을 해제했습니다.')
    setSearchRows([])
    setSearchQ('')
    refresh()
  }

  const hasApprovedRefund = approvals.some((a) => a.action_type === 'cs_refund' && a.status === 'approved')
  const pendingApproval = approvals.find((a) => a.status === 'pending')
  const linkedOrder = order?.order ?? null

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {/* 왼쪽: 상담 정보 + 타임라인 */}
      <div className="space-y-5 lg:col-span-2">
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-gray-900">{ticket.title}</h2>
              <p className="mt-1 text-xs text-gray-500">
                {ticket.order_number ? `주문 ${ticket.order_number} · ` : ''}
                {csChannelLabel(ticket.channel)} · {ticket.customer_name ?? '고객명 없음'} {ticket.customer_phone ? `· ${ticket.customer_phone}` : ''} ·{' '}
                {formatDateTimeKst(ticket.created_at)} 접수
              </p>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${CS_STATUS_STYLE[ticket.status]}`}>
                {CS_STATUS_LABEL[ticket.status]}
              </span>
              {!done && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${CS_DUE_STYLE[due === 'done' ? 'normal' : due]}`}>
                  마감 {formatCsDueRemaining(ticket.due_at, now)}
                </span>
              )}
            </div>
          </div>

          <div className="mt-3 whitespace-pre-line rounded-xl bg-gray-50 p-3 text-sm leading-relaxed text-gray-800">
            {ticket.content || '(문의 내용 없음)'}
          </div>

          {ticket.claim_type && (
            <p className="mt-2 text-xs text-gray-600">
              클레임: {CS_CLAIM_TYPE_LABEL[ticket.claim_type] ?? ticket.claim_type} {ticket.claim_reason ? `· ${ticket.claim_reason}` : ''}
            </p>
          )}
          {ticket.resolution_note && (
            <p className="mt-2 rounded-lg bg-green-50 p-2.5 text-xs text-green-800">처리결과: {ticket.resolution_note}</p>
          )}
        </section>

        {/* 상태 변경 */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-gray-900">상태 변경</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'] as CsTicketStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy || ticket.status === s}
                onClick={() => changeStatus(s)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold ring-1 ring-inset disabled:opacity-50 ${
                  ticket.status === s ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50'
                }`}
              >
                {CS_STATUS_LABEL[s]}
              </button>
            ))}
            {ticket.status === 'waiting_approval' && (
              <span className="self-center text-[11px] text-amber-800">승인 대기 중 — 승인 결과가 나오면 자동으로 반영됩니다</span>
            )}
          </div>
          {(ticket.status !== 'resolved' && ticket.status !== 'closed') || !resolutionNote ? (
            <div className="mt-3">
              <label className="block text-xs font-medium text-gray-600">
                처리결과 (완료·종결로 바꿀 때 필수)
                <textarea
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  rows={2}
                  className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  placeholder="예: 환불 처리 완료 / 재발송 완료 / 고객 안내 후 종결"
                />
              </label>
            </div>
          ) : null}
          {isRefundApprovalRequired(currentRefund) && !hasApprovedRefund && (
            <p className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
              환불 금액 {currentRefund.toLocaleString('ko-KR')}원은 {CS_REFUND_APPROVAL_THRESHOLD.toLocaleString('ko-KR')}원을 초과합니다. 완료·종결로 바꾸려면 대표 승인
              카드(cs_refund) 승인이 먼저 필요합니다.
            </p>
          )}
        </section>

        {/* 분류·우선순위·환불·마감 편집 */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-900">상담 정보 수정</h3>
            <button
              type="button"
              onClick={saveFields}
              disabled={saving}
              className="rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
            >
              {saving ? '저장 중...' : '저장'}
            </button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-gray-600">
              분류
              <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                {CS_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-600">
              우선순위
              <select value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                {CS_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {CS_PRIORITY_LABEL[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-600">
              담당자
              <input value={assignee} onChange={(e) => setAssignee(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-2 py-2 text-sm" placeholder="예: 나" />
            </label>
            <label className="text-xs font-medium text-gray-600">
              환불 금액(원)
              <input type="number" min={0} value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-2 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium text-gray-600">
              응답 마감 시각
              <input type="datetime-local" value={dueLocal} onChange={(e) => setDueLocal(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-2 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium text-gray-600">
              반품 상태
              <select value={returnStatus} onChange={(e) => setReturnStatus(e.target.value as typeof returnStatus)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                {CS_RETURN_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {CS_RETURN_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-600">
              회수 송장번호
              <input value={returnTracking} onChange={(e) => setReturnTracking(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-2 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium text-gray-600">
              클레임 유형
              <select value={claimType} onChange={(e) => setClaimType(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                <option value="">해당 없음</option>
                {CS_CLAIM_TYPES.map((c) => (
                  <option key={c} value={c}>
                    {CS_CLAIM_TYPE_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-600 sm:col-span-2">
              클레임 사유
              <input value={claimReason} onChange={(e) => setClaimReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-2 py-2 text-sm" />
            </label>
          </div>
          {returns.length > 0 && (
            <p className="mt-2 text-[11px] text-gray-500">환불 승인으로 연결된 반품·환불 기록 {returns.length}건</p>
          )}
        </section>

        {/* 타임라인 + 메모 */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-gray-900">이력 타임라인 ({logs.length})</h3>
          <ul className="mt-3 space-y-2">
            {logs.length === 0 && <li className="text-xs text-gray-400">아직 이력이 없습니다.</li>}
            {logs.map((log) => (
              <li key={log.id} className="flex gap-2 text-xs">
                <span className="w-24 shrink-0 tabular-nums text-gray-400">{formatMonthDayTimeKst(log.created_at)}</span>
                <div className="min-w-0">
                  <span className="mr-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
                    {CS_LOG_ACTION_LABEL[log.action_type] ?? log.action_type}
                  </span>
                  <span className="text-gray-700">{log.note ?? ''}</span>
                  {log.actor_name && <span className="ml-1.5 text-gray-400">— {log.actor_name}</span>}
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 space-y-2 border-t border-gray-100 pt-3">
            <div className="flex gap-2">
              <input
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="처리 메모를 입력하세요"
                className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => addNote('')}
                className="rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
              >
                메모 추가
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => addNote('[취소·환불] ')}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                취소·환불 메모로 남기기
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => addNote('[고객 안내] ')}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                고객 안내 메모
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* 오른쪽: 빠른 조치 · 승인 게이트 · AI 초안 · 주문 */}
      <div className="space-y-5">
        {/* 빠른 조치 */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-gray-900">빠른 조치</h3>
          <p className="mt-1 text-[11px] leading-snug text-gray-500">
            발송보류는 미발송 주문만 가능합니다. 보류해제는 승인 카드로 요청하고 오늘 할 일에서 승인합니다.
          </p>
          <div className="mt-3 space-y-2">
            <label className="block text-xs font-medium text-gray-600">
              보류 사유
              <select value={holdReason} onChange={(e) => setHoldReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm">
                {CS_HOLD_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <input
              value={actionNote}
              onChange={(e) => setActionNote(e.target.value)}
              placeholder="조치 메모(선택)"
              className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction('hold')}
                className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                발송보류
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction('release_hold')}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                보류해제 요청
              </button>
            </div>
            {linkedOrder && (
              <p className="text-[11px] text-gray-500">
                연결 주문 상태: {ORDER_STATUS_LABEL[linkedOrder.status] ?? linkedOrder.status}
                {linkedOrder.hold_reason ? ` (보류 사유: ${linkedOrder.hold_reason})` : ''}
              </p>
            )}
          </div>
        </section>

        {/* 승인 게이트 */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-gray-900">3만 원 초과 환불 승인</h3>
          <p className="mt-1 text-[11px] leading-snug text-gray-500">
            환불 금액이 {CS_REFUND_APPROVAL_THRESHOLD.toLocaleString('ko-KR')}원을 초과하면 승인 카드(cs_refund)를 만들어 대표(admin)의 승인을 받아야 완료 처리됩니다.
          </p>
          <button
            type="button"
            disabled={busy || !isRefundApprovalRequired(currentRefund) || Boolean(pendingApproval)}
            onClick={requestRefundApproval}
            className="mt-3 w-full rounded-lg bg-red-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
          >
            {pendingApproval ? '승인 카드 대기 중' : `환불 승인 요청 (${currentRefund.toLocaleString('ko-KR')}원)`}
          </button>
          {!isRefundApprovalRequired(currentRefund) && (
            <p className="mt-1.5 text-[11px] text-gray-500">3만 원 이하 환불은 승인 없이 바로 완료할 수 있습니다.</p>
          )}
          <input
            value={approvalReason}
            onChange={(e) => setApprovalReason(e.target.value)}
            placeholder="승인 요청 사유(선택)"
            className="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
          />

          {approvals.length > 0 && (
            <ul className="mt-3 space-y-2 border-t border-gray-100 pt-3">
              {approvals.map((a) => {
                const canDecide =
                  a.status === 'pending' &&
                  currentUser.role === 'admin' &&
                  (!a.requested_by || a.requested_by !== currentUser.id)
                return (
                  <li key={a.id} className="rounded-xl bg-gray-50 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-gray-800">{approvalKindLabel(a.action_type)}</p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          a.status === 'approved'
                            ? 'bg-green-100 text-green-800'
                            : a.status === 'rejected'
                              ? 'bg-red-100 text-red-700'
                              : a.status === 'pending'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-gray-200 text-gray-600'
                        }`}
                      >
                        {APPROVAL_STATUS_LABEL[a.status] ?? a.status}
                      </span>
                    </div>
                    <p className="mt-1 text-gray-600">{a.reason}</p>
                    {a.decision_note && <p className="mt-0.5 text-gray-500">의견: {a.decision_note}</p>}
                    {a.status === 'pending' && (
                      <div className="mt-2">
                        {canDecide ? (
                          rejectingId === a.id ? (
                            <div className="flex gap-1.5">
                              <input
                                value={rejectNote}
                                onChange={(e) => setRejectNote(e.target.value)}
                                placeholder="반려 사유"
                                className="min-w-0 flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs"
                              />
                              <button type="button" disabled={busy} onClick={() => decideApproval(a.id, 'reject')} className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white">
                                반려 확정
                              </button>
                            </div>
                          ) : (
                            <div className="flex gap-1.5">
                              <button type="button" disabled={busy} onClick={() => decideApproval(a.id, 'approve')} className="rounded-lg bg-green-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-green-700">
                                승인
                              </button>
                              <button type="button" disabled={busy} onClick={() => setRejectingId(a.id)} className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-red-700">
                                반려
                              </button>
                            </div>
                          )
                        ) : (
                          <p className="text-[11px] text-gray-500">
                            {currentUser.role !== 'admin' ? '대표(admin) 권한만 승인할 수 있습니다.' : '요청자 본인은 승인할 수 없습니다.'}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* AI 답변 초안 */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-gray-900">AI 답변 초안</h3>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-600">자동 발송 없음</span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-gray-500">
            {ai.engine === 'template'
              ? '지금은 AI 키가 없어 8종 유형별 기본 템플릿으로 초안을 만듭니다. GROQ_API_KEY 또는 OPENAI_API_KEY 를 넣으면 실제 AI가 답변을 씁니다.'
              : `실제 AI 사용 중 — ${ai.engine} · ${ai.model}`}
          </p>
          <label className="mt-3 block text-xs font-medium text-gray-600">
            고객 문의
            <textarea
              value={inquiry}
              onChange={(e) => setInquiry(e.target.value)}
              rows={3}
              className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </label>
          <div className="mt-2 flex items-center gap-2">
            <select value={tone} onChange={(e) => setTone(e.target.value as 'polite' | 'firm')} className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-xs">
              <option value="polite">정중하게</option>
              <option value="firm">단호·간결하게</option>
            </select>
            <button
              type="button"
              disabled={drafting}
              onClick={generateDraft}
              className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {drafting ? '초안 생성 중...' : 'AI 답변 초안 생성'}
            </button>
          </div>
          {draftText && (
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-gray-600">{draftMeta || '답변 초안'}</p>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(draftText).then(
                      () => show('답변 초안을 복사했습니다.'),
                      () => show('복사 권한이 없으면 본문을 직접 선택해 복사해 주세요.', 'info'),
                    )
                  }}
                  className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                >
                  복사
                </button>
              </div>
              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={10}
                className="mt-1.5 block w-full whitespace-pre-wrap rounded-xl bg-gray-50 p-3 text-xs leading-relaxed text-gray-800"
              />
              {drafts.length > 0 && (
                <details className="mt-2 text-[11px] text-gray-500">
                  <summary className="cursor-pointer">저장된 초안 이력 {drafts.length}건</summary>
                  <ul className="mt-1 space-y-1">
                    {drafts.slice(0, 5).map((d) => (
                      <li key={d.id}>
                        <button type="button" onClick={() => setDraftText(d.draft_text ?? '')} className="text-left text-blue-700 underline">
                          {formatDateTimeKst(d.created_at ?? null)} 초안 불러오기
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </section>

        {/* 주문 연결 */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-gray-900">연결 주문</h3>
          {order && linkedOrder ? (
            <div className="mt-2 space-y-1.5 text-xs text-gray-700">
              <div className="flex items-center justify-between">
                <Link href={`/orders/${linkedOrder.id}`} className="font-semibold text-blue-700 hover:underline">
                  {linkedOrder.order_number}
                </Link>
                <button type="button" disabled={busy} onClick={() => linkOrder(null)} className="text-[11px] text-gray-500 underline">
                  연결 해제
                </button>
              </div>
              <p>상태: {ORDER_STATUS_LABEL[linkedOrder.status] ?? linkedOrder.status}</p>
              <p>수령인: {linkedOrder.receiver_name ?? '—'} · {linkedOrder.receiver_phone ?? '—'}</p>
              <p>주소: {linkedOrder.receiver_address ?? '—'}</p>
              <p>
                송장: {linkedOrder.carrier ? carrierLabel(linkedOrder.carrier) : '택배사 미지정'} {linkedOrder.tracking_number ?? ''}
              </p>
              <ul className="mt-1 list-disc pl-4">
                {order.items.map((item) => (
                  <li key={item.id}>
                    {item.product_name} × {item.quantity}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              <p className="text-[11px] text-gray-500">주문번호·고객명·연락처·송장번호로 주문을 찾아 연결합니다.</p>
              <div className="flex gap-1.5">
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void doSearchOrders()
                    }
                  }}
                  placeholder="주문번호 / 고객명 / 연락처 / 송장"
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs"
                />
                <button type="button" disabled={searching} onClick={() => void doSearchOrders()} className="rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                  검색
                </button>
              </div>
              {searchRows.length > 0 && (
                <ul className="space-y-1.5">
                  {searchRows.map((row) => (
                    <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 p-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-gray-800">{row.order_number}</p>
                        <p className="text-gray-500">
                          {row.receiver_name ?? row.customer_name ?? '수령인 없음'} · {ORDER_STATUS_LABEL[row.status as keyof typeof ORDER_STATUS_LABEL] ?? row.status}
                          {row.tracking_number ? ` · ${row.tracking_number}` : ''}
                        </p>
                      </div>
                      <button type="button" disabled={busy} onClick={() => linkOrder(row.id)} className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white">
                        연결
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
      <Toast toast={toast} />
    </div>
  )
}
