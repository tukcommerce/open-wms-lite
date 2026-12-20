import { redirect } from 'next/navigation'
import { BottomTabBar } from '@/components/layout/bottom-tab-bar'
import { LogoutButton } from '@/components/layout/logout-button'
import { Sidebar } from '@/components/layout/sidebar'
import { TopBar } from '@/components/layout/top-bar'
import { currentSessionActor, currentSessionProfile, currentSessionUser } from '@/lib/web-actor'

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const user = await currentSessionUser()
  if (!user) redirect('/login')

  const profile = await currentSessionProfile()
  const actor = await currentSessionActor()

  // 로그인은 됐는데 프로필/창고가 아직 없을 때(init.sql 미적용 등) — 막다른 길 대신 안내.
  if (!profile || !actor) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-bold text-gray-900">스토어 창고를 준비하지 못했습니다</h1>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            Supabase SQL Editor 에서 저장소의 <code className="rounded bg-gray-100 px-1">supabase/init.sql</code> 을 한 번
            실행했는지 확인해 주세요. 실행했다면 새로고침하면 첫 스토어 창고(「내 첫 스토어 창고」)와 대표 권한이 자동으로
            만들어집니다.
          </p>
          <div className="mt-4 flex items-center gap-2">
            <form action="/api/onboarding" method="post" className="inline">
              <button
                type="submit"
                className="inline-flex min-h-11 items-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
              >
                다시 만들기
              </button>
            </form>
            <LogoutButton />
          </div>
        </div>
      </div>
    )
  }

  let warehouseName: string | null = null
  try {
    const { data } = await actor.supabase
      .from('warehouses')
      .select('name')
      .eq('id', actor.warehouseId)
      .maybeSingle()
    warehouseName = (data as { name?: string } | null)?.name ?? null
  } catch {
    warehouseName = null
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Sidebar />
      <div className="lg:pl-56">
        <TopBar warehouseName={warehouseName} userName={profile.full_name || profile.email} />
        <div className="pb-20 lg:pb-8">{children}</div>
      </div>
      <BottomTabBar />
    </div>
  )
}
