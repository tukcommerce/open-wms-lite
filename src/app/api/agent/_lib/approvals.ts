import { z } from 'zod'
import type { AgentApproval, AgentApprovalAction, AgentApprovalStatus, Role } from '@/types/database'
import type { Actor } from './actor'
import { writeAudit } from './audit'
import { ApiError, conflict, dbError, forbiddenWarehouse, isMissingRelation, notFound } from './errors'
import {
  executeCsApproval,
  markCsApprovalRequested,
  onCsApprovalRejected,
  parseCsApprovalPayload,
  prepareCsException,
  prepareCsRefund,
} from './cs-tickets'
import { releaseOrderHold } from './order-actions'
import { loadOrder } from './warehouse'

/**
 * 승인 카드 — 되돌리기 어려운 작업은 한 번 더 사람이 확인한다.
 *
 * action_type 3종 (1단계)
 *   · hold_release : 보류 주문 해제 (CS 빠른 조치 · 에이전트 hold_order(release))
 *   · cs_refund    : 3만 원 초과 환불 (환불 금액 > 30,000원)
 *   · cs_exception : 예외 보상
 *
 *   요청(POST /api/agent/approvals · 웹 CS 상세의 "환불 승인 요청")
 *        → agent_approvals(status='pending', previous_state 스냅샷, expires_at)
 *   결정(POST /api/agent/approvals/{id}/decide)
 *        → 반려: 끝. 승인: **그 자리에서 실제 작업 실행** → execution_result + agent_audit
 *
 * 규칙
 *   · 요청자 본인은 승인·반려할 수 없다 (업무 분리, DB 제약 + 코드 403 SELF_APPROVAL).
 *     웹 화면이 만든 요청(requested_by = null)은 단일 대표 환경에서 본인이 승인할 수 있다.
 *   · cs_refund · cs_exception 승인은 admin(대표)만. hold_release 는 admin | staff.
 *   · 만료(기본 30분) 후 실행은 409 APPROVAL_EXPIRED. 조회 시 만료분을 먼저 정리한다.
 */

export const APPROVAL_ACTIONS = ['hold_release', 'cs_refund', 'cs_exception'] as const

/** action_type 별 승인 권한. 환불·보상(돈)은 admin 만, 보류해제는 운영자까지. */
export const APPROVER_ROLES: Record<AgentApprovalAction, readonly Role[]> = {
  hold_release: ['admin', 'staff'],
  cs_refund: ['admin'],
  cs_exception: ['admin'],
}

export const DEFAULT_EXPIRY_MINUTES = 30
const MAX_EXPIRY_MINUTES = 24 * 60

const holdReleasePayload = z.object({ order_id: z.uuid() })

export type ApprovalRequestedVia = 'web' | 'agent' | 'mcp'

export interface CreateApprovalInput {
  action_type: AgentApprovalAction
  payload: Record<string, unknown>
  reason: string
  target_type?: string
  target_id?: string | null
  expires_in_minutes?: number
  /** 요청자(auth.users.id). 지정하지 않으면 호출자(actor) 본인. null = 웹 화면 요청. */
  requested_by?: string | null
  requested_via?: ApprovalRequestedVia
}

interface PreparedTarget {
  target_type: string
  target_id: string | null
  payload: Record<string, unknown>
  previous_state: Record<string, unknown>
}

/** 대상이 이 창고에 실재하는지 확인하고, 승인자가 볼 이전 값을 만든다. */
async function prepare(actor: Actor, action: AgentApprovalAction, raw: Record<string, unknown>): Promise<PreparedTarget> {
  if (action === 'cs_refund') return prepareCsRefund(actor, raw)
  if (action === 'cs_exception') return prepareCsException(actor, raw)

  const parsed = holdReleasePayload.safeParse(raw ?? {})
  if (!parsed.success) {
    const flat = z.flattenError(parsed.error as z.ZodError)
    throw new ApiError(400, 'VALIDATION_ERROR', '승인 요청 payload 가 올바르지 않습니다', {
      formErrors: flat.formErrors,
      fieldErrors: flat.fieldErrors,
    })
  }
  const order = await loadOrder(actor, parsed.data.order_id)
  if (order.status !== 'hold') {
    throw conflict('NOT_HELD', '보류 상태가 아닌 주문은 해제 승인을 요청할 수 없습니다', {
      order_id: order.id,
      status: order.status,
    })
  }
  return {
    target_type: 'order',
    target_id: order.id,
    payload: parsed.data as Record<string, unknown>,
    previous_state: {
      order_id: order.id,
      order_number: order.order_number,
      held_from_status: order.held_from_status ?? null,
      hold_reason: order.hold_reason ?? null,
      held_at: order.held_at ?? null,
    },
  }
}

