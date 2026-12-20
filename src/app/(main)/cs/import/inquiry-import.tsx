'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

interface ImportResult {
  filename: string
  format: string
  total: number
  imported: number
  failed: number
  errors: Array<{ row: number; reason: string }>
  tickets: Array<{ id: string; title: string; order_number: string | null; category: string }>
}

/** 문의 일괄 가져오기 — 엑셀/CSV 업로드 화면. */
export function InquiryImport() {
  const router = useRouter()
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState('')

  async function upload() {
    if (!file) {
      setError('업로드할 파일을 선택해 주세요')
      return
    }
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch('/api/web/cs/import', { method: 'POST', body: form })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; data?: ImportResult; error?: { message?: string } }
        | null
      if (!res.ok || !body?.ok) {
        setError(body?.error?.message ?? '가져오지 못했습니다')
        return
      }
      setResult(body.data ?? null)
      router.refresh()
    } catch {
      setError('네트워크 오류로 가져오지 못했습니다')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-gray-900">1. 파일 고르기</h2>
        <p className="mt-1 text-xs leading-relaxed text-gray-500">
          CSV · xlsx · xls · HTML 표(확장자만 xls)를 읽습니다. 첫 줄(또는 앞 10행 안)에 <strong>제목·문의내용</strong> 열이
          있어야 합니다. 자주 쓰는 열 이름: 제목, 문의내용(내용), 분류, 고객명(주문자), 연락처, 주문번호, 채널, 우선순위, 환불금액, 마감.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,.txt,.html,.htm"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full max-w-xs text-sm text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-xs file:font-medium hover:file:bg-gray-200"
          />
          <a href="/api/web/cs/import/template" className="text-xs font-medium text-blue-700 underline">
            샘플 양식(CSV) 내려받기
          </a>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={upload}
            disabled={busy || !file}
            className="inline-flex min-h-11 items-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-gray-200 disabled:text-gray-500"
          >
            {busy ? '가져오는 중...' : '문의 가져오기'}
          </button>
          <Link href="/cs/new" className="text-xs font-medium text-blue-700 underline">
            한 건만 빠르게 등록하기 →
          </Link>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
      </div>

      {result && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-bold text-gray-900">
            결과 — {result.filename} ({result.format}) · {result.total}행 중 {result.imported}건 등록
            {result.failed > 0 ? ` · ${result.failed}건 실패` : ''}
          </h2>
          <p className="mt-1 text-xs text-gray-500">
            주문번호가 있는 문의는 주문에 자동 연결했습니다. 3만 원 초과 환불은 승인 카드 승인 전에는 완료로 바꿀 수 없습니다.
          </p>
          {result.tickets.length > 0 && (
            <ul className="mt-3 divide-y divide-gray-100 rounded-xl border border-gray-200">
              {result.tickets.slice(0, 100).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <Link href={`/cs/${t.id}`} className="min-w-0 truncate font-medium text-blue-700 hover:underline">
                    {t.title}
                  </Link>
                  <span className="shrink-0 text-xs text-gray-500">
                    {t.category}
                    {t.order_number ? ` · 주문 ${t.order_number}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {result.errors.length > 0 && (
            <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto rounded-lg bg-red-50 p-3 text-xs text-red-700">
              {result.errors.map((e, idx) => (
                <li key={idx}>
                  {e.row}행: {e.reason}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex gap-2">
            <Link href="/cs" className="inline-flex min-h-10 items-center rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white hover:bg-gray-800">
              CS 관리로 가기
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
