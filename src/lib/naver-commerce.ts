import bcrypt from 'bcryptjs'
import type { OrderStatus } from '@/types/database'

const TOKEN_URL = 'https://api.commerce.naver.com/external/v1/oauth2/token'
const API_BASE = 'https://api.commerce.naver.com/external/v1'

/** 조회 기간은 최대 24시간(from 과 to 의 차이) — 넘기면 4000 오류가 난다. */
export const MAX_RANGE_MS = 24 * 60 * 60 * 1000
const KST_OFFSET_MS = 9 * 60 * 60 * 1000

export interface NaverToken {
  access_token: string
  token_type?: string
  expires_in: number
}

/** 조건형 상품 주문 상세 내역 조회가 돌려주는 상품주문 1건(쓰는 필드만). */
export interface NaverProductOrder {
  productOrderId: string
  orderId?: string
  orderStatus?: string
  productOrderStatus?: string
  orderDate?: string
  paymentDate?: string
  productId?: string
  sellerProductId?: string
  sellerProductCode?: string
  productName?: string
  quantity?: number
  totalPaymentAmount?: number
  ordererName?: string
  ordererTel?: string
  receiverName?: string
  receiverTel1?: string
  receiverTel2?: string
  shippingAddress?: string | NaverShippingAddress | null
  zipCode?: string | null
  deliveryCompanyCode?: string | null
  trackingNumber?: string | null
  [key: string]: unknown
}

export interface NaverShippingAddress {
  baseAddress?: string
  detailedAddress?: string
  address?: string
  zipCode?: string
  [key: string]: unknown
}

export interface NaverOrdersPage {
  data?: {
    /** 커머스API 응답 본문(2024+). */
    contents?: NaverProductOrder[]
    /** 구 응답 호환. */
    productOrders?: NaverProductOrder[]
    pagination?: { totalCount?: number; currentPage?: number; pageSize?: number }
    totalCount?: number
    currentPage?: number
    pageSize?: number
  }
  /** 최상위에 그대로 오는 경우(문서 샘플). */
  contents?: NaverProductOrder[]
  totalCount?: number
}

export interface NaverCredentials {
  clientId: string
  clientSecret: string
}

/**
 * 판매 계정별 토큰 캐시 — client_id + secret 해시로 구분한다.
 * 여러 판매 계정(내 스토어 1·2 …)이 각자 자격 증명으로 토큰을 발급하므로 전역 하나가 아니다.
 */
const tokenCache = new Map<string, { token: string; expiresAt: number }>()

function tokenCacheKey(creds: NaverCredentials): string {
  return `${creds.clientId}:${creds.clientSecret.length}:${creds.clientSecret.slice(-8)}`
}

/** 테스트 훅 — 캐시된 토큰을 버린다. */
export function resetTokenCache(): void {
  tokenCache.clear()
}

