'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { btn } from '@/components/ui/button'
import { SELLER_CHANNEL_LABEL, type SellerAccountOption } from '@/lib/channels/seller-accounts'
import { CHANNEL_LABEL, IMPORT_CHANNEL_OPTIONS, type ChannelId } from '@/lib/channels/types'

interface SyncSummary {
  channel: string
  account_label?: string | null
  status: 'ok' | 'unconfigured' | 'limited' | 'error'
  from: string
  to: string
  total: number
  synced: number
  skipped: number
  failed: number
  message: string
}

interface ImportResult {
  channel: string
  total: number
  imported: number
  skipped: number
  failed: number
  format?: string
  errors: Array<{ row: number; reason: string }>
  duplicates?: {
    total: number
    order_numbers: string[]
    in_file: { count: number; order_numbers: string[]; extra_rows: number }
    in_db: { count: number; order_numbers: string[] }
  }
}

const STATUS_STYLE: Record<SyncSummary['status'], string> = {
  ok: 'bg-green-50 text-green-700 ring-green-200',
  unconfigured: 'bg-amber-50 text-amber-800 ring-amber-200',
  limited: 'bg-gray-100 text-gray-600 ring-gray-200',
  error: 'bg-red-50 text-red-700 ring-red-200',
}
const STATUS_LABEL: Record<SyncSummary['status'], string> = {
  ok: '완료',
  unconfigured: '미설정',
  limited: '엑셀 업로드',
  error: '실패',
}

/**
 * 주문 수집 드로어 — API 실시간 수집(스마트스토어·카페24) + 엑셀/CSV 일괄 업로드
 * (11번가·ESM·쿠팡·스마트스토어·표준 양식). 같은 주문번호는 자동으로 건너뜁니다.
 */
