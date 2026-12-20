import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/supabase/config'
import { ApiError } from './errors'

export type AgentSupabase = SupabaseClient

const NO_SESSION = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
} as const

/**
 * Client that acts on behalf of the user whose access token is given.
 * The bearer token is forwarded on every PostgREST request so that
 * `auth.uid()` (and any future RLS policy) resolves to that user.
 * No cookies are involved — the Android agent only has a token.
 */
function assertPublicConfig(): void {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new ApiError(503, 'CONFIG_ERROR', 'Supabase 환경변수(NEXT_PUBLIC_SUPABASE_URL · NEXT_PUBLIC_SUPABASE_ANON_KEY)가 설정되지 않았습니다')
  }
}

export function createAgentClient(accessToken: string): AgentSupabase {
  assertPublicConfig()
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: NO_SESSION,
  })
}

/** Anonymous client, used only for login / token refresh. */
export function createAnonClient(): AgentSupabase {
  assertPublicConfig()
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: NO_SESSION })
}

/**
 * Service-role client — bypasses RLS. Only the MCP server uses it, and only
 * when a machine token (not a user token) is presented: a headless agent has
 * no Supabase session, so `agent_audit` (the one table with RLS) could not be
 * written otherwise. Every query built on top of it is still scoped to the
 * single `warehouse_id` resolved for that call.
 */
export function createServiceClient(): AgentSupabase {
  assertPublicConfig()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) {
    throw new ApiError(503, 'CONFIG_ERROR', 'SUPABASE_SERVICE_ROLE_KEY 가 설정되지 않았습니다. .env.example 을 참고해 환경변수를 채워 주세요')
  }
  return createClient(SUPABASE_URL, key, { auth: NO_SESSION })
}
