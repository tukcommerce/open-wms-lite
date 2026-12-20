import { describe, expect, it } from 'vitest'
import {
  buildDraftUserPrompt,
  buildTemplateDraft,
  DRAFT_CATEGORIES,
  detectDraftCategory,
} from '../src/lib/cs/draft-template'

describe('CS 답변 초안 — 8종 유형 감지와 템플릿 폴백', () => {
  it('문의 내용에서 8종 유형을 감지한다', () => {
    expect(detectDraftCategory('송장번호 알려주세요')).toBe('배송문의')
    expect(detectDraftCategory('반품하고 싶어요')).toBe('반품')
    expect(detectDraftCategory('색상 교환 가능한가요')).toBe('교환')
    expect(detectDraftCategory('결제 취소해 주세요')).toBe('취소')
    expect(detectDraftCategory('환불 받고 싶어요')).toBe('환불')
    expect(detectDraftCategory('유통기한이 어떻게 되나요')).toBe('상품문의')
    expect(detectDraftCategory('박스가 깨져서 왔어요')).toBe('파손오배송')
    expect(detectDraftCategory('문의드립니다')).toBe('기타')
    expect(DRAFT_CATEGORIES).toHaveLength(8)
  })

  it('키워드가 없으면 티켓 분류를, 그것도 없으면 기타를 쓴다', () => {
    expect(detectDraftCategory('안녕하세요', '환불')).toBe('환불')
    expect(detectDraftCategory('안녕하세요', null)).toBe('기타')
    expect(detectDraftCategory('안녕하세요', '없는분류')).toBe('기타')
  })

  it('배송문의 초안에 주문번호·상태·송장번호가 사실대로 들어간다', () => {
    const result = buildTemplateDraft('배송이 언제 오나요?', {
      customer_name: '김고객',
      order: { order_number: 'ORD-100', status: 'shipped', carrier: 'CJ대한통운', tracking_number: '123456' },
      items: [{ product_name: '수분크림', quantity: 2 }],
    })
    expect(result.category).toBe('배송문의')
    expect(result.text).toContain('김고객 고객님')
    expect(result.text).toContain('ORD-100')
    expect(result.text).toContain('수분크림 2개')
    expect(result.text).toContain('123456')
    expect(result.text).toContain('CJ대한통운')
  })

  it('파손오배송은 사과 문구와 사진 요청이 들어가고, 단호 톤은 사과를 줄인다', () => {
    const polite = buildTemplateDraft('앰플이 깨져서 왔어요', { tone: 'polite' })
    const firm = buildTemplateDraft('앰플이 깨져서 왔어요', { tone: 'firm' })
    expect(polite.category).toBe('파손오배송')
    expect(polite.text).toContain('죄송합니다')
    expect(polite.text).toContain('사진')
    expect(firm.text).not.toContain('정말 죄송합니다')
    expect(firm.text).toContain('파손·오배송 접수')
  })

  it('환불 문의는 발송 전/후에 따라 안내가 달라지고 반품 주소를 반영한다', () => {
    const before = buildTemplateDraft('환불 원합니다', { order: { order_number: 'O-1', status: 'pending' }, return_address: '서울시 중구 반품창고' })
    const after = buildTemplateDraft('환불 원합니다', { order: { order_number: 'O-2', status: 'shipped', tracking_number: '999' }, return_address: '서울시 중구 반품창고' })
    expect(before.text).toContain('결제 취소로 바로')
    expect(after.text).toContain('반품 상품이 도착')
    expect(after.text).toContain('O-2')
    expect(after.text).toContain('서울시 중구 반품창고')
  })

  it('보류 주문은 보류 사유를 안내한다', () => {
    const result = buildTemplateDraft('배송 언제 되나요', {
      order: { order_number: 'H-1', status: 'hold', hold_reason: '주소오류' },
    })
    expect(result.text).toContain('주소오류')
  })

  it('LLM 프롬프트에는 유형·문의·주문·상품·톤이 들어간다', () => {
    const prompt = buildDraftUserPrompt('교환 가능할까요', {
      customer_name: '이고객',
      order: { order_number: 'E-1', status: 'picking' },
      items: [{ product_name: '핸드크림', quantity: 1 }],
      tone: 'polite',
    })
    expect(prompt).toContain('[문의 유형] 교환')
    expect(prompt).toContain('[주문] 번호 E-1 / 상태 picking')
    expect(prompt).toContain('[상품] 핸드크림')
    expect(prompt).toContain('[고객명] 이고객')
  })
})
