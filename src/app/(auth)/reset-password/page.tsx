'use client'

import Link from 'next/link'
import { useState, useSyncExternalStore } from 'react'
import { createClient } from '@/lib/supabase/client'
import { mapAuthError } from '@/lib/auth/auth-errors'
import {
  MIN_PASSWORD_LENGTH,
  RESET_LINK_EXPIRED_MESSAGE,
  validateNewPassword,
  validatePasswordConfirm,
} from '@/lib/auth/password-reset'

/** 메일 링크로 들어온 비밀번호 재설정 화면. */
export default function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)
  // 메일 링크가 만료되어 돌아온 경우(?error=link_expired) — 브라우저 외부 상태로 읽는다.
  const expiredFromUrl = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).get('error') === 'link_expired',
    () => false,
  )
  const expired = expiredFromUrl

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const pwError = validateNewPassword(password)
    if (pwError) {
      setError(pwError)
      return
    }
    const confirmError = validatePasswordConfirm(password, passwordConfirm)
    if (confirmError) {
      setError(confirmError)
      return
    }
    const supabase = createClient()
    setLoading(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setLoading(false)
    if (updateError) {
      setError(mapAuthError(updateError))
      return
    }
    setDone(true)
  }

  const inputClass =
    'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-gray-900">새 비밀번호 설정</h1>

        {expired ? (
          <div className="mt-4 space-y-4">
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {RESET_LINK_EXPIRED_MESSAGE}
            </p>
            <Link
              href="/login"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
            >
              로그인 화면에서 다시 요청하기
            </Link>
          </div>
        ) : done ? (
          <div className="mt-4 space-y-4">
            <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
              비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요.
            </p>
            <Link
              href="/login"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
            >
              로그인하러 가기
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4" noValidate>
            <div>
              <label htmlFor="new-password" className="block text-sm font-medium text-gray-700">
                새 비밀번호
              </label>
              <input
                id="new-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={MIN_PASSWORD_LENGTH}
                required
                className={inputClass}
                placeholder="••••••••"
                autoComplete="new-password"
              />
            </div>
            <div>
              <label htmlFor="new-password-confirm" className="block text-sm font-medium text-gray-700">
                새 비밀번호 확인
              </label>
              <input
                id="new-password-confirm"
                type="password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                minLength={MIN_PASSWORD_LENGTH}
                required
                className={inputClass}
                placeholder="••••••••"
                autoComplete="new-password"
              />
            </div>
            {error && (
              <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-600">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? '변경 중...' : '비밀번호 변경'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
