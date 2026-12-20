import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { sanitizeSellerAccount } from '@/lib/channels/seller-accounts'
import {
  credentialsOf,
  getSellerAccountWithSecrets,
  sellerAccountsServiceClient,
  type SellerAccountWithSecrets,
} from '@/lib/channels/seller-account-store'
import { testSellerAccountConnection } from '@/lib/channels/seller-account-sync'
import { requireAdmin, requireSessionActor } from '../../_lib'

/**
 * POST /api/web/seller-accounts/{id}/test — 판매 계정 연결 테스트(대표 admin).
 *
 * 자격 증명으로 실제 인증/조회를 한 번 시도하고 결과를 한국어로 돌려준다.
 * - 스마트스토어: 토큰 발급 + 1건짜리 주문 조회(권한·IP 허용 확인)
 * - 11번가: 오늘 결제완료 목록 조회(차단·키 오류를 구분해 안내)
 * - ESM: 오픈 주문 API 제한 안내(엑셀 업로드로 귀속)
 *
 * 결과는 `last_tested_at`·`last_error` 에 기록한다. 오류여도 HTTP 200 + 결과 본문으로
 * 돌려줘 화면이 "실패한 요청"이 아니라 "테스트 결과"로 보여 준다.
 */

export async function POST(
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

    const now = new Date()
    const result = await testSellerAccountConnection(existing, credentialsOf(existing), now)

    const patch = {
      last_tested_at: now.toISOString(),
      last_error: result.status === 'error' ? result.message : null,
    }
    const { data: updatedData, error: updateError } = await service
      .from('seller_accounts')
      .update(patch)
      .eq('id', id)
      .eq('warehouse_id', actor.warehouseId)
      .select('*')
      .single()
    if (updateError) {
      console.warn('[seller_accounts] 연결 테스트 기록 저장 실패:', updateError.message)
    }
    const updated = (updatedData as unknown as SellerAccountWithSecrets | null) ?? {
      ...existing,
      ...patch,
    }

    const audit_id = await writeAudit(actor, {
      action: 'seller_account.test',
      target_table: 'seller_accounts',
      target_id: id,
      payload: {
        channel: existing.channel,
        account_label: existing.account_label,
        status: result.status,
      },
    })

    return ok({ account: sanitizeSellerAccount(updated), result, audit_id })
  } catch (err) {
    return errorResponse(err)
  }
}
