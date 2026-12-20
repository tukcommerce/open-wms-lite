import type { Actor } from '../../agent/_lib/actor'
import {
  APPROVER_ROLES,
  decideApproval,
  expireStaleApprovals,
  type DecideResult,
} from '../../agent/_lib/approvals'
import { ApiError, dbError } from '../../agent/_lib/errors'
import { ORDER_STATUS_LABEL, carrierLabel } from '@/lib/labels'
import { CS_CLAIM_TYPE_LABEL, CS_STATUS_LABEL } from '@/lib/cs/constants'
import type { AgentApproval, AgentApprovalAction, AgentApprovalStatus, Role } from '@/types/database'

/**
 * 승인 카드 소비 화면용 서버 로직 (세션 인증).
 *
 * 지금까지 승인 카드는 `POST /api/agent/approvals` 로 **생성만** 되고, 조회·승인은
 * Bearer 토큰을 가진 앱(안드로이드·MCP)에서만 가능했다. 웹 화면에서는 쌓이기만 했다.
 * 이 모듈이 쿠키 세션 사용자용 조회(보드)와 1탭 결정을 제공한다.
 *
 * 결정 로직 자체는 `_lib/approvals.ts` 의 `decideApproval` 을 그대로 쓴다 —
 * 업무 분리(요청자≠승인자), 역할표(APPROVER_ROLES), 만료, 승인 시 즉시 실행,
 * 감사 기록이 REST·MCP·웹에서 모두 같아야 한다. 여기서는 **할 수 있는지/없는지**를
 * 화면이 미리 알 수 있게 계산해 줄 뿐이다.
 */

export const APPROVAL_ACTION_LABEL: Record<AgentApprovalAction, string> = {
  hold_release: '보류 해제',
  cs_refund: 'CS 환불 승인 (3만 원 초과)',
  cs_exception: 'CS 예외 보상 승인',
}

export const APPROVAL_STATUS_LABEL: Record<AgentApprovalStatus, string> = {
  pending: '대기',
  approved: '승인',
  rejected: '반려',
  expired: '만료',
}

export type DecideBlockReason = 'OK' | 'DECIDED' | 'EXPIRED' | 'SELF' | 'ROLE' | 'NO_USER'

export interface ApprovalCapability {
  can_decide: boolean
  reason: DecideBlockReason
  message: string
  required_roles: readonly Role[]
  /** 반려에 의견이 필요한지(정책: 반려는 사유 필수). */
  reject_requires_note: boolean
}

export interface ActorIdentity {
  userId: string | null
  role: Role
}

/**
 * 이 사람이 이 카드를 지금 결정할 수 있는가 — `decideApproval` 과 **같은 규칙**을
 * 화면용으로 먼저 계산한다(서버가 최종 판단은 다시 한다).
 */
export function approvalCapability(
  approval: Pick<AgentApproval, 'status' | 'expires_at' | 'requested_by' | 'action_type' | 'previous_state'>,
  actor: ActorIdentity,
  now: Date = new Date(),
): ApprovalCapability {
  const required = APPROVER_ROLES[approval.action_type] ?? []
  const base = { required_roles: required, reject_requires_note: true }

  if (!actor.userId) {
    return {
      ...base,
      can_decide: false,
      reason: 'NO_USER',
      message: '사람만 승인할 수 있습니다(서비스 토큰 불가)',
    }
  }
  if (approval.status !== 'pending') {
    const label = APPROVAL_STATUS_LABEL[approval.status] ?? approval.status
    return { ...base, can_decide: false, reason: 'DECIDED', message: `이미 ${label} 처리된 카드입니다` }
  }
  if (new Date(approval.expires_at).getTime() <= now.getTime()) {
    return { ...base, can_decide: false, reason: 'EXPIRED', message: '유효 시간이 지났습니다. 새로 요청하세요' }
  }
  if (approval.requested_by && approval.requested_by === actor.userId) {
    return { ...base, can_decide: false, reason: 'SELF', message: '요청자 본인은 승인·반려할 수 없습니다(업무 분리)' }
  }
  if (!required.includes(actor.role)) {
    return {
      ...base,
      can_decide: false,
      reason: 'ROLE',
      message: `이 작업은 ${required.map((r) => (r === 'admin' ? '대표' : '운영자')).join('·')} 권한이 필요합니다`,
    }
  }
  if (requestedVia(approval.previous_state) === 'web') {
    // 웹 화면(쿠키 세션)에서 만든 카드는 요청자가 시스템으로 적재된다 — 단일 관리자 환경에서
    // 운영자 본인이 1탭으로 처리할 수 있다. MCP·에이전트 카드는 위 SELF 규칙을 그대로 탄다.
    return {
      ...base,
      can_decide: true,
      reason: 'OK',
      message: '웹 화면에서 만든 요청입니다 — 1탭으로 승인·반려할 수 있습니다',
    }
  }
  return { ...base, can_decide: true, reason: 'OK', message: '승인하거나 반려할 수 있습니다' }
}

