import { Header } from '@/components/layout/header'
import { PageHead } from '@/components/ui/page-head'
import { InquiryImport } from './inquiry-import'

export const metadata = { title: '문의 일괄 가져오기' }

export default function CsImportPage() {
  return (
    <>
      <Header title="문의 일괄 가져오기" showBack />
      <main className="mx-auto max-w-3xl p-4 sm:p-6">
        <PageHead
          title="문의 일괄 가져오기"
          description="엑셀/CSV로 모아 둔 문의를 한 번에 CS 티켓으로 등록합니다."
          crumbs={[{ label: '홈', href: '/today' }, { label: 'CS 관리', href: '/cs' }, { label: '문의 일괄 가져오기' }]}
        />
        <InquiryImport />
      </main>
    </>
  )
}
