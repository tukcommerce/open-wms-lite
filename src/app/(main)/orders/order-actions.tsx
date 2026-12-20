'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { OrderStatus } from '@/types/database'

const HOLDABLE: OrderStatus[] = ['pending', 'picking', 'packing']
const PRESETS = ['주소오류', '고객요청', '재고부족', '배송지연', '고객 확인 필요']

/**
 * 주문 행/상세의 보류·보류해제 요청 버튼.
 * · 보류는 즉시 실행(/api/web/orders/hold)
 * · 보류해제는 승인 카드(hold_release)를 만든다(/api/web/orders/hold/release) — 오늘 할 일에서 승인.
 */
export function OrderActions({
  orderId,
  status,
  compact = false,
}: {
  orderId: string
  status: OrderStatus
  compact?: boolean
}) {
  const router = useRouter()
  const [openHold, setOpenHold] = useState(false)
  const [reason, setReason] = useState('주소오류')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  async function post(url: string, body: Record<string, unknown>, okText: string) {
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: { message?: string } } | null
      if (!res.ok || !data?.ok) {
        setMessage({ tone: 'error', text: data?.error?.message ?? '처리하지 못했습니다' })
        return
      }
      setMessage({ tone: 'ok', text: okText })
      setOpenHold(false)
      router.refresh()
    } catch {
      setMessage({ tone: 'error', text: '네트워크 오류로 처리하지 못했습니다' })
    } finally {
      setBusy(false)
    }
  }

  const sizeClass = compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'

  if (status === 'hold') {
    return (
      <div className="flex flex-col items-start gap-1">
        <button
          type="button"
          disabled={busy}
          onClick={() => post('/api/web/orders/hold/release', { order_id: orderId, reason: '보류 해제 요청' }, '보류해제 승인 카드를 만들었습니다. 오늘 할 일에서 승인하면 원래 상태로 돌아갑니다.')}
          className={`rounded-lg border border-amber-300 bg-amber-50 font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50 ${sizeClass}`}
        >
          보류해제 요청
        </button>
        {message && <span className={`text-[11px] ${message.tone === 'ok' ? 'text-green-700' : 'text-red-700'}`}>{message.text}</span>}
      </div>
    )
  }

  if (!HOLDABLE.includes(status)) {
    return <span className="text-[11px] text-gray-400">—</span>
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => setOpenHold((v) => !v)}
        className={`rounded-lg border border-gray-300 bg-white font-medium text-gray-700 hover:bg-gray-50 ${sizeClass}`}
      >
        보류
      </button>
      {openHold && (
        <div className="w-56 rounded-xl border border-gray-200 bg-white p-2.5 shadow-lg">
          <p className="text-[11px] font-semibold text-gray-700">보류 사유</p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setReason(p)}
                className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ring-inset ${
                  reason === p ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-gray-600 ring-gray-300 hover:bg-gray-50'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            placeholder="사유 직접 입력"
          />
          <div className="mt-1.5 flex gap-1.5">
            <button
              type="button"
              disabled={busy || reason.trim().length < 2}
              onClick={() => post('/api/web/orders/hold', { order_id: orderId, reason: reason.trim() }, '주문을 보류했습니다.')}
              className="rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:bg-gray-200 disabled:text-gray-500"
            >
              {busy ? '처리 중...' : '보류 확정'}
            </button>
            <button type="button" onClick={() => setOpenHold(false)} className="rounded-lg px-2 py-1.5 text-[11px] text-gray-500 hover:bg-gray-100">
              취소
            </button>
          </div>
        </div>
      )}
      {message && <span className={`text-[11px] ${message.tone === 'ok' ? 'text-green-700' : 'text-red-700'}`}>{message.text}</span>}
    </div>
  )
}
