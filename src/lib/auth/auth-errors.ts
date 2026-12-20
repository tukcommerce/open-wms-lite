/**
 * Supabase Auth 영문 오류 → 한국어 안내.
 *
 * 로그인·회원가입·비밀번호 찾기 화면은 Supabase 가 돌려주는 영문 메시지를 그대로
 * 보여 주고 있었다(`Invalid login credentials`, `User already registered` …).
 * 현장 담당자는 그 문장을 읽고 무엇을 고쳐야 하는지 알 수 없으므로, 화면에 내보내기
 * 전에 **한 곳에서** 뜻을 옮긴다.
 *
 * Supabase 는 같은 뜻을 메시지와 코드 두 가지로 준다. 버전에 따라 문구가 조금씩
 * 달라지므로 코드(`error.code`)를 먼저 보고, 없으면 메시지의 핵심 구절로 찾는다.
 * React·Supabase 에 의존하지 않는 순수 함수만 둔다(단위 테스트 대상).
 */

export interface AuthErrorLike {
  message?: string | null
  code?: string | null
  status?: number | null
}

/** 어떤 Supabase 오류인지 — 화면이 분기할 때 쓴다. */
export type AuthErrorKind =
  | 'invalid_credentials'
  | 'email_missing'
  | 'anonymous_disabled'
  | 'already_registered'
  | 'email_not_confirmed'
  | 'weak_password'
  | 'signup_disabled'
  | 'rate_limited'
  | 'invalid_email'
  | 'session_expired'
  | 'unknown'

interface Rule {
  kind: AuthErrorKind
  /** `error.code` 값(소문자 비교). */
  codes: string[]
  /** 메시지에 들어 있는 핵심 구절(소문자 비교). */
  needles: string[]
  message: string
}

const RULES: Rule[] = [
  {
    kind: 'invalid_credentials',
    codes: ['invalid_credentials', 'invalid_grant'],
    needles: ['invalid login credentials', 'invalid credentials'],
    message: '이메일 또는 비밀번호가 올바르지 않습니다.',
  },
  {
    kind: 'email_missing',
    codes: ['email_required', 'email_address_required'],
    needles: ['missing email or phone', 'email is required'],
    message: '이메일을 입력해 주세요.',
  },
  {
    kind: 'anonymous_disabled',
    codes: ['anonymous_provider_disabled'],
    needles: ['anonymous sign-ins are disabled', 'anonymous sign-in is disabled'],
    message: '익명 로그인은 사용할 수 없습니다. 이메일로 로그인해 주세요.',
  },
  {
    kind: 'already_registered',
    codes: ['user_already_exists', 'email_exists'],
    needles: ['user already registered', 'already been registered'],
    message: '이미 가입된 이메일입니다. 로그인하거나 비밀번호를 찾아 주세요.',
  },
  {
    kind: 'email_not_confirmed',
    codes: ['email_not_confirmed'],
    needles: ['email not confirmed'],
    message: '이메일 인증이 끝나지 않았습니다. 메일함의 인증 링크를 먼저 눌러 주세요.',
  },
  {
    kind: 'weak_password',
    codes: ['weak_password', 'password_too_short'],
    needles: ['password should be at least', 'password is too short', 'weak password'],
    message: '비밀번호가 너무 짧거나 단순합니다.',
  },
  {
    kind: 'signup_disabled',
    codes: ['signup_disabled', 'email_provider_disabled'],
    needles: ['signups not allowed', 'signup is disabled'],
    message: '지금은 회원가입이 닫혀 있습니다. 관리자에게 계정을 요청해 주세요.',
  },
  {
    kind: 'rate_limited',
    codes: ['over_email_send_rate_limit', 'over_request_rate_limit', 'too_many_requests'],
    needles: ['email rate limit exceeded', 'rate limit', 'too many requests'],
    message: '요청이 너무 많습니다. 1~2분 뒤에 다시 시도해 주세요.',
  },
  {
    kind: 'invalid_email',
    codes: ['email_address_invalid'],
    needles: ['unable to validate email', 'invalid email', 'invalid format'],
    message: '올바른 이메일 형식이 아닙니다.',
  },
  {
    kind: 'session_expired',
    codes: ['session_not_found', 'refresh_token_not_found', 'session_expired'],
    needles: ['session from session_id claim in jwt does not exist', 'session missing', 'session expired', 'invalid refresh token'],
    message: '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.',
  },
]

export const AUTH_ERROR_UNKNOWN_MESSAGE = '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'

/** 오류를 종류로만 분류한다(화면 분기용). */
export function classifyAuthError(error: AuthErrorLike | null | undefined): AuthErrorKind {
  if (!error) return 'unknown'
  const code = (error.code ?? '').toLowerCase()
  const text = (error.message ?? '').toLowerCase()
  for (const rule of RULES) {
    if (code && rule.codes.includes(code)) return rule.kind
    if (text && rule.needles.some((needle) => text.includes(needle))) return rule.kind
  }
  if (error.status === 429) return 'rate_limited'
  return 'unknown'
}

/** Supabase 오류를 화면에 그대로 쓸 수 있는 한국어 문장으로 바꾼다. */
export function mapAuthError(error: AuthErrorLike | null | undefined): string {
  const kind = classifyAuthError(error)
  const rule = RULES.find((entry) => entry.kind === kind)
  return rule?.message ?? AUTH_ERROR_UNKNOWN_MESSAGE
}
