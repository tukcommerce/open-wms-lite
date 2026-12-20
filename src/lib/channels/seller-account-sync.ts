import type { SellerAccount } from '@/types/database'
import { fetchNaverOrders, explainNaverError } from '@/lib/naver-commerce'
import { fetchCafe24Orders } from './cafe24'
import { SELLER_CHANNEL_INFO } from './seller-accounts'

/**
 * 판매 계정 연결 테스트 — 자격 증명이 실제로 동작하는지 한 번 확인한다.
 * (실제 주문은 저장하지 않는다 — 조회 1건만 시도)
 */

export interface ConnectionTestResult {
  status: 'ok' | 'unconfigured' | 'limited' | 'error'
  message: string
}

function localDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export async function testSellerAccountConnection(
  account: SellerAccount,
  credentials: Record<string, string>,
  now: Date = new Date(),
): Promise<ConnectionTestResult> {
  if (account.channel === 'naver') {
    const clientId = credentials.client_id?.trim()
    const clientSecret = credentials.client_secret?.trim()
    if (!clientId || !clientSecret) {
      return { status: 'unconfigured', message: 'Client ID · Client Secret을 먼저 등록해 주세요' }
    }
    const to = localDate(now)
    const from = localDate(new Date(now.getTime() - 24 * 60 * 60 * 1000))
    try {
      await fetchNaverOrders({ from, to, page: 1, pageSize: 1 }, { clientId, clientSecret })
      return { status: 'ok', message: '네이버 커머스API 인증과 주문 조회가 성공했습니다' }
    } catch (err) {
      return { status: 'error', message: explainNaverError(err) }
    }
  }

  if (account.channel === 'cafe24') {
    const mall = credentials.mall_id?.trim()
    const accessToken = credentials.access_token?.trim()
    if (!mall || !accessToken) {
      return { status: 'unconfigured', message: 'Mall ID · Access Token을 먼저 등록해 주세요' }
    }
    const to = localDate(now)
    const from = localDate(new Date(now.getTime() - 24 * 60 * 60 * 1000))
    try {
      await fetchCafe24Orders({ from, to, page: 1, limit: 1, mall, accessToken })
      return { status: 'ok', message: '카페24 Admin API 인증과 주문 조회가 성공했습니다' }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message.includes('CAFE24_API_401') || /invalid_token|expired/i.test(message)) {
        return { status: 'error', message: '액세스 토큰이 만료되었습니다. 카페24 개발자센터에서 새 토큰을 발급받아 다시 넣어 주세요' }
      }
      if (message.includes('CAFE24_API_403') || /scope|permission/i.test(message)) {
        return { status: 'error', message: '카페24 앱에 주문 조회 권한(mall.read_order)이 없습니다. 권한 추가 후 재인증해 주세요' }
      }
      return { status: 'error', message: `카페24 API 오류: ${message.slice(0, 160)}` }
    }
  }

  const info = SELLER_CHANNEL_INFO[account.channel]
  return { status: 'limited', message: info.note }
}
