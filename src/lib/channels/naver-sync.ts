import type { SupabaseClient } from '@supabase/supabase-js'
import {
  explainNaverError,
  fetchNaverOrders,
  mapNaverStatus,
  productOrdersOf,
  receiverOf,
  skuOf,
  splitIntoWindows,
  type NaverCredentials,
  type NaverProductOrder,
} from '@/lib/naver-commerce'
import { syncWindowRange, type SyncRange } from './range'
import type { ChannelOrderInput } from './upsert'
import { saveChannelOrder } from './upsert'
import type { ChannelSyncSummary } from './types'

export type { SyncRange }
export { syncWindowRange }

export interface SyncResult {
  channel: 'naver'
  from: string
  to: string
  total: number
  synced: number
  skipped: number
  failed: number
  /** 이미 있는 주문에 비어 있던 품목/수취인을 채운 건수 */
  backfilled: number
  /** 새로 만든 order_items 행 수 */
  items_created: number
  /** 24시간 단위로 쪼갠 조회 구간 수 */
  windows: number
}

/** 판매 계정으로 수집할 때 넘기는 정보(자격 증명은 서버에서만 읽는다). */
export interface NaverAccountContext {
  id: string
  account_label: string
  credentials: Record<string, string>
}

/** 스마트스토어 수집에 필요한 환경변수가 설정돼 있는가. */
export function isNaverConfigured(): boolean {
  return Boolean(process.env.NAVER_CLIENT_ID && process.env.NAVER_CLIENT_SECRET)
}

