import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError, conflict } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import {
  hasStoredCredentials,
  mergeCredentials,
  sanitizeSellerAccount,
} from '@/lib/channels/seller-accounts'
import {
  getSellerAccountWithSecrets,
  sellerAccountsServiceClient,
  type SellerAccountWithSecrets,
} from '@/lib/channels/seller-account-store'
import {
  parseAccountLabel,
  parseClearKeys,
  parseSellerId,
  parseTokenExpiresAt,
  readJsonBody,
  requireAdmin,
  requireSessionActor,
} from '../_lib'

/**
 * PATCH  /api/web/seller-accounts/{id} — 판매 계정 수정(대표 admin).
 * DELETE /api/web/seller-accounts/{id} — 판매 계정 삭제(대표 admin).
 *
 * 수정 시 자격 증명은 **보낸 칸만** 바꾼다 — 빈 문자열은 "그대로 둠",
 * `clear_credentials: ['client_secret']` 는 그 키를 지운다. 응답은 마스킹만.
 */

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    requireAdmin(actor)
    const { id } = await params

    const raw = await readJsonBody(request)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ApiError(400, 'VALIDATION_ERROR', '요청 본문이 올바르지 않습니다')
    }
    const body = raw as Record<string, unknown>
    const service = sellerAccountsServiceClient(actor.supabase)
    const existing = await getSellerAccountWithSecrets(service, id, actor.warehouseId)
    if (!existing) {
      throw new ApiError(404, 'SELLER_ACCOUNT_NOT_FOUND', '판매 계정을 찾을 수 없습니다')
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    const changed: string[] = []

    if ('account_label' in body) {
      const label = parseAccountLabel(body.account_label)
      if (label !== existing.account_label) {
        const { data: duplicate } = await service
          .from('seller_accounts')
          .select('id')
          .eq('warehouse_id', actor.warehouseId)
          .eq('channel', existing.channel)
          .eq('account_label', label)
          .neq('id', id)
          .maybeSingle()
        if (duplicate) {
          throw conflict('SELLER_ACCOUNT_DUPLICATE', '같은 채널에 같은 이름의 판매 계정이 이미 있습니다', {
            channel: existing.channel,
            account_label: label,
          })
        }
      }
      patch.account_label = label
      changed.push('account_label')
    }

    if ('seller_id' in body) {
      patch.seller_id = parseSellerId(body.seller_id)
      changed.push('seller_id')
    }
    if ('token_expires_at' in body) {
      patch.token_expires_at = parseTokenExpiresAt(body.token_expires_at)
      changed.push('token_expires_at')
    }
    if ('is_active' in body) {
      patch.is_active = Boolean(body.is_active)
      changed.push('is_active')
    }

    const credentialKeys: string[] = []
    if ('credentials' in body || 'clear_credentials' in body) {
      const merged = mergeCredentials(
        existing.channel,
        existing.credentials_json,
        body.credentials,
        parseClearKeys(body.clear_credentials),
      )
      patch.credentials_json = merged
      patch.has_credentials = hasStoredCredentials(existing.channel, merged)
      changed.push('credentials')
      credentialKeys.push(...Object.keys(merged))
    }

    if (changed.length === 0) {
      return ok({ account: sanitizeSellerAccount(existing) })
    }

    const { data, error } = await service
      .from('seller_accounts')
      .update(patch)
      .eq('id', id)
      .eq('warehouse_id', actor.warehouseId)
      .select('*')
      .single()
    if (error || !data) {
      throw new ApiError(500, 'DB_ERROR', '판매 계정을 수정하지 못했습니다', { reason: error?.message })
    }
    const saved = data as unknown as SellerAccountWithSecrets

    const audit_id = await writeAudit(actor, {
      action: 'seller_account.update',
      target_table: 'seller_accounts',
      target_id: id,
      payload: {
        channel: saved.channel,
        account_label: saved.account_label,
        changed,
        has_credentials: saved.has_credentials,
        ...(credentialKeys.length > 0 ? { credential_keys: credentialKeys } : {}),
      },
    })

    return ok({ account: sanitizeSellerAccount(saved), audit_id })
  } catch (err) {
    return errorResponse(err)
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    requireAdmin(actor)
    const { id } = await params
    const service = sellerAccountsServiceClient(actor.supabase)
    const existing = await getSellerAccountWithSecrets(service, id, actor.warehouseId)
    if (!existing) {
      throw new ApiError(404, 'SELLER_ACCOUNT_NOT_FOUND', '판매 계정을 찾을 수 없습니다')
    }

    const { error } = await service
      .from('seller_accounts')
      .delete()
      .eq('id', id)
      .eq('warehouse_id', actor.warehouseId)
    if (error) {
      throw new ApiError(500, 'DB_ERROR', '판매 계정을 삭제하지 못했습니다', { reason: error.message })
    }

    const audit_id = await writeAudit(actor, {
      action: 'seller_account.delete',
      target_table: 'seller_accounts',
      target_id: id,
      payload: { channel: existing.channel, account_label: existing.account_label },
    })

    return ok({ id, deleted: true, audit_id })
  } catch (err) {
    return errorResponse(err)
  }
}
