import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError, conflict } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import {
  hasStoredCredentials,
  normalizeCredentialsInput,
  sanitizeSellerAccount,
} from '@/lib/channels/seller-accounts'
import {
  loadSellerAccountsSanitized,
  sellerAccountsServiceClient,
  type SellerAccountWithSecrets,
} from '@/lib/channels/seller-account-store'
import {
  parseAccountLabel,
  parseChannel,
  parseSellerId,
  parseTokenExpiresAt,
  readJsonBody,
  requireAdmin,
  requireSessionActor,
} from './_lib'

/**
 * /api/web/seller-accounts — 판매 채널 · 계정 관리 (다계정 주문 수집).
 *
 * GET  : 이 창고의 판매 계정 목록. **자격 증명 원문은 절대 내려주지 않는다** —
 *        `credentials_masked`(마스킹) 와 `has_credentials` 만 돌려준다.
 * POST : 계정 추가(대표 admin). `{ channel, account_label, seller_id?, credentials?, token_expires_at?, is_active? }`
 *
 * 자격 증명은 서버의 `credentials_json` 칼럼(칼럼 권한으로 authenticated 차단)에만 저장한다.
 */

export async function GET(): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    const accounts = await loadSellerAccountsSanitized(actor.supabase, actor.warehouseId)
    return ok({ accounts })
  } catch (err) {
    return errorResponse(err)
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    requireAdmin(actor)

    const raw = await readJsonBody(request)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ApiError(400, 'VALIDATION_ERROR', '요청 본문이 올바르지 않습니다')
    }
    const body = raw as Record<string, unknown>
    const channel = parseChannel(body.channel)
    const accountLabel = parseAccountLabel(body.account_label)
    const sellerId = parseSellerId(body.seller_id)
    const tokenExpiresAt = parseTokenExpiresAt(body.token_expires_at)
    const isActive = body.is_active === undefined ? true : Boolean(body.is_active)
    const credentials = normalizeCredentialsInput(channel, body.credentials)

    const service = sellerAccountsServiceClient(actor.supabase)

    const { data: existing } = await service
      .from('seller_accounts')
      .select('id')
      .eq('warehouse_id', actor.warehouseId)
      .eq('channel', channel)
      .eq('account_label', accountLabel)
      .maybeSingle()
    if (existing) {
      throw conflict('SELLER_ACCOUNT_DUPLICATE', '같은 채널에 같은 이름의 판매 계정이 이미 있습니다', {
        channel,
        account_label: accountLabel,
      })
    }

    const { data, error } = await service
      .from('seller_accounts')
      .insert({
        warehouse_id: actor.warehouseId,
        channel,
        account_label: accountLabel,
        seller_id: sellerId,
        credentials_json: credentials,
        has_credentials: hasStoredCredentials(channel, credentials),
        token_expires_at: tokenExpiresAt,
        is_active: isActive,
      })
      .select('*')
      .single()

    if (error || !data) {
      throw new ApiError(500, 'DB_ERROR', '판매 계정을 저장하지 못했습니다', {
        reason: error?.message,
      })
    }

    const saved = data as unknown as SellerAccountWithSecrets
    const audit_id = await writeAudit(actor, {
      action: 'seller_account.create',
      target_table: 'seller_accounts',
      target_id: saved.id,
      payload: {
        channel: saved.channel,
        account_label: saved.account_label,
        seller_id: saved.seller_id,
        has_credentials: saved.has_credentials,
        credential_keys: Object.keys(credentials),
      },
    })

    return ok({ account: sanitizeSellerAccount(saved), audit_id }, 201)
  } catch (err) {
    return errorResponse(err)
  }
}
