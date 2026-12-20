import type { SellerAccount, SellerChannel } from '@/types/database'

/**
 * 판매 채널 · 계정(다계정 주문 수집) 공통 정의 — 순수 모듈.
 *
 * 화면(`/admin`, `/orders`)과 API 라우트가 함께 읽는다. DB 타입·테이블은
 * `supabase/migrations/20261216070000_seller_accounts.sql`.
 *
 * ## 자격 증명 보안 규칙
 * - `credentials_json` 은 서버 전용 칼럼이다. 이 파일의 `sanitizeSellerAccount` 가
 *   원문을 모두 지우고 **마스킹된 미리보기(`••••••••1234`)와 has_credentials** 만 남긴다.
 * - API 응답·화면 props 로는 오직 `SanitizedSellerAccount` 만 나간다.
 * - 수정 시 빈 문자열은 "변경 없음", null 은 "그 키 삭제" 로 본다(저장 후 마스킹만 보인다).
 */

export const SELLER_CHANNEL_IDS: readonly SellerChannel[] = [
  'naver',
  '11st',
  'esm',
  'cafe24',
  'coupang',
  'other',
]

export const SELLER_CHANNEL_LABEL: Record<SellerChannel, string> = {
  naver: '스마트스토어',
  '11st': '11번가',
  esm: 'ESM PLUS',
  cafe24: '카페24',
  coupang: '쿠팡',
  other: '기타',
}

export function isSellerChannel(value: unknown): value is SellerChannel {
  return typeof value === 'string' && (SELLER_CHANNEL_IDS as readonly string[]).includes(value)
}

export type SellerChannelSupport = 'api' | 'excel_only' | 'planned'

export interface SellerChannelInfo {
  support: SellerChannelSupport
  /** 화면에 그대로 보여 줄 한 줄 안내. */
  note: string
}

export const SELLER_CHANNEL_INFO: Record<SellerChannel, SellerChannelInfo> = {
  naver: {
    support: 'api',
    note: '네이버 커머스API — Client ID · Client Secret 으로 토큰을 발급해 주문을 수집합니다.',
  },
  '11st': {
    support: 'excel_only',
    note: '11번가 셀러오피스에서 내려받은 주문 엑셀을 업로드해 수집합니다. 엑셀 업로드에서 이 계정을 골라 주문을 귀속시킵니다.',
  },
  esm: {
    support: 'excel_only',
    note: 'ESM(지마켓·옥션)은 일반 셀러용 오픈 주문 API가 제공되지 않습니다. 엑셀 업로드에서 이 계정을 골라 주문을 귀속시킵니다.',
  },
  cafe24: {
    support: 'api',
    note: '카페24 Admin API — Mall ID · Access Token 으로 주문을 수집합니다. 앱 권한(mall.read_order)이 필요합니다.',
  },
  coupang: {
    support: 'excel_only',
    note: '쿠팡은 WING 주문서 엑셀 업로드로 수집합니다.',
  },
  other: {
    support: 'excel_only',
    note: '기타 채널 — 엑셀 업로드에서 이 계정을 골라 주문을 귀속시킵니다.',
  },
}

/** 채널별로 받는 자격 증명 칸. `secret: true` 는 저장 후 마스킹만 보인다. */
export interface CredentialField {
  key: string
  label: string
  secret: boolean
  placeholder?: string
  required?: boolean
}

export const CREDENTIAL_FIELDS: Record<SellerChannel, CredentialField[]> = {
  naver: [
    { key: 'client_id', label: 'Client ID', secret: false, placeholder: '네이버 커머스API 앱 Client ID', required: true },
    { key: 'client_secret', label: 'Client Secret', secret: true, placeholder: '커머스API 앱 Client Secret', required: true },
  ],
  '11st': [],
  esm: [],
  cafe24: [
    { key: 'mall_id', label: 'Mall ID', secret: false, placeholder: '예: sample-store', required: true },
    { key: 'access_token', label: 'Access Token', secret: true, required: true },
  ],
  coupang: [
    { key: 'vendor_id', label: 'Vendor ID', secret: false },
    { key: 'api_key', label: 'API Key', secret: true },
  ],
  other: [{ key: 'api_key', label: 'API Key', secret: true }],
}

export const CREDENTIAL_MAX_LENGTH = 4096

/** `/orders` 주문 수집 드로어·목록 필터에 넘기는 가벼운 계정 옵션(자격 증명 없음). */
export interface SellerAccountOption {
  id: string
  channel: SellerChannel
  account_label: string
  is_active: boolean
}

/** 설정 화면에 보여 주는 '이런 식으로 등록해 보세요' 예시 계정 — 실제 계정이 아니다. */
export interface SellerAccountPreset {
  channel: SellerChannel
  account_label: string
  seller_id: string | null
}

export const SELLER_ACCOUNT_PRESETS: readonly SellerAccountPreset[] = [
  { channel: 'naver', account_label: '내 스토어 1', seller_id: 'sample-store' },
  { channel: 'cafe24', account_label: '내 쇼핑몰', seller_id: 'sample-cafe24' },
  { channel: '11st', account_label: '내 스토어 2', seller_id: 'sample-11st' },
  { channel: 'esm', account_label: '내 ESM 스토어', seller_id: 'sample-esm' },
  { channel: 'coupang', account_label: '내 쿠팡 스토어', seller_id: 'sample-coupang' },
]

/* ── 마스킹 ─────────────────────────────────────────────────────────────── */

