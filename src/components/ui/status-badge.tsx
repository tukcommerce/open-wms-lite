import type { OrderStatus } from '@/types/database'

/**
 * 상태 배지 — 색을 한 곳에서 정한다.
 *
 * 화면마다 `bg-yellow-100`, `bg-amber-100`, `bg-indigo-100` 이 뒤섞여 같은 상태가
 * 다른 색으로 보이던 것을 통일했다. 단계가 올라갈수록 색이 진해진다:
 *   대기(회색) → 피킹(인디고) → 포장(파랑) → 출고(보라) → 완료(초록), 보류는 앰버.
 * 판정은 PASS(초록)·CHECK(앰버)·STOP(빨강) 하나로 고정한다.
 */

type Domain = 'order' | 'approval'

const STYLES: Record<Domain, Record<string, { label: string; className: string }>> = {
  order: {
    pending: { label: '대기', className: 'bg-gray-100 text-gray-700 ring-gray-200' },
    picking: { label: '피킹 중', className: 'bg-indigo-50 text-indigo-700 ring-indigo-200' },
    packing: { label: '포장 중', className: 'bg-blue-50 text-blue-700 ring-blue-200' },
    shipped: { label: '출고 완료', className: 'bg-violet-50 text-violet-700 ring-violet-200' },
    completed: { label: '완료', className: 'bg-green-50 text-green-700 ring-green-200' },
    hold: { label: '보류', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  },
  approval: {
    pending: { label: '대기', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
    approved: { label: '승인', className: 'bg-green-50 text-green-700 ring-green-200' },
    rejected: { label: '반려', className: 'bg-red-50 text-red-700 ring-red-200' },
    expired: { label: '만료', className: 'bg-slate-100 text-slate-600 ring-slate-200' },
  },
}

interface StatusBadgeProps {
  domain: Domain
  value: string | null | undefined
  /** 배지 옆에 덧붙일 짧은 설명(예: 남은 시간) */
  suffix?: string
}

export function StatusBadge({ domain, value, suffix }: StatusBadgeProps) {
  if (!value) {
    return <span className="text-xs text-gray-400">—</span>
  }
  const style = STYLES[domain][value]
  const label = style?.label ?? value
  const className = style?.className ?? 'bg-gray-100 text-gray-600 ring-gray-200'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      {label}
      {suffix && <span className="font-normal opacity-70">{suffix}</span>}
    </span>
  )
}

/** 기본 배지(주문 상태) — 타입이 좁혀지는 헬퍼. */
export const OrderStatusBadge = ({ value }: { value: OrderStatus }) => <StatusBadge domain="order" value={value} />
