import { describe, expect, it } from 'vitest'
import { daysBetween, shiftDay, syncWindowRange, todayInSeoul } from '../src/lib/channels/range'
import { mapNaverStatus, receiverOf, skuOf, splitIntoWindows, toSeoulIso } from '../src/lib/naver-commerce'
import { holdReasonOf, itemsOf, mapCafe24Status, orderNumberRaw, receiverOf as cafe24Receiver, shipmentOf } from '../src/lib/channels/cafe24'
import { splitDateRange } from '../src/lib/channels/cafe24-sync'

describe('수집 구간 계산 — Asia/Seoul 달력 날짜', () => {
  it('기본 구간은 7일 전 ~ 오늘(KST)', () => {
    const now = new Date('2026-12-20T01:00:00Z') // 10:00 KST
    const range = syncWindowRange({}, now)
    expect(range.from).toBe('2026-12-13')
    expect(range.to).toBe('2026-12-20')
    expect(range.fromIso).toBe('2026-12-13T00:00:00.000+09:00')
    expect(range.toIso).toBe('2026-12-21T00:00:00.000+09:00')
  })

  it('UTC 23시는 KST 로 다음 날이다', () => {
    expect(todayInSeoul(new Date('2026-12-19T15:30:00Z'))).toBe('2026-12-20')
    expect(todayInSeoul(new Date('2026-12-19T14:30:00Z'))).toBe('2026-12-19')
  })

  it('날짜 이동·일수 계산', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30)
  })

  it('형식이 틀리거나 from > to 면 INVALID_RANGE 로 던진다', () => {
    expect(() => syncWindowRange({ from: '2026/12/01' })).toThrow(/INVALID_RANGE/)
    expect(() => syncWindowRange({ from: '2026-12-21', to: '2026-12-20' })).toThrow(/INVALID_RANGE/)
  })

  it('카페24 조회 구간은 31일 단위로 나눈다', () => {
    const windows = splitDateRange('2026-01-01', '2026-03-15')
    expect(windows[0]).toEqual({ from: '2026-01-01', to: '2026-01-31' })
    expect(windows[1]).toEqual({ from: '2026-02-01', to: '2026-03-03' })
    expect(windows[2]).toEqual({ from: '2026-03-04', to: '2026-03-15' })
    expect(() => splitDateRange('2026-02-01', '2026-01-01')).toThrow(/INVALID_RANGE/)
  })
})

describe('네이버 커머스API — 응답 매핑', () => {
  it('ISO 를 KST 오프셋 형식으로 만든다', () => {
    expect(toSeoulIso('2026-12-20')).toBe('2026-12-20T00:00:00.000+09:00')
  })

  it('24시간 조회 구간을 쪼갠다', () => {
    const windows = splitIntoWindows('2026-12-19T00:00:00+09:00', '2026-12-21T00:00:00+09:00')
    expect(windows).toHaveLength(2)
    expect(windows[0].from).toBe('2026-12-19T00:00:00.000+09:00')
    expect(windows[1].to).toBe('2026-12-21T00:00:00.000+09:00')
  })

  it('상태 매핑과 수취인·SKU 추출', () => {
    expect(mapNaverStatus('PAYED')).toBe('pending')
    expect(mapNaverStatus('DELIVERING')).toBe('shipped')
    expect(mapNaverStatus('DELIVERED')).toBe('completed')
    expect(mapNaverStatus('UNKNOWN')).toBe('pending')
    const receiver = receiverOf({
      productOrderId: 'P-1',
      receiverName: '이수취',
      receiverTel1: '010-1234-5678',
      shippingAddress: { baseAddress: '서울시 중구', detailedAddress: '3층', zipCode: '04524' },
      sellerProductCode: 'SKU-1',
    })
    expect(receiver).toEqual({ name: '이수취', phone: '010-1234-5678', address: '서울시 중구 3층', postal_code: '04524' })
    expect(skuOf({ productOrderId: 'P-1', sellerProductCode: 'SKU-1' })).toBe('SKU-1')
    expect(skuOf({ productOrderId: 'P-1' })).toBe('P-1')
  })
})

describe('카페24 Admin API — 응답 매핑', () => {
  it('주문상태 코드를 WMS 상태로 바꾼다', () => {
    expect(mapCafe24Status({ order_status: 'N10' })).toBe('pending')
    expect(mapCafe24Status({ order_status: 'N20' })).toBe('picking')
    expect(mapCafe24Status({ order_status: 'N30' })).toBe('shipped')
    expect(mapCafe24Status({ order_status: 'N40' })).toBe('completed')
    expect(mapCafe24Status({ order_status: 'R01' })).toBe('hold')
    expect(mapCafe24Status({ canceled: 'T' })).toBe('hold')
    expect(holdReasonOf({ order_status: 'C01' })).toBe('카페24 주문취소')
    expect(holdReasonOf({ order_status: 'N30' })).toBeNull()
  })

  it('주문번호·수취인·품목·송장 추출', () => {
    const order = {
      order_id: '20261220-0001',
      receivers: [{ name: '박수취', cellphone: '010-2222-3333', zipcode: '06236', address: { address1: '서울시 강남구', address2: '101동' } }],
      items: [{ product_code: 'CR-1', product_name: '수분크림', option_name: '50ml', quantity: 2 }],
      shipments: [{ shipping_company_code: 'cj', tracking_no: '12345' }],
    }
    expect(orderNumberRaw(order)).toBe('20261220-0001')
    expect(cafe24Receiver(order)).toEqual({
      name: '박수취',
      phone: '010-2222-3333',
      address: '서울시 강남구 101동',
      postal_code: '06236',
    })
    expect(itemsOf(order)).toEqual([{ sku: 'CR-1', productName: '수분크림 (50ml)', quantity: 2 }])
    expect(shipmentOf(order)).toEqual({ carrier: 'cj', tracking: '12345' })
    expect(itemsOf({})).toEqual([])
  })
})