/** `previous_state.meta.requested_via` — 카드를 만든 경로(web|agent|mcp). */
export function requestedVia(previousState: unknown): 'web' | 'agent' | 'mcp' | null {
  if (!previousState || typeof previousState !== 'object') return null
  const meta = (previousState as Record<string, unknown>).meta
  if (!meta || typeof meta !== 'object') return null
  const via = (meta as Record<string, unknown>).requested_via
  return via === 'web' || via === 'agent' || via === 'mcp' ? via : null
}

export interface DiffRow {
  label: string
  before: string
  after: string
}

const FIELD_LABEL: Record<string, string> = {
  sku: 'SKU',
  product_name: '상품',
  location: '위치',
  lot_number: 'LOT',
  expiry_date: '유통기한',
  onhand_stock: '현재고',
  quantity: '가용재고',
  pick_stock: '피킹존',
  delta: '변경량',
  order_number: '주문번호',
  status: '상태',
  order_status: '주문 상태',
  shipment_status: '송장 상태',
  asn_status: '입고 상태',
  receiver_name: '수취인',
  receiver: '수취인',
  tracking_number: '송장번호',
  order_tracking_number: '주문에 등록된 송장',
  held_from_status: '보류 전 상태',
  hold_reason: '보류 사유',
  held_at: '보류 시각',
  carrier: '택배사',
  amount: '금액',
  total_qty: '총 수량',
  reason: '사유',
  ticket_title: '상담',
  request_amount: '요청 금액',
  exception_amount: '보상 금액',
  claim_type: '클레임 유형',
  claim_reason: '클레임 사유',
  refund_amount: '환불 금액',
  customer_name: '고객',
  note: '메모',
}

/** 승인 카드에서 **감추는** 키 — 사람이 판단할 값이 아니라 내부 식별자다(QA P2 #3). */
const HIDDEN_KEYS = new Set([
  'inventory_id',
  'order_id',
  'shipment_id',
  'product_id',
  'asn_id',
  'asn_item_id',
  'target_id',
  'id',
  'meta',
  'next',
  'ticket_id',
])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 상태 코드(packing·draft·hold…) → 한국어. 주문·입고·송장 상태를 한 표에서 찾는다. */
const STATUS_LABEL_ALL: Record<string, string> = {
  ...ORDER_STATUS_LABEL,
  ...CS_STATUS_LABEL,
  draft: '초안(미발행)',
  confirmed: '발행 완료',
  voided: '취소됨',
  active: '진행 중',
  cancelled: '취소',
  pending_approval: '승인 대기',
}

/** 값 하나를 화면 문구로. 숨길 값이면 null. */
function show(key: string, value: unknown): string | null {
  if (HIDDEN_KEYS.has(key)) return null
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? '예' : '아니오'
  if (typeof value === 'number') return value.toLocaleString('ko-KR')
  if (typeof value === 'object') return null
  const text = String(value)
  if (UUID_RE.test(text)) return null
  if (key === 'carrier') return carrierLabel(text)
  if (key === 'claim_type') return CS_CLAIM_TYPE_LABEL[text as keyof typeof CS_CLAIM_TYPE_LABEL] ?? text
  if (key === 'status' || key.endsWith('_status')) return STATUS_LABEL_ALL[text] ?? text
  return text
}

/**
 * 승인자가 판단할 diff — `previous_state`(요청 시점 값)와 `payload`(하려는 일)를
 * 한 줄씩 "이전 → 이후" 로 만든다. adjust_stock 은 expected_after 를 쓴다.
 */
