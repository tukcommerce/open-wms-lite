/** /demo 3분 체험용 타입과 배지 스타일 (DB 없음). */

export type DemoOrderStatus = 'pending' | 'picking' | 'packing' | 'shipped' | 'completed' | 'hold'

export interface DemoOrderItem {
  sku: string
  productName: string
  quantity: number
}

export interface DemoOrder {
  id: string
  orderNumber: string
  channel: string
  customerName: string
  receiverName: string
  receiverPhone: string
  receiverAddress: string
  status: DemoOrderStatus
  total: number
  items: DemoOrderItem[]
  trackingNumber: string | null
  carrier: string | null
  shippingMemo: string
  holdReason?: string
  heldFromStatus?: DemoOrderStatus
  createdAt: string
}

export type DemoCsStatus = 'open' | 'in_progress' | 'waiting_customer' | 'waiting_approval' | 'resolved' | 'closed'
export type DemoCsCategory = '배송문의' | '반품' | '교환' | '환불' | '상품문의' | '파손오배송' | '취소' | '기타'
export type DemoCsPriority = 'low' | 'normal' | 'high' | 'urgent'
export type DemoCsChannel = 'naver' | 'coupang' | '11st' | 'gmarket' | 'auction' | 'cafe24' | 'esm' | 'other' | 'manual' | 'etc'

export interface DemoCsTicket {
  id: string
  title: string
  content: string
  category: DemoCsCategory
  status: DemoCsStatus
  priority: DemoCsPriority
  channel: DemoCsChannel
  customerName: string
  customerPhone: string
  orderId: string | null
  orderNumber: string | null
  refundAmount: number
  dueAt: string | null
  createdAt: string
  logs: Array<{ id: string; time: string; text: string }>
}

export const STATUS_BADGE_STYLES: Record<DemoOrderStatus, string> = {
  pending: 'bg-gray-100 text-gray-700 ring-gray-200',
  picking: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  packing: 'bg-blue-50 text-blue-700 ring-blue-200',
  shipped: 'bg-violet-50 text-violet-700 ring-violet-200',
  completed: 'bg-green-50 text-green-700 ring-green-200',
  hold: 'bg-amber-50 text-amber-800 ring-amber-200',
}
