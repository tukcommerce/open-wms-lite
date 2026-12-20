import { z } from 'zod'
import type { AgentApproval, Order } from '@/types/database'
import type { Actor } from './actor'
import { createApproval } from './approvals'
import { writeAudit } from './audit'
import { getCsTicket, recordCsTicketActivity } from './cs-tickets'
import { ApiError, conflict, dbError, isMissingColumn } from './errors'
import { loadOrder } from './warehouse'
import { HOLDABLE } from './order-actions'
import { CS_ACTIONS, CS_ACTION_LOG_TYPE, csStatusLabel } from '@/lib/cs/constants'
import { ORDER_STATUS_LABEL } from '@/lib/labels'
import type { CsActionKind } from '@/lib/cs/constants'
import type { CsTicket, CsTicketLog } from '@/types/database'

/**
 * CS 빠른 조치 명령 (1단계) — 규칙이 달린 명령 2종.
 *
 *   hold         발송보류 : 미발송(pending/picking/packing) 만 hold + hold_reason.
 *                           shipped/completed 는 규칙으로 409 차단.
 *   release_hold 보류해제 : **승인 카드(hold_release)를 만든다** — 오늘 할 일(승인 대기)에서 승인하면
 *                           원래 상태(held_from_status)로 복귀한다.
 *
 * 화면(/cs/[id]) · 웹 API(/api/web/cs/tickets/[id]/action) 가 모두 이 함수를 쓴다.
 * 어떤 조치든 ① 주문 반영 ② cs_ticket_logs 타임라인 ③ agent_audit(cs.ticket.action) 이 한 번에 남는다.
 */

export const csActionSchema = z.object({
  action: z.enum(CS_ACTIONS as unknown as [CsActionKind, ...CsActionKind[]]),
  /** 발송보류 사유(hold 필수, 두 글자 이상). */
  reason: z.string().trim().max(500).optional(),
  /** 조치와 함께 남길 메모(선택). */
  note: z.string().trim().max(1000).optional(),
  actor_name: z.string().trim().max(60).nullish(),
})

export type CsActionInput = z.output<typeof csActionSchema>

export interface CsActionResult {
  action: CsActionKind
  ticket: CsTicket
  log: CsTicketLog
  audit_id: string | null
  order?: Order
  /** release_hold — 해제는 승인 카드(hold_release)로 요청한다. 승인 전에는 주문이 그대로 hold. */
  approval?: AgentApproval
  pending_approval?: boolean
}

const nowIso = () => new Date().toISOString()

function requireOrder(ticket: CsTicket): string {
  if (!ticket.order_id) {
    throw conflict('CS_ACTION_NO_ORDER', '연결된 주문이 없어 조치를 실행할 수 없습니다. 먼저 주문을 연결하세요.', {
      ticket_id: ticket.id,
      action: 'link_order_required',
    })
  }
  return ticket.order_id
}

// ---------------------------------------------------------------------------
// 발송보류 (hold)
// ---------------------------------------------------------------------------

async function executeHold(
  actor: Actor,
  ticket: CsTicket,
  order: Order,
  input: CsActionInput,
  actorName: string,
): Promise<CsActionResult> {
  const reason = (input.reason ?? '').trim()
  if (reason.length < 2) {
    throw new ApiError(400, 'VALIDATION_ERROR', '발송보류 사유를 두 글자 이상 입력하세요', {
      field: 'reason',
      code: 'HOLD_REASON_REQUIRED',
    })
  }
  if (order.status === 'hold') {
    throw conflict('CS_ACTION_NOT_ALLOWED', '이미 보류 중인 주문입니다', {
      order_id: order.id,
      order_number: order.order_number,
      status: order.status,
      hold_reason: order.hold_reason ?? null,
    })
  }
  if (!HOLDABLE.includes(order.status)) {
    throw conflict(
      'CS_ACTION_NOT_ALLOWED',
      `출고완료(${ORDER_STATUS_LABEL[order.status] ?? order.status}) 주문은 발송보류할 수 없습니다`,
      { order_id: order.id, order_number: order.order_number, from: order.status, allowed: HOLDABLE },
    )
  }

  const heldAt = nowIso()
  const { error } = await actor.supabase
    .from('orders')
    .update({
      status: 'hold',
      hold_reason: reason,
      held_at: heldAt,
      held_by: actor.user.id,
      held_from_status: order.status,
    })
    .eq('id', order.id)
    .eq('warehouse_id', actor.warehouseId)
  if (error) {
    if (isMissingColumn(error)) throw dbError('CS 발송보류', error)
    throw dbError('CS 발송보류', error)
  }

  const nextOrder: Order = {
    ...order,
    status: 'hold',
    hold_reason: reason,
    held_at: heldAt,
    held_by: actor.user.id,
    held_from_status: order.status,
  }

  const memo = input.note ? ` · 메모: ${input.note}` : ''
  const { ticket: updatedTicket, log } = await recordCsTicketActivity(actor, ticket.id, {
    action_type: CS_ACTION_LOG_TYPE.hold,
    note: `발송보류 — 사유: ${reason} (주문 ${order.order_number}: ${csStatusLabel(order.status)} → ${csStatusLabel('hold')})${memo}`,
    actor_name: actorName,
    metadata: {
      action: 'hold',
      order_id: order.id,
      order_number: order.order_number,
      before_status: order.status,
      after_status: 'hold',
      hold_reason: reason,
      held_from_status: order.status,
    },
  })

  const audit_id = await writeAudit(actor, {
    action: 'cs.ticket.action',
    target_table: 'orders',
    target_id: order.id,
    payload: {
      action: 'hold',
      ticket_id: ticket.id,
      order_number: order.order_number,
      reason,
      memo: input.note ?? null,
    },
    before_state: { status: order.status, hold_reason: order.hold_reason ?? null },
    after_state: { status: 'hold', hold_reason: reason, held_from_status: order.status },
  })

  return { action: 'hold', ticket: updatedTicket, order: nextOrder, log, audit_id }
}

