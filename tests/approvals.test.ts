import { describe, expect, it } from 'vitest'
import {
  approvalCapability,
  approvalDiff,
  requestedVia,
} from '../src/app/api/web/_lib/approval-board'
import { APPROVER_ROLES } from '../src/app/api/agent/_lib/approvals'
import { sameDueMinute } from '../src/app/api/agent/_lib/cs-tickets'
import { hashRequest, idempotencyKeyFrom } from '../src/app/api/agent/_lib/idempotency'

const baseApproval = {
  status: 'pending' as const,
  expires_at: '2026-12-20T05:00:00.000Z',
  requested_by: null as string | null,
  action_type: 'cs_refund' as const,
  previous_state: { meta: { requested_via: 'web' } } as Record<string, unknown> | null,
}
const now = new Date('2026-12-20T03:00:00.000Z')

describe('승인 카드 — 결정 가능 여부(업무 분리·권한·만료)', () => {
  it('웹 화면에서 만든 환불 카드는 대표(admin)가 1탭으로 승인할 수 있다', () => {
    const cap = approvalCapability(baseApproval, { userId: 'u-admin', role: 'admin' }, now)
    expect(cap.can_decide).toBe(true)
    expect(cap.reason).toBe('OK')
  })

  it('환불(cs_refund) 승인은 admin 만, hold_release 는 staff 도 가능하다', () => {
    expect(APPROVER_ROLES.cs_refund).toEqual(['admin'])
    expect(APPROVER_ROLES.cs_exception).toEqual(['admin'])
    expect(APPROVER_ROLES.hold_release).toContain('staff')
    const cap = approvalCapability(baseApproval, { userId: 'u-staff', role: 'staff' }, now)
    expect(cap.can_decide).toBe(false)
    expect(cap.reason).toBe('ROLE')
    const hold = approvalCapability(
      { ...baseApproval, action_type: 'hold_release', previous_state: { meta: { requested_via: 'web' } } },
      { userId: 'u-staff', role: 'staff' },
      now,
    )
    expect(hold.can_decide).toBe(true)
  })

  it('요청자 본인은 승인할 수 없다(에이전트 요청 카드)', () => {
    const agentCard = {
      ...baseApproval,
      requested_by: 'u-admin',
      previous_state: { meta: { requested_via: 'agent' } },
    }
    const cap = approvalCapability(agentCard, { userId: 'u-admin', role: 'admin' }, now)
    expect(cap.can_decide).toBe(false)
    expect(cap.reason).toBe('SELF')
    const other = approvalCapability(agentCard, { userId: 'u-admin2', role: 'admin' }, now)
    expect(other.can_decide).toBe(true)
  })

  it('만료·이미 결정된 카드는 결정할 수 없다', () => {
    const expired = approvalCapability(baseApproval, { userId: 'u', role: 'admin' }, new Date('2026-12-20T06:00:00.000Z'))
    expect(expired.reason).toBe('EXPIRED')
    const decided = approvalCapability({ ...baseApproval, status: 'approved' }, { userId: 'u', role: 'admin' }, now)
    expect(decided.reason).toBe('DECIDED')
    const noUser = approvalCapability(baseApproval, { userId: null, role: 'admin' }, now)
    expect(noUser.reason).toBe('NO_USER')
  })

  it('카드 경로(requested_via) 판별과 diff 표시', () => {
    expect(requestedVia({ meta: { requested_via: 'web' } })).toBe('web')
    expect(requestedVia({ meta: { requested_via: 'weird' } })).toBeNull()
    expect(requestedVia(null)).toBeNull()
    const diff = approvalDiff({
      action_type: 'cs_refund',
      payload: { ticket_id: '00000000-0000-4000-8000-000000000000', refund_amount: 45000 },
      previous_state: {
        ticket_title: '환불 요청',
        order_number: 'ORD-1',
        status: 'open',
        refund_amount: 45000,
        request_amount: 45000,
      },
    })
    expect(diff.find((d) => d.label === '상태')?.after).toBe('미처리')
    expect(diff.find((d) => d.label === '환불 금액')?.after).toBe('45,000')
  })
})

describe('공통 유틸 — 마감 시각 비교 · 멱등키 해시', () => {
  it('같은 분의 마감 시각은 같게 본다', () => {
    expect(sameDueMinute('2026-12-20T03:00:31.000Z', '2026-12-20T03:00:00.000Z')).toBe(true)
    expect(sameDueMinute('2026-12-20T03:01:00.000Z', '2026-12-20T03:00:00.000Z')).toBe(false)
    expect(sameDueMinute(null, null)).toBe(true)
  })

  it('멱등키 헤더·본문을 읽고, 같은 본문은 같은 해시·다른 키는 다른 해시', () => {
    const req = new Request('http://localhost/api/agent/orders/hold', {
      method: 'POST',
      headers: { 'idempotency-key': 'key-12345678' },
      body: JSON.stringify({ order_id: 'o1' }),
    })
    expect(idempotencyKeyFrom(req, { order_id: 'o1' })).toBe('key-12345678')
    expect(idempotencyKeyFrom(new Request('http://localhost', { method: 'POST' }), { idempotency_key: 'abcdefgh' })).toBe('abcdefgh')
    expect(idempotencyKeyFrom(new Request('http://localhost', { method: 'POST' }), {})).toBeNull()
    expect(() => idempotencyKeyFrom(new Request('http://localhost', { method: 'POST' }), { idempotency_key: 'short' })).toThrow(/Idempotency-Key/)
    const a = hashRequest({ b: 1, a: 2 }, 'key-12345678')
    const b = hashRequest({ a: 2, b: 1 }, 'key-12345678')
    expect(a).toBe(b)
    expect(hashRequest({ a: 2, b: 1 }, 'key-87654321')).not.toBe(a)
  })
})