export async function createApproval(actor: Actor, input: CreateApprovalInput): Promise<AgentApproval> {
  const reason = input.reason?.trim()
  if (!reason) throw new ApiError(400, 'VALIDATION_ERROR', '승인 사유(reason)는 필수입니다')
  if (!(APPROVAL_ACTIONS as readonly string[]).includes(input.action_type)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '지원하지 않는 action_type 입니다', {
      allowed: APPROVAL_ACTIONS,
    })
  }

  // 같은 주문의 보류 해제(hold_release) 카드가 이미 대기 중이면 새 카드를 만들지 않는다.
  if (input.action_type === 'hold_release') {
    const orderId = typeof input.payload?.order_id === 'string' ? input.payload.order_id : null
    if (orderId) {
      const { data: pendingRows, error: pendingError } = await actor.supabase
        .from('agent_approvals')
        .select('id, payload, expires_at, created_at')
        .eq('warehouse_id', actor.warehouseId)
        .eq('action_type', 'hold_release')
        .eq('status', 'pending')
      if (pendingError && !isMissingRelation(pendingError)) throw dbError('승인 대기 조회', pendingError)
      const nowMs = Date.now()
      const live = (
        (pendingRows ?? []) as Array<{ id: string; payload?: Record<string, unknown> | null; expires_at?: string | null }>
      ).find((row) => {
        if (row.expires_at && new Date(row.expires_at).getTime() <= nowMs) return false
        const p = (row.payload ?? {}) as Record<string, unknown>
        return String(p.order_id ?? '') === orderId
      })
      if (live) {
        throw conflict('APPROVAL_ALREADY_PENDING', '이 주문의 보류 해제 요청이 이미 승인 대기 중입니다', {
          approval_id: live.id,
          order_id: orderId,
          next_step: '오늘 할 일의 승인 대기에서 먼저 처리하세요(새로 만들지 않았습니다).',
        })
      }
    }
  }

  const prepared = await prepare(actor, input.action_type, input.payload ?? {})
  const minutes = Math.min(Math.max(input.expires_in_minutes ?? DEFAULT_EXPIRY_MINUTES, 1), MAX_EXPIRY_MINUTES)
  const expires_at = new Date(Date.now() + minutes * 60_000).toISOString()

  const requestedBy = input.requested_by === undefined ? actor.user.id : input.requested_by
  const previousState: Record<string, unknown> = prepared.previous_state
  if (input.requested_via) {
    previousState.meta = {
      requested_via: input.requested_via,
      requested_by_user_id: actor.user.id,
      requested_by_role: actor.role,
    }
  }

  const targetId = input.target_id ?? prepared.target_id

  const { data, error } = await actor.supabase
    .from('agent_approvals')
    .insert({
      warehouse_id: actor.warehouseId,
      action_type: input.action_type,
      target_type: input.target_type ?? prepared.target_type,
      target_id: targetId,
      payload: prepared.payload,
      previous_state: previousState,
      reason,
      status: 'pending',
      requested_by: requestedBy,
      expires_at,
    })
    .select('*')
    .single()
  if (error || !data) {
    if (isMissingRelation(error)) throw dbError('승인 요청 생성', error)
    throw dbError('승인 요청 생성', error)
  }

  const approval = data as AgentApproval
  // CS 승인 카드(cs_refund · cs_exception)는 티켓을 승인대기로 올리고 타임라인에 남긴다.
  if (approval.action_type === 'cs_refund' || approval.action_type === 'cs_exception') {
    await markCsApprovalRequested(actor, approval)
  }
  await writeAudit(actor, {
    action: 'approvals.request',
    target_table: 'agent_approvals',
    target_id: approval.id,
    payload: {
      action_type: approval.action_type,
      target_type: approval.target_type,
      target_id: approval.target_id,
      reason,
      expires_at,
      payload: prepared.payload,
      requested_by: requestedBy,
      requested_via: input.requested_via ?? null,
    },
    before_state: prepared.previous_state,
  })
  return approval
}

