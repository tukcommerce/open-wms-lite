import { describe, expect, it } from 'vitest'
import { classifyAuthError, mapAuthError } from '../src/lib/auth/auth-errors'
import {
  DEFAULT_SIGNED_IN_PATH,
  isPublicAuthPath,
  readRecoveryParams,
  resetRedirectUrl,
  resolveNextPath,
  signupRedirectUrl,
  validateEmail,
  validateNewPassword,
  validatePasswordConfirm,
} from '../src/lib/auth/password-reset'
import { isPathActive } from '../src/lib/navigation/menu'

describe('로그인·회원가입 오류 한국어 안내', () => {
  it('Supabase 영문 오류를 코드/메시지로 분류한다', () => {
    expect(classifyAuthError({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe('invalid_credentials')
    expect(mapAuthError({ code: 'invalid_credentials' })).toBe('이메일 또는 비밀번호가 올바르지 않습니다.')
    expect(mapAuthError({ message: 'User already registered' })).toBe('이미 가입된 이메일입니다. 로그인하거나 비밀번호를 찾아 주세요.')
    expect(mapAuthError({ status: 429 })).toBe('요청이 너무 많습니다. 1~2분 뒤에 다시 시도해 주세요.')
    expect(mapAuthError({ message: 'something odd' })).toBe('요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  })
})

describe('공개 경로·리다이렉트 안전 규칙', () => {
  it('첫 화면·체험·로그인·콜백·재설정만 비로그인 공개', () => {
    expect(isPublicAuthPath('/')).toBe(true)
    expect(isPublicAuthPath('/demo')).toBe(true)
    expect(isPublicAuthPath('/demo/anything')).toBe(true)
    expect(isPublicAuthPath('/login')).toBe(true)
    expect(isPublicAuthPath('/auth/callback')).toBe(true)
    expect(isPublicAuthPath('/reset-password')).toBe(true)
    expect(isPublicAuthPath('/today')).toBe(false)
    expect(isPublicAuthPath('/orders')).toBe(false)
    expect(isPublicAuthPath('/cs')).toBe(false)
    expect(isPublicAuthPath('/settings')).toBe(false)
  })

  it('열린 리다이렉트(next=//evil.com)를 막는다', () => {
    expect(resolveNextPath('/cs?status=open')).toBe('/cs?status=open')
    expect(resolveNextPath('//evil.com')).toBe(DEFAULT_SIGNED_IN_PATH)
    expect(resolveNextPath('https://evil.com')).toBe(DEFAULT_SIGNED_IN_PATH)
    expect(resolveNextPath('/\\evil.com')).toBe(DEFAULT_SIGNED_IN_PATH)
    expect(resolveNextPath(null)).toBe(DEFAULT_SIGNED_IN_PATH)
    expect(resolveNextPath(null, '/reset-password')).toBe('/reset-password')
  })

  it('메일 링크 파라미터(code / token_hash+type)를 읽는다', () => {
    expect(readRecoveryParams(new URLSearchParams('code=abc'))).toEqual({ kind: 'code', code: 'abc' })
    expect(readRecoveryParams(new URLSearchParams('token_hash=xyz&type=signup'))).toEqual({
      kind: 'token_hash',
      tokenHash: 'xyz',
      type: 'signup',
    })
    expect(readRecoveryParams(new URLSearchParams('type=unknown'))).toEqual({ kind: 'none' })
    expect(resetRedirectUrl('https://example.com')).toBe('https://example.com/auth/callback?next=/reset-password')
    expect(signupRedirectUrl('https://example.com')).toBe('https://example.com/auth/callback?next=/today')
  })

  it('입력 검증 문구', () => {
    expect(validateEmail('')).toBe('이메일을 입력해 주세요.')
    expect(validateEmail('not-an-email')).toBe('올바른 이메일 형식이 아닙니다.')
    expect(validateEmail('a@b.co')).toBeNull()
    expect(validateNewPassword('short')).toContain('8자 이상')
    expect(validatePasswordConfirm('abcdefgh', 'abcdefgi')).toBe('비밀번호가 일치하지 않습니다.')
    expect(validatePasswordConfirm('abcdefgh', 'abcdefgh')).toBeNull()
  })

  it('메뉴 활성 판정 — 4개 메뉴(오늘 할 일·주문 수집·CS 관리·설정)', () => {
    expect(isPathActive('/today', '/today')).toBe(true)
    expect(isPathActive('/orders/123', '/orders')).toBe(true)
    expect(isPathActive('/cs/new', '/cs')).toBe(true)
    expect(isPathActive('/cs/abc', '/cs')).toBe(true)
    expect(isPathActive('/settings', '/settings')).toBe(true)
    expect(isPathActive('/orders', '/cs')).toBe(false)
    expect(isPathActive('/', '/today')).toBe(false)
  })
})
