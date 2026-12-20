import type { OrderStatus } from '@/types/database'

/** 화면 공통 한글 라벨 — 주문 상태. */

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: '대기',
  picking: '피킹 중',
  packing: '포장 중',
  shipped: '출고 완료',
  completed: '완료',
  hold: '보류',
}

export const ORDER_STATUS_STYLE: Record<OrderStatus, string> = {
  pending: 'bg-gray-100 text-gray-700',
  picking: 'bg-indigo-100 text-indigo-800',
  packing: 'bg-blue-100 text-blue-800',
  shipped: 'bg-purple-100 text-purple-800',
  completed: 'bg-green-100 text-green-800',
  hold: 'bg-amber-100 text-amber-900',
}

/** 보류할 수 있는 주문 상태 — `src/app/api/agent/_lib/order-actions.ts` 의 HOLDABLE 과 같다. */
export const HOLDABLE_STATUSES: readonly OrderStatus[] = ['pending', 'picking', 'packing']

/** 필터 칩 순서 — 전체 → 대기 → 피킹 → 포장 → 출고 → 완료 → 보류. */
export const ORDER_FILTERS: Array<{ key: 'all' | OrderStatus; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'pending', label: ORDER_STATUS_LABEL.pending },
  { key: 'picking', label: ORDER_STATUS_LABEL.picking },
  { key: 'packing', label: ORDER_STATUS_LABEL.packing },
  { key: 'shipped', label: ORDER_STATUS_LABEL.shipped },
  { key: 'completed', label: ORDER_STATUS_LABEL.completed },
  { key: 'hold', label: ORDER_STATUS_LABEL.hold },
]

const CARRIER_NAMES: Record<string, string> = {
  cj: 'CJ대한통운',
  hanjin: '한진택배',
  lotte: '롯데택배',
  epost: '우체국택배',
  logen: '로젠택배',
  kyg: '경동택배',
  hde: '합동택배',
  cvs: 'CVS 편의점택배',
  etc: '기타택배',
}

/** 택배사 코드 → 이름. 모르는 코드는 코드 그대로. */
export function carrierLabel(code: string | null | undefined): string {
  if (!code) return '미지정'
  return CARRIER_NAMES[code.toLowerCase()] ?? code
}
