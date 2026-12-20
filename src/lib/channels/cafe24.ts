import type { OrderStatus } from '@/types/database'

/**
 * 카페24 Admin API — 주문 조회 클라이언트.
 *
 *   GET https://{mall_id}.cafe24api.com/api/v2/admin/orders
 *     ?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD&date_type=order_date
 *     &limit=100&offset=0&embed=items,receivers,buyer
 *
 * Mall ID · Access Token 은 설정 화면에서 등록한 판매 계정(credentials_json) 또는
 * 환경변수(CAFE24_MALL_ID · CAFE24_ACCESS_TOKEN)에서 읽는다.
 *
 * 카페24 access token 은 2시간, refresh token 은 14일이며 refresh token 은 쓸 때마다 회전한다.
 * 이 모듈은 자동 갱신하지 않고, 만료면 한국어 안내를 돌려준다 — 카페24 개발자센터에서
 * 새 토큰을 발급해 설정 화면에서 다시 저장하면 된다.
 *
 * 주문 조회에는 `mall.read_order` 권한이 필요하다. 없으면 403 안내가 나온다.
 */

const DEFAULT_API_VERSION = '2024-09-01'
const DEFAULT_PAGE_SIZE = 100
const MAX_PAGES = 50

export interface Cafe24OrderItem {
  order_item_code?: string | number | null
  product_no?: string | number | null
  product_code?: string | null
  product_name?: string | null
  quantity?: number | string | null
  option_name?: string | null
  [key: string]: unknown
}

export interface Cafe24Address {
  zipcode?: string | null
  zip_code?: string | null
  address1?: string | null
  address2?: string | null
  address?: string | null
  [key: string]: unknown
}

export interface Cafe24Receiver {
  name?: string | null
  receiver_name?: string | null
  phone?: string | null
  cellphone?: string | null
  receiver_phone?: string | null
  receiver_cellphone?: string | null
  address?: string | Cafe24Address | null
  receiver_address?: string | Cafe24Address | null
  zipcode?: string | null
  [key: string]: unknown
}

export interface Cafe24Order {
  order_id?: string | number | null
  order_number?: string | number | null
  order_date?: string | null
  order_status?: string | null
  payment_status?: string | null
  canceled?: string | null
  buyer_name?: string | null
  buyer_cellphone?: string | null
  buyer_phone?: string | null
  receiver_name?: string | null
  receiver_phone?: string | null
  receiver_cellphone?: string | null
  receiver_address?: string | Cafe24Address | null
  items?: Cafe24OrderItem[] | null
  receivers?: Cafe24Receiver[] | null
  shipments?: Array<Record<string, unknown>> | null
  [key: string]: unknown
}

export interface Cafe24OrdersPage {
  orders?: Cafe24Order[]
}

export function mallId(): string {
  return process.env.CAFE24_MALL_ID?.trim() || ''
}

export function isCafe24Configured(): boolean {
  return Boolean(process.env.CAFE24_ACCESS_TOKEN && process.env.CAFE24_MALL_ID)
}

export function cafe24ApiBase(mall = mallId()): string {
  return `https://${mall}.cafe24api.com/api/v2/admin`
}

/** 카페24 응답 본문에서 주문 배열을 꺼낸다(래퍼가 다를 수 있어 관대하게 읽는다). */
export function cafe24OrdersOf(response: Cafe24OrdersPage | null | undefined): Cafe24Order[] {
  if (!response) return []
  if (Array.isArray(response.orders)) return response.orders
  return []
}

/**
 * 한 페이지 조회. `from`/`to` 는 YYYY-MM-DD(KST 달력 날짜).
 * 카페24는 한 번에 3개월까지만 조회되므로 호출부에서 구간을 나눈다.
 */
export async function fetchCafe24Orders(options: {
  from: string
  to: string
  page?: number
  limit?: number
  mall?: string
  accessToken?: string
  fetchImpl?: typeof fetch
}): Promise<Cafe24OrdersPage> {
  const token = options.accessToken ?? process.env.CAFE24_ACCESS_TOKEN
  if (!token) throw new Error('CAFE24_TOKEN_MISSING')

  const mall = options.mall ?? mallId()
  if (!mall) throw new Error('CAFE24_MALL_MISSING')
  const limit = Math.min(Math.max(options.limit ?? DEFAULT_PAGE_SIZE, 1), 1000)
  const offset = ((options.page ?? 1) - 1) * limit

  const params = new URLSearchParams({
    start_date: options.from,
    end_date: options.to,
    date_type: 'order_date',
    limit: String(limit),
    offset: String(offset),
    embed: 'items,receivers,buyer',
  })

  const doFetch = options.fetchImpl ?? fetch
  const res = await doFetch(`${cafe24ApiBase(mall)}/orders?${params.toString()}`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Cafe24-Api-Version': process.env.CAFE24_API_VERSION?.trim() || DEFAULT_API_VERSION,
    },
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`CAFE24_API_${res.status}: ${text.slice(0, 300)}`)
  }

  return (await res.json()) as Cafe24OrdersPage
}

/**
 * 여러 페이지를 이어 받는다. 빈 페이지거나 `limit` 보다 적게 오면 끝으로 본다.
 * `maxPages` 로 상한을 둬서 무한 루프·과호출을 막는다(카페24 제한 40회/초).
 */
export async function collectCafe24Orders(
  options: {
    from: string
    to: string
    pageSize?: number
    maxPages?: number
    mall?: string
    accessToken?: string
    fetchImpl?: typeof fetch
  },
): Promise<{ orders: Cafe24Order[]; pages: number }> {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE
  const maxPages = options.maxPages ?? MAX_PAGES
  const byId = new Map<string, Cafe24Order>()

  let pages = 0
  for (let page = 1; page <= maxPages; page++) {
    const response = await fetchCafe24Orders({ ...options, page, limit: pageSize })
    const orders = cafe24OrdersOf(response)
    pages++
    for (const order of orders) {
      const id = orderNumberRaw(order)
      if (id) byId.set(id, order)
    }
    if (orders.length < pageSize) break
  }

  return { orders: [...byId.values()], pages }
}

