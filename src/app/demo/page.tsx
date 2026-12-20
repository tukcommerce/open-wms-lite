'use client'

import Link from 'next/link'
import { useMemo, useState, useSyncExternalStore } from 'react'
import {
  CS_CATEGORIES,
  CS_CHANNEL_LABEL,
  CS_CLAIM_TYPE_LABEL,
  CS_DUE_DEFAULT_HOURS,
  CS_DUE_STYLE,
  CS_PRIORITIES,
  CS_PRIORITY_LABEL,
  CS_PRIORITY_STYLE,
  CS_REFUND_APPROVAL_THRESHOLD,
  CS_STATUS_LABEL,
  CS_STATUS_STYLE,
  csDueState,
  formatCsDueRemaining,
  isRefundApprovalRequired,
} from '@/lib/cs/constants'
import {
  buildDraftUserPrompt,
  buildTemplateDraft,
  detectDraftCategory,
  DRAFT_CATEGORIES,
} from '@/lib/cs/draft-template'
import { CHANNEL_LABEL, CHANNEL_STYLE, isChannelId } from '@/lib/channels/types'
import { STATUS_BADGE_STYLES, type DemoCsTicket, type DemoOrder, type DemoOrderStatus as OrderStatus, type DemoCsStatus as CsTicketStatus, type DemoCsCategory as CsTicketCategory, type DemoCsPriority as CsTicketPriority } from '@/lib/demo-data'
import { ORDER_STATUS_LABEL } from '@/lib/labels'
import type { CsDueState } from '@/lib/cs/constants'

function dueStyle(due: CsDueState): string {
  return CS_DUE_STYLE[due === 'done' ? 'normal' : due]
}
import { formatDateTimeKst } from '@/lib/format/datetime'

type DemoApproval = {
  id: string
  kind: 'cs_refund' | 'cs_exception' | 'hold_release'
  title: string
  detail: string
  amount?: number
  status: 'pending' | 'approved' | 'rejected'
  createdAt: number
}

let demoTick = 0
function demoNow(): number {
  // 리액트 순수성 규칙(렌더 중 Date.now 금지)을 피하려고 이벤트 처리용 생성기는 모듈 밖에 둔다.
  return Date.now() + ++demoTick
}
function makeDemoApproval(kind: DemoApproval['kind'], title: string, detail: string, amount?: number): DemoApproval {
  const now = demoNow()
  return { id: `ap-${now}`, kind, title, detail, amount, status: 'pending', createdAt: now }
}
function makeDemoLog(text: string) {
  return { id: `log-${demoNow()}`, time: new Date(-demoTick * 1000).toISOString(), text }
}

function cloneInitial() {
  return {
    orders: INITIAL_ORDERS.map((o) => ({ ...o, items: o.items.map((i) => ({ ...i })) })),
    tickets: INITIAL_TICKETS.map((t) => ({ ...t, logs: [...t.logs] })),
  }
}

// 서버 렌더(빌드 시각)와 브라우저(방문 시각)가 달라 하이드레이션 오류가 나지 않도록,
// 샘플 시각은 0시(epoch) 기준 오프셋으로 만들어 두고 화면에서 방문 시각(now)을 더해 표시한다.
function nowMinus(minutes: number) {
  return new Date(-minutes * 60_000).toISOString()
}
function nowPlus(hours: number) {
  return new Date(hours * 60 * 60_000).toISOString()
}
function shiftToNow(iso: string | null, now: number): string | null {
  if (!iso) return null
  if (!now) return iso // 서버 렌더·하이드레이션 동안은 결정적 값 그대로
  return new Date(now + Date.parse(iso)).toISOString()
}
let demoClientNow: number | null = null
function getClientNow(): number {
  if (demoClientNow === null) demoClientNow = Date.now()
  return demoClientNow
}
const subscribeNoop = () => () => {}

