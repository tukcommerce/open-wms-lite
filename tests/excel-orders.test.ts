import { describe, expect, it } from 'vitest'
import {
  buildDuplicatesSummary,
  buildSampleCsv,
  composeAddress,
  expandExponentialNumber,
  mapHeaders,
  mapOrderStatus,
  mapRows,
  parseOrderFile,
  parseWeightGrams,
  SAMPLE_HEADERS,
} from '../src/lib/channels/excel-orders'
import { isChannelId, parseChannelName } from '../src/lib/channels/types'

const enc = (text: string) => new TextEncoder().encode(text)

const CSV_11ST = [
  SAMPLE_HEADERS.join(','),
  '2026121600000001,2026121600000001-01,SH001,수분크림 50ml,2,김주문,이수취,010-1234-5678,04524,서울시 중구 세종대로 1 3층,문 앞에 두세요,배송준비중',
  '2026121600000002,2026121600000002-01,SH002,비타민 세럼,1,박주문,최수취,010-2222-3333,06236,서울시 강남구 테헤란로 2,부재 시 경비실,배송중',
].join('\r\n')

describe('주문 엑셀/CSV — 헤더 매핑·행 검증·중복 방지', () => {
  it('표준 CSV를 읽어 주문 2건으로 매핑한다', () => {
    const table = parseOrderFile({ filename: 'orders.csv', bytes: enc(CSV_11ST) })
    expect(table.format).toBe('csv')
    expect(table.rows).toHaveLength(2)

    const mapped = mapRows(table, '11st')
    expect(mapped.errors).toEqual([])
    expect(mapped.orders).toHaveLength(2)
    expect(mapped.orders[0].orderNumber).toBe('2026121600000001-01') // 상품주문번호가 출고 단위
    expect(mapped.orders[0].channel).toBe('11st')
    expect(mapped.orders[0].status).toBe('pending')
    expect(mapped.orders[0].receiver.name).toBe('이수취')
    expect(mapped.orders[0].shippingMemo).toBe('문 앞에 두세요')
    expect(mapped.orders[0].items[0]).toMatchObject({ sku: 'SH001', productName: '수분크림 50ml', quantity: 2 })
    expect(mapped.orders[1].status).toBe('shipped')
  })

  it('같은 주문번호의 여러 행은 한 주문의 품목으로 묶는다', () => {
    const csv = [
      '주문번호,판매자상품코드,상품명,수량,수취인명',
      'A-100,SKU-1,크림,1,김고객',
      'A-100,SKU-2,세럼,2,김고객',
    ].join('\n')
    const table = parseOrderFile({ filename: 'orders.csv', bytes: enc(csv) })
    const mapped = mapRows(table, 'manual')
    expect(mapped.orders).toHaveLength(1)
    expect(mapped.orders[0].items).toHaveLength(2)
    expect(mapped.orders[0].totalWeight).toBe(0)
    expect(mapped.fileDuplicates).toEqual([{ order_number: 'A-100', rows: 2, lines: [1, 2] }])
  })

  it('주문번호·상품명·수량이 없거나 잘못된 행은 오류로 표시한다', () => {
    const csv = [
      '주문번호,상품명,수량',
      ',크림,1',
      'B-1,,1',
      'B-2,세럼,',
      'B-3,세럼,abc',
      'B-4,세럼,0',
    ].join('\n')
    const table = parseOrderFile({ filename: 'orders.csv', bytes: enc(csv) })
    const mapped = mapRows(table, 'manual')
    expect(mapped.orders).toHaveLength(0)
    expect(mapped.errors).toHaveLength(5)
    expect(mapped.errors[0].row).toBe(1)
    expect(mapped.errors[0].reason).toContain('주문번호')
    expect(mapped.errors[2].reason).toContain('수량')
  })

  it('중복 요약 — 파일 내부 중복과 이미 DB에 있던 주문을 구분한다', () => {
    const summary = buildDuplicatesSummary(
      [{ order_number: 'A-100', rows: 2, lines: [1, 2] }],
      [
        { order_number: 'A-100', status: 'pending' },
        { order_number: 'B-200', status: 'completed' },
      ],
    )
    expect(summary.total).toBe(2)
    expect(summary.in_file.count).toBe(1)
    expect(summary.in_file.extra_rows).toBe(1)
    expect(summary.in_db.count).toBe(2)
    const both = summary.preview.find((p) => p.order_number === 'A-100')
    expect(both?.source).toBe('both')
    expect(both?.existing_status).toBe('pending')
  })

  it('샘플 CSV는 그대로 올려도 주문 2건으로 읽힌다', () => {
    for (const channel of ['naver', '11st', 'esm', 'coupang', 'manual'] as const) {
      const table = parseOrderFile({ filename: 'sample.csv', bytes: enc(buildSampleCsv(channel)) })
      const mapped = mapRows(table, channel)
      expect(mapped.errors).toEqual([])
      expect(mapped.orders.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('확장자만 xls 인 HTML 표도 읽는다', () => {
    const html = '<html><body><table><tr><th>주문번호</th><th>상품명</th><th>수량</th></tr><tr><td>H-1</td><td>크림</td><td>1</td></tr></table></body></html>'
    const table = parseOrderFile({ filename: 'orders.xls', bytes: enc(html) })
    expect(table.format).toBe('html')
    const mapped = mapRows(table, 'esm')
    expect(mapped.orders).toHaveLength(1)
    expect(mapped.orders[0].orderNumber).toBe('H-1')
  })

  it('헤더 별칭·상태 매핑·주소·지수 표기·무게를 읽는다', () => {
    const map = mapHeaders(['주문번호(마켓)', '상품명', '수량', '받는분', '전화번호', '주소', '상세주소', '배송메시지'])
    expect(map.orderNumber).toBe(0)
    expect(map.productName).toBe(1)
    expect(map.receiverName).toBe(3)
    expect(map.memo).toBe(7)
    expect(mapOrderStatus('배송완료')).toBe('shipped')
    expect(mapOrderStatus('구매확정')).toBe('completed')
    expect(mapOrderStatus('결제완료')).toBe('pending')
    expect(mapOrderStatus('취소')).toBe('hold')
    expect(mapOrderStatus('배송중')).toBe('shipped')
    expect(expandExponentialNumber('1.2345E+13')).toBe('12345000000000')
    expect(parseWeightGrams('1,200g')).toBe(1200)
    expect(parseWeightGrams('2kg')).toBe(2000)
    expect(composeAddress(['서울시 중구', '3층'], { address: 0, addressDetail: 1 })).toBe('서울시 중구 3층')
    expect(parseChannelName('스마트스토어')).toBe('naver')
    expect(parseChannelName('지마켓')).toBe('gmarket')
    expect(isChannelId('coupang')).toBe(true)
    expect(isChannelId('unknown')).toBe(false)
  })
})
