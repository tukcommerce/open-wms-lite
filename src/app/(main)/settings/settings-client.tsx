'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Toast, useToast } from '@/components/ui/toast'
import {
  CREDENTIAL_FIELDS,
  SELLER_ACCOUNT_PRESETS,
  SELLER_CHANNEL_IDS,
  SELLER_CHANNEL_INFO,
  SELLER_CHANNEL_LABEL,
  type SanitizedSellerAccount,
} from '@/lib/channels/seller-accounts'
import { COMMUNITY_URL, STAGES_NOTICE } from '@/lib/site'
import type { SellerChannel } from '@/types/database'

export interface TokenRow {
  id: string
  name: string
  token_prefix: string
  created_at: string
  last_used_at: string | null
  expires_at: string | null
  revoked_at: string | null
  state: 'active' | 'revoked' | 'expired'
}

export interface WarehouseRow {
  id: string
  name: string
  address: string | null
  contact_phone: string | null
  return_address: string | null
}

interface Props {
  accounts: SanitizedSellerAccount[]
  tokens: TokenRow[]
  warehouse: WarehouseRow | null
  ai: { engine: string; model: string }
  origin: string
  isAdmin: boolean
}

const TOKEN_STATE_LABEL: Record<TokenRow['state'], string> = {
  active: '사용 중',
  revoked: '폐기됨',
  expired: '만료됨',
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
  } catch {
    return '—'
  }
}

