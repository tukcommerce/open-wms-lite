import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import {
  agentTokenPrefix,
  expiresAtFrom,
  normalizeTokenName,
  tokenState,
  TOKEN_EXPIRY_DAYS,
} from '@/lib/agent-tokens'
import { generateAgentToken, hashAgentToken } from '@/lib/agent-token-secret'
import { requireAdmin, requireSessionActor } from '../seller-accounts/_lib'

/**
 * /api/web/tokens — "내 AI 비서 연결" 에이전트 토큰(설정 화면).
 *
 * GET  : 이 창고의 토큰 목록(원문·해시 없이 접두사·상태만).
 * POST : 새 토큰 발급 { name, expires_in_days? } — 원문은 **이 응답에서 한 번만** 보여 준다.
 *
 * 토큰은 `vwms_…` 형식이고, `/api/agent/*` 와 `mcp/` 서버의 Authorization: Bearer 에 쓴다.
 * DB 에는 sha256 해시만 저장하며, 폐기는 DELETE(revoked_at 기록).
 */

interface TokenRow {
  id: string
  name: string
  token_prefix: string
  created_at: string
  last_used_at: string | null
  expires_at: string | null
  revoked_at: string | null
}

export async function GET(): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    const { data, error } = await actor.supabase
      .from('agent_tokens')
      .select('id, name, token_prefix, created_at, last_used_at, expires_at, revoked_at')
      .eq('warehouse_id', actor.warehouseId)
      .order('created_at', { ascending: false })
      .limit(100)
    if (error) throw new ApiError(500, 'DB_ERROR', '에이전트 토큰 목록을 불러오지 못했습니다')

    const tokens = ((data ?? []) as TokenRow[]).map((row) => ({ ...row, state: tokenState(row) }))
    return ok({ tokens })
  } catch (err) {
    return errorResponse(err)
  }
}

function siteOrigin(request: Request): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim()
  if (configured) return configured.replace(/\/$/, '')
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? 'https'
  return host ? `${proto}://${host}` : 'http://localhost:3000'
}

export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    requireAdmin(actor)

    const body = (await request.json().catch(() => null)) as
      | { name?: unknown; expires_in_days?: unknown }
      | null
    const name = normalizeTokenName(body?.name)
    if (!name) {
      throw new ApiError(400, 'VALIDATION_ERROR', '토큰 이름을 1~80자로 입력해 주세요', { field: 'name' })
    }
    const rawDays = Number(body?.expires_in_days ?? 0)
    const days = (TOKEN_EXPIRY_DAYS as readonly number[]).includes(rawDays) ? rawDays : 0
    const expires_at = expiresAtFrom(days)

    const token = generateAgentToken()
    const { data, error } = await actor.supabase
      .from('agent_tokens')
      .insert({
        warehouse_id: actor.warehouseId,
        name,
        token_prefix: agentTokenPrefix(token),
        token_hash: hashAgentToken(token),
        role: 'service',
        expires_at,
        created_by: actor.user.id,
      })
      .select('id, name, token_prefix, created_at, last_used_at, expires_at, revoked_at')
      .single()
    if (error || !data) throw new ApiError(500, 'DB_ERROR', '에이전트 토큰을 저장하지 못했습니다')

    const row = { ...(data as TokenRow), state: tokenState(data as TokenRow) }
    const origin = siteOrigin(request)

    const audit_id = await writeAudit(actor, {
      action: 'agent_token.create',
      target_table: 'agent_tokens',
      target_id: row.id,
      payload: { name, token_prefix: row.token_prefix, expires_at },
    })

    const invitation = [
      `내 AI 비서(피클·클로드·커서 등)야, 아래 정보로 내 쇼핑몰의 Open WMS Lite 서버에 연결해서 주문 수집과 CS 답변 초안 작성을 도와줘.`,
      `- 서버 주소: ${origin}`,
      `- 에이전트 토큰: ${token}`,
      `- API 안내: ${origin}/api/agent/me 에 Authorization: Bearer <토큰> 으로 연결하면 주문·CS 티켓을 조회·처리할 수 있어. 자세한 사용법은 저장소의 docs/agent-api.md 와 mcp/ 폴더를 봐 줘.`,
      `- 규칙: 3만 원 초과 환불은 반드시 승인 카드(cs_refund)를 만들어 내가 승인하게 해 줘. 고객에게 자동 발송은 하지 말고 답변 초안만 만들어 줘.`,
    ].join('\n')

    return ok({ token, record: row, invitation, origin, audit_id }, 201)
  } catch (err) {
    return errorResponse(err)
  }
}
