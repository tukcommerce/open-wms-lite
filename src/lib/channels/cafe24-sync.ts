import type { SupabaseClient } from '@supabase/supabase-js'
import {
  collectCafe24Orders,
  holdReasonOf,
  isCafe24Configured,
  itemsOf,
  mapCafe24Status,
  orderNumberRaw,
  receiverOf,
  shipmentOf,
} from './cafe24'
import { syncWindowRange, type SyncRange } from './range'
import { saveChannelOrder } from './upsert'
import type { ChannelSyncSummary } from './types'

/**
 * 카페24 자사몰 주문 수집.
 *
 * - 조회: `start_date`·`end_date`(KST 달력 날짜) × offset 페이지네이션.
 *   카페24는 한 호출에 3개월까지만 조회되므로 31일 단위로 잘라 부른다.
 * - 저장: 주문 1건 = `orders` 1행(`channel='cafe24'`, order_number = order_id),
 *   품목은 `order_items` 여러 행. 같은 주문이 다시 와도 중복 생성하지 않는다.
 * - 상태: `mapCafe24Status` (배송준비중 → picking, 배송대기 → packing,
 *   배송중 → shipped, 배송완료·구매확정 → completed, 취소·반품·교환·배송보류 → hold).
 */
export interface Cafe24SyncResult {
  channel: 'cafe24'
  from: string
  to: string
  total: number
  synced: number
  skipped: number
  backfilled: number
  failed: number
  items_created: number
  pages: number
}

/** 판매 계정으로 수집할 때 넘기는 정보(자격 증명은 서버에서만 읽는다). */
export interface Cafe24AccountContext {
  id: string
  account_label: string
  credentials: Record<string, string>
}

const MAX_DAYS_PER_CALL = 31

/** [from, to] 를 31일 이하 구간으로 나눈다(카페24 3개월 제한보다 보수적으로). */
export function splitDateRange(from: string, to: string, days = MAX_DAYS_PER_CALL): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = []
  const end = new Date(`${to}T00:00:00Z`).getTime()
  let cursor = new Date(`${from}T00:00:00Z`).getTime()
  if (Number.isNaN(cursor) || Number.isNaN(end) || cursor > end) {
    throw new Error('INVALID_RANGE: from 은 to 보다 늦을 수 없습니다')
  }
  while (cursor <= end) {
    const next = Math.min(cursor + (days - 1) * 24 * 60 * 60 * 1000, end)
    out.push({
      from: new Date(cursor).toISOString().slice(0, 10),
      to: new Date(next).toISOString().slice(0, 10),
    })
    cursor = next + 24 * 60 * 60 * 1000
  }
  return out
}

export interface Cafe24Credentials {
  mall?: string | null
  accessToken?: string | null
}

export async function syncCafe24Orders(
  supabase: SupabaseClient,
  warehouseId: string,
  range: SyncRange = {},
  now = new Date(),
  options: { credentials?: Cafe24Credentials | null; sellerAccountId?: string | null } = {},
): Promise<Cafe24SyncResult> {
  const { from, to } = syncWindowRange(range, now)
  const creds = options.credentials ?? null
  const credentialArgs = creds
    ? { ...(creds.mall ? { mall: creds.mall } : {}), ...(creds.accessToken ? { accessToken: creds.accessToken } : {}) }
    : {}

  const byId = new Map<string, Awaited<ReturnType<typeof collectCafe24Orders>>['orders'][number]>()
  let pages = 0
  for (const window of splitDateRange(from, to)) {
    const collected = await collectCafe24Orders({ from: window.from, to: window.to, ...credentialArgs })
    pages += collected.pages
    for (const order of collected.orders) {
      const id = orderNumberRaw(order)
      if (id) byId.set(id, order)
    }
  }

  let synced = 0
  let skipped = 0
  let failed = 0
  let backfilled = 0
  let items_created = 0

  for (const order of [...byId.values()]) {
    const orderNumber = orderNumberRaw(order)
    if (!orderNumber) {
      failed++
      continue
    }

    const receiver = receiverOf(order)
    const items = itemsOf(order)
    const shipment = shipmentOf(order)

    const saved = await saveChannelOrder(supabase, warehouseId, {
      orderNumber,
      channel: 'cafe24',
      customerName: (order.buyer_name as string | undefined) ?? receiver.name ?? '카페24 주문',
      status: mapCafe24Status(order),
      receiver,
      carrier: shipment.carrier,
      trackingNumber: shipment.tracking,
      holdReason: holdReasonOf(order),
      sellerAccountId: options.sellerAccountId ?? null,
      items: items.length > 0 ? items : [{ sku: null, productName: '상품', quantity: 1 }],
    })

    if (saved.outcome === 'created') synced++
    else if (saved.outcome === 'skipped') skipped++
    else failed++
    if (saved.backfilled) backfilled++
    items_created += saved.itemsCreated
  }

  return {
    channel: 'cafe24',
    from,
    to,
    total: byId.size,
    synced,
    skipped,
    backfilled,
    failed,
    items_created,
    pages,
  }
}

