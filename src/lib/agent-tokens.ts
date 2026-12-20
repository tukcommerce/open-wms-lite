/**
 * 에이전트 토큰의 **형식·표시 규칙** (순수, 비밀 없음).
 *
 * 이 파일은 브라우저 번들에도 들어간다(관리 화면의 목록·입력 검증). 그래서
 * `node:crypto` 를 쓰지 않는다 — 난수 생성·해시는 `agent-token-secret.ts`(서버 전용)에 있다.
 *
 * 원칙
 *   - 원문은 발급 응답에서 한 번만 보여 주고 DB 에는 sha256 해시만 남긴다.
 *   - 형식은 `vwms_` + base64url(32바이트) = 48자. 앞 6자를 접두사로 저장해
 *     목록에서 어느 토큰인지 알아본다(원문 복원 불가).
 *   - 비교는 상수 시간(timingSafeEqual) — `agent-token-secret.ts`.
 */

export const AGENT_TOKEN_HEAD = 'vwms_'

/** `vwms_` + 43자 base64url. */
export const AGENT_TOKEN_PATTERN = /^vwms_[A-Za-z0-9_-]{43}$/

/** 목록 표시용 접두사 — `vwms_ab12cd` (원문의 앞부분일 뿐, 나머지는 복원 불가). */
export function agentTokenPrefix(token: string): string {
  const body = token.startsWith(AGENT_TOKEN_HEAD) ? token.slice(AGENT_TOKEN_HEAD.length) : token
  return AGENT_TOKEN_HEAD + body.slice(0, 6)
}

/** 발급 직후 "다시 볼 수 없습니다" 안내에 쓰는 가림 표시. */
export function maskAgentToken(token: string): string {
  return `${agentTokenPrefix(token)}${'•'.repeat(8)}`
}

/** 이 문자열이 우리가 발급한 형식의 토큰인지(값 검증 아님, 조회 여부 판단용). */
export function looksLikeAgentToken(value: unknown): value is string {
  return typeof value === 'string' && AGENT_TOKEN_PATTERN.test(value)
}

/** 토큰 이름 검증(관리 화면·서버 액션 공용). */
export function normalizeTokenName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.trim().replace(/\s+/g, ' ')
  if (name.length === 0 || name.length > 80) return null
  return name
}

/** 발급자가 고를 수 있는 만료 기간(일). 0 = 만료 없음. */
export const TOKEN_EXPIRY_DAYS = [0, 30, 90, 365] as const

/** 발급 시각 + 일수 → 만료 시각(ISO). 0 이면 만료 없음(null). */
export function expiresAtFrom(days: number, now: Date = new Date()): string | null {
  if (!Number.isFinite(days) || days <= 0) return null
  return new Date(now.getTime() + Math.min(days, 3650) * 86_400_000).toISOString()
}

/** 목록에서 보여 줄 상태. */
export type TokenState = 'active' | 'revoked' | 'expired'

export function tokenState(
  row: { revoked_at?: string | null; expires_at?: string | null },
  now: Date = new Date(),
): TokenState {
  if (row.revoked_at) return 'revoked'
  if (row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()) return 'expired'
  return 'active'
}
