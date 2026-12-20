import type { SupabaseClient } from '@supabase/supabase-js'
import type { OrderStatus } from '@/types/database'
import type { ChannelId } from './types'

/**
 * 채널 주문 1건을 `orders` + `order_items` 로 적재하는 공통 경로.
 *
 * 네이버·카페24 API 수집과 엑셀 업로드가 같은 규칙을 쓰도록 한 곳에 모았다.
 *   - 주문번호(`order_number`) 기준 멱등: 이미 있으면 새로 만들지 않는다.
 *   - 이미 있는 주문이라도 비어 있는 수취인(이름·연락처·주소·우편번호)·배송메모는
 *     채운다(backfill). 예전 수집분이 수취인 없이 들어온 경우를 살린다.
 *   - `order_items` 가 비어 있으면 품목을 채운다(주문만 있고 품목이 없던 건).
 *   - 아직 마이그레이션 전(칼럼 없음)이어도 주문 수집이 멈추지 않도록, 확장 칼럼을
 *     뺀 최소 칼럼으로 한 번 더 시도한다.
 *
 * 결과는 "무엇이 일어났는지"만 돌려준다 — 집계·메시지는 호출부(채널 어댑터) 몫.
 */

export interface ChannelOrderItem {
  sku: string | null
  productName: string
  quantity: number
  location?: string | null
  /** 창고 상품 매칭 결과 — 있으면 피킹리스트 로케이션·패킹이 바로 붙는다. */
  productId?: string | null
  /** 개당 무게(g). 주문 총무게 계산에 쓴다. */
  unitWeight?: number | null
  /** 개당 부피(cm³). 주문 총부피 계산에 쓴다(상품 마스터 unit_volume). */
  unitVolume?: number | null
  /** 판매처 상품번호(11번가 상품번호 등) — 나중에 수동 매핑할 때 참고. */
  marketCode?: string | null
}

export interface ChannelOrderInput {
  orderNumber: string
  channel: ChannelId
  customerName?: string | null
  status: OrderStatus
  receiver?: {
    name?: string | null
    phone?: string | null
    address?: string | null
    postal_code?: string | null
  }
  carrier?: string | null
  trackingNumber?: string | null
  shippingMemo?: string | null
  holdReason?: string | null
  /** 주문 총무게(g) — 주문서에 무게 열이 없으면 품목 unit_weight 합으로 채운다. */
  totalWeight?: number | null
  /** 주문 총부피(cm³) — 없으면 품목 unit_volume 합으로 계산한다. 모르면 0(미등록). */
  totalVolume?: number | null
  /** 이 주문을 가져온 판매 계정(seller_accounts.id) — 다계정 수집 귀속. */
  sellerAccountId?: string | null
  /** 보류로 들어온 주문이 해제될 때 돌아갈 상태. */
  heldFromStatus?: OrderStatus | null
  items: ChannelOrderItem[]
}

export interface SaveOutcome {
  outcome: 'created' | 'skipped' | 'failed'
  /** 이미 있는 주문의 빈 값(수취인·메모)을 채웠는가 */
  backfilled: boolean
  /** 새로 만든 order_items 행 수 */
  itemsCreated: number
  /** skipped 일 때 이미 있던 주문의 상태 (중복 목록 표시용). */
  existing_status?: string | null
  /** skipped 일 때 이미 있던 주문 id. */
  existing_id?: string | null
  error?: string
}

/** Phase 1/채널 마이그레이션 전에는 orders 의 확장 칼럼이 없다. */
export function isMissingColumn(error: { message: string; code?: string } | null): boolean {
  return (
    !!error &&
    (error.code === '42703' || error.code === 'PGRST204' || /column .* does not exist/i.test(error.message))
  )
}

/** 유니크 인덱스(창고, 주문번호) 충돌 — 동시에 같은 주문을 넣은 경우. */
function isDuplicate(error: { message: string; code?: string } | null): boolean {
  return !!error && (error.code === '23505' || /duplicate key value/i.test(error.message))
}

interface ExistingOrder {
  id: string
  status?: string | null
  receiver_name?: string | null
  receiver_phone?: string | null
  receiver_address?: string | null
  receiver_postal_code?: string | null
  shipping_memo?: string | null
  seller_account_id?: string | null
}

function receiverPatch(order: ChannelOrderInput): Record<string, string> {
  const receiver = order.receiver ?? {}
  const patch: Record<string, string> = {}
  if (receiver.name) patch.receiver_name = receiver.name
  if (receiver.phone) patch.receiver_phone = receiver.phone
  if (receiver.address) patch.receiver_address = receiver.address
  if (receiver.postal_code) patch.receiver_postal_code = receiver.postal_code
  if (order.shippingMemo) patch.shipping_memo = order.shippingMemo
  if (order.sellerAccountId) patch.seller_account_id = order.sellerAccountId
  return patch
}

function qtyOf(item: ChannelOrderItem): number {
  return Math.max(1, Math.floor(Number(item.quantity) || 1))
}

/**
 * 주문 총부피(cm³).
 *
 * 예전에는 채널 주문을 넣을 때 `total_volume: 0` 을 고정으로 썼다 — 상품 마스터에
 * 개당 부피가 있어도 `/costs` 가 "0 cm³" 로 보였다(2026-12-17 제미나리 검토).
 * 이제 품목의 unit_volume 합을 쓰고, 하나도 모르면 0 을 남긴다(화면은 "미등록"으로 표시).
 */
