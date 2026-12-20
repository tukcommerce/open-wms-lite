import { describe, expect, it } from 'vitest'
import {
  computeCsDueAt,
  CS_REFUND_APPROVAL_THRESHOLD,
  csDueState,
  csStatusLabel,
  formatCsDueRemaining,
  isCsDoneStatus,
  isRefundApprovalRequired,
  normalizeCsChannel,
} from '../src/lib/cs/constants'

describe('CS 상수 — 마감 시계 · 3만 원 승인 기준 · 채널 정규화', () => {
  const now = new Date('2026-12-20T03:00:00.000Z')

  it('3만 원 "초과"만 승인 카드가 필요하다 (30,000원은 아님)', () => {
    expect(CS_REFUND_APPROVAL_THRESHOLD).toBe(30_000)
    expect(isRefundApprovalRequired(29_999)).toBe(false)
    expect(isRefundApprovalRequired(30_000)).toBe(false)
    expect(isRefundApprovalRequired(30_001)).toBe(true)
    expect(isRefundApprovalRequired(45_000)).toBe(true)
    expect(isRefundApprovalRequired(null)).toBe(false)
  })

  it('우선순위별 기본 마감 시각 — 긴급 4h · 높음 8h · 보통 24h · 낮음 48h', () => {
    expect(computeCsDueAt('urgent', now)).toBe('2026-12-20T07:00:00.000Z')
    expect(computeCsDueAt('high', now)).toBe('2026-12-20T11:00:00.000Z')
    expect(computeCsDueAt('normal', now)).toBe('2026-12-21T03:00:00.000Z')
    expect(computeCsDueAt('low', now)).toBe('2026-12-22T03:00:00.000Z')
    expect(computeCsDueAt(null, now)).toBe('2026-12-21T03:00:00.000Z')
  })

  it('마감 상태 — 완료는 done, 지났으면 overdue, 4시간 이내면 soon', () => {
    expect(csDueState('2026-12-20T02:00:00.000Z', 'open', now)).toBe('overdue')
    expect(csDueState('2026-12-20T06:59:00.000Z', 'open', now)).toBe('soon')
    expect(csDueState('2026-12-20T08:00:00.000Z', 'open', now)).toBe('normal')
    expect(csDueState('2026-12-20T02:00:00.000Z', 'resolved', now)).toBe('done')
    expect(csDueState('2026-12-20T02:00:00.000Z', 'closed', now)).toBe('done')
    expect(csDueState(null, 'open', now)).toBe('normal')
  })

  it('남은 시간 문구', () => {
    expect(formatCsDueRemaining('2026-12-20T05:10:00.000Z', now)).toBe('2시간 10분 남음')
    expect(formatCsDueRemaining('2026-12-20T02:30:00.000Z', now)).toBe('30분 초과')
    expect(formatCsDueRemaining('2026-12-21T06:00:00.000Z', now)).toBe('1일 3시간 남음')
    expect(formatCsDueRemaining(null, now)).toBe('마감 없음')
  })

  it('완료 상태 판정과 라벨', () => {
    expect(isCsDoneStatus('resolved')).toBe(true)
    expect(isCsDoneStatus('closed')).toBe(true)
    expect(isCsDoneStatus('waiting_approval')).toBe(false)
    expect(csStatusLabel('waiting_approval')).toBe('승인대기')
    expect(csStatusLabel('unknown_status')).toBe('unknown_status')
  })

  it('주문 채널 → CS 채널 정규화', () => {
    expect(normalizeCsChannel('naver')).toBe('naver')
    expect(normalizeCsChannel('smartstore')).toBe('naver')
    expect(normalizeCsChannel('gmarket_auction')).toBe('esm')
    expect(normalizeCsChannel('something-else')).toBe('other')
    expect(normalizeCsChannel(null)).toBe('etc')
  })
})