/** 카페24 오류 문구를 화면에서 읽을 수 있는 한국어로. */
export function explainCafe24Error(message: string): string {
  if (message.includes('CAFE24_TOKEN_MISSING')) {
    return '미설정: 설정 → 내 스토어에서 카페24 Access Token을 등록해 주세요'
  }
  if (message.includes('CAFE24_MALL_MISSING')) {
    return '미설정: 설정 → 내 스토어에서 카페24 Mall ID를 등록해 주세요'
  }
  if (message.includes('CAFE24_API_401') || /invalid_token|expired/i.test(message)) {
    return '카페24 액세스 토큰이 만료되었습니다. 카페24 개발자센터에서 새 토큰을 발급받아 설정 → 내 스토어에 다시 넣어 주세요'
  }
  if (message.includes('CAFE24_API_403') || /scope|permission/i.test(message)) {
    return '카페24 앱에 주문 조회 권한(mall.read_order)이 없습니다. 개발자센터에서 권한 추가 후 재인증해 주세요'
  }
  return message
}

function credentialsOf(account: Cafe24AccountContext | null | undefined): Cafe24Credentials | null {
  const mall = account?.credentials?.mall_id?.trim()
  const accessToken = account?.credentials?.access_token?.trim()
  if (!mall && !accessToken) return null
  return { mall: mall || null, accessToken: accessToken || null }
}

export async function syncCafe24Channel(
  supabase: SupabaseClient,
  warehouseId: string,
  range: SyncRange = {},
  now = new Date(),
  account?: Cafe24AccountContext | null,
): Promise<ChannelSyncSummary> {
  const { from, to } = syncWindowRange(range, now)
  const base = account ? { seller_account_id: account.id, account_label: account.account_label } : {}

  if (account) {
    const credentials = credentialsOf(account)
    if (!credentials?.accessToken || !credentials?.mall) {
      return {
        channel: 'cafe24',
        ...base,
        status: 'unconfigured',
        from,
        to,
        total: 0,
        synced: 0,
        skipped: 0,
        backfilled: 0,
        failed: 0,
        message: `미설정: '${account.account_label}' 계정에 Mall ID · Access Token을 등록해 주세요`,
      }
    }
    try {
      const result = await syncCafe24Orders(supabase, warehouseId, { from, to }, now, {
        credentials,
        sellerAccountId: account.id,
      })
      return {
        channel: 'cafe24',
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
      const message = err instanceof Error ? err.message : String(err)
      const explained = explainCafe24Error(message)
      return {
        channel: 'cafe24',
        ...base,
        status: explained.startsWith('미설정') ? 'unconfigured' : 'error',
        from,
        to,
        total: 0,
        synced: 0,
        skipped: 0,
        backfilled: 0,
        failed: 0,
        message: explained,
      }
    }
  }

  if (!isCafe24Configured()) {
    return {
      channel: 'cafe24',
      status: 'unconfigured',
      from,
      to,
      total: 0,
      synced: 0,
      skipped: 0,
      backfilled: 0,
      failed: 0,
      message: '미설정: 설정 → 내 스토어에서 카페24 판매 계정(Mall ID · Access Token)을 등록하거나 환경변수(CAFE24_MALL_ID · CAFE24_ACCESS_TOKEN)를 넣어 주세요',
    }
  }

  try {
    const result = await syncCafe24Orders(supabase, warehouseId, { from, to }, now)
    return {
      channel: 'cafe24',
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
    const message = err instanceof Error ? err.message : String(err)
    const explained = explainCafe24Error(message)
    return {
      channel: 'cafe24',
      status: explained.startsWith('미설정') ? 'unconfigured' : 'error',
      from,
      to,
      total: 0,
      synced: 0,
      skipped: 0,
      backfilled: 0,
      failed: 0,
      message: explained,
    }
  }
}
