import type { Actor } from '@/app/api/agent/_lib/actor'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { syncCafe24Channel, type Cafe24AccountContext } from './cafe24-sync'
import { syncNaverChannel, type NaverAccountContext } from './naver-sync'
import { syncWindowRange } from './range'
import {
  credentialsOf,
  getSellerAccountWithSecrets,
  loadSellerAccounts,
  sellerAccountsServiceClient,
} from './seller-account-store'
import { API_CHANNELS, type ApiChannel, type ChannelSyncSummary } from './types'
import type { SellerAccount } from '@/types/database'

/**
 * 주문 API 수집 공통 진입점 — 웹 화면(/orders)과 에이전트 API(/api/agent/orders/sync)가 같은 규칙을 쓴다.
 *
 * · seller_account_id 가 있으면 그 판매 계정 하나만 수집한다(계정의 채널·자격 증명 사용).
 * · 없으면 선택한 채널의 활성 판매 계정을 전부 수집하고, 등록된 계정이 없는
 *   스마트스토어·카페24 는 환경변수 자격 증명으로, 나머지 채널은 "엑셀 업로드" 안내를 돌려준다.
 * · 같은 주문번호는 건너뛰므로 몇 번을 눌러도 중복이 생기지 않는다.
 */

export interface SyncOrdersInput {
  channel?: string
  seller_account_id?: string | null
  from?: string
  to?: string
}

export interface SyncOrdersResult {
  from: string
  to: string
  channels: ChannelSyncSummary[]
  syncedAccountIds: string[]
}

function excelOnlySummary(account: SellerAccount, from: string, to: string): ChannelSyncSummary {
  return {
    channel: account.channel === 'other' ? 'manual' : account.channel === '11st' ? '11st' : account.channel === 'coupang' ? 'coupang' : 'esm',
    seller_account_id: account.id,
    account_label: account.account_label,
    status: 'limited',
    from,
    to,
    total: 0,
    synced: 0,
    skipped: 0,
    backfilled: 0,
    failed: 0,
    message: `${account.account_label}: API 대신 주문 엑셀 업로드로 수집하는 채널입니다. 주문 수집 → 엑셀 업로드에서 이 계정을 고르세요`,
  }
}

async function syncOneAccount(
  actor: Actor,
  account: SellerAccount,
  from: string,
  to: string,
): Promise<ChannelSyncSummary> {
  if (account.channel !== 'naver' && account.channel !== 'cafe24') {
    return excelOnlySummary(account, from, to)
  }
  const service = sellerAccountsServiceClient(actor.supabase)
  const full = await getSellerAccountWithSecrets(service, account.id, actor.warehouseId)
  if (!full) {
    return {
      channel: account.channel,
      seller_account_id: account.id,
      account_label: account.account_label,
      status: 'unconfigured',
      from,
      to,
      total: 0,
      synced: 0,
      skipped: 0,
      backfilled: 0,
      failed: 0,
      message: `${account.account_label}: 판매 계정을 다시 불러오지 못했습니다`,
    }
  }
  const creds = credentialsOf(full)
  if (account.channel === 'naver') {
    const context: NaverAccountContext = { id: full.id, account_label: full.account_label, credentials: creds }
    return syncNaverChannel(actor.supabase, actor.warehouseId, { from, to }, new Date(), context)
  }
  const context: Cafe24AccountContext = { id: full.id, account_label: full.account_label, credentials: creds }
  return syncCafe24Channel(actor.supabase, actor.warehouseId, { from, to }, new Date(), context)
}

export async function syncOrdersForActor(actor: Actor, input: SyncOrdersInput): Promise<SyncOrdersResult> {
  const channel = input.channel && input.channel !== '' ? input.channel : 'all'
  const allowed = ['all', 'naver', 'cafe24', '11st', 'esm', 'coupang']
  if (!allowed.includes(channel)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `지원하지 않는 채널입니다`, { allowed })
  }

  let range: { from: string; to: string }
  try {
    range = syncWindowRange({ from: input.from, to: input.to })
  } catch (err) {
    throw new ApiError(400, 'INVALID_RANGE', err instanceof Error ? err.message : '조회 구간이 올바르지 않습니다')
  }

  const channels: ChannelSyncSummary[] = []
  const syncedAccountIds: string[] = []

  if (input.seller_account_id) {
    const service = sellerAccountsServiceClient(actor.supabase)
    const account = await getSellerAccountWithSecrets(service, input.seller_account_id, actor.warehouseId)
    if (!account) throw new ApiError(404, 'SELLER_ACCOUNT_NOT_FOUND', '판매 계정을 찾을 수 없습니다')
    if (!account.is_active) {
      throw new ApiError(400, 'VALIDATION_ERROR', '비활성화된 판매 계정입니다. 설정에서 활성화해 주세요')
    }
    const summary = await syncOneAccount(actor, account, range.from, range.to)
    channels.push(summary)
    if (summary.status === 'ok') syncedAccountIds.push(account.id)
    return { from: range.from, to: range.to, channels, syncedAccountIds }
  }

  const activeAccounts = (await loadSellerAccounts(actor.supabase, actor.warehouseId, { activeOnly: true })).filter(
    (account) => account.channel !== 'other',
  )
  const accountsToSync =
    channel === 'all' ? activeAccounts : activeAccounts.filter((account) => account.channel === channel)

  // ① 등록된 판매 계정을 순서대로 수집한다(외부 API 동시 호출 금지).
  for (const account of accountsToSync) {
    const summary = await syncOneAccount(actor, account, range.from, range.to)
    channels.push(summary)
    if (summary.status === 'ok') syncedAccountIds.push(account.id)
  }

  // ② 등록된 계정이 없는 API 채널은 환경변수 자격 증명으로 수집하거나 미설정 안내를 돌려준다.
  const legacyChannels: ApiChannel[] = channel === 'all' ? [...API_CHANNELS] : channel === 'naver' || channel === 'cafe24' ? [channel] : []
  for (const target of legacyChannels) {
    if (accountsToSync.some((account) => account.channel === target)) continue
    if (target === 'naver') {
      channels.push(await syncNaverChannel(actor.supabase, actor.warehouseId, range))
    } else if (target === 'cafe24') {
      channels.push(await syncCafe24Channel(actor.supabase, actor.warehouseId, range))
    }
  }

  // ③ API 가 없는 채널(11번가·ESM·쿠팡)은 엑셀 업로드 안내를 돌려준다.
  const excelOnly: Record<string, string> = {
    '11st': '11번가: 셀러오피스에서 내려받은 주문 엑셀을 업로드해 수집합니다',
    esm: 'ESM PLUS(지마켓·옥션): 주문내역 엑셀을 업로드해 수집합니다',
    coupang: '쿠팡: WING 주문서 엑셀을 업로드해 수집합니다',
  }
  const requestedExcel = channel === 'all' ? [] : [channel].filter((c) => c in excelOnly)
  for (const c of requestedExcel) {
    channels.push({
      channel: c as ChannelSyncSummary['channel'],
      status: 'limited',
      from: range.from,
      to: range.to,
      total: 0,
      synced: 0,
      skipped: 0,
      backfilled: 0,
      failed: 0,
      message: excelOnly[c],
    })
  }

  return { from: range.from, to: range.to, channels, syncedAccountIds }
}
