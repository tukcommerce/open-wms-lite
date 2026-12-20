import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { AGENT_TOKEN_HEAD } from './agent-tokens'

/**
 * 에이전트 토큰의 **비밀 생성·해시** (서버 전용).
 *
 * 원문은 이 파일 밖으로 나가도 저장되지 않는다 — DB 에는 `hashAgentToken()` 결과만 둔다.
 * 브라우저 번들에 들어가면 안 되므로 `agent-tokens.ts`(순수 규칙)와 분리했다.
 */

const SECRET_BYTES = 32

/** 새 토큰 원문을 만든다(암호학적 난수 32바이트, base64url 43자). */
export function generateAgentToken(): string {
  return AGENT_TOKEN_HEAD + randomBytes(SECRET_BYTES).toString('base64url')
}

/** DB 에 저장하는 값. 원문은 저장하지 않는다. */
export function hashAgentToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

/** 해시 두 개를 상수 시간으로 비교한다(값이 같으면 true). */
export function safeEqualHash(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ab.length !== bb.length) return false
  return timingSafeEqual(ab, bb)
}
