import { buildInquirySampleCsv } from '@/lib/cs/inquiry-import'
import { currentSessionActor } from '@/lib/web-actor'

/**
 * GET /api/web/cs/import/template — 문의 일괄 가져오기 샘플 양식(CSV, UTF-8 BOM).
 * 그대로 열어 예시 두 줄을 지우고 문의 목록을 채워 넣으면 된다.
 */
export async function GET(): Promise<Response> {
  const actor = await currentSessionActor()
  if (!actor) {
    return Response.json({ ok: false, error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다' } }, { status: 401 })
  }

  const csv = buildInquirySampleCsv()
  return new Response(csv, {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="inquiries-sample.csv"; filename*=UTF-8''${encodeURIComponent('문의_일괄가져오기_샘플.csv')}`,
      'cache-control': 'no-store',
    },
  })
}
