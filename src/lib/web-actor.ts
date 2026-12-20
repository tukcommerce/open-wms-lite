import { cache } from 'react'
import { headers } from 'next/headers'
import type { Actor } from '@/app/api/agent/_lib/actor'
import type { Role } from '@/types/database'
import { createClient } from '@/lib/supabase/server'
import { SESSION_USER_HEADER, sessionUserFromHeaderValue } from '@/lib/auth/session-header'

/**
 * 웹 화면(쿠키 세션)용 Actor.
 *
 * 화면·서버 액션은 브라우저의 Supabase Auth 쿠키 세션을 쓰고, 창고는 `profiles.warehouse_id` 로 고정한다.
 * 로그인은 됐는데 프로필이나 창고가 아직 없으면(가입 트리거 이전 계정 등) DB 함수
 * `ensure_user_workspace()` 를 한 번 불러 프로필·기본 창고("내 첫 스토어 창고")·대표 권한을
 * 자동으로 만든다 — 회원가입 직후 막다른 길을 없앤다.
 *
 * `null` = 로그인 안 됨. 호출부가 401·403 으로 바꾼다.
 * 한 요청 안에서 여러 번 불러도 `getUser()` 와 `profiles` 조회를 한 번만 하도록 `cache()` 로 감싼다.
 */

interface SessionContext {
  supabase: Awaited<ReturnType<typeof createClient>>
  user: { id: string } | null
  profile: {
    id: string
    email: string | null
    full_name: string | null
    role: Role
    warehouse_id: string | null
  } | null
}

async function loadProfile(supabase: SessionContext['supabase'], userId: string) {
  const { data } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, warehouse_id')
    .eq('id', userId)
    .maybeSingle()
  return (data as SessionContext['profile']) ?? null
}

const loadSessionContext = cache(async (): Promise<SessionContext> => {
  let supabase: SessionContext['supabase']
  try {
    supabase = await createClient()
  } catch {
    // Supabase 환경변수가 아직 없는 첫 설치 상태 — 로그인 전으로 취급한다(페이지가 500 대신 안내를 보여 준다).
    return { supabase: null as unknown as SessionContext['supabase'], user: null, profile: null }
  }
  const headerStore = await headers().catch(() => null)
  const headerUserId = sessionUserFromHeaderValue(headerStore?.get(SESSION_USER_HEADER))

  let userId: string | null = headerUserId
  if (!userId) {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    userId = user?.id ?? null
  }
  if (!userId) return { supabase, user: null, profile: null }

  let profile = await loadProfile(supabase, userId)

  // 프로필·창고가 없으면 안전 초기화(멱등). 실패해도 화면은 "설정 필요" 안내로 이어진다.
  // 주의: RPC 뒤에 프로필을 다시 조회하지 않고 RPC 가 돌려준 행을 그대로 쓴다.
  // (같은 요청 안에서 같은 GET fetch 를 두 번 보내면 Next 의 요청 메모이제이션이 첫 빈 응답을 돌려줘
  //  첫 로그인 화면이 "창고를 준비하지 못했습니다"로 떨어졌다.)
  if (!profile || !profile.warehouse_id) {
    try {
      const { data, error } = await supabase.rpc('ensure_user_workspace')
      if (!error && data) {
        const row = (Array.isArray(data) ? data[0] : data) as SessionContext['profile'] | null
        if (row && row.warehouse_id) profile = row
      }
    } catch {
      // RPC 가 아직 없을 수 있다(supabase/init.sql 미적용) — 아래에서 null 그대로 돌려준다.
    }
  }

  if (!profile) return { supabase, user: { id: userId }, profile: null }

  return {
    supabase,
    user: { id: userId },
    profile,
  }
})

export const currentSessionActor = cache(async (): Promise<Actor | null> => {
  const ctx = await loadSessionContext()
  if (!ctx.user || !ctx.profile?.warehouse_id) return null

  return {
    supabase: ctx.supabase as unknown as Actor['supabase'],
    user: { id: ctx.user.id },
    role: ctx.profile.role,
    warehouseId: ctx.profile.warehouse_id,
  }
})

/** 로그인 정보 + 표시용 이름(화면 상단·감사 문구). 같은 요청 안에서는 한 번만 조회한다. */
export const currentSessionProfile = cache(async (): Promise<SessionContext['profile']> => {
  const ctx = await loadSessionContext()
  return ctx.profile
})

/** 로그인했는지(프로필 유무와 무관). 미들웨어 외 화면에서 "로그인 필요"를 구분할 때. */
export const currentSessionUser = cache(async (): Promise<{ id: string } | null> => {
  const ctx = await loadSessionContext()
  return ctx.user
})