export function approvalDiff(approval: Pick<AgentApproval, 'action_type' | 'payload' | 'previous_state'>): DiffRow[] {
  const payload = (approval.payload ?? {}) as Record<string, unknown>
  const prev = (approval.previous_state ?? {}) as Record<string, unknown>
  const rows: DiffRow[] = []

  const push = (key: string, before: unknown, after: unknown) => {
    if (HIDDEN_KEYS.has(key)) return
    // 값이 없고 라벨도 없으면(내부 키) 숨긴다.
    if (!FIELD_LABEL[key] && before === null && after === null) return
    rows.push({ label: FIELD_LABEL[key] ?? key, before: show(key, before) ?? '—', after: show(key, after) ?? '—' })
  }

  if (approval.action_type === 'hold_release') {
    push('order_number', prev.order_number, prev.order_number)
    // 보류 해제는 'hold' → 보류 전 상태(held_from_status) 로 돌아간다.
    push('status', 'hold', prev.held_from_status)
    push('hold_reason', prev.hold_reason, null)
    return rows
  }

  // Phase 4·5 — 각 모듈이 남긴 previous_state 모양을 그대로 보여 준다.
  for (const [key, value] of Object.entries(prev)) {
    if (key === 'expected_after') continue
    if (value === null || typeof value === 'object') continue
    push(key, value, payload[key] ?? value)
  }
  for (const [key, value] of Object.entries(payload)) {
    if (prev[key] !== undefined) continue
    if (value === null || typeof value === 'object') continue
    push(key, null, value)
  }
  return rows
}

export interface ApprovalCard {
  id: string
  action_type: AgentApprovalAction
  action_label: string
  status: AgentApprovalStatus
  status_label: string
  reason: string
  target_type: string
  target_id: string | null
  target_label: string
  requested_by: string | null
  /** 카드를 만든 경로 — web 이면 단일 관리자도 본인 승인 가능. */
  requested_via: 'web' | 'agent' | 'mcp' | null
  requester_label: string
  decided_by: string | null
  decider_label: string | null
  decision_note: string | null
  expires_at: string
  expires_in_seconds: number
  created_at: string
  decided_at: string | null
  executed_at: string | null
  execution_ok: boolean | null
  execution_message: string | null
  diff: DiffRow[]
  capability: ApprovalCapability
}

function targetLabel(row: Pick<AgentApproval, 'target_type' | 'previous_state' | 'payload'>): string {
  const prev = (row.previous_state ?? {}) as Record<string, unknown>
  const payload = (row.payload ?? {}) as Record<string, unknown>
  if (prev.ticket_title) {
    return row.target_type === 'cs_ticket'
      ? `CS · ${String(prev.ticket_title)}`
      : `상담 · ${String(prev.ticket_title)}`
  }
  if (prev.order_number) return `주문 ${String(prev.order_number)}`
  if (prev.sku) return `${String(prev.sku)} · ${String(prev.product_name ?? '')}`.trim()
  if (payload.order_number) return `주문 ${String(payload.order_number)}`
  if (payload.sku) return String(payload.sku)
  return ''
}

function executionSummary(result: Record<string, unknown> | null): { ok: boolean | null; message: string | null } {
  if (!result) return { ok: null, message: null }
  const ok = typeof result.ok === 'boolean' ? result.ok : null
  if (ok === false) {
    const message = typeof result.message === 'string' ? result.message : '실행에 실패했습니다'
    return { ok, message }
  }
  return { ok: true, message: null }
}

export interface ApprovalBoard {
  user_id: string | null
  role: Role
  pending: ApprovalCard[]
  decided: ApprovalCard[]
  counts: { pending: number; decidable: number; approved_today: number; rejected_today: number; expired_now: number }
  permissions: Record<AgentApprovalAction, readonly Role[]>
  generated_at: string
}

interface ProfileRow {
  id: string
  full_name: string | null
  email: string | null
}