export function OrderCollect({ accounts }: { accounts: SellerAccountOption[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'api' | 'excel'>('api')

  // API 수집 상태
  const [apiChannel, setApiChannel] = useState<'all' | 'naver' | 'cafe24'>('all')
  const [apiAccount, setApiAccount] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [syncResults, setSyncResults] = useState<SyncSummary[] | null>(null)
  const [syncError, setSyncError] = useState('')

  // 엑셀 업로드 상태
  const [excelChannel, setExcelChannel] = useState<ChannelId>('11st')
  const [excelAccount, setExcelAccount] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [importError, setImportError] = useState('')

  const apiAccounts = accounts.filter((a) => a.is_active && (a.channel === 'naver' || a.channel === 'cafe24'))

  async function runSync() {
    setSyncing(true)
    setSyncError('')
    setSyncResults(null)
    try {
      const res = await fetch('/api/web/orders/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          channel: apiChannel,
          seller_account_id: apiAccount || undefined,
          from: from || undefined,
          to: to || undefined,
        }),
      })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; data?: { channels: SyncSummary[] }; error?: { message?: string } }
        | null
      if (!res.ok || !body?.ok) {
        setSyncError(body?.error?.message ?? '수집하지 못했습니다')
        return
      }
      setSyncResults(body.data?.channels ?? [])
      router.refresh()
    } catch {
      setSyncError('네트워크 오류로 수집하지 못했습니다')
    } finally {
      setSyncing(false)
    }
  }

  async function runImport() {
    if (!file) {
      setImportError('업로드할 파일을 선택해 주세요')
      return
    }
    setUploading(true)
    setImportError('')
    setImportResult(null)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('channel', excelChannel)
      if (excelAccount) form.append('seller_account_id', excelAccount)
      const res = await fetch('/api/web/orders/import', { method: 'POST', body: form })
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; data?: ImportResult; error?: { message?: string } }
        | null
      if (!res.ok || !body?.ok) {
        setImportError(body?.error?.message ?? '업로드하지 못했습니다')
        return
      }
      setImportResult(body.data ?? null)
      router.refresh()
    } catch {
      setImportError('네트워크 오류로 업로드하지 못했습니다')
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen((v) => !v)} className={btn.primary}>
        {open ? '수집 창 닫기' : '+ 주문 수집'}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center">
          <div className="w-full max-w-2xl rounded-2xl border border-gray-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-gray-900">주문 수집</h2>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-2 py-1 text-sm text-gray-500 hover:bg-gray-100">
                닫기 ✕
              </button>
            </div>

            <div className="mt-4 flex gap-1 rounded-xl bg-gray-100 p-1">
              <button
                type="button"
                onClick={() => setTab('api')}
                className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ${tab === 'api' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'}`}
              >
                API 실시간 수집
              </button>
              <button
                type="button"
                onClick={() => setTab('excel')}
                className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ${tab === 'excel' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'}`}
              >
                엑셀 / CSV 일괄 업로드
              </button>
            </div>

            {tab === 'api' ? (
              <div className="mt-4 space-y-3">
                <p className="text-xs leading-relaxed text-gray-500">
                  스마트스토어(네이버 커머스API)와 카페24(Admin API) 주문을 가져옵니다. 판매 계정을 등록하면 그 계정의
                  자격 증명을, 없으면 환경변수를 씁니다. 같은 주문번호는 건너뛰므로 여러 번 눌러도 안전합니다.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-gray-600">
                    채널
                    <select
                      value={apiChannel}
                      onChange={(e) => setApiChannel(e.target.value as 'all' | 'naver' | 'cafe24')}
                      className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="all">전체 (스마트스토어 + 카페24)</option>
                      <option value="naver">{CHANNEL_LABEL.naver}</option>
                      <option value="cafe24">{CHANNEL_LABEL.cafe24}</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    판매 계정
                    <select
                      value={apiAccount}
                      onChange={(e) => setApiAccount(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">계정 지정 없음 (등록된 계정 전부 / 환경변수)</option>
                      {apiAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {SELLER_CHANNEL_LABEL[a.channel]} · {a.account_label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    시작일 (비우면 7일 전)
                    <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    종료일 (비우면 오늘)
                    <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
                  </label>
                </div>
                {apiAccounts.length === 0 && (
                  <p className="rounded-lg bg-blue-50 p-2.5 text-xs text-blue-900">
                    아직 등록된 판매 계정이 없습니다.{' '}
                    <Link href="/settings" className="font-semibold underline">
                      설정 → 내 스토어
                    </Link>
                    에서 Client ID·Secret 을 등록하면 계정별로 수집할 수 있습니다.
                  </p>
                )}
                <button type="button" onClick={runSync} disabled={syncing} className={btn.primary}>
                  {syncing ? '수집 중...' : '수집 시작'}
                </button>

                {syncError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{syncError}</p>}
                {syncResults && (
                  <ul className="space-y-2">
                    {syncResults.map((r, idx) => (
                      <li key={`${r.channel}-${idx}`} className="rounded-xl border border-gray-200 p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-medium text-gray-900">
                            {r.account_label ? `${r.account_label} · ` : ''}
                            {CHANNEL_LABEL[r.channel as ChannelId] ?? r.channel}
                            <span className="ml-2 text-xs font-normal text-gray-500">
                              {r.from} ~ {r.to}
                            </span>
                          </p>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${STATUS_STYLE[r.status]}`}>
                            {STATUS_LABEL[r.status]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-gray-600">{r.message}</p>
                        {r.total > 0 && (
                          <p className="mt-1 text-xs text-gray-500">
                            조회 {r.total}건 · 신규 {r.synced}건 · 중복 {r.skipped}건{r.failed ? ` · 실패 ${r.failed}건` : ''}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-xs leading-relaxed text-gray-500">
                  11번가·ESM PLUS(지마켓·옥션)·쿠팡·스마트스토어 셀러오피스에서 내려받은 주문 파일을 그대로 올려 주세요.
                  xlsx · xls · HTML 표(확장자만 xls) · CSV/TSV(EUC-KR 포함)를 읽습니다. 같은 주문번호는 두 번 들어가지 않습니다.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-gray-600">
                    업로드 채널
                    <select
                      value={excelChannel}
                      onChange={(e) => setExcelChannel(e.target.value as ChannelId)}
                      className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                    >
                      {IMPORT_CHANNEL_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    판매 계정 귀속 (선택)
                    <select
                      value={excelAccount}
                      onChange={(e) => setExcelAccount(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">귀속 없음</option>
                      {accounts
                        .filter((a) => a.is_active)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {SELLER_CHANNEL_LABEL[a.channel]} · {a.account_label}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv,.tsv,.txt,.html,.htm"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    className="block w-full max-w-xs text-sm text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-xs file:font-medium hover:file:bg-gray-200"
                  />
                  <a
                    href={`/api/web/orders/import/template?channel=${excelChannel}`}
                    className="text-xs font-medium text-blue-700 underline"
                  >
                    표준 양식(샘플 CSV) 내려받기
                  </a>
                </div>
                <button type="button" onClick={runImport} disabled={uploading} className={btn.primary}>
                  {uploading ? '업로드 중...' : '업로드 시작'}
                </button>

                {importError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{importError}</p>}
                {importResult && (
                  <div className="rounded-xl border border-gray-200 p-3 text-sm">
                    <p className="font-medium text-gray-900">
                      처리 결과 — 파일 {importResult.total}행 · 신규 {importResult.imported}건 · 중복 건너뜀 {importResult.skipped}건 · 실패 {importResult.failed}건
                      {importResult.format ? ` · 형식 ${importResult.format}` : ''}
                    </p>
                    {importResult.duplicates && importResult.duplicates.total > 0 && (
                      <div className="mt-2 rounded-lg bg-gray-50 p-2.5 text-xs text-gray-600">
                        <p className="font-semibold text-gray-800">중복 주문번호 {importResult.duplicates.total}건은 건너뛰었습니다</p>
                        {importResult.duplicates.in_db.count > 0 && (
                          <p className="mt-1">이미 등록됨 {importResult.duplicates.in_db.count}건: {importResult.duplicates.in_db.order_numbers.join(', ')}</p>
                        )}
                        {importResult.duplicates.in_file.count > 0 && (
                          <p className="mt-1">파일 안 중복 {importResult.duplicates.in_file.count}건(행 {importResult.duplicates.in_file.extra_rows}개 합침): {importResult.duplicates.in_file.order_numbers.join(', ')}</p>
                        )}
                      </div>
                    )}
                    {importResult.errors.length > 0 && (
                      <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-red-700">
                        {importResult.errors.map((e, idx) => (
                          <li key={idx}>{e.row}행: {e.reason}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
