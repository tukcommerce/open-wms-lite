import type { Order, OrderStatus } from '@/types/database'
import type { Actor } from './actor'
import { conflict, dbError } from './errors'

/**
 * 보류(hold) — 이상 주문을 피킹·출고 흐름에서 떼어낸다.
 *
 *   pending ─┐
 *   picking ─┼─→ hold ─(승인 후)→ 원래 상태
 *   packing ─┘
 *
 * 보류는 저위험(태깅)이라 즉시 실행하고, **해제는 승인 카드**를 거친다
 * (agent_approvals.action_type = 'hold_release'). 해제 시 `held_from_status`
 * 로 돌아가므로 "어디까지 진행된 주문이었는지"가 남는다.
 */

/** 보류할 수 있는 상태. 이미 shipped/completed 인 주문은 되돌릴 수 없다. */
export const HOLDABLE: readonly OrderStatus[] = ['pending', 'picking', 'packing']

export function assertHoldable(order: Order): void {
  if (order.status === 'hold') {
    throw conflict('HOLD_NOT_ALLOWED', '이미 보류 중인 주문입니다', {
      order_id: order.id,
      held_at: order.held_at,
      hold_reason: order.hold_reason,
    })
  }
  if (!HOLDABLE.includes(order.status)) {
    throw conflict('HOLD_NOT_ALLOWED', `상태가 ${order.status} 인 주문은 보류할 수 없습니다`, {
      from: order.status,
      allowed: HOLDABLE,
    })
  }
}

export async function holdOrder(actor: Actor, order: Order, reason: string): Promise<Order> {
  assertHoldable(order)
  const held_at = new Date().toISOString()
  const { error } = await actor.supabase
    .from('orders')
    .update({
      status: 'hold' as OrderStatus,
      hold_reason: reason,
      held_at,
      held_by: actor.user.id,
      held_from_status: order.status,
    })
    .eq('id', order.id)
    .eq('warehouse_id', actor.warehouseId)
  if (error) {
    throw dbError('주문 보류', error)
  }
  return {
    ...order,
    status: 'hold',
    hold_reason: reason,
    held_at,
    held_by: actor.user.id,
    held_from_status: order.status,
  }
}

export interface ReleaseResult {
  order: Order
  restored_status: OrderStatus
}

/** 승인된 보류 해제. 승인 카드 없이 직접 부르지 않는다. */
export async function releaseOrderHold(actor: Actor, order: Order): Promise<ReleaseResult> {
  if (order.status !== 'hold') {
    throw conflict('NOT_HELD', '보류 상태가 아닌 주문입니다', { order_id: order.id, status: order.status })
  }
  const previous = (order.held_from_status ?? null) as OrderStatus | null
  const restored: OrderStatus = previous && HOLDABLE.includes(previous) ? previous : 'pending'

  const { error } = await actor.supabase
    .from('orders')
    .update({
      status: restored,
      hold_reason: null,
      held_at: null,
      held_by: null,
      held_from_status: null,
    })
    .eq('id', order.id)
    .eq('warehouse_id', actor.warehouseId)
  if (error) {
    throw dbError('주문 보류 해제', error)
  }

  return {
    order: { ...order, status: restored, hold_reason: null, held_at: null, held_by: null, held_from_status: null },
    restored_status: restored,
  }
}
