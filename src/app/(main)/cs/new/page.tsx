import { Header } from '@/components/layout/header'
import { PageHead } from '@/components/ui/page-head'
import { CsNewForm } from './cs-new-form'

export const metadata = { title: '신규 상담 등록' }
export const dynamic = 'force-dynamic'

export default async function CsNewPage({ searchParams }: { searchParams: Promise<{ order_number?: string }> }) {
  const sp = await searchParams
  const orderNumber = typeof sp?.order_number === 'string' ? sp.order_number : ''

  return (
    <>
      <Header title="신규 상담 등록" showBack />
      <main className="mx-auto max-w-3xl p-4 sm:p-6">
        <PageHead
          title="신규 상담 등록"
          description="전화·카톡·문자로 들어온 문의를 빠르게 등록합니다. 주문번호를 정확히 적으면 주문을 자동으로 연결합니다."
          crumbs={[{ label: '홈', href: '/today' }, { label: 'CS 관리', href: '/cs' }, { label: '신규 상담' }]}
        />
        <CsNewForm defaultOrderNumber={orderNumber} />
      </main>
    </>
  )
}
