import { z } from 'zod'
import { syncOrdersForActor } from '@/lib/channels/sync-all'
import { writeAudit } from '../../_lib/audit'
import { withAgent } from '../../_lib/auth'
import { ApiError } from '../../_lib/errors'
import { ok } from '../../_lib/response'
import { isoDate, parseBody } from '../../_lib/validate'

const schema = z.object({
  channel: z.enum(['naver', 'cafe24', '11st', 'esm', 'coupang', 'all']).default('all'),
  seller_account_id: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
})

/**
 * POST /api/agent/orders/sync {channel, from?, to?, seller_account_id?}
 *
 * 채널 주문을 호출자의 창고로 가져온다(admin 전용).
 *   - `naver`  : 스마트스토어 (네이버 커머스API)
 *   - `cafe24` : 카페24 (Admin API)
 *   - `all`    : 등록된 판매 계정 전부 + 환경변수 기본 채널
 *   - `11st` · `esm` · `coupang` : API 미제공 — 엑셀 업로드 안내를 `limited` 로 돌려준다
 *
 * 판매 계정을 설정 화면에서 등록했으면 그 자격 증명을, 없으면 환경변수를 쓴다.
 */
export const POST = withAgent(
  async (request, ctx) => {
    const body = await parseBody(request, schema)
    const result = await syncOrdersForActor(ctx, {
      channel: body.channel,
      seller_account_id: body.seller_account_id ?? null,
      from: body.from,
      to: body.to,
    })

    if (result.channels.length > 0 && result.channels.every((summary) => summary.status === 'unconfigured')) {
      throw new ApiError(400, 'CHANNEL_NOT_CONFIGURED', '요청한 채널의 자격 증명이 설정되지 않았습니다', {
        channels: result.channels.map((summary) => ({ channel: summary.channel, message: summary.message })),
      })
    }

    const audit_id = await writeAudit(ctx, {
      action: 'orders.sync',
      target_table: 'orders',
      target_id: null,
      payload: {
        source: 'agent.orders_sync',
        requested: body.channel,
        from: result.from,
        to: result.to,
        channels: result.channels.map((summary) => ({
          channel: summary.channel,
          seller_account_id: summary.seller_account_id ?? null,
          status: summary.status,
          synced: summary.synced,
          skipped: summary.skipped,
          failed: summary.failed,
        })),
      },
    })

    return ok({ from: result.from, to: result.to, channels: result.channels, audit_id })
  },
  { role: 'admin' },
)
