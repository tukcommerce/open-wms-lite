import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/app/api/agent/_lib/supabase'
import type { SellerAccount, SellerChannel } from '@/types/database'
import { asCredentialsMap, sanitizeSellerAccount, sortSellerAccounts, type SanitizedSellerAccount } from './seller-accounts'

/**
 * seller_accounts DB 접근 — 서버 전용.
 *
 * `credentials_json` 은 authenticated 역할에 SELECT 권한이 없다(칼럼 권한, 마이그레이션 참고).
 * 그래서 자격 증명이 필요한 조회(연결 테스트·수집)와 관리자 목록의 마스킹 미리보기는
 * **서비스 롤 클라이언트**로 읽는다. 목록의 기본 메타데이터는 세션 클라이언트로도 읽힌다.
 */

/** 자격 증명 칼럼을 뺀 메타데이터 칼럼 — 화면·일반 조회용. */
export const SELLER_ACCOUNT_META_COLUMNS =
  'id, warehouse_id, channel, account_label, seller_id, has_credentials, token_expires_at, is_active, last_tested_at, last_sync_at, last_error, created_at, updated_at'

export type SellerAccountWithSecrets = SellerAccount & {
  credentials_json: Record<string, unknown> | null
}

/** 서비스 롤 클라이언트 — 없으면(로컬 등) 받은 클라이언트로 대체한다. */
export function sellerAccountsServiceClient(fallback: SupabaseClient): SupabaseClient {
  try {
    return createServiceClient()
  } catch {
    return fallback
  }
}

/** 창고의 판매 계정 목록(메타데이터). 자격 증명 원문은 읽지 않는다. */
export async function loadSellerAccounts(
  supabase: SupabaseClient,
  warehouseId: string,
  options: { activeOnly?: boolean } = {},
): Promise<SellerAccount[]> {
  let query = supabase
    .from('seller_accounts')
    .select(SELLER_ACCOUNT_META_COLUMNS)
    .eq('warehouse_id', warehouseId)
  if (options.activeOnly) query = query.eq('is_active', true)
  const { data, error } = await query
  if (error) {
    // 마이그레이션 전(테이블 없음)에는 빈 목록으로 화면이 멈추지 않게 한다.
    if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist/i.test(error.message)) return []
    console.error('[seller_accounts] 목록 조회 실패:', error.message)
    return []
  }
  return sortSellerAccounts((data ?? []) as unknown as SellerAccount[])
}

/** 관리자 화면용 목록 — 마스킹된 자격 증명 미리보기 포함(원문은 빠진다). */
export async function loadSellerAccountsSanitized(
  fallback: SupabaseClient,
  warehouseId: string,
): Promise<SanitizedSellerAccount[]> {
  const service = sellerAccountsServiceClient(fallback)
  const { data, error } = await service
    .from('seller_accounts')
    .select('*')
    .eq('warehouse_id', warehouseId)
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist/i.test(error.message)) return []
    // 칼럼 권한 때문에 실패하면 메타데이터만이라도 보여 준다.
    const meta = await loadSellerAccounts(fallback, warehouseId)
    return sortSellerAccounts(meta.map((row) => sanitizeSellerAccount(row)))
  }
  return sortSellerAccounts(
    ((data ?? []) as unknown as SellerAccountWithSecrets[]).map((row) => sanitizeSellerAccount(row)),
  )
}

export async function getSellerAccountMeta(
  supabase: SupabaseClient,
  id: string,
  warehouseId: string,
): Promise<SellerAccount | null> {
  const { data, error } = await supabase
    .from('seller_accounts')
    .select(SELLER_ACCOUNT_META_COLUMNS)
    .eq('id', id)
    .eq('warehouse_id', warehouseId)
    .maybeSingle()
  if (error || !data) return null
  return data as unknown as SellerAccount
}

/** 자격 증명 포함 조회 — 서비스 롤 전용(수집·연결 테스트). */
export async function getSellerAccountWithSecrets(
  service: SupabaseClient,
  id: string,
  warehouseId: string,
): Promise<SellerAccountWithSecrets | null> {
  const { data, error } = await service
    .from('seller_accounts')
    .select('*')
    .eq('id', id)
    .eq('warehouse_id', warehouseId)
    .maybeSingle()
  if (error || !data) return null
  return data as unknown as SellerAccountWithSecrets
}

export interface AccountTouch {
  last_sync_at?: string | null
  last_tested_at?: string | null
  last_error?: string | null
  token_expires_at?: string | null
}

/**
 * 수집·테스트 기록 갱신(best-effort). authenticated 에게 UPDATE 가 허용된 칼럼만 건드린다.
 * 실패해도 수집 결과에는 영향이 없다.
 */
export async function touchSellerAccount(
  supabase: SupabaseClient,
  warehouseId: string,
  id: string,
  patch: AccountTouch,
): Promise<void> {
  const clean: Record<string, string | null> = {}
  for (const key of ['last_sync_at', 'last_tested_at', 'last_error', 'token_expires_at'] as const) {
    if (key in patch) clean[key] = patch[key] ?? null
  }
  if (Object.keys(clean).length === 0) return
  try {
    const { error } = await supabase
      .from('seller_accounts')
      .update(clean)
      .eq('id', id)
      .eq('warehouse_id', warehouseId)
    if (error) console.warn('[seller_accounts] 기록 갱신 실패:', error.message)
  } catch (err) {
    console.warn('[seller_accounts] 기록 갱신 예외:', err)
  }
}

/** 자격 증명 원문을 서버 내부에서만 꺼낸다. */
export function credentialsOf(account: SellerAccountWithSecrets | null | undefined): Record<string, string> {
  return asCredentialsMap(account?.credentials_json)
}

/** 계정 채널 → 주문/수집 요약의 `orders.channel` 코드. */
export function orderChannelOfSellerChannel(channel: SellerChannel): 'naver' | '11st' | 'esm' | 'cafe24' | 'coupang' | 'manual' {
  return channel === 'other' ? 'manual' : channel
}
