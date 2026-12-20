import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  DEFAULT_SIGNED_IN_PATH,
  readRecoveryParams,
  resolveNextPath,
  RESET_PASSWORD_PATH,
} from '@/lib/auth/password-reset'

/**
 * 메일 링크 → 세션 교환 → 목적지.
 *
 * Supabase 메일 링크는 ① PKCE 흐름이면 `?code=...`, ② 템플릿이 token_hash 를 직접 넘기면
 * `?token_hash=...&type=recovery|signup` 로 돌아온다. 둘 다 받아 세션 쿠키를 만든 뒤
 * `next`(기본 `/today`, 재설정 메일은 `/reset-password`)로 보낸다.
 * 링크가 만료됐으면 재설정 화면에 안내를 띄운다.
 */

export const dynamic = 'force-dynamic'

function requestOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host')
  if (forwardedHost) {
    const proto = request.headers.get('x-forwarded-proto') ?? 'https'
    return `${proto}://${forwardedHost}`
  }
  return request.nextUrl.origin
}

export async function GET(request: NextRequest) {
  const origin = requestOrigin(request)
  const next = resolveNextPath(request.nextUrl.searchParams.get('next'), DEFAULT_SIGNED_IN_PATH)
  const expired = new URL(RESET_PASSWORD_PATH, origin)
  expired.searchParams.set('error', 'link_expired')

  if (request.nextUrl.searchParams.get('error')) {
    return NextResponse.redirect(expired)
  }

  const params = readRecoveryParams(request.nextUrl.searchParams)
  if (params.kind === 'none') {
    return NextResponse.redirect(expired)
  }

  const supabase = await createClient()
  const { error } =
    params.kind === 'code'
      ? await supabase.auth.exchangeCodeForSession(params.code)
      : await supabase.auth.verifyOtp({ token_hash: params.tokenHash, type: params.type })

  if (error) {
    return NextResponse.redirect(expired)
  }

  return NextResponse.redirect(new URL(next, origin))
}
