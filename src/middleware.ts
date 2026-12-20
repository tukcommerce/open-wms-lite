import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function middleware(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    // api/agent·api/mcp 은 Bearer 토큰(401 JSON), api/web 은 쿠키 세션을 라우트가 직접 검사한다(401 JSON).
    '/((?!api/agent|api/mcp|api/web|api/health|_next/static|_next/image|favicon.ico|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest|json)$).*)',
  ],
}
