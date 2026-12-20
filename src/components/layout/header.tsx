'use client'

import { useRouter } from 'next/navigation'
import { LogoutButton } from './logout-button'

interface HeaderProps {
  title: string
  subtitle?: string
  showBack?: boolean
  showLogout?: boolean
}

/** 모바일 상단바 — 화면마다 같은 높이·같은 뒤로가기 자리. */
export function Header({ title, subtitle, showBack = false, showLogout = true }: HeaderProps) {
  const router = useRouter()

  return (
    <header className="sticky top-0 z-40 border-b border-gray-200/80 bg-white/95 backdrop-blur lg:hidden">
      <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-2">
        <div className="flex min-w-0 items-center gap-1">
          {showBack && (
            <button
              type="button"
              onClick={() => router.back()}
              aria-label="뒤로 가기"
              title="뒤로 가기"
              className="-ml-1 flex h-11 w-11 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 active:bg-gray-200"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
              </svg>
            </button>
          )}
          <div className="min-w-0 px-1">
            <p role="heading" aria-level={1} className="truncate text-base font-semibold text-gray-900">
              {title}
            </p>
            {subtitle && <p className="truncate text-[11px] text-gray-500">{subtitle}</p>}
          </div>
        </div>
        {showLogout && <LogoutButton variant="header" />}
      </div>
    </header>
  )
}
