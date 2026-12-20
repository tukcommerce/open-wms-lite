import { aiDraftEngine } from '@/app/api/agent/_lib/cs'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase/config'

export const dynamic = 'force-dynamic'

/** GET /api/health — 배포 확인용. 키 원문은 내려보내지 않는다. */
export async function GET(): Promise<Response> {
  const ai = aiDraftEngine()
  return Response.json({
    ok: true,
    service: 'open-wms-lite',
    version: '1.0.0',
    stage: 1,
    configured: {
      supabase: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY),
      service_role: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      ai_provider: ai.engine,
    },
    time: new Date().toISOString(),
  })
}
