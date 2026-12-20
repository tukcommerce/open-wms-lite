'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export interface ApprovalQueueItem {
  id: string
  action_type: 'hold_release' | 'cs_refund' | 'cs_exception'
  action_label: string
  reason: string
  target_label: string
  target_id: string | null
  amount: number | null
  requester_label: string
  expires_at: string
  time_left: string
  can_decide: boolean
  capability_message: string
  diff: Array<{ label: string; before: string; after: string }>
  ticket_id?: string | null
}

/**
 * 승인 대기 카드 목록 — 오늘 할 일·CS 관리에서 공용.
 * 3만 원 초과 환불(cs_refund) · 예외 보상(cs_exception) · 보류 해제(hold_release)를 1탭으로 승인/반려한다.
 */
export function ApprovalQueue({ items }: { items: ApprovalQueueItem[] }) {
  const router = useRouter()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  async function decide(id: string, decision: 'approve' | 'reject', decisionNote?: string) {
    setBusyId(id)
    setMessage(null)
    try {
      const res = await fetch(`/api/web/approvals/${id}/decide`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision, decision_note: decisionNote ?? null }),
      })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: { message?: string } }
        | null
      if (!res.ok || !body?.ok) {
        setMessage({ tone: 'error', text: body?.error?.message ?? '처리하지 못했습니다' })
        return
      }
      setMessage({
        tone: 'ok',
        text: decision === 'approve' ? '승인했습니다. 티켓·주문에 바로 반영되었습니다.' : '반려했습니다.',
      })
      setRejectingId(null)
      setNote('')
      router.refresh()
    } catch {
      setMessage({ tone: 'error', text: '네트워크 오류로 처리하지 못했습니다' })
    } finally {
      setBusyId(null)
    }
  }

  if (items.length === 0) {
    return <p className="text-sm text-gray-500">대기 중인 승인 카드가 없습니다.</p>
  }

  return (
    <div className="space-y-2">
      {message && (
        <p
          role="status"
          className={`rounded-lg px-3 py-2 text-xs ${
            message.tone === 'ok' ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'
          }`}
        >
          {message.text}
        </p>
      )}
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900">
                  {item.action_label}
                  {item.amount !== null ? ` · ${item.amount.toLocaleString('ko-KR')}원` : ''}
                </p>
                <p className="mt-0.5 text-xs text-gray-700">{item.target_label}</p>
                <p className="mt-0.5 text-xs text-gray-600">{item.reason}</p>
                <p className="mt-1 text-[11px] text-gray-500">
                  요청: {item.requester_label} · 남은 시간 {item.time_left}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {item.can_decide ? (
                  <>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => decide(item.id, 'approve')}
                      className="rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                    >
                      승인
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => {
                        setRejectingId(rejectingId === item.id ? null : item.id)
                        setNote('')
                      }}
                      className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      반려
                    </button>
                  </>
                ) : (
                  <span className="max-w-[180px] text-right text-[11px] text-gray-500" title={item.capability_message}>
                    {item.capability_message}
                  </span>
                )}
              </div>
            </div>

            {item.diff.length > 0 && (
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-white/70 px-3 py-2 text-[11px] sm:w-auto">
                {item.diff.map((row, idx) => (
                  <div key={`${item.id}-${idx}`} className="contents">
                    <dt className="text-gray-500">{row.label}</dt>
                    <dd className="text-gray-800">
                      {row.before} → <span className="font-semibold">{row.after}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            {rejectingId === item.id && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="반려 사유를 입력하세요 (필수)"
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <button
                  type="button"
                  disabled={busyId === item.id || note.trim().length === 0}
                  onClick={() => decide(item.id, 'reject', note.trim())}
                  className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-500"
                >
                  반려 확정
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