/** 만료된 pending 카드를 정리한다(조회·결정 전에 호출). */
export async function expireStaleApprovals(actor: Actor, now = new Date()): Promise<number> {
  const { data, error } = await actor.supabase
    .from('agent_approvals')
    .update({ status: 'expired' })
    .eq('warehouse_id', actor.warehouseId)
    .eq('status', 'pending')
    .lt('expires_at', now.toISOString())
    .select('id')
  if (error) {
    if (isMissingRelation(error)) return 0
    console.error('[agent-approvals] 만료 처리 실패:', error.message)
    return 0
  }
  return (data ?? []).length
}

export interface ListApprovalsOptions {
  status?: AgentApprovalStatus
  action_type?: AgentApprovalAction
  limit?: number
}

export async function listApprovals(actor: Actor, options: ListApprovalsOptions = {}) {
  const expired = await expireStaleApprovals(actor)
  let qb = actor.supabase.from('agent_approvals').select('*').eq('warehouse_id', actor.warehouseId)
  if (options.status) qb = qb.eq('status', options.status)
  if (options.action_type) qb = qb.eq('action_type', options.action_type)
  const { data, error } = await qb.order('created_at', { ascending: false }).limit(options.limit ?? 50)
  if (error) {
    if (isMissingRelation(error)) throw dbError('승인 목록 조회', error)
    throw dbError('승인 목록 조회', error)
  }
  const approvals = (data ?? []) as AgentApproval[]
  return { expired_now: expired, count: approvals.length, approvals }
}

async function loadApproval(actor: Actor, approvalId: string): Promise<AgentApproval> {
  const { data, error } = await actor.supabase.from('agent_approvals').select('*').eq('id', approvalId).maybeSingle()
  if (error) {
    if (isMissingRelation(error)) throw dbError('승인 조회', error)
    throw dbError('승인 조회', error)
  }
  if (!data) throw notFound('APPROVAL_NOT_FOUND', '승인 요청을 찾을 수 없습니다')
  const approval = data as AgentApproval
  if (approval.warehouse_id !== actor.warehouseId) throw forbiddenWarehouse()
  return approval
}

export interface DecideResult {
  approval: AgentApproval
  executed: boolean
  execution_result: Record<string, unknown> | null
}

export type ApprovalDecision = 'approve' | 'reject'

