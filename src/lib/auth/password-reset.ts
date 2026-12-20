/**
 * 로그인·비밀번호 재설정 흐름의 규칙 — 로그인 화면·재설정 화면·`/auth/callback` 라우트가
 * 같은 검증과 문구를 쓰도록 한 곳에 모은다.
 *
 * 화면(클라이언트)과 라우트(서버) 양쪽에서 쓰이므로 React·Supabase 에 의존하지 않는 순수 함수만 둔다.
 */

/** 새 비밀번호 최소 길이 (Supabase 비밀번호 정책과 별개로 화면에서 먼저 막는다). */
export const MIN_PASSWORD_LENGTH = 8

export const RESET_EMAIL_SENT_MESSAGE =
  '비밀번호 재설정 메일을 보냈습니다. 메일함(스팸함 포함)을 확인해 주세요.'

export const RESET_LINK_EXPIRED_MESSAGE =
  '재설정 링크가 만료되었거나 유효하지 않습니다. 다시 요청해 주세요.'

/** 재설정 화면의 기본 목적지. */
export const RESET_PASSWORD_PATH = '/reset-password'

/** 로그인 후 기본 목적지 — 오늘 할 일. */
export const DEFAULT_SIGNED_IN_PATH = '/today'

/** 로그인 없이 열려 있어야 하는 공개 경로 — 프록시(middleware)가 이 경로를 막지 않는다. */
const PUBLIC_AUTH_PATHS = ['/', '/demo', '/login', '/auth/callback', RESET_PASSWORD_PATH]

export function isPublicAuthPath(pathname: string): boolean {
  return PUBLIC_AUTH_PATHS.some((path) => pathname === path || (path !== '/' && pathname.startsWith(`${path}/`)))
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 이메일 입력 검증 — 문제가 있으면 한국어 안내, 없으면 null. */
export function validateEmail(email: string): string | null {
  const value = email.trim()
  if (!value) return '이메일을 입력해 주세요.'
  if (!EMAIL_PATTERN.test(value)) return '올바른 이메일 형식이 아닙니다.'
  return null
}

/** 새 비밀번호 검증 — 문제가 있으면 한국어 안내, 없으면 null. */
export function validateNewPassword(password: string): string | null {
  if (!password) return '새 비밀번호를 입력해 주세요.'
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상 입력해 주세요.`
  }
  return null
}

/** 비밀번호 확인 검증. */
export function validatePasswordConfirm(password: string, confirm: string): string | null {
  if (!confirm) return '비밀번호 확인을 입력해 주세요.'
  if (password !== confirm) return '비밀번호가 일치하지 않습니다.'
  return null
}

/** 재설정 메일의 redirectTo — 메일 링크 → `/auth/callback` → `/reset-password`. */
export function resetRedirectUrl(origin: string): string {
  return `${origin}/auth/callback?next=${RESET_PASSWORD_PATH}`
}

/** 회원가입 확인 메일의 redirectTo — 메일 링크 → `/auth/callback` → `/today`. */
export function signupRedirectUrl(origin: string): string {
  return `${origin}/auth/callback?next=${DEFAULT_SIGNED_IN_PATH}`
}

/**
 * 콜백 이후 이동할 내부 경로만 허용한다.
 *
 * `next` 는 우리가 만든 링크에서 오지만 사용자가 바꿀 수 있는 값이라, 외부 주소(`//evil.com`,
 * `/\evil.com`)로 튕기는 열린 리다이렉트를 막고 기본값으로 되돌린다.
 */
export function resolveNextPath(next: string | null | undefined, fallback = DEFAULT_SIGNED_IN_PATH): string {
  if (!next) return fallback
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) {
    return fallback
  }
  return next
}

/** Supabase 메일 링크가 콜백에 넘기는 파라미터 — PKCE `code` 또는 `token_hash`+`type`. */
export type RecoveryParams =
  | { kind: 'code'; code: string }
  | { kind: 'token_hash'; tokenHash: string; type: RecoveryEmailOtpType }
  | { kind: 'none' }

/** `verifyOtp` 로 받아 줄 수 있는 메일 OTP 종류. 그 밖의 type 은 링크로 취급하지 않는다. */
const EMAIL_OTP_TYPES = ['recovery', 'email', 'signup', 'invite', 'magiclink'] as const
export type RecoveryEmailOtpType = (typeof EMAIL_OTP_TYPES)[number]

export function readRecoveryParams(params: URLSearchParams): RecoveryParams {
  const code = params.get('code')?.trim()
  if (code) return { kind: 'code', code }

  const tokenHash = params.get('token_hash')?.trim()
  const type = params.get('type')?.trim()
  if (tokenHash && type && (EMAIL_OTP_TYPES as readonly string[]).includes(type)) {
    return { kind: 'token_hash', tokenHash, type: type as RecoveryEmailOtpType }
  }
  return { kind: 'none' }
}
