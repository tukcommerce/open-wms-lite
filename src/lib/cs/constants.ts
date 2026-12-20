import type {
  CsChannel,
  CsClaimType,
  CsReturnStatus,
  CsTicketCategory,
  CsTicketLogAction,
  CsTicketPriority,
  CsTicketStatus,
} from '@/types/database'

/**
 * CS 관리 모듈 공용 상수 — 화면(클라이언트)과 서버가 같은 라벨·순서·기준을 쓴다.
 *
 * 분류(category)는 이벗매니저의 단일 유형 목록(13종)을 WMS 운영에 맞게 8종으로 정리한
 * 값이다. 상태(status)·담당자(assignee)와 직교 축으로 둔다.
 */

export const CS_CATEGORIES: readonly CsTicketCategory[] = [
  '배송문의',
  '반품',
  '교환',
  '환불',
  '상품문의',
  '파손오배송',
  '취소',
  '기타',
] as const

export const CS_STATUSES: readonly CsTicketStatus[] = [
  'open',
  'in_progress',
  'waiting_customer',
  'waiting_approval',
  'resolved',
  'closed',
] as const

export const CS_PRIORITIES: readonly CsTicketPriority[] = ['low', 'normal', 'high', 'urgent'] as const

/** 아직 끝나지 않은(마감 시계·레이더 대상) 상태 — resolved·closed 제외. */
export const ACTIVE_CS_STATUSES: readonly CsTicketStatus[] = [
  'open',
  'in_progress',
  'waiting_customer',
  'waiting_approval',
] as const

export const CS_CHANNELS: readonly CsChannel[] = [
  'naver',
  'coupang',
  '11st',
  'gmarket',
  'auction',
  'cafe24',
  'esm',
  'other',
  'manual',
  'etc',
] as const

export const CS_CLAIM_TYPES: readonly CsClaimType[] = [
  'return',
  'exchange',
  'refund',
  'cancel',
  'missing',
  'damaged',
  'other',
] as const

export const CS_RETURN_STATUSES: readonly CsReturnStatus[] = [
  'none',
  'requested',
  'collected',
  'in_transit',
  'received',
  'inspected',
  'refunded',
  'rejected',
] as const

/** 이 금액을 **초과**하면 환불(resolved/closed 전환)에 대표 승인 카드가 필요하다. */
export const CS_REFUND_APPROVAL_THRESHOLD = 30_000

export const CS_STATUS_LABEL: Record<CsTicketStatus, string> = {
  open: '미처리',
  in_progress: '처리중',
  waiting_customer: '고객회신대기',
  waiting_approval: '승인대기',
  resolved: '완료',
  closed: '종결',
}

/** 상태 배지 색 — components/ui/status-badge.tsx 의 cs 도메인과 같은 값. */
export const CS_STATUS_STYLE: Record<CsTicketStatus, string> = {
  open: 'bg-amber-50 text-amber-800 ring-amber-200',
  in_progress: 'bg-blue-50 text-blue-700 ring-blue-200',
  waiting_customer: 'bg-violet-50 text-violet-700 ring-violet-200',
  waiting_approval: 'bg-orange-50 text-orange-800 ring-orange-200',
  resolved: 'bg-green-50 text-green-700 ring-green-200',
  closed: 'bg-slate-100 text-slate-600 ring-slate-200',
}

export const CS_PRIORITY_LABEL: Record<CsTicketPriority, string> = {
  low: '낮음',
  normal: '보통',
  high: '높음',
  urgent: '긴급',
}

export const CS_PRIORITY_STYLE: Record<CsTicketPriority, string> = {
  low: 'bg-gray-100 text-gray-600',
  normal: 'bg-gray-100 text-gray-700',
  high: 'bg-amber-100 text-amber-800',
  urgent: 'bg-red-100 text-red-700',
}

export const CS_CHANNEL_LABEL: Record<CsChannel, string> = {
  naver: '스마트스토어',
  coupang: '쿠팡',
  '11st': '11번가',
  gmarket: '지마켓',
  auction: '옥션',
  cafe24: '카페24',
  esm: 'ESM',
  other: '기타',
  manual: '수동',
  etc: '미지정',
}

export const CS_CLAIM_TYPE_LABEL: Record<CsClaimType, string> = {
  return: '반품',
  exchange: '교환',
  refund: '환불',
  cancel: '취소',
  missing: '누락',
  damaged: '파손',
  other: '기타',
}

export const CS_RETURN_STATUS_LABEL: Record<CsReturnStatus, string> = {
  none: '해당 없음',
  requested: '회수 요청',
  collected: '회수 완료',
  in_transit: '반송 이동중',
  received: '반품 입고',
  inspected: '검수 완료',
  refunded: '환불 완료',
  rejected: '반품 거절',
}

export const CS_LOG_ACTION_LABEL: Record<CsTicketLogAction, string> = {
  created: '상담 등록',
  status_change: '상태 변경',
  category_change: '분류 변경',
  assignee_change: '담당자 변경',
  note: '메모',
  order_link: '주문 연결',
  order_unlink: '주문 연결 해제',
  return_update: '반품/교환 추적',
  refund_update: '환불 금액 변경',
  approval_requested: '승인 요청',
  approval_approved: '승인 완료',
  approval_rejected: '승인 반려',
  ai_draft: 'AI 답변 초안',
  batch_update: '일괄 변경',
  reopened: '재처리',
  due_change: '마감시각 변경',
  action_hold: '발송보류 조치',
  action_release_hold: '보류해제 조치',
}

// ---------------------------------------------------------------------------
// CS 빠른 조치 명령 (1단계: 발송보류 · 보류해제)
// ---------------------------------------------------------------------------

