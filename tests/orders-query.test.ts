import { describe, expect, it } from 'vitest'
import {
  buildOrdersHref,
  channelFilterValues,
  lastPage,
  ORDERS_PAGE_SIZE,
  pageRange,
  pageWindow,
  parseOrdersQuery,
  parseSellerAccountFilter,
  sanitizeSearch,
} from '../src/lib/orders/query'
import { buildCsHref, csLastPage, parseCsQuery } from '../src/lib/cs/query'

describe('주문 목록 조회 조건 — 필터·검색 정리·페이지', () => {
  it('URL 쿼리를 안전한 조건으로 바꾼다', () => {
    const q = parseOrdersQuery({ status: 'hold', channel: 'esm', q: '  김주문, (테스트)  ', page: '3', date: '2026-12-20' })
    expect(q.status).toBe('hold')
    expect(q.channel).toBe('esm')
    expect(q.q).toBe('김주문 테스트')
    expect(q.page).toBe(3)
    expect(q.date).toBe('2026-12-20')
    expect(parseOrdersQuery({ status: 'nope', channel: 'nope', page: '-1', date: '2026-02-31' })).toMatchObject({
      status: 'all',
      channel: 'all',
      page: 1,
      date: '',
    })
  })

  it('검색어에서 PostgREST 구분자(쉼표·괄호·%)를 지운다', () => {
    expect(sanitizeSearch('a,b(c)%d\\e')).toBe('a b c d e')
    expect(sanitizeSearch(null)).toBe('')
  })

  it('채널 묶음 필터는 실제 저장값 목록이 된다', () => {
    expect(channelFilterValues('all')).toBeNull()
    expect(channelFilterValues('esm')).toEqual(['esm', 'gmarket', 'auction'])
    expect(channelFilterValues('other')).toEqual(['coupang', 'manual'])
    expect(channelFilterValues('naver')).toEqual(['naver'])
  })

  it('판매 계정 필터는 UUID 만 받는다', () => {
    const id = '11111111-1111-4111-8111-111111111111'
    expect(parseSellerAccountFilter(id)).toBe(id)
    expect(parseSellerAccountFilter('bad')).toBe('')
  })

  it('링크 생성은 기본값을 주소에서 뺀다', () => {
    const href = buildOrdersHref(parseOrdersQuery({ status: 'pending', q: '크림', channel: 'naver', page: 2 }))
    expect(href).toContain('/orders?')
    expect(href).toContain('status=pending')
    expect(href).toContain('channel=naver')
    expect(href).toContain('page=2')
    expect(buildOrdersHref(parseOrdersQuery(undefined))).toBe('/orders')
  })

  it('페이지 계산', () => {
    expect(pageRange(1, ORDERS_PAGE_SIZE)).toEqual({ from: 0, to: 49 })
    expect(pageRange(3, 50)).toEqual({ from: 100, to: 149 })
    expect(lastPage(0, 50)).toBe(1)
    expect(lastPage(101, 50)).toBe(3)
    expect(pageWindow(2, 120, 50)).toEqual({ first: 51, last: 100, total: 120 })
    expect(pageWindow(1, 0, 50)).toEqual({ first: 0, last: 0, total: 0 })
  })
})

describe('CS 목록 조회 조건', () => {
  it('상태·분류·채널·마감 필터를 검증하고 기간을 정리한다', () => {
    const q = parseCsQuery({ status: 'waiting_approval', category: '환불', channel: 'naver', due: 'overdue', from: '2026-12-21', to: '2026-12-01', page: '2' })
    expect(q.status).toBe('waiting_approval')
    expect(q.category).toBe('환불')
    expect(q.channel).toBe('naver')
    expect(q.due).toBe('overdue')
    expect(q.from).toBe('2026-12-01')
    expect(q.to).toBe('2026-12-21')
    expect(q.page).toBe(2)
    expect(parseCsQuery({ status: 'bad', due: 'bad' })).toMatchObject({ status: 'all', due: 'all', page: 1 })
  })

  it('CS 목록 링크와 페이지 계산', () => {
    const href = buildCsHref({ status: 'open', category: '배송문의', page: 2 })
    expect(href).toBe('/cs?status=open&category=' + encodeURIComponent('배송문의') + '&page=2')
    expect(buildCsHref({})).toBe('/cs')
    expect(csLastPage(61, 30)).toBe(3)
    expect(csLastPage(0, 30)).toBe(1)
  })
})
