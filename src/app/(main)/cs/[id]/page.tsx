import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Header } from '@/components/layout/header'
import { PageHead } from '@/components/ui/page-head'
import { aiDraftEngine } from '@/app/api/agent/_lib/cs'
import { getCsTicketDetail } from '@/app/api/agent/_lib/cs-tickets'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { currentSessionActor, currentSessionProfile } from '@/lib/web-actor'
import { CsTicketDetail } from './cs-ticket-detail'

export const metadata = { title: 'CS 상담 상세' }
export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function CsTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await currentSessionActor()
  if (!actor) {
    return (
      <>
        <Header title="CS 상담 상세" showBack />
        <main className="mx-auto max-w-lg p-4">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">로그인이 필요합니다.</p>
        </main>
      </>
    )
  }
  const { id } = await params
  if (!UUID_RE.test(id)) notFound()

  let detail: Awaited<ReturnType<typeof getCsTicketDetail>>
  try {
    detail = await getCsTicketDetail(actor, id)
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 403)) notFound()
    return (
      <>
        <Header title="CS 상담 상세" showBack />
        <main className="mx-auto max-w-lg p-4">
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            상담을 불러오지 못했습니다. Supabase SQL Editor 에서 <code>supabase/init.sql</code> 을 실행했는지 확인해 주세요.
          </p>
        </main>
      </>
    )
  }

  const profile = await currentSessionProfile()
  const ai = aiDraftEngine()

  return (
    <>
      <Header title="CS 상담 상세" showBack />
      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        <PageHead
          title="CS 상담 상세"
          description="상태·분류 변경, 빠른 조치, 3만 원 초과 환불 승인, AI 답변 초안, 주문 연결을 한 화면에서 처리합니다."
          crumbs={[{ label: '홈', href: '/today' }, { label: 'CS 관리', href: '/cs' }, { label: '상담 상세' }]}
          actions={
            <Link href="/cs" className="rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
              ← CS 목록
            </Link>
          }
        />
        <CsTicketDetail
          ticket={detail.ticket}
          logs={detail.logs}
          drafts={detail.drafts as unknown as Parameters<typeof CsTicketDetail>[0]['drafts']}
          approvals={detail.approvals}
          order={detail.order}
          returns={detail.returns}
          ai={ai}
          currentUser={{ id: actor.user.id, role: profile?.role ?? actor.role }}
        />
      </main>
    </>
  )
}
