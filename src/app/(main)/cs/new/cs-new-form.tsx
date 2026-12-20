'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Toast, useToast } from '@/components/ui/toast'
import {
  CS_CATEGORIES,
  CS_CLAIM_TYPE_LABEL,
  CS_CLAIM_TYPES,
  CS_CHANNEL_LABEL,
  CS_CHANNELS,
  CS_PRIORITIES,
  CS_PRIORITY_LABEL,
  CS_REFUND_APPROVAL_THRESHOLD,
} from '@/lib/cs/constants'
import { kstDateTimeLocalToIso } from '@/lib/format/datetime'

/**
 * 신규 상담 등록 (빠른 수동 등록).
 * 주문번호를 정확히 적으면 주문을 자동으로 연결하고 수령인·연락처·송장·채널을 복사합니다.
 */
export function CsNewForm({ defaultOrderNumber = '' }: { defaultOrderNumber?: string }) {
  const router = useRouter()
  const { toast, show } = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [category, setCategory] = useState<string>('배송문의')
  const [priority, setPriority] = useState<string>('normal')
  const [channel, setChannel] = useState<string>('naver')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [orderNumber, setOrderNumber] = useState(defaultOrderNumber)
  const [assigneeName, setAssigneeName] = useState('')
  const [claimType, setClaimType] = useState('')
  const [claimReason, setClaimReason] = useState('')
  const [refundAmount, setRefundAmount] = useState('0')
  const [dueLocal, setDueLocal] = useState('')

  const inputClass =
    'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!title.trim()) {
      setError('제목을 입력해 주세요.')
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/web/cs/tickets', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          category,
          status: 'open',
          priority,
          channel,
          customer_name: customerName.trim() || null,
          customer_phone: customerPhone.trim() || null,
          order_number: orderNumber.trim() || null,
          assignee_name: assigneeName.trim() || null,
          claim_type: claimType || null,
          claim_reason: claimReason.trim() || null,
          refund_amount: Math.max(0, Math.floor(Number(refundAmount) || 0)),
          due_at: kstDateTimeLocalToIso(dueLocal) ?? undefined,
          actor_name: null,
        }),
      })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; data?: { ticket?: { id: string } }; error?: { message?: string } }
        | null
      if (!res.ok || !body?.ok) {
        setError(body?.error?.message ?? '상담을 등록하지 못했습니다')
        return
      }
      show('상담을 등록했습니다.')
      const id = body.data?.ticket?.id
      if (id) router.push(`/cs/${id}`)
      else router.push('/cs')
    } catch {
      setError('네트워크 오류로 등록하지 못했습니다')
    } finally {
      setBusy(false)
    }
  }

  const refund = Math.max(0, Math.floor(Number(refundAmount) || 0))

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div>
        <label htmlFor="cs-title" className="block text-xs font-medium text-gray-600">
          제목 *
        </label>
        <input id="cs-title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} className={inputClass} placeholder="예: 배송이 언제 출고되나요?" />
      </div>

      <div>
        <label htmlFor="cs-content" className="block text-xs font-medium text-gray-600">
          문의 내용
        </label>
        <textarea id="cs-content" value={content} onChange={(e) => setContent(e.target.value)} rows={5} maxLength={5000} className={inputClass} placeholder="고객이 남긴 문의 내용을 그대로 붙여넣으세요." />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-medium text-gray-600">
          분류
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
            {CS_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          우선순위
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className={inputClass}>
            {CS_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {CS_PRIORITY_LABEL[p]} (기본 마감 {p === 'urgent' ? '4' : p === 'high' ? '8' : p === 'low' ? '48' : '24'}시간)
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          채널
          <select value={channel} onChange={(e) => setChannel(e.target.value)} className={inputClass}>
            {CS_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {CS_CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-gray-600">
          주문번호 (정확히 적으면 주문 자동 연결)
          <input value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} className={inputClass} placeholder="주문번호" />
        </label>
        <label className="text-xs font-medium text-gray-600">
          담당자 (선택)
          <input value={assigneeName} onChange={(e) => setAssigneeName(e.target.value)} className={inputClass} placeholder="예: 나" />
        </label>
        <label className="text-xs font-medium text-gray-600">
          고객명
          <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className={inputClass} placeholder="비우면 주문의 수령인" />
        </label>
        <label className="text-xs font-medium text-gray-600">
          연락처
          <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className={inputClass} placeholder="비우면 주문의 연락처" />
        </label>
      </div>

      <div className="grid gap-3 rounded-xl bg-gray-50 p-3 sm:grid-cols-3">
        <label className="text-xs font-medium text-gray-600">
          클레임 유형 (선택)
          <select value={claimType} onChange={(e) => setClaimType(e.target.value)} className={inputClass}>
            <option value="">해당 없음</option>
            {CS_CLAIM_TYPES.map((c) => (
              <option key={c} value={c}>
                {CS_CLAIM_TYPE_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          환불 금액(원)
          <input type="number" min={0} value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs font-medium text-gray-600">
          응답 마감 시각 (비우면 우선순위 기본값)
          <input type="datetime-local" value={dueLocal} onChange={(e) => setDueLocal(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs font-medium text-gray-600 sm:col-span-3">
          클레임 사유 / 메모
          <input value={claimReason} onChange={(e) => setClaimReason(e.target.value)} className={inputClass} placeholder="예: 단순 변심, 파손 사진 확인 필요" />
        </label>
      </div>

      {refund > CS_REFUND_APPROVAL_THRESHOLD && (
        <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          환불 금액이 {CS_REFUND_APPROVAL_THRESHOLD.toLocaleString('ko-KR')}원을 초과합니다. 등록 후 티켓 상세에서 &quot;환불 승인 요청&quot;으로 승인 카드를
          만들고 대표 승인을 받아야 완료 처리할 수 있습니다.
        </p>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? '등록 중...' : '상담 등록'}
        </button>
        <Link href="/cs" className="inline-flex min-h-11 items-center rounded-xl border border-gray-300 bg-white px-4 text-sm text-gray-700 hover:bg-gray-50">
          취소
        </Link>
        <Link href="/cs/import" className="ml-auto text-xs font-medium text-blue-700 underline">
          여러 건은 문의 일괄 가져오기 →
        </Link>
      </div>
      <Toast toast={toast} />
    </form>
  )
}
