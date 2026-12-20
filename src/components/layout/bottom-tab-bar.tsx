'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { isPathActive } from '@/lib/navigation/menu'

/** 모바일 하단 탭바 — 데스크톱 사이드바와 같은 4개 메뉴. */
export const BOTTOM_TABS = [
  { href: '/today', label: '오늘 할 일', match: ['/today'] },
  { href: '/orders', label: '주문 수집', match: ['/orders'] },
  { href: '/cs', label: 'CS 관리', match: ['/cs'] },
  { href: '/settings', label: '설정', match: ['/settings'] },
]

export function BottomTabBar() {
  const pathname = usePathname()

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-gray-200 bg-white lg:hidden">
      <div className="mx-auto flex max-w-lg items-center justify-around">
        {BOTTOM_TABS.map((tab) => {
          const isActive = isPathActive(pathname, tab.href, tab.match)
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 text-xs transition-colors ${
                isActive ? 'text-blue-600' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <span className="whitespace-nowrap font-medium">{tab.label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
