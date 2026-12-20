import { buildSampleCsv } from '@/lib/channels/excel-orders'
import { CHANNEL_LABEL, isChannelId, type ChannelId } from '@/lib/channels/types'
import { currentSessionActor } from '@/lib/web-actor'

/**
 * GET /api/web/orders/import/template?channel=11st — 표준 주문 업로드 양식(CSV).
 *
 * 셀러오피스에서 받은 파일을 그대로 올려도 되지만, 열 이름이 채널마다 달라
 * 직접 만들 때가 더 빠를 때가 있다. 그때 쓰는 최소 양식이다.
 * UTF-8 BOM 을 붙여 엑셀에서 열어도 한글이 깨지지 않게 한다.
 */

export async function GET(request: Request): Promise<Response> {
  const actor = await currentSessionActor()
  if (!actor) {
    return Response.json({ ok: false, error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다' } }, { status: 401 })
  }

  const url = new URL(request.url)
  const raw = url.searchParams.get('channel') ?? '11st'
  const channel: ChannelId = isChannelId(raw) ? raw : '11st'

  const csv = buildSampleCsv(channel)
  const filename = `주문업로드_샘플_${CHANNEL_LABEL[channel]}.csv`

  return new Response(csv, {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="orders-sample.csv"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'cache-control': 'no-store',
    },
  })
}
