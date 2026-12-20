import { describe, expect, it } from 'vitest'
import {
  buildInquirySampleCsv,
  mapInquiryTable,
  parseDueAt,
  parseInquiryCategory,
  parseInquiryChannel,
  parseInquiryPriority,
} from '../src/lib/cs/inquiry-import'
import { parseDelimited } from '../src/lib/channels/parsers/csv'

describe('문의 일괄 가져오기 — 표 → CS 티켓 입력', () => {
  it('샘플 CSV를 읽어 문의 3건으로 매핑한다', () => {
    const csv = buildInquirySampleCsv().replace(/^\uFEFF/, '')
    const table = parseDelimited(csv)
    const result = mapInquiryTable({ headers: table[0], rows: table.slice(1) })
    expect(result.errors).toEqual([])
    expect(result.tickets).toHaveLength(3)
    expect(result.tickets[0]).toMatchObject({
      title: '배송 언제 오나요?',
      category: '배송문의',
      priority: 'normal',
      customer_name: '김주문',
      order_number: 'TEST-0001',
      channel: 'naver',
      refund_amount: 0,
    })
    expect(result.tickets[1]).toMatchObject({ category: '파손오배송', priority: 'high' })
    expect(result.tickets[2]).toMatchObject({ category: '환불', channel: '11st', refund_amount: 45000 })
  })

  it('영문/변형 헤더와 별칭을 관대하게 찾는다', () => {
    const result = mapInquiryTable({
      headers: ['Title', 'Message', 'Category', 'Customer', 'Order No', 'Phone', 'Priority'],
      rows: [['제목1', '내용1', '배송', '홍길동', 'ORD-1', '010-0000-0000', '긴급']],
    })
    expect(result.errors).toEqual([])
    expect(result.tickets[0]).toMatchObject({
      category: '배송문의',
      priority: 'urgent',
      customer_name: '홍길동',
      order_number: 'ORD-1',
    })
  })

  it('제목이 비면 내용 첫 줄을 제목으로 쓰고, 둘 다 비면 오류로 남긴다', () => {
    const result = mapInquiryTable({
      headers: ['제목', '문의내용'],
      rows: [
        ['', '첫 줄 제목\n둘째 줄 내용'],
        ['', ''],
      ],
    })
    expect(result.tickets).toHaveLength(1)
    expect(result.tickets[0].title).toBe('첫 줄 제목')
    expect(result.tickets[0].content).toBe('첫 줄 제목\n둘째 줄 내용')
    expect(result.errors).toEqual([{ row: 2, reason: '제목과 문의내용이 모두 비어 있습니다' }])
  })

  it('제목·문의내용 열이 모두 없으면 안내 오류를 돌려준다', () => {
    const result = mapInquiryTable({ headers: ['이름', '나이'], rows: [['홍길동', '30']] })
    expect(result.tickets).toEqual([])
    expect(result.errors[0].reason).toContain('제목 또는 문의내용')
  })

  it('분류·우선순위·채널·마감·환불금액 변환', () => {
    expect(parseInquiryCategory('배송')).toBe('배송문의')
    expect(parseInquiryCategory('파손')).toBe('파손오배송')
    expect(parseInquiryCategory('오배송')).toBe('파손오배송')
    expect(parseInquiryCategory('알수없음')).toBe('기타')
    expect(parseInquiryPriority('높음')).toBe('high')
    expect(parseInquiryPriority('urgent')).toBe('urgent')
    expect(parseInquiryPriority('')).toBe('normal')
    expect(parseInquiryChannel('스마트스토어')).toBe('naver')
    expect(parseInquiryChannel('쿠팡')).toBe('coupang')
    expect(parseInquiryChannel('지마켓')).toBe('gmarket')
    expect(parseInquiryChannel('')).toBeUndefined()
    expect(parseDueAt('2026-12-21')).toBe('2026-12-21T14:59:00.000Z')
    expect(parseDueAt('2026-12-21 15:30')).toBe('2026-12-21T06:30:00.000Z')
    expect(parseDueAt('')).toBeNull()
    expect(parseDueAt('not a date')).toBeNull()
  })

  it('환불금액은 쉼표·원 표기를 숫자로 바꾼다', () => {
    const result = mapInquiryTable({
      headers: ['제목', '환불금액'],
      rows: [
        ['환불', '45,000원'],
        ['환불2', '-100'],
        ['환불3', 'abc'],
      ],
    })
    expect(result.tickets.map((t) => t.refund_amount)).toEqual([45000, 0, 0])
  })
})
