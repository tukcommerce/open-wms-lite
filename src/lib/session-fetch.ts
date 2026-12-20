'use client'

import { createClient } from '@/lib/supabase/client'

/**
 * 브라우저에서 세션(Bearer access token)으로 서버 API 를 부르는 공통 헬퍼.
 *
 * 화면은 Supabase Auth 쿠키 세션을 쓰고, 서버 API(`/api/agent/*`, `/api/web/*`)는
 * `Authorization: Bearer <access_token>` 을 요구한다. 예전에는 검수 화면 안에만
 * 있던 코드를 꺼내 포장·승인 화면이 같은 규칙을 쓰게 했다.
 *
 * 서버 오류 봉투(`{ ok:false, error:{ code, message, details } }`)를 그대로 올린다 —
 * 호출부가 code 로 분기(예: INVALID_TRANSITION, SELF_APPROVAL)할 수 있게.
 */

export class ApiClientError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export async function sessionFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const supabase = createClient()
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token

  const headers = new Headers(init.headers)
  if (!(init.body instanceof FormData)) headers.set('content-type', 'application/json')
  if (token) headers.set('authorization', `Bearer ${token}`)

  const res = await fetch(path, { ...init, headers })
  const body = (await res.json().catch(() => null)) as
    | { ok?: boolean; data?: T; error?: { code?: string; message?: string; details?: unknown } }
    | null

  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      body?.error?.code ?? `HTTP_${res.status}`,
      body?.error?.message ?? `요청 실패 (${res.status})`,
      body?.error?.details,
    )
  }
  return (body?.data ?? body) as T
}
