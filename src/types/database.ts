/**
 * Open WMS Lite — 데이터베이스 타입 (1단계: 주문 수집 + CS 관리)
 *
 * 스키마는 `supabase/init.sql` 한 파일에 모두 들어 있다.
 */

export type Role = 'admin' | 'staff'

/** 주문 상태. `hold` = 이상 주문 보류(해제는 승인 카드 또는 즉시 처리). */
export type OrderStatus = 'pending' | 'picking' | 'packing' | 'shipped' | 'completed' | 'hold'

export interface Profile {
  id: string
  email: string | null
  full_name: string | null
  role: Role
  warehouse_id: string | null
  created_at: string
}

export interface Warehouse {
  id: string
  name: string
  address: string | null
  /** 반품·교환 받을 주소 등 창고 연락처 (설정 화면에서 저장) */
  contact_phone: string | null
  return_address: string | null
  created_at: string
}

export interface Order {
  id: string
  warehouse_id: string
  order_number: string
  customer_name: string | null
  status: OrderStatus
  priority: 'normal' | 'urgent'
  total_weight: number
  total_volume: number
  back_order_flag: boolean
  receiver_name: string | null
  receiver_phone: string | null
  receiver_address: string | null
  receiver_postal_code: string | null
  carrier: string | null
  tracking_number: string | null
  /** 주문이 들어온 채널(naver|cafe24|11st|esm|gmarket|auction|coupang|manual). */
  channel: string | null
  /** 채널 주문의 배송 메모(배송메시지·요청사항). */
  shipping_memo: string | null
  /** 이 주문을 가져온 판매 계정(seller_accounts.id). */
  seller_account_id?: string | null
  hold_reason: string | null
  held_at: string | null
  held_by: string | null
  held_from_status: OrderStatus | null
  created_at: string
  shipped_at?: string | null
}

export interface OrderItem {
  id: string
  order_id: string
  sku: string
  product_name: string
  quantity: number
  picked_qty: number
  location: string | null
  channel_product_code?: string | null
}

export type SellerChannel = 'naver' | '11st' | 'esm' | 'cafe24' | 'coupang' | 'other'

/**
 * 판매 채널 계정 — 다계정 주문 수집.
 * `credentials_json` 은 서버 전용 칼럼이다(API 응답에는 마스킹만 내려보낸다).
 */