const INITIAL_ORDERS: DemoOrder[] = [
  {
    id: 'demo-o1', orderNumber: '20261220-0001', channel: 'naver', customerName: '김주문', receiverName: '김주문',
    receiverPhone: '010-1234-5678', receiverAddress: '서울시 중구 세종대로 1 3층', status: 'pending', total: 24_000,
    items: [{ sku: 'CR-001', productName: '수분크림 50ml', quantity: 1 }], trackingNumber: null, carrier: null,
    shippingMemo: '문 앞에 두세요', createdAt: nowMinus(35),
  },
  {
    id: 'demo-o2', orderNumber: '20261220-0002', channel: 'naver', customerName: '이수취', receiverName: '이수취',
    receiverPhone: '010-2222-3333', receiverAddress: '서울시 강남구 테헤란로 2 101동 1001호', status: 'pending', total: 58_000,
    items: [{ sku: 'SP-010', productName: '비타민C 세럼 30ml', quantity: 2 }], trackingNumber: null, carrier: null,
    shippingMemo: '', createdAt: nowMinus(52),
  },
  {
    id: 'demo-o3', orderNumber: '20261219-0015', channel: 'cafe24', customerName: '박주문', receiverName: '박주문',
    receiverPhone: '010-4444-5555', receiverAddress: '부산시 해운대구 센텀중앙로 1 5층', status: 'picking', total: 19_800,
    items: [{ sku: 'HC-003', productName: '핸드크림 3종 세트', quantity: 1 }], trackingNumber: null, carrier: null,
    shippingMemo: '부재 시 경비실', createdAt: nowMinus(180),
  },
  {
    id: 'demo-o4', orderNumber: '20261219-0021', channel: '11st', customerName: '최주문', receiverName: '최주문',
    receiverPhone: '010-6666-7777', receiverAddress: '대전시 유성구 대학로 1', status: 'packing', total: 11_500,
    items: [{ sku: 'SH-001', productName: '샴푸 1L', quantity: 1 }], trackingNumber: null, carrier: null,
    shippingMemo: '', createdAt: nowMinus(240),
  },
  {
    id: 'demo-o5', orderNumber: '20261218-0102', channel: 'naver', customerName: '정수취', receiverName: '정수취',
    receiverPhone: '010-8888-9999', receiverAddress: '인천시 남동구 예술로 2', status: 'shipped', total: 45_000,
    items: [{ sku: 'AM-002', productName: '히알루론 앰플 50ml', quantity: 1 }], trackingNumber: '123456789012', carrier: 'cj',
    shippingMemo: '', createdAt: nowMinus(1440),
  },
  {
    id: 'demo-o6', orderNumber: '20261218-0110', channel: 'coupang', customerName: '한주문', receiverName: '한주문',
    receiverPhone: '010-1111-2222', receiverAddress: '경기도 수원시 팔달구 1', status: 'shipped', total: 32_000,
    items: [{ sku: 'CR-002', productName: '수분크림 대용량 100ml', quantity: 1 }], trackingNumber: '987654321098', carrier: 'hanjin',
    shippingMemo: '', createdAt: nowMinus(1500),
  },
  {
    id: 'demo-o7', orderNumber: '20261217-0055', channel: 'esm', customerName: '윤주문', receiverName: '윤주문',
    receiverPhone: '010-3333-4444', receiverAddress: '대구시 중구 동성로 1', status: 'completed', total: 27_000,
    items: [{ sku: 'SC-004', productName: '수분 선크림 50ml', quantity: 1 }], trackingNumber: '555555555555', carrier: 'lotte',
    shippingMemo: '', createdAt: nowMinus(2880),
  },
  {
    id: 'demo-o8', orderNumber: '20261217-0061', channel: 'naver', customerName: '오주문', receiverName: '오주문',
    receiverPhone: '010-5555-6666', receiverAddress: '광주시 서구 상무대로 1', status: 'completed', total: 39_000,
    items: [{ sku: 'SP-010', productName: '비타민C 세럼 30ml', quantity: 1 }, { sku: 'CR-001', productName: '수분크림 50ml', quantity: 1 }],
    trackingNumber: '666666666666', carrier: 'cj', shippingMemo: '', createdAt: nowMinus(3000),
  },
  {
    id: 'demo-o9', orderNumber: '20261220-0003', channel: 'naver', customerName: '서주문', receiverName: '서주문',
    receiverPhone: '010-7777-8888', receiverAddress: '서울시 송파구 올림픽로 1', status: 'pending', total: 45_000,
    items: [{ sku: 'AM-002', productName: '히알루론 앰플 50ml', quantity: 1 }], trackingNumber: null, carrier: null,
    shippingMemo: '주소 변경 요청 있음', createdAt: nowMinus(70),
  },
  {
    id: 'demo-o10', orderNumber: '20261220-0004', channel: 'naver', customerName: '강주문', receiverName: '강주문',
    receiverPhone: '010-9999-0000', receiverAddress: '서울시 강서구 화곡로 1', status: 'hold', total: 19_800,
    items: [{ sku: 'HC-003', productName: '핸드크림 3종 세트', quantity: 1 }], trackingNumber: null, carrier: null,
    shippingMemo: '', holdReason: '주소오류 — 고객 확인 대기', createdAt: nowMinus(300),
  },
]

const INITIAL_TICKETS: DemoCsTicket[] = [
  {
    id: 'demo-t1', title: '배송이 언제 출고되나요?', content: '어제 주문했는데 아직 송장이 없어요. 언제 출고되나요?',
    category: '배송문의', status: 'open', priority: 'normal', channel: 'naver', customerName: '김주문', customerPhone: '010-1234-5678',
    orderId: 'demo-o1', orderNumber: '20261220-0001', refundAmount: 0, dueAt: nowPlus(3), createdAt: nowMinus(30),
    logs: [{ id: 'l1', time: nowMinus(30), text: '상담 등록 — 배송문의 · 배송이 언제 출고되나요?' }],
  },
  {
    id: 'demo-t2', title: '앰플이 깨져서 왔어요', content: '받은 앰플 용기가 깨져서 내용물이 샜습니다. 사진 첨부합니다.',
    category: '파손오배송', status: 'in_progress', priority: 'urgent', channel: 'naver', customerName: '정수취', customerPhone: '010-8888-9999',
    orderId: 'demo-o5', orderNumber: '20261218-0102', refundAmount: 0, dueAt: nowMinus(45), createdAt: nowMinus(120),
    logs: [{ id: 'l2', time: nowMinus(120), text: '상담 등록 — 파손오배송 · 앰플이 깨져서 왔어요' }],
  },
  {
    id: 'demo-t3', title: '환불 요청합니다 (45,000원)', content: '단순 변심으로 환불 원합니다. 결제 금액은 45,000원입니다.',
    category: '환불', status: 'open', priority: 'high', channel: 'naver', customerName: '오주문', customerPhone: '010-5555-6666',
    orderId: 'demo-o8', orderNumber: '20261217-0061', refundAmount: 45_000, dueAt: nowPlus(6), createdAt: nowMinus(90),
    logs: [{ id: 'l3', time: nowMinus(90), text: '상담 등록 — 환불 · 환불 요청합니다 (45,000원)' }],
  },
  {
    id: 'demo-t4', title: '색상 교환 가능할까요?', content: '핸드크림 세트 색상을 다른 색으로 교환하고 싶어요.',
    category: '교환', status: 'waiting_customer', priority: 'normal', channel: 'cafe24', customerName: '박주문', customerPhone: '010-4444-5555',
    orderId: 'demo-o3', orderNumber: '20261225-0015', refundAmount: 0, dueAt: nowPlus(20), createdAt: nowMinus(240),
    logs: [{ id: 'l4', time: nowMinus(240), text: '상담 등록 — 교환 · 색상 교환 가능할까요?' }],
  },
  {
    id: 'demo-t5', title: '세럼 유통기한 문의', content: '비타민C 세럼 유통기한이 언제까지인가요?',
    category: '상품문의', status: 'open', priority: 'low', channel: 'manual', customerName: '이문의', customerPhone: '',
    orderId: null, orderNumber: null, refundAmount: 0, dueAt: nowPlus(42), createdAt: nowMinus(60),
    logs: [{ id: 'l5', time: nowMinus(60), text: '상담 등록 — 상품문의 · 세럼 유통기한 문의' }],
  },
]