export function orderTotalVolume(order: Pick<ChannelOrderInput, 'totalVolume' | 'items'>): number {
  if (order.totalVolume && order.totalVolume > 0) return order.totalVolume
  return order.items.reduce((sum, item) => sum + (item.unitVolume ?? 0) * qtyOf(item), 0)
}

function itemRow(orderId: string, item: ChannelOrderItem) {
  return {
    order_id: orderId,
    sku: item.sku ?? '',
    product_name: item.productName || '상품',
    quantity: qtyOf(item),
    picked_qty: 0,
    location: item.location ?? null,
    // 채널 판매처 상품번호(있으면 매핑 참고용).
    channel_product_code: item.marketCode ?? null,
  }
}

/** channel_product_code 칼럼이 없을 때 쓰는 최소 행. */
function minimalItemRow(orderId: string, item: ChannelOrderItem) {
  return {
    order_id: orderId,
    sku: item.sku ?? '',
    product_name: item.productName || '상품',
    quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
    picked_qty: 0,
    location: item.location ?? null,
  }
}

export async function saveChannelOrder(
  supabase: SupabaseClient,
  warehouseId: string,
  order: ChannelOrderInput,
): Promise<SaveOutcome> {
  const { data: existing, error: existingError } = await supabase
    .from('orders')
    .select(
      'id, status, receiver_name, receiver_phone, receiver_address, receiver_postal_code, shipping_memo, seller_account_id',
    )
    .eq('order_number', order.orderNumber)
    .eq('warehouse_id', warehouseId)
    .limit(1)
    .maybeSingle()

  if (existingError) {
    return { outcome: 'failed', backfilled: false, itemsCreated: 0, error: existingError.message }
  }

  if (existing) {
    const row = existing as ExistingOrder
    const patch = receiverPatch(order)
    const missing = Object.entries(patch).filter(
      ([key, value]) => !row[key as keyof ExistingOrder] && value,
    )
    let backfilled = false
    if (missing.length > 0) {
      const { error } = await supabase
        .from('orders')
        .update(Object.fromEntries(missing))
        .eq('id', row.id)
        .eq('warehouse_id', warehouseId)
      backfilled = !error
    }

    let itemsCreated = 0
    const { data: items } = await supabase.from('order_items').select('id').eq('order_id', row.id).limit(1)
    if (!items || items.length === 0) {
      const first = order.items[0] ?? { sku: null, productName: '상품', quantity: 1 }
      let { error } = await supabase.from('order_items').insert(itemRow(row.id, first))
      if (error && isMissingColumn(error)) {
        ;({ error } = await supabase.from('order_items').insert(minimalItemRow(row.id, first)))
      }
      if (!error) itemsCreated = 1
    }
    return {
      outcome: 'skipped',
      backfilled,
      itemsCreated,
      existing_status: row.status ?? null,
      existing_id: row.id,
    }
  }

  const baseRow = {
    warehouse_id: warehouseId,
    order_number: order.orderNumber,
    customer_name: order.customerName ?? order.receiver?.name ?? '채널 주문',
    status: order.status,
    priority: 'normal',
    total_weight: order.totalWeight ?? 0,
    total_volume: orderTotalVolume(order),
    back_order_flag: false,
  }
  const fullRow = {
    ...baseRow,
    channel: order.channel,
    carrier: order.carrier ?? null,
    tracking_number: order.trackingNumber ?? null,
    hold_reason: order.holdReason ?? null,
    seller_account_id: order.sellerAccountId ?? null,
    held_at: order.status === 'hold' ? new Date().toISOString() : null,
    held_from_status: order.status === 'hold' ? (order.heldFromStatus ?? 'pending') : null,
    ...receiverPatch(order),
  }

  let { data: created, error: insertError } = await supabase
    .from('orders')
    .insert(fullRow)
    .select('id')
    .single()

  // 채널/메모 칼럼이 아직 없으면(마이그레이션 전) 최소 칼럼으로 다시 시도한다.
  if (insertError && isMissingColumn(insertError)) {
    ;({ data: created, error: insertError } = await supabase.from('orders').insert(baseRow).select('id').single())
  }

  if (isDuplicate(insertError)) {
    // 같은 주문이 동시에 들어왔다 — 이미 있으므로 건너뛴 것으로 센다.
    return { outcome: 'skipped', backfilled: false, itemsCreated: 0 }
  }

  if (insertError || !created) {
    return {
      outcome: 'failed',
      backfilled: false,
      itemsCreated: 0,
      error: insertError?.message ?? 'insert failed',
    }
  }

  let itemsCreated = 0
  for (const item of order.items.length > 0 ? order.items : [{ sku: null, productName: '상품', quantity: 1 }]) {
    let { error } = await supabase.from('order_items').insert(itemRow(created.id as string, item))
    if (error && isMissingColumn(error)) {
      // 마이그레이션 전: 확장 칼럼 없이 넣는다(품목 자체는 남긴다).
      ;({ error } = await supabase.from('order_items').insert(minimalItemRow(created.id as string, item)))
    }
    if (!error) itemsCreated++
  }

  return { outcome: 'created', backfilled: false, itemsCreated }
}