export interface SellerAccount {
  id: string
  warehouse_id: string
  channel: SellerChannel
  account_label: string
  seller_id: string | null
  has_credentials: boolean
  token_expires_at: string | null
  is_active: boolean
  last_tested_at: string | null
  last_sync_at: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

export type AgentAuditAction =
  | 'orders.sync'
  | 'orders.import'
  | 'orders.hold'
  | 'orders.hold_release'
  | 'approvals.request'
  | 'approvals.decide'
  | 'approvals.execute'
  | 'cs.draft'
  | 'seller_account.create'
  | 'seller_account.update'
  | 'seller_account.delete'
  | 'seller_account.test'
  | 'cs.ticket.create'
  | 'cs.ticket.update'
  | 'cs.ticket.note'
  | 'cs.ticket.order_link'
  | 'cs.ticket.approval'
  | 'cs.ticket.batch'
  | 'cs.ticket.draft'
  | 'cs.ticket.action'
  | 'settings.warehouse'
  | 'agent_token.create'
  | 'agent_token.revoke'

export interface AgentAudit {
  id: string
  user_id: string | null
  warehouse_id: string
  action: AgentAuditAction
  target_table: string
  target_id: string | null
  payload: Record<string, unknown>
  before_state?: Record<string, unknown> | null
  after_state?: Record<string, unknown> | null
  approval_id?: string | null
  idempotency_key?: string | null
  created_at: string
}

/** 승인 게이트 카드 — 3만 원 초과 환불(cs_refund) · 예외 보상(cs_exception) · 보류 해제(hold_release). */
export type AgentApprovalAction = 'hold_release' | 'cs_refund' | 'cs_exception'
export type AgentApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired'

export interface AgentApproval {
  id: string
  warehouse_id: string
  action_type: AgentApprovalAction
  target_type: string
  target_id: string | null
  payload: Record<string, unknown>
  previous_state: Record<string, unknown> | null
  reason: string
  status: AgentApprovalStatus
  /** null = 웹 화면에서 만든 요청(단일 대표 환경에서 본인이 승인 가능). */
  requested_by: string | null
  decided_by: string | null
  decision_note: string | null
  expires_at: string
  decided_at: string | null
  executed_at: string | null
  execution_result: Record<string, unknown> | null
  created_at: string
}

export type AgentTokenRole = 'service'

export interface AgentToken {
  id: string
  warehouse_id: string
  name: string
  token_prefix: string
  token_hash: string
  role: AgentTokenRole
  scopes: string[]
  created_by: string | null
  created_at: string
  last_used_at: string | null
  expires_at: string | null
  revoked_at: string | null
  revoked_by: string | null
}

export type AgentIdempotencyStatus = 'in_progress' | 'completed' | 'failed'

export interface AgentIdempotencyKey {
  id: string
  warehouse_id: string
  idempotency_key: string
  action: string
  request_hash: string
  status: AgentIdempotencyStatus
  status_code: number | null
  response: Record<string, unknown> | null
  created_by: string | null
  created_at: string
  completed_at: string | null
}

/** CS 답변 초안 상태. draft = 초안만(자동 발송 없음). */
export type CsDraftStatus = 'draft' | 'approved' | 'sent'

export interface CsDraft {
  id: string
  warehouse_id: string
  order_id: string | null
  ticket_id?: string | null
  channel: string
  customer_inquiry: string
  draft_text: string
  status: CsDraftStatus
  /** 초안 생성 근거 — 주문 상태·송장·문의 유형·사용한 모델/템플릿. */
  context: Record<string, unknown>
  created_by: string | null
  created_at: string
}

/** 상담 상태 — 접수 → 처리중 → (고객회신대기 | 승인대기) → 완료/종결. */
export type CsTicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_customer'
  | 'waiting_approval'
  | 'resolved'
  | 'closed'
export type CsTicketPriority = 'low' | 'normal' | 'high' | 'urgent'
export type CsTicketCategory =
  | '배송문의'
  | '반품'
  | '교환'
  | '환불'
  | '상품문의'
  | '파손오배송'
  | '취소'
  | '기타'
export type CsChannel =
  | 'naver'
  | 'coupang'
  | '11st'
  | 'gmarket'
  | 'auction'
  | 'cafe24'
  | 'esm'
  | 'other'
  | 'manual'
  | 'etc'
export type CsClaimType = 'return' | 'exchange' | 'refund' | 'cancel' | 'missing' | 'damaged' | 'other'
export type CsReturnStatus =
  | 'none'
  | 'requested'
  | 'collected'
  | 'in_transit'
  | 'received'
  | 'inspected'
  | 'refunded'
  | 'rejected'
export type CsTicketLogAction =
  | 'created'
  | 'status_change'
  | 'category_change'
  | 'assignee_change'
  | 'note'
  | 'order_link'
  | 'order_unlink'
  | 'return_update'
  | 'refund_update'
  | 'approval_requested'
  | 'approval_approved'
  | 'approval_rejected'
  | 'ai_draft'
  | 'batch_update'
  | 'reopened'
  | 'due_change'
  | 'action_hold'
  | 'action_release_hold'

/** CS 상담/클레임 통합 티켓 1건. 주문 정보는 FK + 스냅샷을 함께 저장한다. */
export interface CsTicket {
  id: string
  warehouse_id: string
  order_id: string | null
  seller_account_id: string | null
  order_number: string | null
  receiver_name: string | null
  order_tracking_number: string | null
  channel: CsChannel
  category: CsTicketCategory
  status: CsTicketStatus
  priority: CsTicketPriority
  assignee_name: string | null
  customer_name: string | null
  customer_phone: string | null
  title: string
  content: string
  claim_type: CsClaimType | null
  claim_reason: string | null
  return_tracking_number: string | null
  return_status: CsReturnStatus
  refund_amount: number
  approval_id: string | null
  /** 처리결과(완료·종결 시 필수). */
  resolution_note?: string | null
  /** 응답 마감 시각. 등록 시 우선순위 기준 기본값, 화면에서 수정. */
  due_at?: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  resolved_at: string | null
}

export interface CsTicketLog {
  id: string
  ticket_id: string
  warehouse_id: string
  action_type: CsTicketLogAction
  note: string | null
  actor_name: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export type ReturnStatus = 'requested' | 'accepted' | 'rejected' | 'restocked' | 'disposed'

/** 3만 원 초과 환불 승인 시 만들어지는 반품·환불 기록. */
export interface ReturnRequest {
  id: string
  warehouse_id: string
  order_id: string | null
  cs_ticket_id?: string | null
  return_type: 'return_only' | 'resellable' | 'dispose' | 'hold' | 'exchange'
  reason: string
  quantity: number
  amount: number
  status: ReturnStatus
  created_by: string | null
  created_at: string
  updated_at: string
}