export function SettingsClient({ accounts, tokens, warehouse, ai, origin, isAdmin }: Props) {
  const router = useRouter()
  const { toast, show } = useToast()

  // 판매 계정 추가 폼
  const [addOpen, setAddOpen] = useState(false)
  const [channel, setChannel] = useState<SellerChannel>('naver')
  const [accountLabel, setAccountLabel] = useState('')
  const [sellerId, setSellerId] = useState('')
  const [credentials, setCredentials] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [editSellerId, setEditSellerId] = useState('')
  const [editActive, setEditActive] = useState(true)
  const [editCreds, setEditCreds] = useState<Record<string, string>>({})
  const [testResult, setTestResult] = useState<Record<string, string>>({})

  // 토큰 발급
  const [tokenName, setTokenName] = useState('내 AI 비서')
  const [tokenDays, setTokenDays] = useState('0')
  const [issued, setIssued] = useState<{ token: string; invitation: string } | null>(null)

  // 창고 정보
  const [whName, setWhName] = useState(warehouse?.name ?? '')
  const [whAddress, setWhAddress] = useState(warehouse?.address ?? '')
  const [whPhone, setWhPhone] = useState(warehouse?.contact_phone ?? '')
  const [whReturn, setWhReturn] = useState(warehouse?.return_address ?? '')

  async function api(url: string, method: string, body?: unknown) {
    try {
      const res = await fetch(url, {
        method,
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
      const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: unknown; error?: { message?: string } } | null
      if (!res.ok || !json?.ok) return { ok: false as const, error: json?.error?.message ?? '처리하지 못했습니다' }
      return { ok: true as const, data: json.data as Record<string, unknown> }
    } catch {
      return { ok: false as const, error: '네트워크 오류로 처리하지 못했습니다' }
    }
  }

  async function createAccount(e: React.FormEvent) {
    e.preventDefault()
    if (!accountLabel.trim()) {
      show('계정 이름을 입력해 주세요', 'info')
      return
    }
    setBusy(true)
    const res = await api('/api/web/seller-accounts', 'POST', {
      channel,
      account_label: accountLabel.trim(),
      seller_id: sellerId.trim() || null,
      credentials: Object.fromEntries(Object.entries(credentials).filter(([, v]) => v.trim() !== '')),
      is_active: true,
    })
    setBusy(false)
    if (!res.ok) {
      show(res.error, 'error')
      return
    }
    show('판매 계정을 추가했습니다.')
    setAccountLabel('')
    setSellerId('')
    setCredentials({})
    setAddOpen(false)
    router.refresh()
  }

  async function addPresets() {
    setBusy(true)
    const res = await api('/api/web/seller-accounts/presets', 'POST')
    setBusy(false)
    if (!res.ok) {
      show(res.error, 'error')
      return
    }
    const created = Number(res.data?.created ?? 0)
    show(created > 0 ? `예시 판매 계정 ${created}개를 추가했습니다. 이름과 자격 증명을 내 것으로 바꿔 주세요.` : '추가할 예시 계정이 없습니다(이미 있음).', 'info')
    router.refresh()
  }

  function startEdit(a: SanitizedSellerAccount) {
    setEditingId(a.id)
    setEditLabel(a.account_label)
    setEditSellerId(a.seller_id ?? '')
    setEditActive(a.is_active)
    setEditCreds({})
  }

  async function saveEdit(a: SanitizedSellerAccount) {
    setBusy(true)
    const body: Record<string, unknown> = {
      account_label: editLabel.trim(),
      seller_id: editSellerId.trim() || null,
      is_active: editActive,
    }
    const creds = Object.fromEntries(Object.entries(editCreds).filter(([, v]) => v.trim() !== ''))
    if (Object.keys(creds).length > 0) body.credentials = creds
    const res = await api(`/api/web/seller-accounts/${a.id}`, 'PATCH', body)
    setBusy(false)
    if (!res.ok) {
      show(res.error, 'error')
      return
    }
    show('판매 계정을 수정했습니다.')
    setEditingId(null)
    router.refresh()
  }

  async function deleteAccount(a: SanitizedSellerAccount) {
    if (!window.confirm(`판매 계정 "${a.account_label}"을(를) 삭제할까요? 이미 수집한 주문은 남습니다.`)) return
    setBusy(true)
    const res = await api(`/api/web/seller-accounts/${a.id}`, 'DELETE')
    setBusy(false)
    if (!res.ok) {
      show(res.error, 'error')
      return
    }
    show('판매 계정을 삭제했습니다.')
    router.refresh()
  }

  async function testAccount(a: SanitizedSellerAccount) {
    setBusy(true)
    const res = await api(`/api/web/seller-accounts/${a.id}/test`, 'POST')
    setBusy(false)
    if (!res.ok) {
      show(res.error, 'error')
      return
    }
    const result = (res.data?.result ?? {}) as { status?: string; message?: string }
    setTestResult((prev) => ({ ...prev, [a.id]: `${result.status === 'ok' ? '연결 성공' : result.status === 'unconfigured' ? '미설정' : '확인 필요'} — ${result.message ?? ''}` }))
    router.refresh()
  }

  async function createToken(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const res = await api('/api/web/tokens', 'POST', {
      name: tokenName.trim(),
      expires_in_days: Number(tokenDays),
    })
    setBusy(false)
    if (!res.ok) {
      show(res.error, 'error')
      return
    }
    setIssued({ token: String(res.data?.token ?? ''), invitation: String(res.data?.invitation ?? '') })
    show('에이전트 토큰을 발급했습니다. 원문은 지금 한 번만 보여 줍니다.')
    router.refresh()
  }

  async function revokeToken(t: TokenRow) {
    if (!window.confirm(`토큰 "${t.name}"을(를) 폐기할까요? 이 토큰을 쓰는 AI 비서는 바로 연결이 끊깁니다.`)) return
    setBusy(true)
    const res = await api(`/api/web/tokens/${t.id}`, 'DELETE')
    setBusy(false)
    if (!res.ok) {
      show(res.error, 'error')
      return
    }
    show('토큰을 폐기했습니다.')
    router.refresh()
  }

  async function saveWarehouse(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const res = await api('/api/web/warehouse', 'PATCH', {
      name: whName.trim(),
      address: whAddress.trim() || null,
      contact_phone: whPhone.trim() || null,
      return_address: whReturn.trim() || null,
    })
    setBusy(false)
    if (!res.ok) {
      show(res.error, 'error')
      return
    }
    show('창고 정보를 저장했습니다.')
    router.refresh()
  }

  function copy(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(
      () => show(`${label}을(를) 복사했습니다.`),
      () => show('복사 권한이 없으면 직접 선택해 복사해 주세요.', 'info'),
    )
  }

  const inputClass = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500'

  return (
    <div className="space-y-6">
      {!isAdmin && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          판매 계정·토큰·창고 정보 수정은 대표(admin) 권한만 가능합니다. 지금은 조회만 됩니다.
        </p>
      )}

      {/* 1. 내 스토어(판매 계정) */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-gray-900">1. 내 스토어 (판매 계정)</h2>
            <p className="mt-1 text-xs leading-relaxed text-gray-500">
              스마트스토어·카페24 등 판매 계정을 등록하면 계정별로 주문을 수집·귀속합니다. 자격 증명은 서버에만 저장되고 화면에는 마스킹만
              보입니다. 11번가·ESM·쿠팡은 엑셀 업로드에서 계정을 골라 귀속시킵니다.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!isAdmin || busy} onClick={addPresets} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
              예시 계정 추가
            </button>
            <button type="button" disabled={!isAdmin} onClick={() => setAddOpen((v) => !v)} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {addOpen ? '닫기' : '+ 판매 계정 추가'}
            </button>
          </div>
        </div>

        {addOpen && isAdmin && (
          <form onSubmit={createAccount} className="mt-4 space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-medium text-gray-600">
                채널
                <select
                  value={channel}
                  onChange={(e) => {
                    setChannel(e.target.value as SellerChannel)
                    setCredentials({})
                  }}
                  className={inputClass}
                >
                  {SELLER_CHANNEL_IDS.map((c) => (
                    <option key={c} value={c}>
                      {SELLER_CHANNEL_LABEL[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-gray-600">
                계정 이름 *
                <input value={accountLabel} onChange={(e) => setAccountLabel(e.target.value)} className={inputClass} placeholder="예: 내 스토어 1" />
              </label>
              <label className="text-xs font-medium text-gray-600">
                판매자 ID (선택)
                <input value={sellerId} onChange={(e) => setSellerId(e.target.value)} className={inputClass} placeholder="예: sample-store" />
              </label>
            </div>
            <p className="text-[11px] text-gray-600">{SELLER_CHANNEL_INFO[channel].note}</p>
            {CREDENTIAL_FIELDS[channel].length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {CREDENTIAL_FIELDS[channel].map((field) => (
                  <label key={field.key} className="text-xs font-medium text-gray-600">
                    {field.label}
                    {field.required ? ' *' : ' (선택)'}
                    <input
                      type={field.secret ? 'password' : 'text'}
                      value={credentials[field.key] ?? ''}
                      onChange={(e) => setCredentials((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      className={inputClass}
                      placeholder={field.placeholder ?? ''}
                      autoComplete="off"
                    />
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-500">이 채널은 자격 증명 없이 등록합니다(엑셀 업로드로 수집).</p>
            )}
            <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {busy ? '저장 중...' : '판매 계정 저장'}
            </button>
          </form>
        )}

        {accounts.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-gray-200 p-4 text-center text-sm text-gray-500">
            등록된 판매 계정이 없습니다. &quot;예시 계정 추가&quot;로 이름을 먼저 만들어 보고, 내 계정 정보(Client ID·Secret 등)로 바꿔 보세요.
            <br />
            <span className="text-xs text-gray-400">
              예시: {SELLER_ACCOUNT_PRESETS.map((p) => `${SELLER_CHANNEL_LABEL[p.channel]} · ${p.account_label}`).join(' / ')}
            </span>
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {accounts.map((a) => (
              <li key={a.id} className="rounded-xl border border-gray-200 p-4">
                {editingId === a.id ? (
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="text-xs font-medium text-gray-600">
                        계정 이름
                        <input value={editLabel} onChange={(e) => setEditLabel(e.target.value)} className={inputClass} />
                      </label>
                      <label className="text-xs font-medium text-gray-600">
                        판매자 ID
                        <input value={editSellerId} onChange={(e) => setEditSellerId(e.target.value)} className={inputClass} />
                      </label>
                      <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium text-gray-600">
                        <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} className="h-4 w-4 rounded border-gray-300" />
                        사용(활성)
                      </label>
                    </div>
                    {CREDENTIAL_FIELDS[a.channel].length > 0 && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {CREDENTIAL_FIELDS[a.channel].map((field) => (
                          <label key={field.key} className="text-xs font-medium text-gray-600">
                            {field.label} {a.credentials_masked[field.key] ? `(현재 ${a.credentials_masked[field.key]})` : '(미등록)'}
                            <input
                              type={field.secret ? 'password' : 'text'}
                              value={editCreds[field.key] ?? ''}
                              onChange={(e) => setEditCreds((prev) => ({ ...prev, [field.key]: e.target.value }))}
                              className={inputClass}
                              placeholder="바꿀 때만 입력 (비우면 그대로)"
                              autoComplete="off"
                            />
                          </label>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={() => saveEdit(a)} className="rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                        저장
                      </button>
                      <button type="button" onClick={() => setEditingId(null)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-600">
                        취소
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-gray-900">
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700">{SELLER_CHANNEL_LABEL[a.channel]}</span>
                        {a.account_label}
                        {a.seller_id && <span className="text-xs font-normal text-gray-500">({a.seller_id})</span>}
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${a.is_active ? 'bg-green-100 text-green-800' : 'bg-gray-200 text-gray-600'}`}>
                          {a.is_active ? '사용' : '중지'}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${a.has_credentials ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-900'}`}>
                          {a.has_credentials ? '자격 증명 등록됨' : '자격 증명 미등록'}
                        </span>
                      </p>
                      <p className="mt-1 text-[11px] text-gray-500">
                        최근 수집 {formatDate(a.last_sync_at)} · 최근 테스트 {formatDate(a.last_tested_at)}
                        {a.last_error ? ` · 오류: ${a.last_error}` : ''}
                      </p>
                      {CREDENTIAL_FIELDS[a.channel].some((f) => a.credentials_masked[f.key]) && (
                        <p className="mt-1 text-[11px] text-gray-500">
                          {CREDENTIAL_FIELDS[a.channel]
                            .filter((f) => a.credentials_masked[f.key])
                            .map((f) => `${f.label} ${a.credentials_masked[f.key]}`)
                            .join(' · ')}
                        </p>
                      )}
                      {testResult[a.id] && <p className="mt-1 text-[11px] font-medium text-blue-700">{testResult[a.id]}</p>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={!isAdmin || busy} onClick={() => testAccount(a)} className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                        연결 테스트
                      </button>
                      <button type="button" disabled={!isAdmin} onClick={() => startEdit(a)} className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                        수정
                      </button>
                      <button type="button" disabled={!isAdmin || busy} onClick={() => deleteAccount(a)} className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
                        삭제
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 2. 내 AI 비서 연결 */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-bold text-gray-900">2. 내 AI 비서 연결 (에이전트 토큰)</h2>
        <p className="mt-1 text-xs leading-relaxed text-gray-500">
          피클·클로드·커서 같은 AI 비서가 이 서버의 주문·CS 티켓을 조회·처리할 수 있게 토큰을 발급합니다. 토큰 원문은 발급 직후 한 번만 보이고,
          서버에는 해시만 저장됩니다. 3만 원 초과 환불 승인은 AI 비서가 결정할 수 없고 반드시 내가 승인합니다.
        </p>
        <form onSubmit={createToken} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-gray-600">
            토큰 이름
            <input value={tokenName} onChange={(e) => setTokenName(e.target.value)} className={`${inputClass} w-48`} maxLength={80} />
          </label>
          <label className="text-xs font-medium text-gray-600">
            만료
            <select value={tokenDays} onChange={(e) => setTokenDays(e.target.value)} className={inputClass}>
              <option value="0">만료 없음</option>
              <option value="30">30일</option>
              <option value="90">90일</option>
              <option value="365">1년</option>
            </select>
          </label>
          <button type="submit" disabled={!isAdmin || busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {busy ? '발급 중...' : '토큰 발급'}
          </button>
        </form>

        {issued && (
          <div className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3 text-xs">
            <p className="font-semibold text-green-900">토큰이 발급되었습니다 — 지금 한 번만 보이니 안전한 곳에 보관하세요.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-2 py-1.5 font-mono text-[11px] text-gray-800">{issued.token}</code>
              <button type="button" onClick={() => copy(issued.token, '토큰')} className="shrink-0 rounded-lg border border-green-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-green-800">
                복사
              </button>
            </div>
            <p className="mt-3 font-semibold text-green-900">내 AI 비서에게 붙여넣을 초대장 문장</p>
            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-white p-2.5 text-[11px] leading-relaxed text-gray-800">{issued.invitation}</pre>
            <button type="button" onClick={() => copy(issued.invitation, '초대장 문장')} className="mt-2 rounded-lg bg-green-700 px-3 py-2 text-[11px] font-semibold text-white hover:bg-green-800">
              초대장 문장 복사
            </button>
          </div>
        )}

        {tokens.length > 0 ? (
          <ul className="mt-4 divide-y divide-gray-100 rounded-xl border border-gray-200">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-gray-900">
                    {t.name}{' '}
                    <span
                      className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        t.state === 'active' ? 'bg-green-100 text-green-800' : t.state === 'revoked' ? 'bg-gray-200 text-gray-600' : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {TOKEN_STATE_LABEL[t.state]}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-gray-500">
                    <code>{t.token_prefix}…</code> · 발급 {formatDate(t.created_at)} · 최근 사용 {formatDate(t.last_used_at)} · 만료 {formatDate(t.expires_at)}
                  </p>
                </div>
                {t.state === 'active' && isAdmin && (
                  <button type="button" disabled={busy} onClick={() => revokeToken(t)} className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
                    폐기
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-xs text-gray-500">아직 발급한 토큰이 없습니다.</p>
        )}

        <details className="mt-3 rounded-xl bg-gray-50 p-3 text-xs text-gray-600">
          <summary className="cursor-pointer font-medium text-gray-800">AI 비서 연결 방법 (개발자용 안내 보기)</summary>
          <div className="mt-2 space-y-1.5">
            <p>
              <strong>1) REST API:</strong> <code>Authorization: Bearer &lt;토큰&gt;</code> 로 부릅니다. 예:
            </p>
            <pre className="overflow-auto rounded-lg bg-white p-2 text-[11px] text-gray-700">
{`curl -s ${origin}/api/agent/me \\
  -H "Authorization: Bearer <토큰>"

curl -s "${origin}/api/agent/orders?limit=10" \\
  -H "Authorization: Bearer <토큰>"

curl -s ${origin}/api/agent/cs/tickets \\
  -H "Authorization: Bearer <토큰>" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"배송 문의","content":"언제 출고되나요?","order_number":"주문번호"}'`}
            </pre>
            <p>
              <strong>2) MCP 서버:</strong> 저장소의 <code>mcp/</code> 폴더 서버를 <code>OPEN_WMS_URL</code>·<code>OPEN_WMS_TOKEN</code> 환경변수로 실행해
              클로드 데스크톱 등에 붙입니다.
            </p>
            <p>
              <strong>3) 문서:</strong> 전체 엔드포인트·예시는{' '}
              <a href="https://github.com/tukcommerce/open-wms-lite/blob/main/docs/agent-api.md" target="_blank" rel="noreferrer" className="text-blue-700 underline">
                docs/agent-api.md
              </a>
              를 보세요.
            </p>
          </div>
        </details>
      </section>

      {/* 3. 창고 정보 */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-bold text-gray-900">3. 내 창고(스토어) 정보</h2>
        <p className="mt-1 text-xs text-gray-500">반품 주소는 CS 답변 초안의 반품 안내에 자동으로 들어갑니다.</p>
        <form onSubmit={saveWarehouse} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-gray-600">
            창고 이름
            <input value={whName} onChange={(e) => setWhName(e.target.value)} className={inputClass} disabled={!isAdmin} />
          </label>
          <label className="text-xs font-medium text-gray-600">
            연락처
            <input value={whPhone} onChange={(e) => setWhPhone(e.target.value)} className={inputClass} placeholder="예: 02-0000-0000" disabled={!isAdmin} />
          </label>
          <label className="text-xs font-medium text-gray-600">
            주소
            <input value={whAddress} onChange={(e) => setWhAddress(e.target.value)} className={inputClass} disabled={!isAdmin} />
          </label>
          <label className="text-xs font-medium text-gray-600">
            반품 주소
            <input value={whReturn} onChange={(e) => setWhReturn(e.target.value)} className={inputClass} placeholder="예: 서울시 중구 세종대로 1 (우편번호)" disabled={!isAdmin} />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={!isAdmin || busy} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50">
              {busy ? '저장 중...' : '창고 정보 저장'}
            </button>
          </div>
        </form>
      </section>

      {/* 4. AI 답변 초안 상태 */}
      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-bold text-gray-900">4. AI 답변 초안</h2>
        <p className="mt-2 text-sm text-gray-700">
          지금 엔진:{' '}
          <span className="font-semibold">
            {ai.engine === 'template' ? '기본 템플릿 (8종 유형별)' : `${ai.engine} · ${ai.model}`}
          </span>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-gray-500">
          환경변수 <code className="rounded bg-gray-100 px-1">GROQ_API_KEY</code> 또는 <code className="rounded bg-gray-100 px-1">OPENAI_API_KEY</code> 를 넣고
          재배포하면 실제 AI가 주문·송장 정보를 근거로 답변 초안을 씁니다. 키가 없어도 8종 유형별 템플릿으로 동작하며, 초안은 저장만 되고 자동
          발송되지 않습니다.
        </p>
      </section>

      {/* 5. 커뮤니티 */}
      <section className="rounded-2xl border border-blue-200 bg-blue-50 p-5 text-sm text-gray-700">
        <h2 className="text-base font-bold text-gray-900">5. 다음 단계 — 오픈 WMS 커뮤니티</h2>
        <p className="mt-1">{STAGES_NOTICE}</p>
        <p className="mt-1 text-xs text-gray-600">재고·LOT·로케이션·입고 ASN, 피킹리스트 PDF, 포장검수 OCR, 송장 출력, 정산·광고 자동화는 단계별 스터디에서 다룹니다.</p>
        <a href={COMMUNITY_URL} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-10 items-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700">
          오픈 WMS 커뮤니티 →
        </a>
      </section>

      <p className="text-center text-xs text-gray-400">
        <Link href="/today" className="hover:underline">
          ← 오늘 할 일로
        </Link>
      </p>
      <Toast toast={toast} />
    </div>
  )
}
