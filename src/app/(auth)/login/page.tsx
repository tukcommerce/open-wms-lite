'use client'

import Link from 'next/link'
import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  DEFAULT_SIGNED_IN_PATH,
  MIN_PASSWORD_LENGTH,
  RESET_EMAIL_SENT_MESSAGE,
  resetRedirectUrl,
  resolveNextPath,
  signupRedirectUrl,
  validateEmail,
  validatePasswordConfirm,
} from '@/lib/auth/password-reset'
import { mapAuthError } from '@/lib/auth/auth-errors'

/**
 * 로그인 · 회원가입 · 비밀번호 찾기 (한 화면).
 * 첫 화면에서 가장 눈에 띄는 버튼은 "로그인 없이 3분 체험하기" → /demo.
 */

type Mode = 'signin' | 'signup' | 'reset'

const EYE_OPEN =
  'M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178zM15 12a3 3 0 11-6 0 3 3 0 016 0z'
const EYE_CLOSED =
  'M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [mode, setMode] = useState<Mode>('signin')
  const [resetSent, setResetSent] = useState(false)
  const [signedUp, setSignedUp] = useState(false)

  const inputClass =
    'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'

  function nextPathFromLocation(): string {
    if (typeof window === 'undefined') return DEFAULT_SIGNED_IN_PATH
    const next = new URLSearchParams(window.location.search).get('next')
    return resolveNextPath(next, DEFAULT_SIGNED_IN_PATH)
  }

  function changeMode(next: Mode) {
    setMode(next)
    setError('')
    setResetSent(false)
    setSignedUp(false)
    setPassword('')
    setPasswordConfirm('')
    setShowPassword(false)
  }

  function validate(): string | null {
    const emailError = validateEmail(email)
    if (emailError) return emailError
    if (mode === 'reset') return null

    if (!password) return '비밀번호를 입력해 주세요.'
    if (mode === 'signup') {
      if (password.length < MIN_PASSWORD_LENGTH) {
        return `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상 입력해 주세요.`
      }
      const confirmError = validatePasswordConfirm(password, passwordConfirm)
      if (confirmError) return confirmError
    }
    return null
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    const invalid = validate()
    if (invalid) {
      setError(invalid)
      return
    }

    const supabase = createClient()
    setLoading(true)

    if (mode === 'reset') {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: resetRedirectUrl(window.location.origin),
      })
      setLoading(false)
      if (resetError) {
        setError(mapAuthError(resetError))
        return
      }
      setResetSent(true)
      return
    }

    if (mode === 'signup') {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: signupRedirectUrl(window.location.origin),
          data: { full_name: email.trim().split('@')[0], role: 'admin' },
        },
      })
      if (signUpError) {
        setError(mapAuthError(signUpError))
        setLoading(false)
        return
      }
      // 이메일 확인이 켜져 있으면 세션이 아직 없다 — 메일함 안내를 보여 준다.
      if (!data.session) {
        setLoading(false)
        setSignedUp(true)
        return
      }
    } else {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (signInError) {
        setError(mapAuthError(signInError))
        setLoading(false)
        return
      }
    }

    window.location.href = nextPathFromLocation()
  }

  const submitLabel = loading
    ? '처리 중...'
    : mode === 'reset'
      ? '재설정 메일 받기'
      : mode === 'signup'
        ? '계정 만들기'
        : '로그인'

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <Link href="/" className="inline-flex items-center gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-base font-bold text-white">W</span>
            <span className="text-xl font-bold text-gray-900">Open WMS Lite</span>
          </Link>
          <p className="mt-1 text-sm text-gray-500">주문 수집 + CS 반자동 · 1단계 무료 오픈소스</p>
        </div>

        {/* 로그인 없이 3분 체험 */}
        <div className="mb-5 rounded-2xl border border-blue-200 bg-blue-50 p-3">
          <p className="text-center text-xs font-medium text-blue-900">가입 전에 먼저 써 보고 싶다면?</p>
          <Link
            href="/demo"
            className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700"
          >
            로그인 없이 3분 체험하기 →
          </Link>
        </div>

        {mode === 'reset' && resetSent ? (
          <div className="space-y-4">
            <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
              {RESET_EMAIL_SENT_MESSAGE}
            </div>
            <p className="text-sm text-gray-500">메일이 오지 않으면 주소를 다시 확인하거나, 잠시 후 다시 요청해 주세요.</p>
            <button
              type="button"
              onClick={() => changeMode('signin')}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              로그인으로 돌아가기
            </button>
          </div>
        ) : signedUp ? (
          <div className="space-y-4">
            <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
              가입 확인 메일을 보냈습니다. 메일함의 인증 링크를 누르면 바로 로그인됩니다.
            </div>
            <p className="text-sm text-gray-500">
              메일이 오지 않으면 스팸함을 확인하거나 잠시 후 다시 시도해 주세요. Supabase 설정에서 이메일 확인을 끄면 가입 즉시 로그인됩니다.
            </p>
            <button
              type="button"
              onClick={() => changeMode('signin')}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              로그인 화면으로
            </button>
          </div>
        ) : (
          <>
            {mode === 'reset' && (
              <p className="mb-4 text-sm text-gray-600">
                가입한 이메일을 입력하면 비밀번호를 새로 만들 수 있는 링크를 보내 드립니다.
              </p>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-gray-700">
                  이메일
                </label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className={inputClass}
                  placeholder="you@example.com"
                  autoComplete="email"
                  aria-invalid={Boolean(error) && error.includes('이메일')}
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <label htmlFor="password" className="block text-sm font-medium text-gray-700">
                    비밀번호
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : undefined}
                      className={`${inputClass} pr-12`}
                      placeholder="••••••••"
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                      aria-pressed={showPassword}
                      title={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                      className="absolute inset-y-0 right-0 mt-1 flex w-11 items-center justify-center rounded-r-lg text-gray-400 hover:text-gray-700"
                    >
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d={showPassword ? EYE_CLOSED : EYE_OPEN} />
                      </svg>
                    </button>
                  </div>
                </div>
              )}

              {mode === 'signup' && (
                <div>
                  <label htmlFor="password-confirm" className="block text-sm font-medium text-gray-700">
                    비밀번호 확인
                  </label>
                  <input
                    id="password-confirm"
                    type={showPassword ? 'text' : 'password'}
                    value={passwordConfirm}
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    className={inputClass}
                    placeholder="••••••••"
                    autoComplete="new-password"
                  />
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-600">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50"
              >
                {submitLabel}
              </button>
            </form>

            {mode === 'reset' ? (
              <p className="mt-4 text-center text-sm">
                <button
                  type="button"
                  onClick={() => changeMode('signin')}
                  className="inline-flex min-h-9 items-center px-2 font-medium text-blue-600 hover:text-blue-700"
                >
                  로그인으로 돌아가기
                </button>
              </p>
            ) : (
              <>
                <p className="mt-4 text-center text-sm text-gray-500">
                  {mode === 'signup' ? '이미 계정이 있으신가요?' : '계정이 없으신가요?'}{' '}
                  <button
                    type="button"
                    onClick={() => changeMode(mode === 'signup' ? 'signin' : 'signup')}
                    className="inline-flex min-h-9 items-center px-2 font-medium text-blue-600 hover:text-blue-700"
                  >
                    {mode === 'signup' ? '로그인' : '회원가입'}
                  </button>
                </p>

                {mode === 'signin' && (
                  <p className="mt-1 text-center">
                    <button
                      type="button"
                      onClick={() => changeMode('reset')}
                      className="inline-flex min-h-9 items-center px-2 text-sm text-gray-500 underline underline-offset-2 hover:text-gray-700"
                    >
                      비밀번호 찾기
                    </button>
                  </p>
                )}
              </>
            )}
          </>
        )}

        <p className="mt-6 text-center text-xs text-gray-400">
          <Link href="/" className="hover:text-gray-600">
            ← 소개 페이지로
          </Link>
        </p>
      </div>
    </div>
  )
}
