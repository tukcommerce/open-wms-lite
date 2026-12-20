import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { SUPABASE_URL, SUPABASE_ANON_KEY, DB_OPTIONS } from './config'
import { DEFAULT_SIGNED_IN_PATH, isPublicAuthPath, resolveNextPath } from '@/lib/auth/password-reset'
import { isPublicAssetPath } from '@/lib/http/static-assets'
import { SESSION_USER_HEADER, sessionUserFromHeaderValue } from '@/lib/auth/session-header'

type PendingCookie = {
  name: string
  value: string
  options?: Parameters<NextResponse['cookies']['set']>[2]
}

/**
 * 미들웨어 세션 검증.
 *
 * · `auth.getUser()` 로 요청마다 세션을 검증하고, 검증된 사용자 id 는 내부 요청 헤더로 넘긴다.
 *   서버 컴포넌트의 `currentSessionActor()` 가 같은 요청에서 `getUser()` 를 또 부르지 않는다.
 * · Supabase 환경변수가 없는 환경(로컬 미리보기·빌드 검증)에서는 세션 검사 없이 통과시킨다.
 *   이때 로그인 전용 화면은 각자 "Supabase 설정 필요" 안내를 보여 준다.
 */
export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return NextResponse.next()
  }

  let pendingCookies: PendingCookie[] = []

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        pendingCookies = cookiesToSet
      },
    },
    db: DB_OPTIONS,
  })

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const isLoginPage = pathname === '/login'
  const isLanding = pathname === '/'
  const isApi = pathname.startsWith('/api/')

  function applyCookies<T extends NextResponse>(response: T): T {
    for (const cookie of pendingCookies) {
      if (cookie.value) {
        response.cookies.set(cookie.name, cookie.value, cookie.options)
      } else {
        response.cookies.set(cookie.name, '', { ...(cookie.options ?? {}), maxAge: 0 })
      }
    }
    return response
  }

  function passThrough(userId: string | null): NextResponse {
    const requestHeaders = new Headers(request.headers)
    requestHeaders.delete(SESSION_USER_HEADER)
    const verifiedId = sessionUserFromHeaderValue(userId)
    if (verifiedId) {
      requestHeaders.set(SESSION_USER_HEADER, verifiedId)
      const cookieHeader = request.cookies
        .getAll()
        .map((cookie) => `${cookie.name}=${cookie.value}`)
        .join('; ')
      if (cookieHeader) requestHeaders.set('cookie', cookieHeader)
    }
    const response = NextResponse.next({ request: { headers: requestHeaders } })
    return applyCookies(response)
  }

  function redirectTo(pathnameTo: string, keepNext = false): NextResponse {
    const url = request.nextUrl.clone()
    url.pathname = pathnameTo
    const nextParam = request.nextUrl.searchParams.get('next')
    url.search = keepNext && nextParam ? `?next=${encodeURIComponent(nextParam)}` : ''
    return applyCookies(NextResponse.redirect(url))
  }

  // API 라우트는 인증 실패를 리다이렉트(HTML) 대신 각 라우트의 401 JSON 으로 돌려준다.
  if (!user && isApi) {
    return passThrough(null)
  }

  if (!user && isPublicAssetPath(pathname)) {
    return passThrough(null)
  }

  if (!user && !isPublicAuthPath(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = `?next=${encodeURIComponent(pathname + request.nextUrl.search)}`
    return applyCookies(NextResponse.redirect(url))
  }

  // 로그인한 사람이 첫 화면(소개 페이지)·로그인 화면에 오면 오늘 할 일로 보낸다.
  if (user && (isLoginPage || isLanding)) {
    const next = isLoginPage
      ? resolveNextPath(request.nextUrl.searchParams.get('next'), DEFAULT_SIGNED_IN_PATH)
      : DEFAULT_SIGNED_IN_PATH
    return redirectTo(next)
  }

  return passThrough(user?.id ?? null)
}