// ---------------------------------------------------------------------------
// 보류해제 (release_hold) — 승인 카드(hold_release) 요청
// ---------------------------------------------------------------------------

async function requestReleaseHoldApproval(
  actor: Actor,
  ticket: CsTicket,
  order: Order,
  input: CsActionInput,
  actorName: string,
): Promise<CsActionResult> {
  if (order.status !== 'hold') {
    throw conflict(
      'CS_ACTION_NOT_ALLOWED',
      `보류 상태가 아닌 주문(${ORDER_STATUS_LABEL[order.status] ?? order.status})은 보류해제할 수 없습니다`,
      { order_id: order.id, order_number: order.order_number, from: order.status, expected: 'hold' },
    )
  }

  // createApproval 이 같은 주문의 대기 중 hold_release 카드를 먼저 막는다(409 APPROVAL_ALREADY_PENDING).
  const approval = await createApproval(actor, {
    action_type: 'hold_release',
    payload: { order_id: order.id },
    reason: `CS 상담 보류해제 승인 — 주문 ${order.order_number} · ${ticket.title}`,
    target_type: 'cs_ticket',
    target_id: ticket.id,
    requested_by: null,
    requested_via: 'web',
  })

  const memo = input.note ? ` · 메모: ${input.note}` : ''
  const { ticket: updatedTicket, log } = await recordCsTicketActivity(actor, ticket.id, {
    action_type: CS_ACTION_LOG_TYPE.release_hold,
    note: `보류해제 승인 요청 — 승인 카드 대기 (주문 ${order.order_number} · 보류 사유: ${order.hold_reason ?? '없음'})${memo} · 오늘 할 일에서 승인하면 ${csStatusLabel(order.held_from_status ?? 'pending')} 로 복귀`,
    actor_name: actorName,
    metadata: {
      action: 'release_hold',
      status: 'pending_approval',
      approval_id: approval.id,
      order_id: order.id,
      order_number: order.order_number,
      before_status: 'hold',
      after_status: order.held_from_status ?? 'pending',
      previous_hold_reason: order.hold_reason ?? null,
      previous_held_from_status: order.held_from_status ?? null,
    },
  })

  const audit_id = await writeAudit(actor, {
    action: 'cs.ticket.action',
    target_table: 'orders',
    target_id: order.id,
    payload: {
      action: 'release_hold',
      status: 'pending_approval',
      approval_id: approval.id,
      ticket_id: ticket.id,
      order_number: order.order_number,
      memo: input.note ?? null,
    },
    before_state: { status: 'hold', hold_reason: order.hold_reason ?? null, held_from_status: order.held_from_status ?? null },
    after_state: { status: 'hold', pending_approval: true, approval_id: approval.id },
    approval_id: approval.id,
  })

  return {
    action: 'release_hold',
    ticket: updatedTicket,
    order,
    approval,
    pending_approval: true,
    log,
    audit_id,
  }
}

// ---------------------------------------------------------------------------
// 진입점 — executeCsAction
// ---------------------------------------------------------------------------

async function resolveActionActorName(actor: Actor, provided?: string | null): Promise<string> {
  const value = (provided ?? '').trim()
  if (value) return value
  if (!actor.user.id) return '자동(무인 에이전트)'
  const { data } = await actor.supabase.from('profiles').select('full_name, email').eq('id', actor.user.id).maybeSingle()
  const row = (data ?? null) as { full_name?: string | null; email?: string | null } | null
  return row?.full_name?.trim() || row?.email?.trim() || '담당자'
}

export async function executeCsAction(
  actor: Actor,
  ticketId: string,
  input: CsActionInput,
): Promise<CsActionResult> {
  const ticket = await getCsTicket(actor, ticketId)
  const order = await loadOrder(actor, requireOrder(ticket))
  const actorName = await resolveActionActorName(actor, input.actor_name)

  switch (input.action) {
    case 'hold':
      return executeHold(actor, ticket, order, input, actorName)
    case 'release_hold':
      return requestReleaseHoldApproval(actor, ticket, order, input, actorName)
    default:
      throw new ApiError(400, 'VALIDATION_ERROR', '알 수 없는 CS 조치입니다', { action: input.action })
  }
}
