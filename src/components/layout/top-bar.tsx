import { LogoutButton } from './logout-button'

/** 데스크톱 상단바 — 스토어(창고) 이름·사용자 이름·로그아웃. */
export function TopBar({ warehouseName, userName }: { warehouseName?: string | null; userName?: string | null }) {
  return (
    <header className="sticky top-0 z-40 hidden h-14 items-center justify-between gap-3 border-b border-gray-200/80 bg-white/90 px-6 backdrop-blur lg:flex">
      <div className="min-w-0 text-sm text-gray-600">
        <span className="font-medium text-gray-800">{warehouseName || '내 첫 스토어 창고'}</span>
        {userName ? <span className="ml-2 text-xs text-gray-400">{userName}</span> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <LogoutButton />
      </div>
    </header>
  )
}
