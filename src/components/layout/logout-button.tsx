'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'

export function LogoutButton({ variant = 'default' }: { variant?: 'default' | 'header' }) {
  const [loading, setLoading] = useState(false)

  async function handleLogout() {
    setLoading(true)
    try {
      const supabase = createClient()
      await supabase.auth.signOut()
    } catch {
      // 세션이 이미 없어도 로그인 화면으로 보낸다.
    }
    window.location.href = '/login'
  }

  const className =
    variant === 'header'
      ? 'flex h-11 items-center rounded-xl px-3 text-xs font-medium text-gray-600 hover:bg-gray-100'
      : 'inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-medium text-gray-600 hover:bg-gray-100'

  return (
    <button type="button" onClick={handleLogout} disabled={loading} className={className}>
      {loading ? '로그아웃 중...' : '로그아웃'}
    </button>
  )
}
