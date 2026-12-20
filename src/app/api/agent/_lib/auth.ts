import type { Role } from '@/types/database'
import { looksLikeAgentToken } from '@/lib/agent-tokens'
import { hashAgentToken, safeEqualHash } from '@/lib/agent-token-secret'
import { ApiError, unauthorized } from './errors'
import { errorResponse } from './response'
import { createAgentClient, createServiceClient, type AgentSupabase } from './supabase'

export interface AgentUser {
  id: string | null
  email: string | null
}

export interface AgentContext {
  supabase: AgentSupabase
  user: AgentUser
  profile: {
    id: string
    email: string | null
    full_name: string | null
    role: Role
    warehouse_id: string | null
  }
  role: Role
  /** Always a string when `requireWarehouse` (default) is on. */
  warehouseId: string
  /** true = 화면(설정)에서 발급한 `vwms_…` 에이전트 토큰으로 호출. 사람 id 가 없다. */
  serviceToken?: boolean
}

export interface AuthOptions {
  /** Reject users with no warehouse assigned (default true). */
  requireWarehouse?: boolean
  /** Restrict to a role (e.g. 'admin'). */
  role?: Role
}

export function extractBearer(request: Request): string {
  const header = request.headers.get('authorization') ?? ''
  const [scheme, token] = header.split(' ')
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token?.trim()) {
    throw unauthorized('Authorization: Bearer <token> 헤더가 필요합니다')
  }
  return token.trim()
}

/** `vwms_…` 에이전트 토큰 → 토큰 소유 창고의 서비스 컨텍스트(사람 id 없음). */
async function authenticateAgentToken(token: string, options: AuthOptions): Promise<AgentContext> {
  const service = createServiceClient()
  const hash = hashAgentToken(token)
  const { data, error } = await service
    .from('agent_tokens')
    .select('id, warehouse_id, name, token_hash, revoked_at, expires_at')
    .eq('token_hash', hash)
    .maybeSingle()

  if (error || !data) throw unauthorized('에이전트 토큰이 유효하지 않습니다')
  const row = data as { id: string; warehouse_id: string; token_hash: string; revoked_at: string | null; expires_at: string | null }
  if (!safeEqualHash(row.token_hash, hash)) throw unauthorized('에이전트 토큰이 유효하지 않습니다')
  if (row.revoked_at) throw unauthorized('폐기된 에이전트 토큰입니다')
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) throw unauthorized('만료된 에이전트 토큰입니다')

  if (options.role && options.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN_ROLE', '에이전트 토큰은 admin 권한만 가집니다')
  }

  // 마지막 사용 시각 기록(실패해도 인증은 계속).
  await service.from('agent_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', row.id)

  return {
    supabase: service,
    user: { id: null, email: null },
    profile: { id: row.id, email: null, full_name: `에이전트 토큰`, role: 'admin', warehouse_id: row.warehouse_id },
    role: 'admin',
    warehouseId: row.warehouse_id,
    serviceToken: true,
  }
}

/**
 * Verify the bearer token. `vwms_…` 는 설정 화면에서 발급한 에이전트 토큰(서비스 롤, 사람 id 없음),
 * 그 밖의 토큰은 Supabase Auth access token 으로 검증한다. 창고는 항상 token/profile 에서 나온다.
 */
export async function authenticate(request: Request, options: AuthOptions = {}): Promise<AgentContext> {
  const { requireWarehouse = true, role } = options
  const token = extractBearer(request)

  if (looksLikeAgentToken(token)) {
    const ctx = await authenticateAgentToken(token, options)
    if (requireWarehouse && !ctx.warehouseId) {
      throw new ApiError(403, 'NO_WAREHOUSE', '배정된 창고가 없습니다')
    }
    return ctx
  }

  const supabase = createAgentClient(token)

  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data?.user) {
    throw unauthorized('토큰이 유효하지 않거나 만료되었습니다')
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, warehouse_id')
    .eq('id', data.user.id)
    .maybeSingle()

  if (profileError || !profile) {
    throw new ApiError(403, 'PROFILE_NOT_FOUND', '프로필을 찾을 수 없습니다')
  }

  if (requireWarehouse && !profile.warehouse_id) {
    throw new ApiError(403, 'NO_WAREHOUSE', '배정된 창고가 없습니다. 다시 로그인하면 기본 창고가 자동으로 만들어집니다')
  }

  if (role && profile.role !== role) {
    throw new ApiError(403, 'FORBIDDEN_ROLE', `${role} 권한이 필요합니다`)
  }

  return {
    supabase,
    user: { id: data.user.id, email: data.user.email ?? null },
    profile,
    role: profile.role,
    warehouseId: profile.warehouse_id ?? '',
  }
}

export type AgentHandler = (request: Request, ctx: AgentContext) => Promise<Response>

/** Authenticated route wrapper: auth → handler → uniform error envelope. */
export function withAgent(handler: AgentHandler, options?: AuthOptions) {
  return async (request: Request): Promise<Response> => {
    try {
      const ctx = await authenticate(request, options)
      return await handler(request, ctx)
    } catch (err) {
      return errorResponse(err)
    }
  }
}

/** Unauthenticated route wrapper (login / refresh): only the error envelope. */
export function withPublic(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    try {
      return await handler(request)
    } catch (err) {
      return errorResponse(err)
    }
  }
}