function credentialsOf(account: NaverAccountContext | null | undefined): NaverCredentials | null {
  const clientId = account?.credentials?.client_id?.trim()
  const clientSecret = account?.credentials?.client_secret?.trim()
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

const PAGE_SIZE = 100
const MAX_PAGES_PER_WINDOW = 50

/**
 * 채널 주문을 24시간 단위로 쪼개 모두 조회한다(커머스API 는 구간 24시간 제한).
 * 같은 상품주문이 여러 구간에 걸쳐 오면 productOrderId 로 한 번만 센다.
 *
 * `options.credentials` 를 주면 그 판매 계정의 Client ID·Secret 으로 토큰을 발급한다.
 */
export async function collectNaverOrders(
  range: SyncRange = {},
  now = new Date(),
  options: { credentials?: NaverCredentials | null } = {},
) {
  const { from, to, fromIso, toIso } = syncWindowRange(range, now)
  const windows = splitIntoWindows(fromIso, toIso)
  const credentials = options.credentials ?? null

  const byId = new Map<string, NaverProductOrder>()
  for (const window of windows) {
    for (let page = 1; page <= MAX_PAGES_PER_WINDOW; page++) {
      const params = { from: window.from, to: window.to, page, pageSize: PAGE_SIZE }
      const response = credentials
        ? await fetchNaverOrders(params, credentials)
        : await fetchNaverOrders(params)
      const orders = productOrdersOf(response)
      let added = 0
      for (const order of orders) {
        if (!order?.productOrderId) continue
        if (!byId.has(order.productOrderId)) {
          byId.set(order.productOrderId, order)
          added++
        }
      }
      // 짧은 페이지 = 마지막 페이지. 진전이 없으면(중복만) 중단해 무한 루프를 막는다.
      if (orders.length < PAGE_SIZE || added === 0) break
    }
  }

  return { from, to, windows: windows.length, orders: [...byId.values()] }
}

/** 네이버 상품주문 → 저장용 주문(주소·수취인·SKU·택배사). 주문 1건 = 상품주문 1건. */
export function naverOrders(orders: readonly NaverProductOrder[], sellerAccountId: string | null): ChannelOrderInput[] {
  return orders.map((order) => ({
    orderNumber: order.productOrderId,
    channel: 'naver',
    customerName: order.ordererName ?? order.receiverName ?? '스마트스토어 주문',
    status: mapNaverStatus(order.productOrderStatus ?? order.orderStatus),
    receiver: receiverOf(order),
    carrier: order.deliveryCompanyCode ?? null,
    trackingNumber: order.trackingNumber ?? null,
    totalWeight: 0,
    sellerAccountId,
    items: [
      {
        sku: skuOf(order),
        productName: order.productName ?? '상품',
        quantity: Math.max(1, Number(order.quantity ?? 1)),
        marketCode: order.productId ? String(order.productId) : null,
      },
    ],
  }))
}

/**
 * 네이버 주문 수집
 *
 * 1) 인증: 전자서명(bcrypt+base64, type=SELF)으로 토큰 발급 (naver-commerce.ts).
 * 2) 조회: 24시간 단위 구간 × 페이지네이션.
 * 3) 저장: orders 1건(= 상품주문 1건) + order_items + 수취인 4필드. 주문번호 기준 멱등.
 */
export async function syncNaverOrders(
  supabase: SupabaseClient,
  warehouseId: string,
  range: SyncRange = {},
  now = new Date(),
  options: { credentials?: NaverCredentials | null; sellerAccountId?: string | null } = {},
): Promise<SyncResult> {
  const { from, to, windows, orders } = await collectNaverOrders(range, now, {
    credentials: options.credentials ?? null,
  })

  const drafts = naverOrders(orders, options.sellerAccountId ?? null)
  let synced = 0
  let skipped = 0
  let failed = 0
  let backfilled = 0
  let items_created = 0

  for (const draft of drafts) {
    const saved = await saveChannelOrder(supabase, warehouseId, draft)
    if (saved.outcome === 'created') synced++
    else if (saved.outcome === 'skipped') skipped++
    else failed++
    if (saved.backfilled) backfilled++
    items_created += saved.itemsCreated
  }

  return {
    channel: 'naver',
    from,
    to,
    total: orders.length,
    synced,
    skipped,
    failed,
    backfilled,
    items_created,
    windows,
  }
}

/**
 * 통합 수집 화면용 — 자격 증명이 없으면 던지지 않고 `미설정` 요약을 돌려준다.
 * `account` 가 있으면 그 판매 계정의 자격 증명으로 수집한다(다계정).
 */
export async function syncNaverChannel(
  supabase: SupabaseClient,
  warehouseId: string,
  range: SyncRange = {},
  now = new Date(),
  account?: NaverAccountContext | null,
): Promise<ChannelSyncSummary> {
  const { from, to } = syncWindowRange(range, now)
  const base = account ? { seller_account_id: account.id, account_label: account.account_label } : {}

  if (account) {
    const credentials = credentialsOf(account)
    if (!credentials) {
      return {
        channel: 'naver',
        ...base,
        status: 'unconfigured',
        from,
        to,
        total: 0,
        synced: 0,
        skipped: 0,
        backfilled: 0,
        failed: 0,
        message: `미설정: '${account.account_label}' 계정에 Client ID · Client Secret을 등록해 주세요`,
      }
    }

    try {
      const result = await syncNaverOrders(supabase, warehouseId, { from, to }, now, {
        credentials,
        sellerAccountId: account.id,
      })
      return {
        channel: 'naver',
        ...base,
        status: result.failed > 0 && result.synced === 0 ? 'error' : 'ok',
        from,
        to,
        total: result.total,
        synced: result.synced,
        skipped: result.skipped,
        backfilled: result.backfilled,
        failed: result.failed,
        message:
          result.total === 0
            ? '조회 구간에 새 주문이 없습니다'
            : `신규 ${result.synced}건 · 중복 ${result.skipped}건${result.failed ? ` · 실패 ${result.failed}건` : ''}`,
      }
    } catch (err) {
      return {
        channel: 'naver',
        ...base,
        status: 'error',
        from,
        to,
        total: 0,
        synced: 0,
        skipped: 0,
        backfilled: 0,
        failed: 0,
        message: explainNaverError(err),
      }
    }
  }

  if (!isNaverConfigured()) {
    return {
      channel: 'naver',
      status: 'unconfigured',
      from,
      to,
      total: 0,
      synced: 0,
      skipped: 0,
      backfilled: 0,
      failed: 0,
      message: '미설정: 설정 → 내 스토어에서 판매 계정(Client ID · Secret)을 등록하거나 환경변수(NAVER_CLIENT_ID · NAVER_CLIENT_SECRET)를 넣어 주세요',
    }
  }

  try {
    const result = await syncNaverOrders(supabase, warehouseId, { from, to }, now)
    return {
      channel: 'naver',
      status: result.failed > 0 && result.synced === 0 ? 'error' : 'ok',
      from,
      to,
      total: result.total,
      synced: result.synced,
      skipped: result.skipped,
      backfilled: result.backfilled,
      failed: result.failed,
      message:
        result.total === 0
          ? '조회 구간에 새 주문이 없습니다'
          : `신규 ${result.synced}건 · 중복 ${result.skipped}건${result.failed ? ` · 실패 ${result.failed}건` : ''}`,
    }
  } catch (err) {
    return {
      channel: 'naver',
      status: 'error',
      from,
      to,
      total: 0,
      synced: 0,
      skipped: 0,
      backfilled: 0,
      failed: 0,
      message: `수집 실패: ${explainNaverError(err)}`,
    }
  }
}
