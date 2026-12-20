import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { currentSessionProfile } from '@/lib/web-actor'
import { createClient } from '@/lib/supabase/server'

/**
 * POST /api/onboarding — 회원가입 직후 첫 로그인 시 프로필·기본 창고·대표 권한을 자동으로 만든다.
 *
 * 보통은 supabase/init.sql 의 가입 트리거(`on_auth_user_created`)가 이미 만들어 둔다.
 * 트리거가 없거나(init.sql 이전에 가입한 계정) 창고가 비어 있는 경우를 위한 안전한 재시도 경로다.
 * DB 함수 `public.ensure_user_workspace()` 는 security definer 로 멱등하게 동작한다.
 *
 * HTML 폼(method=post)에서 부르면 /today 로 돌려보내고, JSON 호출에는 결과를 돌려준다.
 */
export async function POST(request: Request): Promise<Response> {
  const wantsHtml = (request.headers.get('content-type') ?? '').includes('application/x-www-form-urlencoded')
    || (request.headers.get('accept') ?? '').includes('text/html')

  try {
    let profile = await currentSessionProfile()
    let created = false
    if (!profile || !profile.warehouse_id) {
      const supabase = await createClient()
      const { data, error } = await supabase.rpc('ensure_user_workspace')
      if (error) {
        throw new ApiError(
          500,
          'DB_ERROR',
          '기본 창고를 만들지 못했습니다. Supabase SQL Editor 에서 supabase/init.sql 을 실행했는지 확인해 주세요',
        )
      }
      // RPC 가 돌려준 행을 바로 쓴다(같은 요청에서 캐시된 currentSessionProfile 은 아직 비어 있다).
      const row = (Array.isArray(data) ? data[0] : data) as typeof profile
      if (row && row.warehouse_id) profile = row
      created = true
      if (!profile) throw new ApiError(401, 'UNAUTHORIZED', '로그인이 필요합니다')
    }
    if (wantsHtml) {
      return Response.redirect(new URL('/today', request.url), 303)
    }
    return ok({ profile, created })
  } catch (err) {
    if (wantsHtml) return Response.redirect(new URL('/today', request.url), 303)
    return errorResponse(err)
  }
}
