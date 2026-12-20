import Link from 'next/link'

/** 404 — 한국어 안내로 다음 갈 곳을 알려 준다. */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-3 p-10 text-center">
      <p className="text-sm font-semibold text-blue-600">404</p>
      <h1 className="text-xl font-semibold text-gray-900">페이지를 찾을 수 없습니다</h1>
      <p className="text-sm text-gray-500">주소가 바뀌었거나 삭제된 화면입니다.</p>
      <div className="mt-2 flex gap-2">
        <Link href="/today" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
          오늘 할 일로
        </Link>
        <Link href="/" className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
          첫 화면으로
        </Link>
      </div>
    </main>
  )
}