const HOLDABLE: OrderStatus[] = ['pending', 'picking', 'packing']
const HOLD_REASONS = ['주소오류', '재고부족', '고객요청', '파손확인', '배송지연', '오배송확인', '기타']

export default function DemoPage() {
  const [orders, setOrders] = useState<DemoOrder[]>(() => cloneInitial().orders)
  const [tickets, setTickets] = useState<DemoCsTicket[]>(() => cloneInitial().tickets)
  const [approvals, setApprovals] = useState<DemoApproval[]>([])
  const [orderQuery, setOrderQuery] = useState('')
  const [orderStatus, setOrderStatus] = useState<'all' | OrderStatus>('all')
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>('demo-o1')
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>('demo-t1')
  const [inquiry, setInquiry] = useState('')
  const [tone, setTone] = useState<'polite' | 'firm'>('polite')
  const [draft, setDraft] = useState<{ text: string; category: string; engine: string } | null>(null)
  const [draftCategory, setDraftCategory] = useState<string>('')
  const [notice, setNotice] = useState<string>('')
  const [holdReason, setHoldReason] = useState<string>('주소오류')
  const [memo, setMemo] = useState('')
  // 브라우저에서만 방문 시각을 읽는다 — 서버 스냅샷은 0(하이드레이션 일치).
  const now = useSyncExternalStore(subscribeNoop, getClientNow, () => 0)

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) ?? null
  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) ?? null
  const ticketOrderIds = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const o of orders) map.set(o.id, tickets.filter((t) => t.orderId === o.id).map((t) => t.id))
    return map
  }, [orders, tickets])

  function flash(message: string) {
    setNotice(message)
    window.setTimeout(() => setNotice((cur) => (cur === message ? '' : cur)), 4000)
  }

  function selectTicket(id: string) {
    setSelectedTicketId(id)
    setDraft(null)
    setDraftCategory('')
    setMemo('')
    const ticket = tickets.find((t) => t.id === id)
    if (ticket) {
      const order = orders.find((o) => o.id === ticket.orderId) ?? null
      setInquiry(ticket.content || ticket.title)
      setTone('polite')
      if (order) setSelectedOrderId(order.id)
    }
  }

  function updateTicket(id: string, patch: Partial<DemoCsTicket>, logText?: string) {
    setTickets((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              ...patch,
              logs: logText ? [...t.logs, makeDemoLog(logText)] : t.logs,
            }
          : t,
      ),
    )
  }

  function addApproval(kind: DemoApproval['kind'], title: string, detail: string, amount?: number) {
    const approval = makeDemoApproval(kind, title, detail, amount)
    setApprovals((prev) => [approval, ...prev])
    return approval
  }

  /** 상태 변경 — 3만 원 초과 환불을 완료로 바꾸려면 승인 카드가 필요하다. */
  function changeTicketStatus(ticket: DemoCsTicket, next: CsTicketStatus) {
    const done = next === 'resolved' || next === 'closed'
    if (done && isRefundApprovalRequired(ticket.refundAmount)) {
      const approved = approvals.some((a) => a.kind === 'cs_refund' && a.status === 'approved' && a.detail.includes(ticket.orderNumber ?? ticket.title))
      if (!approved) {
        flash(`⛔ ${ticket.refundAmount.toLocaleString('ko-KR')}원 환불은 ${CS_REFUND_APPROVAL_THRESHOLD.toLocaleString('ko-KR')}원을 초과해 대표 승인 카드가 필요합니다. 아래 "환불 승인 요청"을 눌러 보세요.`)
        // 승인 대기를 만들면 사용자는 승인 카드에서 바로 이어서 누를 수 있다.
        return
      }
      updateTicket(ticket.id, { status: next }, `상태: ${CS_STATUS_LABEL[ticket.status]} → ${CS_STATUS_LABEL[next]} (승인 카드 완료)`)
      flash('승인 카드가 완료되어 티켓을 완료 처리했습니다.')
      return
    }
    updateTicket(ticket.id, { status: next }, `상태: ${CS_STATUS_LABEL[ticket.status]} → ${CS_STATUS_LABEL[next]}`)
  }

  function requestRefundApproval(ticket: DemoCsTicket) {
    if (!isRefundApprovalRequired(ticket.refundAmount)) {
      flash('3만 원 이하 환불은 승인 카드 없이 바로 완료할 수 있습니다.')
      return
    }
    if (approvals.some((a) => a.kind === 'cs_refund' && a.status === 'pending' && a.detail.includes(ticket.orderNumber ?? ticket.title))) {
      flash('이미 승인 대기 중인 환불 카드가 있습니다.')
      return
    }
    addApproval('cs_refund', 'CS 환불 승인 (3만 원 초과)', `CS · ${ticket.title}`, ticket.refundAmount)
    updateTicket(
      ticket.id,
      { status: 'waiting_approval' },
      `환불 승인 요청 — ${ticket.refundAmount.toLocaleString('ko-KR')}원 (승인 카드 대기)`,
    )
    flash('환불 승인 카드를 만들었습니다. 위 승인 대기 카드에서 "승인"을 눌러 보세요.')
  }

  function decideApproval(id: string, decision: 'approve' | 'reject') {
    const approval = approvals.find((a) => a.id === id)
    if (!approval) return
    setApprovals((prev) => prev.map((a) => (a.id === id ? { ...a, status: decision === 'approve' ? 'approved' : 'rejected' } : a)))

    if (approval.kind === 'cs_refund' || approval.kind === 'cs_exception') {
      const ticket = tickets.find((t) => approval.detail.includes(t.orderNumber ?? '###') || approval.detail.includes(t.title))
      if (!ticket) return
      if (decision === 'approve') {
        updateTicket(
          ticket.id,
          { status: 'resolved' },
          `승인 완료 — ${approval.title} ${approval.amount ? `${approval.amount.toLocaleString('ko-KR')}원` : ''} → 상태: 완료`,
        )
        flash('승인했습니다. 티켓이 완료로 바뀌었습니다.')
      } else {
        updateTicket(ticket.id, { status: 'in_progress' }, '승인 반려 — 처리중으로 되돌렸습니다')
        flash('반려했습니다. 티켓이 처리중으로 돌아갑니다.')
      }
      return
    }

    if (approval.kind === 'hold_release') {
      const orderId = approval.detail.split('|')[1] ?? ''
      const order = orders.find((o) => o.id === orderId)
      if (order && decision === 'approve') {
        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? { ...o, status: o.heldFromStatus ?? 'pending', holdReason: undefined, heldFromStatus: undefined } : o)),
        )
        flash(`보류를 해제했습니다. 주문 ${order.orderNumber} 이(가) 원래 상태로 돌아갑니다.`)
      } else if (decision === 'reject') {
        flash('보류 해제 요청을 반려했습니다.')
      }
    }
  }

  function holdOrder(order: DemoOrder) {
    if (order.status === 'hold') {
      flash('이미 보류 중인 주문입니다.')
      return
    }
    if (!HOLDABLE.includes(order.status)) {
      flash(`출고완료(${ORDER_STATUS_LABEL[order.status]}) 주문은 발송보류할 수 없습니다.`)
      return
    }
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, status: 'hold', holdReason: holdReason, heldFromStatus: order.status } : o)),
    )
    flash(`주문 ${order.orderNumber} 을(를) 보류했습니다 (사유: ${holdReason}).`)
  }

  function requestReleaseHold(order: DemoOrder) {
    if (order.status !== 'hold') {
      flash('보류 상태인 주문만 보류해제를 요청할 수 있습니다.')
      return
    }
    if (approvals.some((a) => a.kind === 'hold_release' && a.status === 'pending' && a.detail.includes(`|${order.id}`))) {
      flash('이미 보류 해제 승인 대기 중인 주문입니다.')
      return
    }
    addApproval('hold_release', '보류 해제 승인', `주문 ${order.orderNumber} |${order.id}`)
    flash(`주문 ${order.orderNumber} 보류해제 승인 카드를 만들었습니다. 승인하면 ${ORDER_STATUS_LABEL[order.heldFromStatus ?? 'pending']} 상태로 돌아갑니다.`)
  }

  function ticketAction(ticket: DemoCsTicket, action: 'hold' | 'release_hold') {
    const order = orders.find((o) => o.id === ticket.orderId)
    if (!order) {
      flash('연결된 주문이 없어 조치를 실행할 수 없습니다. 먼저 주문을 연결하세요.')
      return
    }
    if (action === 'hold') {
      if (order.status === 'hold') {
        updateTicket(ticket.id, {}, `발송보류 시도 — 이미 보류 중(사유: ${order.holdReason ?? '없음'})`)
        flash('이미 보류 중인 주문입니다.')
        return
      }
      if (!HOLDABLE.includes(order.status)) {
        updateTicket(ticket.id, {}, `발송보류 차단 — 출고완료(${ORDER_STATUS_LABEL[order.status]}) 주문은 보류할 수 없음`)
        flash(`출고완료(${ORDER_STATUS_LABEL[order.status]}) 주문은 발송보류할 수 없습니다.`)
        return
      }
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: 'hold', holdReason: holdReason, heldFromStatus: order.status } : o)),
      )
      updateTicket(ticket.id, {}, `발송보류 — 사유: ${holdReason} (주문 ${order.orderNumber}: ${ORDER_STATUS_LABEL[order.status]} → 보류)`)
      flash(`발송보류 완료 — 주문 ${order.orderNumber}`)
    } else {
      if (order.status !== 'hold') {
        updateTicket(ticket.id, {}, '보류해제 차단 — 보류 상태가 아닌 주문')
        flash('보류 상태가 아닌 주문은 보류해제할 수 없습니다.')
        return
      }
      addApproval('hold_release', '보류 해제 승인', `주문 ${order.orderNumber} |${order.id}`)
      updateTicket(ticket.id, {}, `보류해제 승인 요청 — 승인 카드 대기 (주문 ${order.orderNumber})`)
      flash('보류해제 승인 카드를 만들었습니다. 승인 대기에서 승인해 보세요.')
    }
  }

  function quickMemo(ticket: DemoCsTicket, label: string) {
    updateTicket(ticket.id, {}, `${label}${memo.trim() ? ` — ${memo.trim()}` : ''}`)
    setMemo('')
    flash(`${label} 메모를 타임라인에 남겼습니다.`)
  }

  function generateDraft() {
    if (!selectedTicket) return
    const order = orders.find((o) => o.id === selectedTicket.orderId) ?? null
    const text = inquiry.trim() || selectedTicket.content || selectedTicket.title
    const category = detectDraftCategory(text, draftCategory || selectedTicket.category)
    const result = buildTemplateDraft(text, {
      category,
      tone,
      customer_name: selectedTicket.customerName,
      return_address: '서울시 중구 세종대로 1 3층 (반품 주소는 설정에서 바꿀 수 있어요)',
      order: order
        ? {
            order_number: order.orderNumber,
            status: order.status,
            carrier: order.carrier === 'cj' ? 'CJ대한통운' : order.carrier === 'hanjin' ? '한진택배' : order.carrier === 'lotte' ? '롯데택배' : order.carrier,
            tracking_number: order.trackingNumber,
            hold_reason: order.holdReason ?? null,
          }
        : null,
      items: order ? order.items.map((i) => ({ product_name: i.productName, quantity: i.quantity })) : undefined,
    })
    setDraft({ text: result.text, category: result.category, engine: '기본 템플릿(8종 유형)' })
    updateTicket(selectedTicket.id, {}, `AI 답변 초안 생성 — ${result.category} 문의 (템플릿 · 발송 안 함)`)
    flash('답변 초안을 만들었습니다. 복사해서 채널에 붙여넣으면 됩니다(자동 발송 없음).')
  }

  function resetDemo() {
    const fresh = cloneInitial()
    setOrders(fresh.orders)
    setTickets(fresh.tickets)
    setApprovals([])
    setSelectedOrderId('demo-o1')
    setSelectedTicketId('demo-t1')
    setDraft(null)
    setMemo('')
    setInquiry('')
    flash('데모를 처음 상태로 되돌렸습니다.')
  }

  const filteredOrders = orders.filter((o) => {
    if (orderStatus !== 'all' && o.status !== orderStatus) return false
    const q = orderQuery.trim().toLowerCase()
    if (!q) return true
    return (
      o.orderNumber.toLowerCase().includes(q) ||
      (o.customerName ?? '').toLowerCase().includes(q) ||
      (o.receiverName ?? '').toLowerCase().includes(q) ||
      (o.receiverPhone ?? '').includes(q) ||
      (o.trackingNumber ?? '').includes(q) ||
      o.items.some((i) => i.productName.toLowerCase().includes(q))
    )
  })

  const pendingApprovals = approvals.filter((a) => a.status === 'pending')
  const doneApprovals = approvals.filter((a) => a.status !== 'pending')
  const dueCounts = tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed')
  const overdue = dueCounts.filter((t) => csDueState(shiftToNow(t.dueAt, now), t.status, new Date(now)) === 'overdue').length
  const soon = dueCounts.filter((t) => csDueState(shiftToNow(t.dueAt, now), t.status, new Date(now)) === 'soon').length

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-30 border-b border-gray-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">W</span>
            <div>
              <p className="text-sm font-bold text-gray-900">Open WMS Lite — 3분 체험</p>
              <p className="text-[11px] text-gray-500">로그인 없음 · 브라우저 안에서만 동작 · 아무것도 저장되지 않습니다</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={resetDemo} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50">
              처음으로
            </button>
            <Link href="/login" className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700">
              내 서버로 시작하기
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5">
        {/* 3분 코스 안내 */}
        <div className="grid gap-2 sm:grid-cols-4">
          {[
            ['①', '주문 조회·검색', '왼쪽 주문 목록에서 검색·상태 필터·보류를 눌러 보세요'],
            ['②', 'CS 티켓 처리', '티켓을 고르고 상태를 바꾸거나 발송보류를 눌러 보세요'],
            ['③', 'AI 답변 초안', '문의 내용을 보고 "AI 답변 초안 생성"을 눌러 보세요'],
            ['④', '3만 원 초과 승인', '45,000원 환불을 완료하려 하면 승인 카드가 필요합니다'],
          ].map(([step, title, desc]) => (
            <div key={step} className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2.5">
              <p className="text-xs font-bold text-blue-900">
                {step} {title}
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-blue-800/80">{desc}</p>
            </div>
          ))}
        </div>

        {notice && (
          <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {notice}
          </div>
        )}

        {/* 승인 대기 */}
        <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-gray-900">승인 대기 카드 ({pendingApprovals.length})</h2>
              <p className="mt-0.5 text-xs text-gray-500">
                3만 원 초과 환불 · 예외 보상 · 보류 해제는 승인 카드로 한 번 더 확인합니다. 대표(admin) 권한만 승인할 수 있습니다.
              </p>
            </div>
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
              기준 {CS_REFUND_APPROVAL_THRESHOLD.toLocaleString('ko-KR')}원 초과
            </span>
          </div>
          <div className="p-4">
            {pendingApprovals.length === 0 ? (
              <p className="text-sm text-gray-500">
                대기 중인 승인 카드가 없습니다. CS 티켓에서 45,000원 환불 티켓(③번)을 골라 &quot;환불 승인 요청&quot;을 누르면
                여기에 카드가 생깁니다.
              </p>
            ) : (
              <ul className="space-y-2">
                {pendingApprovals.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">
                        {a.title}
                        {a.amount ? ` · ${a.amount.toLocaleString('ko-KR')}원` : ''}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-600">{a.detail.split('|')[0]}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => decideApproval(a.id, 'approve')}
                        className="rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700"
                      >
                        승인
                      </button>
                      <button
                        type="button"
                        onClick={() => decideApproval(a.id, 'reject')}
                        className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        반려
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {doneApprovals.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-gray-100 pt-3">
                {doneApprovals.slice(0, 5).map((a) => (
                  <li key={a.id} className="flex items-center justify-between text-xs text-gray-500">
                    <span>
                      {a.title} · {a.detail.split('|')[0]}
                    </span>
                    <span className={a.status === 'approved' ? 'font-semibold text-green-700' : 'font-semibold text-red-600'}>
                      {a.status === 'approved' ? '승인됨' : '반려됨'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          {/* 주문 목록 */}
          <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-4 py-3">
              <h2 className="text-sm font-bold text-gray-900">주문 수집 · 샘플 {orders.length}건</h2>
              <p className="mt-0.5 text-xs text-gray-500">실제 서버에서는 스마트스토어·카페24 API 또는 엑셀/CSV 업로드로 모입니다.</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  value={orderQuery}
                  onChange={(e) => setOrderQuery(e.target.value)}
                  placeholder="주문번호·수령인·연락처·송장·상품명 검색"
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <select
                  value={orderStatus}
                  onChange={(e) => setOrderStatus(e.target.value as 'all' | OrderStatus)}
                  className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-xs text-gray-700"
                  aria-label="주문 상태 필터"
                >
                  <option value="all">전체 상태</option>
                  {(['pending', 'picking', 'packing', 'shipped', 'completed', 'hold'] as OrderStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {ORDER_STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <ul className="divide-y divide-gray-100">
              {filteredOrders.length === 0 && <li className="p-4 text-sm text-gray-500">검색 결과가 없습니다.</li>}
              {filteredOrders.map((o) => {
                const isSel = o.id === selectedOrderId
                const linked = ticketOrderIds.get(o.id) ?? []
                return (
                  <li key={o.id} className={`px-4 py-3 ${isSel ? 'bg-blue-50/60' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" onClick={() => setSelectedOrderId(o.id)} className="min-w-0 text-left">
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-gray-900">
                          <span className="truncate">{o.orderNumber}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${isChannelId(o.channel) ? CHANNEL_STYLE[o.channel] : 'bg-gray-100 text-gray-600 ring-gray-200'}`}>
                            {isChannelId(o.channel) ? CHANNEL_LABEL[o.channel] : o.channel}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${STATUS_BADGE_STYLES[o.status]}`}>
                            {ORDER_STATUS_LABEL[o.status]}
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-gray-600">
                          {o.receiverName} · {o.receiverPhone} · {o.total.toLocaleString('ko-KR')}원
                        </p>
                        <p className="mt-0.5 text-xs text-gray-500">
                          {o.items.map((i) => `${i.productName} ${i.quantity}개`).join(', ')}
                          {o.trackingNumber ? ` · 송장 ${o.trackingNumber}` : ''}
                        </p>
                        {o.status === 'hold' && o.holdReason && <p className="mt-0.5 text-xs font-medium text-amber-800">보류 사유: {o.holdReason}</p>}
                      </button>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {o.status !== 'hold' ? (
                          <button
                            type="button"
                            onClick={() => holdOrder(o)}
                            className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
                          >
                            보류
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => requestReleaseHold(o)}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                          >
                            보류해제 요청
                          </button>
                        )}
                        {linked.length > 0 && (
                          <button
                            type="button"
                            onClick={() => selectTicket(linked[0])}
                            className="text-[11px] font-medium text-blue-700 hover:underline"
                          >
                            연관 CS {linked.length}건
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
            {selectedOrder && (
              <div className="border-t border-gray-100 bg-gray-50 px-4 py-3 text-xs text-gray-600">
                <p className="font-semibold text-gray-800">선택한 주문 {selectedOrder.orderNumber}</p>
                <p className="mt-1">주소: {selectedOrder.receiverAddress}</p>
                <p>배송메모: {selectedOrder.shippingMemo || '—'} · 주문시각: {formatDateTimeKst(shiftToNow(selectedOrder.createdAt, now))}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-gray-500">보류 사유</span>
                  <select value={holdReason} onChange={(e) => setHoldReason(e.target.value)} className="rounded border border-gray-300 bg-white px-2 py-1 text-xs">
                    {HOLD_REASONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                  <span className="text-gray-400">— 발송보류 버튼에 적용됩니다</span>
                </div>
              </div>
            )}
          </section>

          {/* CS 티켓함 */}
          <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-gray-900">CS 관리 · 샘플 {tickets.length}건</h2>
                <p className="mt-0.5 text-xs text-gray-500">마감 임박 {soon}건 · 기한 초과 {overdue}건 (샘플 시각 기준)</p>
              </div>
              <Link href="/login" className="text-[11px] font-medium text-blue-700 hover:underline">
                내 서버에서 쓰기 →
              </Link>
            </div>
            <ul className="divide-y divide-gray-100">
              {tickets.map((t) => {
                const isSel = t.id === selectedTicketId
                const due = csDueState(shiftToNow(t.dueAt, now), t.status, new Date(now))
                return (
                  <li key={t.id} className={isSel ? 'bg-blue-50/60' : ''}>
                    <button type="button" onClick={() => selectTicket(t.id)} className="w-full px-4 py-3 text-left">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 text-sm font-semibold text-gray-900">
                          <span className="line-clamp-1">{t.title}</span>
                        </p>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${CS_STATUS_STYLE[t.status]}`}>
                          {CS_STATUS_LABEL[t.status]}
                        </span>
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-700">{t.category}</span>
                        <span className={`rounded px-1.5 py-0.5 font-medium ${CS_PRIORITY_STYLE[t.priority]}`}>{CS_PRIORITY_LABEL[t.priority]}</span>
                        <span>{CS_CHANNEL_LABEL[t.channel]}</span>
                        {t.orderNumber && <span>주문 {t.orderNumber}</span>}
                        {t.refundAmount > 0 && (
                          <span className={isRefundApprovalRequired(t.refundAmount) ? 'font-semibold text-red-700' : 'text-gray-600'}>
                            환불 {t.refundAmount.toLocaleString('ko-KR')}원{isRefundApprovalRequired(t.refundAmount) ? ' (승인 필요)' : ''}
                          </span>
                        )}
                      </p>
                      {t.status !== 'resolved' && t.status !== 'closed' && (
                        <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${dueStyle(due)}`}>
                          마감 {formatCsDueRemaining(shiftToNow(t.dueAt, now), new Date(now))}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        </div>

        {/* 티켓 상세 */}
        {selectedTicket && (
          <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-4 py-3">
              <h2 className="text-sm font-bold text-gray-900">티켓 상세 · {selectedTicket.title}</h2>
              <p className="mt-0.5 text-xs text-gray-500">
                상태·분류를 바꾸고, 빠른 조치를 실행하고, AI 답변 초안을 만들어 보세요.
              </p>
            </div>
            <div className="grid gap-5 p-4 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="rounded-xl bg-gray-50 p-3 text-sm">
                  <p className="whitespace-pre-line text-gray-800">{selectedTicket.content}</p>
                  <p className="mt-2 text-xs text-gray-500">
                    {selectedTicket.customerName || '고객명 없음'} · {selectedTicket.customerPhone || '연락처 없음'} ·{' '}
                    {CS_CHANNEL_LABEL[selectedTicket.channel]}
                    {selectedTicket.orderNumber ? ` · 주문 ${selectedTicket.orderNumber}` : ''}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-medium text-gray-600">
                    상태
                    <select
                      value={selectedTicket.status}
                      onChange={(e) => changeTicketStatus(selectedTicket, e.target.value as CsTicketStatus)}
                      className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm text-gray-800"
                    >
                      {Object.entries(CS_STATUS_LABEL).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    분류
                    <select
                      value={selectedTicket.category}
                      onChange={(e) => updateTicket(selectedTicket.id, { category: e.target.value as CsTicketCategory }, `분류 변경: ${selectedTicket.category} → ${e.target.value}`)}
                      className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm text-gray-800"
                    >
                      {CS_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    우선순위
                    <select
                      value={selectedTicket.priority}
                      onChange={(e) => updateTicket(selectedTicket.id, { priority: e.target.value as CsTicketPriority }, `우선순위 변경: ${CS_PRIORITY_LABEL[selectedTicket.priority]} → ${CS_PRIORITY_LABEL[e.target.value as CsTicketPriority]}`)}
                      className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm text-gray-800"
                    >
                      {CS_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {CS_PRIORITY_LABEL[p]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    환불 금액(원)
                    <input
                      type="number"
                      min={0}
                      value={selectedTicket.refundAmount}
                      onChange={(e) => updateTicket(selectedTicket.id, { refundAmount: Math.max(0, Number(e.target.value) || 0) })}
                      className="mt-1 block w-full rounded-lg border border-gray-300 px-2 py-2 text-sm text-gray-800"
                    />
                  </label>
                </div>

                {/* 빠른 조치 */}
                <div className="rounded-xl border border-gray-200 p-3">
                  <p className="text-xs font-bold text-gray-800">빠른 조치</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => ticketAction(selectedTicket, 'hold')} className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700">
                      발송보류
                    </button>
                    <button type="button" onClick={() => ticketAction(selectedTicket, 'release_hold')} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                      보류해제 요청
                    </button>
                    <button type="button" onClick={() => quickMemo(selectedTicket, '취소·환불 메모')} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                      취소·환불 메모
                    </button>
                  </div>
                  <input
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                    placeholder="메모(선택) — 예: 고객 전화 확인, 결제 취소 요청 접수"
                    className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
                    <button
                      type="button"
                      onClick={() => requestRefundApproval(selectedTicket)}
                      disabled={!isRefundApprovalRequired(selectedTicket.refundAmount)}
                      className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
                      title={isRefundApprovalRequired(selectedTicket.refundAmount) ? '대표 승인 카드를 만듭니다' : '3만 원 초과 환불만 승인 카드가 필요합니다'}
                    >
                      환불 승인 요청 (3만 원 초과)
                    </button>
                    <span className="text-[11px] text-gray-500">
                      완료 처리하려면 {isRefundApprovalRequired(selectedTicket.refundAmount) ? '승인 카드 승인이 먼저 필요합니다' : '승인 없이 바로 완료됩니다'}
                    </span>
                  </div>
                </div>

                {/* 타임라인 */}
                <div>
                  <p className="text-xs font-bold text-gray-800">이력 타임라인</p>
                  <ul className="mt-2 space-y-1.5">
                    {selectedTicket.logs.map((log) => (
                      <li key={log.id} className="flex gap-2 text-xs text-gray-600">
                        <span className="shrink-0 tabular-nums text-gray-400">{formatDateTimeKst(shiftToNow(log.time, now)).slice(5)}</span>
                        <span>{log.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* AI 답변 초안 */}
              <div className="space-y-3">
                <div className="rounded-xl border border-gray-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-gray-800">AI 답변 초안</p>
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-600">자동 발송 없음</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-gray-500">
                    이 체험 화면은 <strong>8종 유형별 기본 템플릿</strong>으로 초안을 만듭니다. 실제 서버에{' '}
                    <code className="rounded bg-gray-100 px-1">GROQ_API_KEY</code> 또는 <code className="rounded bg-gray-100 px-1">OPENAI_API_KEY</code> 를 넣으면
                    실제 AI가 주문·송장 정보를 근거로 답변을 씁니다.
                  </p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <label className="text-xs font-medium text-gray-600 sm:col-span-1">
                      문의 유형
                      <select value={draftCategory} onChange={(e) => setDraftCategory(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-xs text-gray-800">
                        <option value="">자동 감지</option>
                        {DRAFT_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-medium text-gray-600 sm:col-span-1">
                      톤
                      <select value={tone} onChange={(e) => setTone(e.target.value as 'polite' | 'firm')} className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-xs text-gray-800">
                        <option value="polite">정중하게</option>
                        <option value="firm">단호·간결하게</option>
                      </select>
                    </label>
                    <div className="flex items-end sm:col-span-1">
                      <button type="button" onClick={generateDraft} className="w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700">
                        AI 답변 초안 생성
                      </button>
                    </div>
                  </div>
                  <textarea
                    value={inquiry}
                    onChange={(e) => setInquiry(e.target.value)}
                    rows={2}
                    placeholder="고객 문의 내용"
                    className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  {draft && (
                    <div className="mt-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-gray-600">
                          감지 유형: <span className="font-bold text-gray-800">{draft.category}</span> · {draft.engine}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(draft.text).then(
                              () => flash('답변 초안을 클립보드에 복사했습니다.'),
                              () => flash('복사 권한이 없으면 본문을 직접 선택해 복사해 주세요.'),
                            )
                          }}
                          className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                        >
                          복사
                        </button>
                      </div>
                      <pre className="mt-1.5 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-gray-50 p-3 text-xs leading-relaxed text-gray-800">
                        {draft.text}
                      </pre>
                      <details className="mt-1 text-[11px] text-gray-500">
                        <summary className="cursor-pointer">AI에 보내는 프롬프트 미리보기</summary>
                        <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-gray-50 p-2 text-[11px] text-gray-600">
                          {buildDraftUserPrompt(inquiry, {
                            category: draft.category,
                            tone,
                            customer_name: selectedTicket.customerName,
                            order:
                              selectedOrder && selectedOrder.id === selectedTicket.orderId
                                ? {
                                    order_number: selectedOrder.orderNumber,
                                    status: selectedOrder.status,
                                    carrier: selectedOrder.carrier,
                                    tracking_number: selectedOrder.trackingNumber,
                                    hold_reason: selectedOrder.holdReason ?? null,
                                  }
                                : null,
                            items: selectedOrder && selectedOrder.id === selectedTicket.orderId
                              ? selectedOrder.items.map((i) => ({ product_name: i.productName, quantity: i.quantity }))
                              : undefined,
                          })}
                        </pre>
                      </details>
                    </div>
                  )}
                </div>
                <p className="text-[11px] leading-snug text-gray-500">
                  · 실제 서버에서는 {CS_CLAIM_TYPE_LABEL.refund}·{CS_CATEGORIES[5]} 등 분류와 마감 시각이 우선순위 기본값(긴급{' '}
                  {CS_DUE_DEFAULT_HOURS.urgent}시간 · 높음 {CS_DUE_DEFAULT_HOURS.high}시간 · 보통 {CS_DUE_DEFAULT_HOURS.normal}시간 · 낮음{' '}
                  {CS_DUE_DEFAULT_HOURS.low}시간)으로 자동 설정됩니다.
                </p>
              </div>
            </div>
          </section>
        )}

        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-center">
          <p className="text-sm font-semibold text-blue-900">마음에 드셨다면 내 서버를 무료로 띄워 보세요.</p>
          <p className="mt-1 text-xs text-blue-800">
            Supabase 무료 프로젝트 + Vercel 배포 + README 3단계면 10분이면 끝납니다. 2~8단계는 오픈 WMS 커뮤니티에서 이어집니다.
          </p>
          <div className="mt-3 flex flex-col justify-center gap-2 sm:flex-row">
            <Link href="/login" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700">
              회원가입하고 시작하기
            </Link>
            <Link href="/" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-blue-300 bg-white px-5 text-sm font-semibold text-blue-800 hover:bg-blue-50">
              소개 페이지로
            </Link>
          </div>
        </div>
      </main>
    </div>
  )
}