/** 같은 창고의 승인 카드 전부(대기 + 최근 결정)를 화면용으로 만든다. */
export async function approvalBoard(actor: Actor, now: Date = new Date()): Promise<ApprovalBoard> {
  const expired_now = await expireStaleApprovals(actor, now)

  const { data, error } = await actor.supabase
    .from('agent_approvals')
    .select('*')
    .eq('warehouse_id', actor.warehouseId)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw dbError('승인 목록 조회', error)

  const rows = (data ?? []) as AgentApproval[]

  const userIds = Array.from(
    new Set(rows.flatMap((r) => [r.requested_by, r.decided_by]).filter((id): id is string => Boolean(id))),
  )
  let names = new Map<string, ProfileRow>()
  if (userIds.length > 0) {
    const { data: profiles } = await actor.supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('id', userIds)
    names = new Map(((profiles ?? []) as ProfileRow[]).map((p) => [p.id, p]))
  }
  const personLabel = (id: string | null): string => {
    if (!id) return '자동(무인 에이전트)'
    const row = names.get(id)
    return row?.full_name || row?.email || id.slice(0, 8)
  }

  /** 요청자 표기 — 웹 화면에서 만든 카드는 "시스템"이 아니라 운영자가 만든 것으로 읽히게. */
  const cardRequesterLabel = (row: AgentApproval): string => {
    if (requestedVia(row.previous_state) !== 'web') return personLabel(row.requested_by)
    const meta = ((row.previous_state ?? {}) as Record<string, unknown>).meta as
      | { requested_by_user_id?: string; requested_by_label?: string }
      | undefined
    const who = meta?.requested_by_label || personLabel(meta?.requested_by_user_id ?? null)
    return who && who !== '자동(무인 에이전트)' ? `웹 화면 · ${who}` : '웹 화면(운영자 요청)'
  }

  const toCard = (row: AgentApproval): ApprovalCard => {
    const execution = executionSummary(row.execution_result)
    return {
      id: row.id,
      action_type: row.action_type,
      action_label: APPROVAL_ACTION_LABEL[row.action_type] ?? row.action_type,
      status: row.status,
      status_label: APPROVAL_STATUS_LABEL[row.status] ?? row.status,
      reason: row.reason,
      target_type: row.target_type,
      target_id: row.target_id,
      target_label: targetLabel(row),
      requested_by: row.requested_by,
      requested_via: requestedVia(row.previous_state),
      requester_label: cardRequesterLabel(row),
      decided_by: row.decided_by,
      decider_label: row.decided_by ? personLabel(row.decided_by) : null,
      decision_note: row.decision_note,
      expires_at: row.expires_at,
      expires_in_seconds: Math.max(0, Math.round((new Date(row.expires_at).getTime() - now.getTime()) / 1000)),
      created_at: row.created_at,
      decided_at: row.decided_at,
      executed_at: row.executed_at,
      execution_ok: execution.ok,
      execution_message: execution.message,
      diff: approvalDiff(row),
      capability: approvalCapability(row, { userId: actor.user.id, role: actor.role }, now),
    }
  }

  const cards = rows.map(toCard)
  const pending = cards
    .filter((c) => c.status === 'pending')
    .sort((a, b) => a.expires_in_seconds - b.expires_in_seconds)
  const decided = cards.filter((c) => c.status !== 'pending')

  const startOfDay = new Date(now)
  startOfDay.setHours(0, 0, 0, 0)
  const decidedToday = (status: AgentApprovalStatus) =>
    decided.filter((c) => c.status === status && c.decided_at && new Date(c.decided_at) >= startOfDay).length

  return {
    user_id: actor.user.id,
    role: actor.role,
    pending,
    decided,
    counts: {
      pending: pending.length,
      decidable: pending.filter((c) => c.capability.can_decide).length,
      approved_today: decidedToday('approved'),
      rejected_today: decidedToday('rejected'),
      expired_now,
    },
    permissions: APPROVER_ROLES,
    generated_at: now.toISOString(),
  }
}

export interface SessionDecideInput {
  approvalId: string
  decision: 'approve' | 'reject'
  note?: string | null
}

/**
 * 세션 사용자의 1탭 결정. 규칙 위반은 ApiError 로 그대로 올린다
 * (403 SELF_APPROVAL / FORBIDDEN_APPROVER / 409 APPROVAL_EXPIRED …).
 */
export async function decideAsSessionUser(actor: Actor, input: SessionDecideInput): Promise<DecideResult> {
  if (!actor.user.id) {
    throw new ApiError(403, 'SERVICE_CANNOT_APPROVE', '서비스 토큰은 승인을 결정할 수 없습니다. 사람이 결정해야 합니다')
  }
  if (input.decision === 'reject' && !input.note?.trim()) {
    throw new ApiError(400, 'VALIDATION_ERROR', '반려에는 의견(decision_note)이 필요합니다')
  }
  return decideApproval(actor, input.approvalId, input.decision, input.note ?? null)
}