/** 주문번호 — WMS `orders.order_number` 로 쓴다. */
export function orderNumberRaw(order: Cafe24Order): string {
  const raw = order.order_id ?? order.order_number ?? null
  return raw === null || raw === undefined ? '' : String(raw).trim()
}

/**
 * 카페24 주문상태 코드 → WMS 상태.
 *   N00 입금전 · N02 주문접수중 · N10 상품준비중      → pending
 *   N20 배송준비중                                   → picking
 *   N21 배송대기                                     → packing
 *   N22 배송보류                                     → hold
 *   N30 배송중                                       → shipped
 *   N40 배송완료 · N50 구매확정                      → completed
 *   C* 취소 · R* 반품 · E* 교환                      → hold (그대로 출고하면 안 되는 주문)
 */
export function mapCafe24Status(order: Cafe24Order): OrderStatus {
  const canceled = String(order.canceled ?? '').toUpperCase()
  if (canceled === 'T') return 'hold'

  const code = String(order.order_status ?? '').toUpperCase()
  if (!code) return 'pending'
  if (code.startsWith('C') || code.startsWith('R') || code.startsWith('E')) return 'hold'

  const map: Record<string, OrderStatus> = {
    N00: 'pending',
    N02: 'pending',
    N10: 'pending',
    N20: 'picking',
    N21: 'packing',
    N22: 'hold',
    N30: 'shipped',
    N40: 'completed',
    N50: 'completed',
  }
  return map[code] ?? 'pending'
}

/** 보류로 들어온 주문의 사유 문구. */
export function holdReasonOf(order: Cafe24Order): string | null {
  if (mapCafe24Status(order) !== 'hold') return null
  if (String(order.canceled ?? '').toUpperCase() === 'T') return '카페24 주문취소'
  const code = String(order.order_status ?? '').toUpperCase()
  if (code.startsWith('C')) return '카페24 주문취소'
  if (code.startsWith('R')) return '카페24 반품'
  if (code.startsWith('E')) return '카페24 교환'
  if (code === 'N22') return '카페24 배송보류'
  return '카페24 보류'
}

function joinAddress(value: string | Cafe24Address | null | undefined): string | null {
  if (!value) return null
  if (typeof value === 'string') return value.trim() || null
  const parts = [value.address1, value.address2, value.address].filter(
    (part): part is string => typeof part === 'string' && part.trim().length > 0,
  )
  return parts.length > 0 ? parts.map((p) => p.trim()).join(' ') : null
}

/** 수취인 — embed=receivers 의 첫 건을 우선하고, 없으면 주문 레벨 수취인 필드를 쓴다. */
export function receiverOf(order: Cafe24Order): {
  name: string | null
  phone: string | null
  address: string | null
  postal_code: string | null
} {
  const embedded = Array.isArray(order.receivers) ? order.receivers[0] : undefined
  const addressValue = embedded?.address ?? embedded?.receiver_address ?? order.receiver_address ?? null
  const postalSource =
    (embedded?.zipcode as string | undefined) ??
    (typeof embedded?.address === 'object' && embedded?.address
      ? (embedded.address.zipcode ?? embedded.address.zip_code ?? null)
      : null) ??
    (typeof order.receiver_address === 'object' && order.receiver_address
      ? (order.receiver_address.zipcode ?? order.receiver_address.zip_code ?? null)
      : null) ??
    null

  const name = (embedded?.name ?? embedded?.receiver_name ?? order.receiver_name ?? null) as string | null
  const phone = (embedded?.cellphone ??
    embedded?.phone ??
    embedded?.receiver_cellphone ??
    embedded?.receiver_phone ??
    order.receiver_cellphone ??
    order.receiver_phone ??
    null) as string | null

  return {
    name: name ? String(name) : null,
    phone: phone ? String(phone) : null,
    address: joinAddress(addressValue),
    postal_code: postalSource ? String(postalSource) : null,
  }
}

/** 품목 — embed=items 가 없으면 빈 배열(호출부가 '상품' 한 줄로 채운다). */
export function itemsOf(order: Cafe24Order): Array<{
  sku: string | null
  productName: string
  quantity: number
}> {
  const items = Array.isArray(order.items) ? order.items : []
  return items.map((item) => {
    const sku = item.product_code ?? item.product_no ?? item.order_item_code ?? null
    const baseName = String(item.product_name ?? '상품')
    const option = typeof item.option_name === 'string' && item.option_name.trim() ? ` (${item.option_name.trim()})` : ''
    return {
      sku: sku === null || sku === undefined ? null : String(sku),
      productName: `${baseName}${option}`,
      quantity: Math.max(1, Math.floor(Number(item.quantity ?? 1) || 1)),
    }
  })
}

/** 송장 — embed 하지 않은 shipments 배열에 있으면 채운다(없으면 null). */
export function shipmentOf(order: Cafe24Order): { carrier: string | null; tracking: string | null } {
  const shipment = Array.isArray(order.shipments) ? order.shipments[0] : undefined
  if (!shipment) return { carrier: null, tracking: null }
  const carrier = (shipment.shipping_company_code ?? shipment.carrier_id ?? null) as string | number | null
  const tracking = (shipment.tracking_no ?? shipment.tracking_number ?? null) as string | number | null
  return {
    carrier: carrier === null || carrier === undefined ? null : String(carrier),
    tracking: tracking === null || tracking === undefined ? null : String(tracking),
  }
}
