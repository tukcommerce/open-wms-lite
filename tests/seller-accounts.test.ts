import { describe, expect, it } from 'vitest'
import {
  credentialsComplete,
  hasStoredCredentials,
  maskIdentifier,
  maskSecret,
  mergeCredentials,
  normalizeCredentialsInput,
  sanitizeSellerAccount,
  SELLER_ACCOUNT_PRESETS,
  SELLER_CHANNEL_IDS,
  sortSellerAccounts,
} from '../src/lib/channels/seller-accounts'
import type { SellerAccount } from '../src/types/database'

describe('판매 계정 — 자격 증명 마스킹 · 프리셋 · 병합', () => {
  it('예시 프리셋은 일반 예시 이름만 쓴다(실제 사업자 정보 없음)', () => {
    expect(SELLER_ACCOUNT_PRESETS.length).toBeGreaterThan(0)
    expect(SELLER_ACCOUNT_PRESETS.some((p) => p.account_label === '내 스토어 1')).toBe(true)
    expect(SELLER_ACCOUNT_PRESETS.some((p) => p.seller_id === 'sample-store')).toBe(true)
    for (const p of SELLER_ACCOUNT_PRESETS) {
      expect(p.account_label).toMatch(/^내 /)
      expect(String(p.seller_id ?? '')).toMatch(/^sample-/)
    }
  })

  it('비밀값은 뒤 4자리만, 식별자는 앞3·뒤4만 보여 준다', () => {
    expect(maskSecret('super-secret-value-1234')).toBe('••••••••1234')
    expect(maskSecret('abcd')).toBe('••••')
    expect(maskSecret('')).toBe('')
    expect(maskIdentifier('client-id-12345')).toBe('cli••••2345')
    expect(maskIdentifier('abc')).toBe('••••')
  })

  it('sanitizeSellerAccount 는 원문 자격 증명을 절대 내보내지 않는다', () => {
    const row = {
      id: 'sa-1',
      warehouse_id: 'w-1',
      channel: 'naver',
      account_label: '내 스토어 1',
      seller_id: null,
      has_credentials: true,
      token_expires_at: null,
      is_active: true,
      last_tested_at: null,
      last_sync_at: null,
      last_error: null,
      created_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-20T00:00:00Z',
      credentials_json: { client_id: 'my-client-id-0001', client_secret: 'my-secret-value-9999' },
    } as unknown as SellerAccount & { credentials_json: unknown }
    const sanitized = sanitizeSellerAccount(row)
    const json = JSON.stringify(sanitized)
    expect(json).not.toContain('my-secret-value-9999')
    expect(json).not.toContain('my-client-id-0001')
    expect(sanitized.credentials_masked.client_secret).toBe('••••••••9999')
    expect(sanitized.credentials_masked.client_id).toBe('my-••••0001')
    expect(sanitized.has_credentials).toBe(true)
    expect(sanitized.sync_supported).toBe(true)
    expect('credentials_json' in sanitized).toBe(false)
  })

  it('자격 증명 입력은 채널 허용 키만 남기고 빈 값은 버린다', () => {
    const creds = normalizeCredentialsInput('naver', {
      client_id: 'abc',
      client_secret: '  ',
      malicious: 'x',
    })
    expect(creds).toEqual({ client_id: 'abc' })
    expect(credentialsComplete('naver', creds)).toBe(false)
    expect(credentialsComplete('naver', { client_id: 'a', client_secret: 'b' })).toBe(true)
    expect(credentialsComplete('esm', {})).toBe(true) // 엑셀 전용 채널
  })

  it('수정 시 빈 값은 그대로 두고, clear_keys 는 지운다', () => {
    const merged = mergeCredentials(
      'naver',
      { client_id: 'old-id', client_secret: 'old-secret' },
      { client_id: 'new-id', client_secret: '' },
      ['nothing'],
    )
    expect(merged).toEqual({ client_id: 'new-id', client_secret: 'old-secret' })
    const cleared = mergeCredentials('naver', merged, {}, ['client_secret'])
    expect(cleared).toEqual({ client_id: 'new-id' })
    expect(hasStoredCredentials('naver', cleared)).toBe(true)
    expect(hasStoredCredentials('esm', {})).toBe(false)
  })

  it('목록 정렬은 채널 순서(스마트스토어→11번가→ESM→카페24→쿠팡→기타)와 이름 순', () => {
    const rows = [
      { channel: 'coupang', account_label: 'B' },
      { channel: 'naver', account_label: '나' },
      { channel: 'naver', account_label: '가' },
    ]
    const sorted = sortSellerAccounts(rows)
    expect(sorted.map((r) => `${r.channel}:${r.account_label}`)).toEqual(['naver:가', 'naver:나', 'coupang:B'])
    expect(SELLER_CHANNEL_IDS).toContain('cafe24')
  })
})
