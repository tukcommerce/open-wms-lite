import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { SELLER_ACCOUNT_PRESETS, sanitizeSellerAccount, sortSellerAccounts } from '@/lib/channels/seller-accounts'
import {
  sellerAccountsServiceClient,
  type SellerAccountWithSecrets,
} from '@/lib/channels/seller-account-store'
import { requireAdmin, requireSessionActor } from '../_lib'

/**
 * POST /api/web/seller-accounts/presets — 일반 예시 판매 계정 템플릿을 한 번에 추가.
 *
 * 예시: 스마트스토어 「내 스토어 1」(sample-store), 11번가 「내 스토어 2」(sample-11st),
 * ESM PLUS 「내 ESM 스토어」(sample-esm) 등 — 모두 이름·ID만 있는 빈 껍데기(자격 증명 미등록)로 만든다.
 * 이미 같은 채널·같은 이름의 계정이 있으면 건너뛴다(멱등). 내 실제 계정 이름으로 고쳐 쓰면 된다.
 */

export async function POST(): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    requireAdmin(actor)
    const service = sellerAccountsServiceClient(actor.supabase)

    const { data: existingRows, error: listError } = await service
      .from('seller_accounts')
      .select('id, channel, account_label')
      .eq('warehouse_id', actor.warehouseId)
    if (listError) {
      throw new ApiError(500, 'DB_ERROR', '판매 계정 목록을 읽지 못했습니다', { reason: listError.message })
    }
    const existing = new Set(
      ((existingRows ?? []) as Array<{ channel: string; account_label: string }>).map(
        (row) => `${row.channel}::${row.account_label}`,
      ),
    )

    const rows = SELLER_ACCOUNT_PRESETS.filter(
      (preset) => !existing.has(`${preset.channel}::${preset.account_label}`),
    ).map((preset) => ({
      warehouse_id: actor.warehouseId,
      channel: preset.channel,
      account_label: preset.account_label,
      seller_id: preset.seller_id,
      credentials_json: {},
      has_credentials: false,
      is_active: true,
    }))

    let created: SellerAccountWithSecrets[] = []
    if (rows.length > 0) {
      const { data, error } = await service.from('seller_accounts').insert(rows).select('*')
      if (error) {
        throw new ApiError(500, 'DB_ERROR', '기본 판매 계정을 만들지 못했습니다', { reason: error.message })
      }
      created = (data ?? []) as unknown as SellerAccountWithSecrets[]
    }

    const { data: allRows } = await service
      .from('seller_accounts')
      .select('*')
      .eq('warehouse_id', actor.warehouseId)
    const accounts = sortSellerAccounts(
      ((allRows ?? created) as unknown as SellerAccountWithSecrets[]).map((row) => sanitizeSellerAccount(row)),
    )

    if (created.length > 0) {
      await writeAudit(actor, {
        action: 'seller_account.create',
        target_table: 'seller_accounts',
        target_id: null,
        payload: {
          source: 'presets',
          created: created.map((row) => ({ id: row.id, channel: row.channel, account_label: row.account_label })),
          skipped: SELLER_ACCOUNT_PRESETS.length - created.length,
        },
      })
    }

    return ok({
      created: created.length,
      skipped: SELLER_ACCOUNT_PRESETS.length - created.length,
      accounts,
    })
  } catch (err) {
    return errorResponse(err)
  }
}
