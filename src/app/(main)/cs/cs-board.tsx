'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Toast, useToast } from '@/components/ui/toast'
import {
  CS_CATEGORIES,
  CS_DUE_STYLE,
  CS_PRIORITY_LABEL,
  CS_PRIORITY_STYLE,
  CS_STATUS_LABEL,
  CS_STATUS_STYLE,
  csChannelLabel,
  csDueState,
  formatCsDueRemaining,
  isCsDoneStatus,
  isRefundApprovalRequired,
} from '@/lib/cs/constants'
import { formatMonthDayTimeKst } from '@/lib/format/datetime'
import type { CsTicket, CsTicketStatus } from '@/types/database'

const BATCH_STATUSES: CsTicketStatus[] = ['in_progress', 'waiting_customer', 'waiting_approval', 'resolved', 'closed']

/**
 * CS 티켓함 — 체크박스 선택 후 일괄 상태 변경/일괄 완료.
 * 3만 원 초과 환불 티켓은 승인 카드(cs_refund) 승인 전에는 완료로 바꾸지 않고 건너뜁니다(서버가 409/ skipped 로 알려 줌).
 */
export function CsBoard({ tickets }: { tickets: CsTicket[] }) {
  const router = useRouter()
  const { toast, show } = useToast()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [batchStatus, setBatchStatus] = useState<CsTicketStatus | ''>('')
  const [resolutionNote, setResolutionNote] = useState('')
  const [busy, setBusy] = useState(false)

  const allSelected = tickets.length > 0 && tickets.every((t) => selected.has(t.id))
  const needsNote = batchStatus !== '' && isCsDoneStatus(batchStatus)

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(tickets.map((t) => t.id)))
  }

  async function applyBatch() {
    if (selected.size === 0) {
      show('먼저 상담을 선택해 주세요', 'info')
      return
    }
    if (!batchStatus) {
      show('변경할 상태를 골라 주세요', 'info')
      return
    }
    if (needsNote && !resolutionNote.trim()) {
      show('완료·종결 처리에는 처리결과를 입력해 주세요', 'info')
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/web/cs/batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ids: [...selected],
          status: batchStatus,
          resolution_note: resolutionNote.trim() || undefined,
          actor_name: null,
        }),
      })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; data?: { updated: number; skipped: Array<{ reason: string; title: string }> }; error?: { message?: string } }
        | null
      if (!res.ok || !body?.ok) {
        show(body?.error?.message ?? '일괄 변경에 실패했습니다', 'error')
        return
      }
      const updated = body.data?.updated ?? 0
      const skipped = body.data?.skipped ?? []
      show(
        `일괄 처리 완료 — ${updated}건 변경${skipped.length > 0 ? ` · ${skipped.length}건 건너뜀 (${skipped[0]?.reason ?? ''})` : ''}`,
        skipped.length > 0 ? 'info' : 'success',
      )
      setSelected(new Set())
      setBatchStatus('')
      setResolutionNote('')
      router.refresh()
    } catch {
      show('네트워크 오류로 처리하지 못했습니다', 'error')
    } finally {
      setBusy(false)
    }
  }

  if (tickets.length === 0) {
    return (
      <div className="p-6 text-center text-sm text-gray-500">
        조건에 맞는 상담이 없습니다.{' '}
        <Link href="/cs" className="font-medium text-blue-700 hover:underline">
          필터 초기화
        </Link>
      </div>
    )
  }

  return (
    <div>
      {/* 일괄 처리 바 */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 bg-gray-50 px-3 py-2.5">
        <label className="flex items-center gap-1.5 text-xs text-gray-600">
          <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="전체 선택" className="h-4 w-4 rounded border-gray-300" />
          전체 선택
        </label>
        <span className="text-xs text-gray-500">선택 {selected.size}건</span>
        <select
          value={batchStatus}
          onChange={(e) => setBatchStatus(e.target.value as CsTicketStatus | '')}
          className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs"
          aria-label="일괄 상태"
        >
          <option value="">상태 선택…</option>
          {BATCH_STATUSES.map((s) => (
            <option key={s} value={s}>
              {CS_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        {needsNote && (
          <input
            value={resolutionNote}
            onChange={(e) => setResolutionNote(e.target.value)}
            placeholder="처리결과 (완료·종결 시 필수)"
            className="min-w-0 flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs sm:max-w-xs"
          />
        )}
        <button
          type="button"
          onClick={applyBatch}
          disabled={busy || selected.size === 0 || !batchStatus}
          className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-gray-800 disabled:bg-gray-200 disabled:text-gray-500"
        >
          {busy ? '처리 중...' : '일괄 적용'}
        </button>
      </div>

      <ul className="divide-y divide-gray-100">
        {tickets.map((t) => {
          const due = csDueState(t.due_at, t.status)
          const done = isCsDoneStatus(t.status)
          return (
            <li key={t.id} className="flex gap-3 px-3 py-3 sm:px-4">
              <input
                type="checkbox"
                checked={selected.has(t.id)}
                onChange={() => toggle(t.id)}
                aria-label={`${t.title} 선택`}
                className="mt-1 h-4 w-4 shrink-0 rounded border-gray-300"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <Link href={`/cs/${t.id}`} className="min-w-0 flex-1 text-sm font-semibold text-gray-900 hover:underline">
                    {t.title}
                  </Link>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${CS_STATUS_STYLE[t.status]}`}>
                    {CS_STATUS_LABEL[t.status]}
                  </span>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-700">{t.category}</span>
                  <span className={`rounded px-1.5 py-0.5 font-medium ${CS_PRIORITY_STYLE[t.priority]}`}>{CS_PRIORITY_LABEL[t.priority]}</span>
                  <span>{csChannelLabel(t.channel)}</span>
                  {t.order_number && <span>주문 {t.order_number}</span>}
                  {t.customer_name && <span>{t.customer_name}</span>}
                  {t.refund_amount > 0 && (
                    <span className={isRefundApprovalRequired(t.refund_amount) ? 'font-semibold text-red-700' : 'text-gray-600'}>
                      환불 {t.refund_amount.toLocaleString('ko-KR')}원{isRefundApprovalRequired(t.refund_amount) ? ' (승인 필요)' : ''}
                    </span>
                  )}
                  {t.assignee_name && <span>담당 {t.assignee_name}</span>}
                  <span className="text-gray-400">{formatMonthDayTimeKst(t.created_at)} 접수</span>
                </p>
                {!done && (
                  <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${CS_DUE_STYLE[due === 'done' ? 'normal' : due]}`}>
                    마감 {formatCsDueRemaining(t.due_at)}
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <Toast toast={toast} />
      {CS_CATEGORIES.length === 0 && null}
    </div>
  )
}