/** 환경변수 기본 자격 증명(기존 단일 채널 호환). 없으면 null. */
export function naverEnvCredentials(): NaverCredentials | null {
  const clientId = process.env.NAVER_CLIENT_ID
  const clientSecret = process.env.NAVER_CLIENT_SECRET
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

/** 커머스API 오류 — HTTP 상태·코드를 함께 들고 다녀 한국어 안내로 바꾼다. */
export class NaverApiError extends Error {
  readonly status: number
  readonly body: string
  constructor(status: number, message: string, body: string) {
    super(message)
    this.name = 'NaverApiError'
    this.status = status
    this.body = body
  }
}

/** 커머스API 오류 응답 → 화면에 그대로 보여 줄 한국어 안내. */
export function explainNaverError(err: unknown): string {
  if (err instanceof NaverApiError) {
    let code = ''
    let rawMessage = ''
    try {
      const parsed = JSON.parse(err.body) as { code?: string; message?: string; error?: string }
      code = String(parsed.code ?? parsed.error ?? '').toUpperCase()
      rawMessage = String(parsed.message ?? '')
    } catch {
      rawMessage = err.body.slice(0, 200)
    }
    if (code.includes('IP_NOT_ALLOWED') || /ip.?not.?allowed/i.test(rawMessage)) {
      return '네이버 커머스API IP 허용 목록에 이 서버 IP가 없습니다. apicenter.commerce.naver.com → API 그룹 → IP 관리에서 서버 IP를 추가해 주세요.'
    }
    if (err.status === 401 || code.includes('AUTHN') || code.includes('INVALID_CLIENT')) {
      return '네이버 커머스API 인증에 실패했습니다. Client ID와 Client Secret을 확인해 주세요.'
    }
    if (err.status === 403 || code.includes('FORBIDDEN') || code.includes('SCOPE')) {
      return '네이버 커머스API 권한이 없습니다. 앱의 주문 조회(주문 판매자) API 그룹 승인을 확인해 주세요.'
    }
    if (err.status === 429) {
      return '네이버 커머스API 호출 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.'
    }
    if (err.status >= 500) {
      return `네이버 커머스API 서버 오류(${err.status})입니다. 잠시 후 다시 시도해 주세요.`
    }
    return `네이버 커머스API 오류(${err.status})${code ? ` ${code}` : ''}: ${rawMessage || '요청을 처리하지 못했습니다'}`
  }
  const message = err instanceof Error ? err.message : String(err)
  if (/NAVER_CLIENT_ID|not configured/i.test(message)) {
    return '미설정: 판매 계정에 Client ID·Client Secret을 등록해 주세요'
  }
  return `네이버 커머스API 연결 실패: ${message}`
}

/**
 * 전자서명: Base64( BCrypt.hashpw(`${client_id}_${timestamp}`, client_secret) ).
 * 커머스API 는 client_secret 을 bcrypt MCF salt(`$2a$…`)로 발급하므로 그대로 salt 로 쓴다.
 * (naver-commerce.ts 1차 구현은 client_secret 을 그대로 보내 401 GW.AUTHN 이 났다.)
 */
export function buildClientSecretSign(clientId: string, timestamp: string | number, clientSecret: string): string {
  const password = `${clientId}_${timestamp}`
  const hashed = bcrypt.hashSync(password, clientSecret)
  return Buffer.from(hashed, 'utf8').toString('base64')
}

/** ISO 8601(KST 오프셋) 문자열. 'YYYY-MM-DD' 는 그날 00:00 KST 로 본다. */
export function toSeoulIso(value: string | Date): string {
  const date =
    value instanceof Date
      ? value
      : /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? new Date(`${value}T00:00:00+09:00`)
        : new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error(`INVALID_DATETIME: ${String(value)}`)
  const shifted = new Date(date.getTime() + KST_OFFSET_MS)
  return `${shifted.toISOString().slice(0, 23)}+09:00`
}

/** [from, to) 를 24시간 이하 구간으로 쪼갠다. */
export function splitIntoWindows(from: string | Date, to: string | Date): Array<{ from: string; to: string }> {
  const start = typeof from === 'string' ? new Date(toSeoulIso(from)) : from
  const end = typeof to === 'string' ? new Date(toSeoulIso(to)) : to
  if (end.getTime() <= start.getTime()) throw new Error('INVALID_RANGE: from must be before to')

  const windows: Array<{ from: string; to: string }> = []
  let cursor = start.getTime()
  while (cursor < end.getTime()) {
    const next = Math.min(cursor + MAX_RANGE_MS, end.getTime())
    windows.push({ from: toSeoulIso(new Date(cursor)), to: toSeoulIso(new Date(next)) })
    cursor = next
  }
  return windows
}

/**
 * 자격 증명 하나로 커머스API 토큰을 발급한다.
 * 전자서명은 `client_id_timestamp` 를 client_secret(bcrypt salt)으로 해시한 뒤 base64.
 */
export async function getAccessTokenFor(creds: NaverCredentials, now = Date.now()): Promise<string> {
  const key = tokenCacheKey(creds)
  const cached = tokenCache.get(key)
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return cached.token
  }

  const clientId = creds.clientId
  const clientSecret = creds.clientSecret
  if (!clientId || !clientSecret) {
    throw new Error('NAVER_CLIENT_ID and NAVER_CLIENT_SECRET must be configured')
  }

  const timestamp = String(now)
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      timestamp,
      grant_type: 'client_credentials',
      client_secret_sign: buildClientSecretSign(clientId, timestamp, clientSecret),
      type: 'SELF',
    }),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new NaverApiError(res.status, `Token request failed: ${res.status} ${text}`, text)
  }

  const data = (await res.json()) as NaverToken
  tokenCache.set(key, {
    token: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  })
  return data.access_token
}

