import { z } from 'zod'
import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { syncOrdersForActor } from '@/lib/channels/sync-all'
import { API_CHANNEL_LABEL, type ApiChannel, type ChannelSyncSummary } from '@/lib/channels/types'
import { currentSessionActor } from '@/lib/web-actor'

/**
 * POST /api/web/orders/sync — 주문 수집 화면의 "API 실시간 수집" (쿠키 세션).
 *
 * 요청: `{ channel: 'all' | 'naver' | 'cafe24' | '11st' | 'esm' | 'coupang', from?, to?, seller_account_id? }`
 * 응답: `{ ok: true, data: { from, to, channels: ChannelSyncSummary[] } }`
 *
 * 설정 → 내 스토어에 등록한 판매 계정이 있으면 그 자격 증명으로, 없으면 환경변수로 수집한다.
 * 같은 주문은 건너뛰므로 몇 번을 눌러도 안전하다.
 */

const schema = z.object({
  channel: z.enum(['all', 'naver', 'cafe24', '11st', 'esm', 'coupang']).default('all'),
  seller_account_id: z.uuid().optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'from 은 YYYY-MM-DD 형식이어야 합니다')
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'to 는 YYYY-MM-DD 형식이어야 합니다')
    .optional(),
})

export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await currentSessionActor()
    if (!actor) throw new ApiError(401, 'UNAUTHORIZED', '로그인이 필요합니다')

    let body: unknown = {}
    try {
      body = await request.json()
    } catch {
      body = {}
    }
    const parsed = schema.safeParse(body ?? {})
    if (!parsed.success) {
      throw new ApiError(400, 'VALIDATION_ERROR', '수집 요청이 올바르지 않습니다', {
        fieldErrors: z.flattenError(parsed.error).fieldErrors,
      })
    }

    const result = await syncOrdersForActor(actor, {
      channel: parsed.data.channel,
      seller_account_id: parsed.data.seller_account_id ?? null,
      from: parsed.data.from,
      to: parsed.data.to,
    })

    const audit_id = await writeAudit(actor, {
      action: 'orders.sync',
      target_table: 'orders',
      target_id: null,
      payload: {
        source: 'web.orders_collect',
        from: result.from,
        to: result.to,
        requested: parsed.data.channel,
        seller_account_id: parsed.data.seller_account_id ?? null,
        seller_account_ids: result.syncedAccountIds,
        channels: result.channels.map((summary: ChannelSyncSummary) => ({
          channel: summary.channel,
          label: summary.account_label ?? API_CHANNEL_LABEL[summary.channel as ApiChannel] ?? summary.channel,
          status: summary.status,
          total: summary.total,
          synced: summary.synced,
          skipped: summary.skipped,
          failed: summary.failed,
        })),
      },
    })

    return ok({ from: result.from, to: result.to, channels: result.channels, audit_id })
  } catch (err) {
    return errorResponse(err)
  }
}
