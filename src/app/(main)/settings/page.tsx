import { headers } from 'next/headers'
import { Header } from '@/components/layout/header'
import { PageHead } from '@/components/ui/page-head'
import { aiDraftEngine } from '@/app/api/agent/_lib/cs'
import { tokenState } from '@/lib/agent-tokens'
import { loadSellerAccountsSanitized } from '@/lib/channels/seller-account-store'
import { currentSessionActor, currentSessionProfile } from '@/lib/web-actor'
import { SettingsClient, type TokenRow, type WarehouseRow } from './settings-client'

export const metadata = { title: '설정' }
export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const actor = await currentSessionActor()
  if (!actor) {
    return (
      <>
        <Header title="설정" />
        <main className="mx-auto max-w-lg p-4">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">로그인이 필요합니다. 다시 로그인한 뒤 시도해 주세요.</p>
        </main>
      </>
    )
  }

  const profile = await currentSessionProfile()
  const headerStore = await headers().catch(() => null)
  const host = headerStore?.get('x-forwarded-host') ?? headerStore?.get('host') ?? 'localhost:3000'
  const proto = headerStore?.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  const origin = (process.env.NEXT_PUBLIC_SITE_URL ?? `${proto}://${host}`).replace(/\/$/, '')

  const [accounts, tokensRes, warehouseRes] = await Promise.all([
    loadSellerAccountsSanitized(actor.supabase, actor.warehouseId).catch(() => []),
    actor.supabase
      .from('agent_tokens')
      .select('id, name, token_prefix, created_at, last_used_at, expires_at, revoked_at')
      .eq('warehouse_id', actor.warehouseId)
      .order('created_at', { ascending: false })
      .limit(100),
    actor.supabase
      .from('warehouses')
      .select('id, name, address, contact_phone, return_address')
      .eq('id', actor.warehouseId)
      .maybeSingle(),
  ])

  const tokens: TokenRow[] = ((tokensRes.data ?? []) as Array<Omit<TokenRow, 'state'>>).map((row) => ({
    ...row,
    state: tokenState(row),
  }))
  const warehouse = (warehouseRes.data as WarehouseRow | null) ?? null
  const ai = aiDraftEngine()

  return (
    <>
      <Header title="설정" />
      <main className="mx-auto max-w-4xl p-4 sm:p-6">
        <PageHead
          title="설정"
          description="내 스토어(판매 계정) · AI 비서 연결 토큰 · 창고 정보 · AI 답변 엔진 상태."
          crumbs={[{ label: '홈', href: '/today' }, { label: '설정' }]}
        />
        <SettingsClient
          accounts={accounts}
          tokens={tokens}
          warehouse={warehouse}
          ai={ai}
          origin={origin}
          isAdmin={profile?.role === 'admin' || actor.role === 'admin'}
        />
      </main>
    </>
  )
}