export async function getAccessToken(now = Date.now()): Promise<string> {
  const creds = naverEnvCredentials()
  if (!creds) {
    throw new Error('NAVER_CLIENT_ID and NAVER_CLIENT_SECRET must be configured')
  }
  return getAccessTokenFor(creds, now)
}

/** 응답에서 상품주문 배열을 꺼낸다(contents 우선, 구 응답 productOrders 호환). */
export function productOrdersOf(response: NaverOrdersPage | null | undefined): NaverProductOrder[] {
  if (!response) return []
  return response.data?.contents ?? response.data?.productOrders ?? response.contents ?? []
}

/**
 * 한 구간(≤24h)의 상품주문을 조회한다. `from`/`to` 는 ISO 8601 이어야 하며,
 * 날짜만 주면 그날 00:00 KST 로 해석한다.
 */
export async function fetchNaverOrders(
  options: {
    from: string
    to?: string
    statuses?: string[]
    page?: number
    pageSize?: number
  },
  credentials?: NaverCredentials,
): Promise<NaverOrdersPage> {
  const token = credentials ? await getAccessTokenFor(credentials) : await getAccessToken()

  const params = new URLSearchParams({
    from: toSeoulIso(options.from),
    rangeType: 'ORDER_DATE',
    pageSize: String(options.pageSize ?? 50),
    page: String(options.page ?? 1),
  })
  if (options.to) params.set('to', toSeoulIso(options.to))
  if (options.statuses) {
    for (const s of options.statuses) params.append('productOrderStatuses', s)
  }

  const res = await fetch(`${API_BASE}/pay-order/seller/product-orders?${params.toString()}`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  })

  if (!res.ok) {
    const text = await res.text()
    throw new NaverApiError(res.status, `Naver API error: ${res.status} ${text}`, text)
  }

  return (await res.json()) as NaverOrdersPage
}

/** 네이버 상태 → WMS 주문 상태. */
export function mapNaverStatus(naverStatus: string | null | undefined): OrderStatus {
  const statusMap: Record<string, OrderStatus> = {
    PLACED: 'pending',
    PAYED: 'pending',
    PAYMENT_WAITING: 'pending',
    DELIVERING: 'shipped',
    DELIVERED: 'completed',
    PURCHASE_DECIDED: 'completed',
    EXCHANGED: 'completed',
    CANCELED: 'pending',
    RETURNED: 'pending',
  }
  return statusMap[naverStatus ?? ''] ?? 'pending'
}

export interface ReceiverInfo {
  name: string | null
  phone: string | null
  address: string | null
  postal_code: string | null
}

/** 수취인 정보 — 응답이 문자열/객체 어느 쪽이어도 읽는다. */
export function receiverOf(order: NaverProductOrder): ReceiverInfo {
  const raw = order.shippingAddress
  const address =
    typeof raw === 'string'
      ? raw.trim() || null
      : raw && typeof raw === 'object'
        ? [raw.baseAddress, raw.detailedAddress, raw.address]
            .map((v) => (typeof v === 'string' ? v.trim() : ''))
            .filter(Boolean)
            .join(' ') || null
        : null
  const postal =
    (typeof raw === 'object' && raw ? (raw.zipCode ?? null) : null) ?? order.zipCode ?? null
  const phone = order.receiverTel1 ?? order.receiverTel2 ?? order.ordererTel ?? null

  return {
    name: order.receiverName ?? order.ordererName ?? null,
    phone: phone ? String(phone) : null,
    address,
    postal_code: postal ? String(postal) : null,
  }
}

/** 주문 품목의 SKU 후보. 채널 상품코드 → 상품ID → 상품주문ID 순. */
export function skuOf(order: NaverProductOrder): string {
  return String(order.sellerProductCode ?? order.productId ?? order.sellerProductId ?? order.productOrderId)
}

export type { NaverOrdersPage as NaverOrdersResponse }