export async function decideApproval(
  actor: Actor,
  approvalId: string,
  decision: ApprovalDecision,
  note?: string | null,
): Promise<DecideResult> {
  if (!actor.user.id) {
    throw new ApiError(403, 'SERVICE_CANNOT_APPROVE', '서비스 토큰은 승인을 결정할 수 없습니다. 사람이 결정해야 합니다')
  }
  const approval = await loadApproval(actor, approvalId)

  if (approval.status !== 'pending') {
    throw conflict('APPROVAL_ALREADY_DECIDED', `이미 ${approval.status} 처리된 승인 요청입니다`, {
      status: approval.status,
      decided_by: approval.decided_by,
      decided_at: approval.decided_at,
    })
  }
  if (new Date(approval.expires_at).getTime() <= Date.now()) {
    await actor.supabase.from('agent_approvals').update({ status: 'expired' }).eq('id', approval.id).eq('status', 'pending')
    throw conflict('APPROVAL_EXPIRED', '승인 유효 시간이 지났습니다. 새로 요청하세요', {
      expires_at: approval.expires_at,
    })
  }
  if (approval.requested_by && approval.requested_by === actor.user.id) {
    throw new ApiError(403, 'SELF_APPROVAL', '요청자 본인은 승인·반려할 수 없습니다 (업무 분리)')
  }
  if (!APPROVER_ROLES[approval.action_type].includes(actor.role)) {
    throw new ApiError(403, 'FORBIDDEN_APPROVER', `${approval.action_type} 승인 권한이 없습니다`, {
      required_roles: APPROVER_ROLES[approval.action_type],
      role: actor.role,
    })
  }

  const trimmedNote = note?.trim() || null
  if (decision === 'reject' && !trimmedNote) {
    throw new ApiError(400, 'VALIDATION_ERROR', '반려에는 의견(decision_note)이 필요합니다')
  }

  const decided_at = new Date().toISOString()
  const { data: updated, error: decideError } = await actor.supabase
    .from('agent_approvals')
    .update({
      status: decision === 'approve' ? 'approved' : 'rejected',
      decided_by: actor.user.id,
      decision_note: trimmedNote,
      decided_at,
    })
    .eq('id', approval.id)
    .eq('status', 'pending')
    .select('*')
    .single()
  if (decideError || !updated) {
    if (decideError?.code === '23514') {
      throw new ApiError(403, 'SELF_APPROVAL', '요청자 본인은 승인할 수 없습니다 (업무 분리)')
    }
    throw conflict('APPROVAL_ALREADY_DECIDED', '다른 사용자가 먼저 처리했습니다. 새로고침하세요')
  }
  const decided = updated as AgentApproval

  if (decision === 'reject') {
    if (approval.action_type === 'cs_refund' || approval.action_type === 'cs_exception') {
      await onCsApprovalRejected(actor, decided)
    }
    await writeAudit(actor, {
      action: 'approvals.decide',
      target_table: 'agent_approvals',
      target_id: approval.id,
      payload: { decision, note: trimmedNote, action_type: approval.action_type },
      before_state: { status: 'pending' },
      after_state: { status: 'rejected' },
    })
    return { approval: decided, executed: false, execution_result: null }
  }

  // 승인 → 그 자리에서 실행. 실행이 실패해도 결정 자체는 남긴다(감사 목적).
  let execution: Record<string, unknown>
  try {
    execution = await executeApproval(actor, decided)
  } catch (err) {
    const failure = {
      ok: false,
      code: err instanceof ApiError ? err.code : 'INTERNAL_ERROR',
      message: err instanceof Error ? err.message : String(err),
      at: new Date().toISOString(),
    }
    await actor.supabase
      .from('agent_approvals')
      .update({ execution_result: failure })
      .eq('id', approval.id)
      .eq('warehouse_id', actor.warehouseId)
    await writeAudit(actor, {
      action: 'approvals.decide',
      target_table: 'agent_approvals',
      target_id: approval.id,
      payload: { decision, note: trimmedNote, action_type: approval.action_type, execution: failure },
      before_state: { status: 'pending' },
      after_state: { status: 'approved', executed: false },
      approval_id: approval.id,
    })
    throw new ApiError(502, 'APPROVAL_EXECUTION_FAILED', '승인은 기록했지만 실행에 실패했습니다', {
      approval_id: approval.id,
      execution_result: failure,
    })
  }

  const executed_at = new Date().toISOString()
  await actor.supabase
    .from('agent_approvals')
    .update({ executed_at, execution_result: { ok: true, ...execution } })
    .eq('id', approval.id)
    .eq('warehouse_id', actor.warehouseId)

  return {
    approval: { ...decided, executed_at, execution_result: { ok: true, ...execution } },
    executed: true,
    execution_result: { ok: true, ...execution },
  }
}

/** 승인된 카드의 작업을 실제로 수행하고, 그 실행도 감사에 남긴다. */
async function executeApproval(actor: Actor, approval: AgentApproval): Promise<Record<string, unknown>> {
  const payload = approval.payload ?? {}

  if (approval.action_type === 'cs_refund' || approval.action_type === 'cs_exception') {
    parseCsApprovalPayload(approval.action_type, payload)
    return executeCsApproval(actor, approval)
  }

  const p = holdReleasePayload.parse(payload) as z.output<typeof holdReleasePayload>
  const order = await loadOrder(actor, p.order_id)
  const released = await releaseOrderHold(actor, order)
  const audit_id = await writeAudit(actor, {
    action: 'orders.hold_release',
    target_table: 'orders',
    target_id: order.id,
    payload: { order_id: order.id, restored_status: released.restored_status, approval_id: approval.id },
    before_state: { status: 'hold', held_from_status: order.held_from_status ?? null },
    after_state: { status: released.restored_status },
    approval_id: approval.id,
  })
  return { order: { id: released.order.id, status: released.restored_status }, audit_id }
}