/** CS 조치 명령 2종 — hold · release_hold. */
export const CS_ACTIONS = ['hold', 'release_hold'] as const
export type CsActionKind = (typeof CS_ACTIONS)[number]

export const CS_ACTION_LABEL: Record<CsActionKind, string> = {
  hold: '발송보류',
  release_hold: '보류해제',
}

export const CS_ACTION_DESCRIPTION: Record<CsActionKind, string> = {
  hold: '미발송(pending·picking·packing) 주문만 보류로 전환합니다. 출고완료 건은 차단됩니다.',
  release_hold: '보류(hold) 주문의 해제를 승인 카드(hold_release)로 요청합니다. 오늘 할 일의 승인 대기에서 승인하면 원래 상태로 돌아갑니다.',
}

/** 발송보류 사유 프리셋 */
export const CS_HOLD_REASONS = ['주소오류', '재고부족', '고객요청', '파손확인', '배송지연', '오배송확인', '기타'] as const

/** 조치 → cs_ticket_logs.action_type. */
export const CS_ACTION_LOG_TYPE: Record<CsActionKind, CsTicketLogAction> = {
  hold: 'action_hold',
  release_hold: 'action_release_hold',
}

// ---------------------------------------------------------------------------
// P0 — 마감 시계(due_at · SLA)
// ---------------------------------------------------------------------------

/** 마감 임박 기준 — 마감 4시간 이내면 '임박'. */
export const CS_DUE_SOON_HOURS = 4

/** 등록 시 우선순위 기준 기본 마감 시간(긴급 4h·높음 8h·보통 24h·낮음 48h). */
export const CS_DUE_DEFAULT_HOURS: Record<CsTicketPriority, number> = {
  urgent: 4,
  high: 8,
  normal: 24,
  low: 48,
}

/** 우선순위 기준 기본 마감 시각(ISO). */
export function computeCsDueAt(priority: CsTicketPriority | null | undefined, from: Date = new Date()): string {
  const hours = CS_DUE_DEFAULT_HOURS[priority ?? 'normal'] ?? CS_DUE_DEFAULT_HOURS.normal
  return new Date(from.getTime() + hours * 3_600_000).toISOString()
}

export type CsDueState = 'done' | 'overdue' | 'soon' | 'normal'

/** 마감 상태 — 완료(resolved/closed)는 'done', 지났으면 'overdue', 4시간 이내면 'soon'. */
export function csDueState(
  dueAt: string | null | undefined,
  status: string,
  now: Date = new Date(),
): CsDueState {
  if (isCsDoneStatus(status)) return 'done'
  if (!dueAt) return 'normal'
  const due = new Date(dueAt).getTime()
  if (Number.isNaN(due)) return 'normal'
  if (due < now.getTime()) return 'overdue'
  if (due - now.getTime() <= CS_DUE_SOON_HOURS * 3_600_000) return 'soon'
  return 'normal'
}

/** "2시간 10분 초과" / "45분 남음" / "1일 3시간 남음". */
export function formatCsDueRemaining(dueAt: string | null | undefined, now: Date = new Date()): string {
  if (!dueAt) return '마감 없음'
  const due = new Date(dueAt).getTime()
  if (Number.isNaN(due)) return '마감 없음'
  const diff = due - now.getTime()
  const abs = Math.abs(diff)
  const minutes = Math.floor(abs / 60_000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  let span: string
  if (days > 0) span = hours > 0 ? `${days}일 ${hours}시간` : `${days}일`
  else if (hours > 0) span = mins > 0 ? `${hours}시간 ${mins}분` : `${hours}시간`
  else span = `${Math.max(mins, 1)}분`
  return diff < 0 ? `${span} 초과` : `${span} 남음`
}

/** 마감 배지 색 — overdue=빨강, soon=주황, normal=회색. */
export const CS_DUE_STYLE: Record<Exclude<CsDueState, 'done'>, string> = {
  overdue: 'bg-red-100 text-red-800 ring-red-200',
  soon: 'bg-amber-100 text-amber-900 ring-amber-200',
  normal: 'bg-gray-100 text-gray-600 ring-gray-200',
}

export const CS_DUE_STATE_LABEL: Record<CsDueState, string> = {
  done: '완료',
  overdue: '기한 초과',
  soon: '마감 임박',
  normal: '진행 중',
}

export function csStatusLabel(status: string): string {
  return CS_STATUS_LABEL[status as CsTicketStatus] ?? status
}

export function csChannelLabel(channel: string | null | undefined): string {
  if (!channel) return '미지정'
  return CS_CHANNEL_LABEL[channel as CsChannel] ?? channel
}

/** 30,000원 초과 환불인가 — 승인 카드(cs_refund)가 필요한지. */
export function isRefundApprovalRequired(amount: number | null | undefined): boolean {
  return Number(amount ?? 0) > CS_REFUND_APPROVAL_THRESHOLD
}

/** 티켓 상태가 "끝난 상태"인지. KPI 완료(resolved + closed)에 쓴다. */
export function isCsDoneStatus(status: string): boolean {
  return status === 'resolved' || status === 'closed'
}

/** 주문 채널(orders.channel) → CS 채널 값. 모르는 값은 etc. */
export function normalizeCsChannel(channel: string | null | undefined): CsChannel {
  if (!channel) return 'etc'
  if ((CS_CHANNELS as readonly string[]).includes(channel)) return channel as CsChannel
  if (channel === 'smartstore' || channel === 'shopby') return 'naver'
  if (channel === 'gmarket_auction') return 'esm'
  return 'other'
}