/** 비밀값 마스킹 — 뒤 4자리만 보여 준다. 짧은 값은 더 가린다. */
export function maskSecret(value: string): string {
  const v = value.trim()
  if (!v) return ''
  if (v.length <= 4) return '••••'
  if (v.length <= 8) return `••••${v.slice(-2)}`
  return `••••••••${v.slice(-4)}`
}

/** 식별자값(Client ID·Mall ID 등) 마스킹 — 앞 3·뒤 4자리만 남긴다. */
export function maskIdentifier(value: string): string {
  const v = value.trim()
  if (!v) return ''
  if (v.length <= 6) return '••••'
  if (v.length <= 10) return `${v.slice(0, 2)}••••${v.slice(-2)}`
  return `${v.slice(0, 3)}••••${v.slice(-4)}`
}

export function maskCredentialValue(field: CredentialField, value: string): string {
  return field.secret ? maskSecret(value) : maskIdentifier(value)
}

/* ── 저장·조회 형태 ─────────────────────────────────────────────────────── */

export type CredentialsMap = Record<string, string>

export function asCredentialsMap(raw: unknown): CredentialsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: CredentialsMap = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value.trim() !== '') out[key] = value.trim()
  }
  return out
}

/**
 * 입력으로 들어온 자격 증명을 채널 허용 키만 남기고 정리한다.
 * 빈 문자열·공백은 "변경 없음"으로 보고 버린다(기존 값을 지우지 않는다).
 */
export function normalizeCredentialsInput(channel: SellerChannel, raw: unknown): CredentialsMap {
  const allowed = new Set(CREDENTIAL_FIELDS[channel].map((field) => field.key))
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: CredentialsMap = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed.has(key)) continue
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (!trimmed) continue
    if (trimmed.length > CREDENTIAL_MAX_LENGTH) continue
    out[key] = trimmed
  }
  return out
}

/**
 * 기존 자격 증명에 수정분을 합친다.
 * - `patch` 의 비어 있지 않은 값 → 덮어쓰기(키 단위)
 * - `clearKeys` 에 든 키 → 삭제
 */
export function mergeCredentials(
  channel: SellerChannel,
  existing: unknown,
  patch: unknown,
  clearKeys?: readonly string[] | null,
): CredentialsMap {
  const allowed = new Set(CREDENTIAL_FIELDS[channel].map((field) => field.key))
  const merged: CredentialsMap = { ...asCredentialsMap(existing) }
  for (const [key, value] of Object.entries(normalizeCredentialsInput(channel, patch))) {
    merged[key] = value
  }
  for (const key of clearKeys ?? []) {
    if (allowed.has(key)) delete merged[key]
  }
  return merged
}

export function hasStoredCredentials(channel: SellerChannel, credentials: CredentialsMap): boolean {
  return CREDENTIAL_FIELDS[channel].some((field) => Boolean(credentials[field.key]))
}

/** 채널별 필수 자격 증명이 모두 있는지. ESM·기타(엑셀 전용)는 자격 증명 없이도 충분하다. */
export function credentialsComplete(channel: SellerChannel, credentials: CredentialsMap): boolean {
  const required = CREDENTIAL_FIELDS[channel].filter((field) => field.required)
  return required.every((field) => Boolean(credentials[field.key]))
}

export function credentialValue(credentials: CredentialsMap | null | undefined, key: string): string | null {
  const value = credentials?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/* ── 응답용(원문 제거) ─────────────────────────────────────────────────── */

export interface SanitizedSellerAccount extends SellerAccount {
  /** 자격 증명 칸별 마스킹 미리보기 — 원문은 절대 담지 않는다. */
  credentials_masked: Record<string, string>
  credential_fields: CredentialField[]
  channel_note: string
  sync_supported: boolean
}

export function sanitizeSellerAccount(
  row: SellerAccount & { credentials_json?: unknown },
): SanitizedSellerAccount {
  const channel = isSellerChannel(row.channel) ? row.channel : 'other'
  const creds = asCredentialsMap(row.credentials_json)
  const fields = CREDENTIAL_FIELDS[channel]
  const masked: Record<string, string> = {}
  for (const field of fields) {
    const value = creds[field.key]
    masked[field.key] = value ? maskCredentialValue(field, value) : ''
  }
  const info = SELLER_CHANNEL_INFO[channel]
  return {
    id: row.id,
    warehouse_id: row.warehouse_id,
    channel,
    account_label: row.account_label,
    seller_id: row.seller_id ?? null,
    has_credentials: Boolean(row.has_credentials ?? hasStoredCredentials(channel, creds)),
    token_expires_at: row.token_expires_at ?? null,
    is_active: row.is_active ?? true,
    last_tested_at: row.last_tested_at ?? null,
    last_sync_at: row.last_sync_at ?? null,
    last_error: row.last_error ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    credentials_masked: masked,
    credential_fields: fields,
    channel_note: info.note,
    sync_supported: info.support === 'api',
  }
}

/** 목록 정렬 — 채널(스마트스토어→11번가→ESM→…) 순, 같으면 이름 순. */
export function sortSellerAccounts<T extends { channel: string; account_label: string }>(rows: readonly T[]): T[] {
  const rank = (channel: string) => {
    const index = (SELLER_CHANNEL_IDS as readonly string[]).indexOf(channel)
    return index >= 0 ? index : SELLER_CHANNEL_IDS.length
  }
  return [...rows].sort((a, b) => rank(a.channel) - rank(b.channel) || a.account_label.localeCompare(b.account_label, 'ko'))
}
