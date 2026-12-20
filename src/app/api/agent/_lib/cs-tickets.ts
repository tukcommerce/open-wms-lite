import { z } from 'zod'
import type {
  AgentApproval,
  CsChannel,
  CsClaimType,
  CsReturnStatus,
  CsTicket,
  CsTicketCategory,
  CsTicketLog,
  CsTicketLogAction,
  CsTicketPriority,
  CsTicketStatus,
  Order,
  OrderItem,
  Role,
} from '@/types/database'
import type { Actor } from './actor'
import { writeAudit } from './audit'
import { seoulDayRange } from './dates'
import { ApiError, conflict, dbError, forbiddenWarehouse, isMissingColumn, isMissingRelation, notFound } from './errors'
import { loadOrder } from './warehouse'
import {
  ACTIVE_CS_STATUSES,
  CS_CATEGORIES,
  CS_CLAIM_TYPES,
  CS_DUE_SOON_HOURS,
  CS_PRIORITIES,
  CS_RETURN_STATUSES,
  CS_STATUSES,
  CS_STATUS_LABEL,
  CS_LOG_ACTION_LABEL,
  CS_CHANNEL_LABEL,
  CS_RETURN_STATUS_LABEL,
  CS_REFUND_APPROVAL_THRESHOLD,
  computeCsDueAt,
  csChannelLabel,
  csStatusLabel,
  isCsDoneStatus,
  isRefundApprovalRequired,
  normalizeCsChannel,
} from '@/lib/cs/constants'
import { csSearchOr } from '@/lib/cs/query'
import { sanitizeSearch } from '@/lib/orders/query'
import { formatDateTimeKst } from '@/lib/format/datetime'
import { ORDER_STATUS_LABEL } from '@/lib/labels'

/**
 * CS 관리 모듈 — 상담/클레임 티켓 · 이력 타임라인 · 3만 원 초과 승인 게이트
 * (migration 20261216080000_cs_module.sql)
 *
 * 이 모듈은 화면(/cs, /cs/[id]) · 웹 API(/api/web/cs/*) · MCP 도구(list_cs_tickets 등)가
 * **같은 함수**를 쓰게 한다. 그래서 창고 격리·상태 전이·승인 게이트 규칙이 경로마다
 * 갈라지지 않는다.
 *
 * 핵심 규칙
 *   · 주문 연결은 nullable. 연결 시 주문번호·수령자·연락처·송장·채널을 **스냅샷**으로 복사한다.
 *   · resolved/closed 로 바꾸려면 refund_amount 가 30,000원을 넘을 때 cs_refund 승인 카드가
 *     **approved** 상태여야 한다(아니면 409 CS_APPROVAL_REQUIRED).
 *   · 모든 변경은 cs_ticket_logs 타임라인 + agent_audit 에 남는다.
 */

const MIGRATION_HINT = 'supabase/init.sql'

function migrationRequired(what = 'CS 관리'): ApiError {
  return new ApiError(503, 'MIGRATION_REQUIRED', `${what} 기능을 쓰려면 ${MIGRATION_HINT} 를 먼저 적용해야 합니다`, {
    migration: MIGRATION_HINT,
  })
}

// ---------------------------------------------------------------------------
// 입력 스키마
// ---------------------------------------------------------------------------

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined || v === null || v === '' ? null : v))

const optionalUuid = z
  .uuid()
  .nullish()
  .or(z.literal('').transform(() => null))
  .transform((v) => (v ? v : null))

const refundAmountSchema = z
  .number()
  .int('환불 금액은 정수(원)여야 합니다')
  .min(0, '환불 금액은 0 이상이어야 합니다')
  .max(1_000_000_000, '환불 금액이 너무 큽니다(10억 원 초과)')

/** 마감 시각 — 날짜·시간 문자열을 ISO 로 정규화. null 이면 마감 없음. */
const dueAtSchema = z
  .string()
  .trim()
  .max(40)
  .refine((v) => !Number.isNaN(Date.parse(v)), '마감 시각은 날짜·시간 형식이어야 합니다')
  .nullish()
  .transform((v) => (v ? new Date(v).toISOString() : null))

export const createCsTicketSchema = z.object({
  title: z.string().trim().min(1, '제목을 입력하세요').max(200),
  content: z.string().trim().max(5000).default(''),
  category: z.enum(CS_CATEGORIES as unknown as [CsTicketCategory, ...CsTicketCategory[]]).default('기타'),
  status: z.enum(CS_STATUSES as unknown as [CsTicketStatus, ...CsTicketStatus[]]).default('open'),
  priority: z.enum(CS_PRIORITIES as unknown as [CsTicketPriority, ...CsTicketPriority[]]).default('normal'),
  channel: z
    .enum(['naver', 'coupang', '11st', 'gmarket', 'auction', 'cafe24', 'esm', 'other', 'manual', 'etc'] as const)
    .optional(),
  customer_name: nullableText(80),
  customer_phone: nullableText(40),
  order_id: optionalUuid,
  order_number: nullableText(80),
  assignee_name: nullableText(60),
  claim_type: z.enum(CS_CLAIM_TYPES as unknown as [CsClaimType, ...CsClaimType[]]).nullish(),
  claim_reason: nullableText(1000),
  return_tracking_number: nullableText(80),
  return_status: z.enum(CS_RETURN_STATUSES as unknown as [CsReturnStatus, ...CsReturnStatus[]]).default('none'),
  refund_amount: refundAmountSchema.default(0),
  /** 완료·종결 상태로 바로 등록할 때 필수(처리결과). */
  resolution_note: nullableText(2000).optional(),
  /** 응답 마감 시각. 비우면 우선순위 기준 기본값(긴급 4h·높음 8h·보통 24h·낮음 48h). */
  due_at: dueAtSchema.optional(),
  actor_name: nullableText(60),
})

export type CreateCsTicketInput = z.output<typeof createCsTicketSchema>

export const updateCsTicketSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().trim().max(5000).optional(),
  category: z.enum(CS_CATEGORIES as unknown as [CsTicketCategory, ...CsTicketCategory[]]).optional(),
  status: z.enum(CS_STATUSES as unknown as [CsTicketStatus, ...CsTicketStatus[]]).optional(),
  priority: z.enum(CS_PRIORITIES as unknown as [CsTicketPriority, ...CsTicketPriority[]]).optional(),
  assignee_name: nullableText(60).optional(),
  customer_name: nullableText(80).optional(),
  customer_phone: nullableText(40).optional(),
  claim_type: z.enum(CS_CLAIM_TYPES as unknown as [CsClaimType, ...CsClaimType[]]).nullish(),
  claim_reason: nullableText(1000).optional(),
  return_tracking_number: nullableText(80).optional(),
  return_status: z.enum(CS_RETURN_STATUSES as unknown as [CsReturnStatus, ...CsReturnStatus[]]).optional(),
  refund_amount: refundAmountSchema.optional(),
  /** 처리결과 — 완료·종결로 바꿀 때 필수. */
  resolution_note: nullableText(2000).optional(),
  /** 응답 마감 시각 — 직접 수정 가능. null 이면 마감 없음. */
  due_at: dueAtSchema.optional(),
  /** 같이 남길 처리 메모(선택) */
  note: nullableText(2000).optional(),
  actor_name: nullableText(60).optional(),
})

export type UpdateCsTicketInput = z.output<typeof updateCsTicketSchema>

export const csNoteSchema = z.object({
  note: z.string().trim().min(1, '메모를 입력하세요').max(2000),
  actor_name: nullableText(60),
})

export const csLinkOrderSchema = z.object({
  order_id: optionalUuid,
  order_number: nullableText(80),
  actor_name: nullableText(60),
})

export const csBatchSchema = z.object({
  ids: z.array(z.uuid()).min(1, '선택한 상담이 없습니다').max(100),
  status: z.enum(CS_STATUSES as unknown as [CsTicketStatus, ...CsTicketStatus[]]).optional(),
  assignee_name: nullableText(60).optional(),
  /** 일괄 완료·종결 처리 시 필수 — 처리결과(메모). */
  resolution_note: nullableText(2000).optional(),
  actor_name: nullableText(60),
})

export const csApprovalRequestSchema = z.object({
  kind: z.enum(['cs_refund', 'cs_exception']),
  reason: z.string().trim().max(1000).optional(),
  amount: z.number().int().min(0).max(1_000_000_000).optional(),
})

export type CsApprovalKind = 'cs_refund' | 'cs_exception'

// ---------------------------------------------------------------------------
// 공통 유틸
// ---------------------------------------------------------------------------

const nowIso = () => new Date().toISOString()

/**
 * 두 마감시각이 **같은 분**인가(QA15 정보성 ③ · QA16 P3).
 * DB 의 timestamptz 는 `+00:00` 으로, 화면 입력은 `.000Z` 로 돌아온다 — 문자열이 달라도
 * 시각이 같으면 바뀌지 않은 것이다.
 *
 * 티켓 생성 직후 서버가 넣은 `due_at` 에는 초(`:31`)가 포함되지만 화면의
 * `<input type="datetime-local">` 은 분 단위(`:00`)로만 보낸다 — 초까지 비교하면 첫 저장마다
 * `마감 시각: 01:58 → 01:58` 같은 `due_change` 로그가 1회 남았다. 그래서 **분 단위(ms 버킷)**
 * 로 비교한다. UTC/KST 시차(9시간)는 정수 분이라 어느 쪽 기준으로 잘라도 같은 분이면 같다.
 */
export function sameDueMinute(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = a ?? null
  const right = b ?? null
  if (left === right) return true
  if (!left || !right) return false
  const ta = new Date(left).getTime()
  const tb = new Date(right).getTime()
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return false
  return Math.floor(ta / 60_000) === Math.floor(tb / 60_000)
}

/** 이전 이름 호환 — 이제 분 단위로 비교한다. */
export const sameDueInstant = sameDueMinute

/** 작성자 표시 이름 — 화면이 넘긴 값 → 프로필 이름/이메일 → 자동(무인). */
export async function resolveActorName(actor: Actor, provided?: string | null): Promise<string> {
  if (provided && provided.trim()) return provided.trim()
  if (!actor.user.id) return '자동(무인 에이전트)'
  const { data, error } = await actor.supabase
    .from('profiles')
    .select('full_name, email')
    .eq('id', actor.user.id)
    .maybeSingle()
  if (error || !data) return '담당자'
  const row = data as { full_name?: string | null; email?: string | null }
  return row.full_name?.trim() || row.email?.trim() || '담당자'
}

function isMissingRelationOrColumn(error: { message: string; code?: string } | null): boolean {
  return isMissingRelation(error) || isMissingColumn(error)
}

interface LogInput {
  action_type: CsTicketLogAction
  note: string | null
  actor_name: string | null
  metadata?: Record<string, unknown>
}

async function insertLogs(actor: Actor, ticketId: string, logs: LogInput[]): Promise<CsTicketLog[]> {
  if (logs.length === 0) return []
  const rows = logs.map((log) => ({
    ticket_id: ticketId,
    warehouse_id: actor.warehouseId,
    action_type: log.action_type,
    note: log.note,
    actor_name: log.actor_name,
    metadata: log.metadata ?? {},
    created_at: nowIso(),
  }))
  const { data, error } = await actor.supabase.from('cs_ticket_logs').insert(rows).select('*')
  if (error) {
    if (isMissingRelationOrColumn(error)) throw migrationRequired()
    throw dbError('CS 타임라인 저장', error)
  }
  return (data ?? []) as CsTicketLog[]
}

// ---------------------------------------------------------------------------
// 조회
// ---------------------------------------------------------------------------

export interface ListCsTicketsOptions {
  status?: CsTicketStatus | CsTicketStatus[] | string | string[]
  category?: CsTicketCategory | string
  channel?: CsChannel | string
  q?: string
  /** 마감 필터 — overdue(기한 초과) · soon(4시간 이내 임박) · risk(둘 다) · all */
  due?: string
  /** YYYY-MM-DD (Asia/Seoul 하루 경계, 포함) */
  from?: string
  /** YYYY-MM-DD (Asia/Seoul 하루 경계, 포함) */
  to?: string
  assignee?: string
  order_id?: string
  limit?: number
  offset?: number
}

/**
 * 마감 필터(due) 적용 — resolved/closed 제외 + due_at 조건.
 * overdue: due_at < now · soon: now <= due_at <= now+4h · risk: due_at <= now+4h.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyCsDueFilter<T extends Record<string, any>>(query: T, due: string | undefined, now: Date = new Date()): T {
  if (!due || due === 'all') return query
  const nowIso = now.toISOString()
  const soonIso = new Date(now.getTime() + CS_DUE_SOON_HOURS * 3_600_000).toISOString()
  let q = query.in('status', [...ACTIVE_CS_STATUSES]) as T
  if (due === 'overdue') q = q.lt('due_at', nowIso) as T
  else if (due === 'soon') q = q.gte('due_at', nowIso).lte('due_at', soonIso) as T
  else if (due === 'risk') q = q.lte('due_at', soonIso) as T
  return q
}

export interface ListCsTicketsResult {
  tickets: CsTicket[]
  count: number
  limit: number
  offset: number
}

export async function listCsTickets(actor: Actor, options: ListCsTicketsOptions = {}): Promise<ListCsTicketsResult> {
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 30), 1), 200)
  const offset = Math.max(Math.floor(options.offset ?? 0), 0)

  let query = actor.supabase
    .from('cs_tickets')
    .select('*', { count: 'exact' })
    .eq('warehouse_id', actor.warehouseId)

  const statuses = (Array.isArray(options.status) ? options.status : options.status ? [options.status] : []).filter(
    (value): value is CsTicketStatus => (CS_STATUSES as readonly string[]).includes(value),
  )
  if (statuses.length > 0) query = query.in('status', statuses)
  if (options.category && (CS_CATEGORIES as readonly string[]).includes(options.category)) {
    query = query.eq('category', options.category)
  }
  if (options.channel) query = query.eq('channel', options.channel)
  if (options.assignee) query = query.eq('assignee_name', options.assignee)
  if (options.order_id) query = query.eq('order_id', options.order_id)
  query = applyCsDueFilter(query, options.due)

  if (options.q) {
    const or = csSearchOr(options.q)
    if (or) query = query.or(or)
  }
  if (options.from) {
    try {
      query = query.gte('created_at', seoulDayRange(options.from).start)
    } catch {
      throw new ApiError(400, 'VALIDATION_ERROR', 'from 날짜는 YYYY-MM-DD 형식이어야 합니다')
    }
  }
  if (options.to) {
    try {
      query = query.lt('created_at', seoulDayRange(options.to).end)
    } catch {
      throw new ApiError(400, 'VALIDATION_ERROR', 'to 날짜는 YYYY-MM-DD 형식이어야 합니다')
    }
  }

  query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1)
  const { data, error, count } = await query
  if (error) {
    if (isMissingRelationOrColumn(error)) throw migrationRequired('CS 목록')
    throw dbError('CS 상담 목록 조회', error)
  }
  return {
    tickets: (data ?? []) as CsTicket[],
    count: count ?? (data ?? []).length,
    limit,
    offset,
  }
}

export interface CsStatusCounts {
  all: number
  open: number
  in_progress: number
  waiting_customer: number
  waiting_approval: number
  resolved: number
  closed: number
}

/** KPI·필터 칩용 상태별 건수. 행은 받지 않는다(head + count). */
export interface CsCountFilters {
  category?: string
  channel?: string
  q?: string
  due?: string
  from?: string
  to?: string
}

export async function countCsTicketsByStatus(actor: Actor, filters: CsCountFilters = {}): Promise<CsStatusCounts> {
  const now = new Date()
  const fromIso = (() => {
    if (!filters.from) return null
    try {
      return seoulDayRange(filters.from).start
    } catch {
      throw new ApiError(400, 'VALIDATION_ERROR', 'from 날짜는 YYYY-MM-DD 형식이어야 합니다')
    }
  })()
  const toIso = (() => {
    if (!filters.to) return null
    try {
      return seoulDayRange(filters.to).end
    } catch {
      throw new ApiError(400, 'VALIDATION_ERROR', 'to 날짜는 YYYY-MM-DD 형식이어야 합니다')
    }
  })()

  // 2026-12-20 속도: 상태별 head count 6회를 `wms_cs_status_counts` RPC 1회로 합친다.
  try {
    const { data, error } = await actor.supabase.rpc('wms_cs_status_counts', {
      p_warehouse_id: actor.warehouseId,
      p_category: filters.category && (CS_CATEGORIES as readonly string[]).includes(filters.category)
        ? filters.category
        : null,
      p_channel: filters.channel && filters.channel !== 'all' ? filters.channel : null,
      p_due: filters.due && filters.due !== 'all' ? filters.due : null,
      p_q: filters.q ? sanitizeSearch(filters.q) || null : null,
      p_from: fromIso,
      p_to: toIso,
      p_now: now.toISOString(),
      p_due_soon_hours: CS_DUE_SOON_HOURS,
    })
    if (!error && data && typeof data === 'object') {
      const row = data as Record<string, unknown>
      const n = (value: unknown) => {
        const num = Number(value)
        return Number.isFinite(num) ? Math.max(0, Math.trunc(num)) : 0
      }
      const byStatus: Record<CsTicketStatus, number> = {
        open: n(row.open),
        in_progress: n(row.in_progress),
        waiting_customer: n(row.waiting_customer),
        waiting_approval: n(row.waiting_approval),
        resolved: n(row.resolved),
        closed: n(row.closed),
      }
      const all = CS_STATUSES.reduce((sum, status) => sum + byStatus[status], 0)
      return { all, ...byStatus }
    }
  } catch {
    // RPC 함수가 없거나 실패하면 기존 병렬 count 로 폴백한다.
  }

  const baseQuery = () => {
    let q = actor.supabase
      .from('cs_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('warehouse_id', actor.warehouseId)
    if (filters.category && (CS_CATEGORIES as readonly string[]).includes(filters.category)) {
      q = q.eq('category', filters.category)
    }
    if (filters.channel && filters.channel !== 'all') q = q.eq('channel', filters.channel)
    if (filters.q) {
      const or = csSearchOr(filters.q)
      if (or) q = q.or(or)
    }
    q = applyCsDueFilter(q, filters.due, now)
    if (fromIso) q = q.gte('created_at', fromIso)
    if (toIso) q = q.lt('created_at', toIso)
    return q
  }
  const entries = await Promise.all(
    CS_STATUSES.map(async (status) => {
      const { count, error } = await baseQuery().eq('status', status)
      if (error) {
        if (isMissingRelationOrColumn(error)) throw migrationRequired('CS 목록')
        throw dbError('CS 상태 건수 조회', error)
      }
      return [status, count ?? 0] as const
    }),
  )
  const byStatus = Object.fromEntries(entries) as Record<CsTicketStatus, number>
  const all = entries.reduce((sum, [, n]) => sum + n, 0)
  return { all, ...byStatus }
}

async function loadTicketRow(actor: Actor, ticketId: string): Promise<CsTicket> {
  const { data, error } = await actor.supabase.from('cs_tickets').select('*').eq('id', ticketId).maybeSingle()
  if (error) {
    if (isMissingRelationOrColumn(error)) throw migrationRequired('CS 상담')
    throw dbError('CS 상담 조회', error)
  }
  if (!data) throw notFound('CS_TICKET_NOT_FOUND', 'CS 상담을 찾을 수 없습니다')
  const ticket = data as CsTicket
  if (ticket.warehouse_id !== actor.warehouseId) throw forbiddenWarehouse()
  return ticket
}

export async function getCsTicket(actor: Actor, ticketId: string): Promise<CsTicket> {
  return loadTicketRow(actor, ticketId)
}

export interface CsOrderDetail {
  order: Order
  items: OrderItem[]
}

export interface CsTicketDetail {
  ticket: CsTicket
  logs: CsTicketLog[]
  drafts: Array<Record<string, unknown>>
  approvals: AgentApproval[]
  order: CsOrderDetail | null
  returns: Array<Record<string, unknown>>
  /** CS 조치(누락재발송·선교환발송)로 이 티켓에서 만든 파생 주문. */
  derived_orders: CsDerivedOrderRow[]
}

export interface CsDerivedOrderRow {
  id: string
  order_number: string
  status: string
  order_kind: string | null
  parent_order_id: string | null
  created_at: string
}

export async function getCsTicketDetail(actor: Actor, ticketId: string): Promise<CsTicketDetail> {
  const ticket = await loadTicketRow(actor, ticketId)

  const [logsRes, draftsRes, approvalsRes, returnsRes] = await Promise.all([
    actor.supabase
      .from('cs_ticket_logs')
      .select('*')
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: true })
      .limit(500),
    actor.supabase
      .from('cs_drafts')
      .select('id, ticket_id, order_id, channel, customer_inquiry, draft_text, status, created_at')
      .eq('warehouse_id', actor.warehouseId)
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: false })
      .limit(20),
    actor.supabase
      .from('agent_approvals')
      .select('*')
      .eq('warehouse_id', actor.warehouseId)
      .eq('target_type', 'cs_ticket')
      .eq('target_id', ticket.id)
      .order('created_at', { ascending: false })
      .limit(20),
    actor.supabase
      .from('returns')
      .select('*')
      .eq('warehouse_id', actor.warehouseId)
      .eq('cs_ticket_id', ticket.id)
      .order('created_at', { ascending: false })
      .limit(20),
  ])

  if (logsRes.error && !isMissingRelationOrColumn(logsRes.error)) throw dbError('CS 타임라인 조회', logsRes.error)
  const logs = ((logsRes.data ?? []) as CsTicketLog[]).slice()

  let drafts: Array<Record<string, unknown>> = []
  if (draftsRes.error) {
    if (!isMissingColumn(draftsRes.error) && !isMissingRelation(draftsRes.error)) {
      throw dbError('CS 답변 초안 조회', draftsRes.error)
    }
  } else {
    drafts = (draftsRes.data ?? []) as Array<Record<string, unknown>>
  }

  let approvals: AgentApproval[] = []
  if (approvalsRes.error) {
    if (!isMissingRelation(approvalsRes.error)) throw dbError('CS 승인 카드 조회', approvalsRes.error)
  } else {
    approvals = (approvalsRes.data ?? []) as AgentApproval[]
  }

  let returns: Array<Record<string, unknown>> = []
  if (returnsRes.error) {
    if (!isMissingColumn(returnsRes.error) && !isMissingRelation(returnsRes.error)) {
      throw dbError('CS 반품 연결 조회', returnsRes.error)
    }
  } else {
    returns = (returnsRes.data ?? []) as Array<Record<string, unknown>>
  }

  let order: CsOrderDetail | null = null
  if (ticket.order_id) {
    const { data: orderRow, error: orderError } = await actor.supabase
      .from('orders')
      .select('*')
      .eq('id', ticket.order_id)
      .eq('warehouse_id', actor.warehouseId)
      .maybeSingle()
    if (orderError) throw dbError('CS 연결 주문 조회', orderError)
    if (orderRow) {
      const { data: itemRows, error: itemError } = await actor.supabase
        .from('order_items')
        .select('*')
        .eq('order_id', ticket.order_id)
        .order('id')
      if (itemError) throw dbError('CS 연결 주문 품목 조회', itemError)
      order = { order: orderRow as Order, items: (itemRows ?? []) as OrderItem[] }
    }
  }

  return { ticket, logs, drafts, approvals, order, returns, derived_orders: [] }
}

// ---------------------------------------------------------------------------
// 주문 연결 보조
// ---------------------------------------------------------------------------

async function findOrderByNumber(actor: Actor, orderNumber: string): Promise<Order | null> {
  const { data, error } = await actor.supabase
    .from('orders')
    .select('*')
    .eq('warehouse_id', actor.warehouseId)
    .eq('order_number', orderNumber.trim())
    .maybeSingle()
  if (error) {
    if (isMissingRelation(error)) return null
    throw dbError('주문번호 조회', error)
  }
  return (data as Order | null) ?? null
}

function orderSnapshot(order: Order | null) {
  return {
    order_number: order?.order_number ?? null,
    receiver_name: order?.receiver_name ?? null,
    order_tracking_number: order?.tracking_number ?? null,
  }
}

export interface CsOrderSearchRow {
  id: string
  order_number: string
  customer_name: string | null
  receiver_name: string | null
  receiver_phone: string | null
  status: string
  carrier: string | null
  tracking_number: string | null
  channel: string | null
  created_at: string
}

/**
 * 티켓 채널 확정 — 주문이 연결된 티켓은 **주문 채널**이 근거다(QA5 P2 잔존, QA11 확인).
 *
 * 예전에는 `input.channel ?? (order ? normalize(order.channel) : 'manual')` 이라서,
 * 화면·MCP 가 채널을 `manual`(수동)로 지정해 보내면 주문이 자동 연결돼도 '수동'이 남았다
 * (`aa4580ab…` = 주문 `SS-20261216-1001`·`smartstore`). 주문이 붙은 티켓의 채널이
 * '수동/기타/그 밖에'로 남는 것은 근거 없는 표시다 — 그런 일반값은 주문 채널로 바로잡는다.
 * 주문이 없으면 수동으로 만든 상담이므로 넘겨받은 값(없으면 'manual')을 그대로 둔다.
 */
function resolveTicketChannel(
  requested: CsChannel | null | undefined,
  order: Order | null,
): CsChannel {
  const fromOrder = order ? normalizeCsChannel(order.channel) : null
  if (!fromOrder) return requested ?? 'manual'
  // 주문 채널이 '기타/그 밖에'로만 잡혀 있으면 지정값을 존중한다(주문 쪽도 근거가 약하다).
  if (fromOrder === 'other' || fromOrder === 'etc') {
    return requested && requested !== 'manual' ? requested : fromOrder
  }
  if (!requested) return fromOrder
  // 'manual'·'etc'·'other' 는 "분류하지 못함"이라는 뜻이다 — 주문 채널이 있으면 그것을 쓴다.
  if (requested === 'manual' || requested === 'etc' || requested === 'other') return fromOrder
  return requested
}

/** 주문번호·고객명·연락처·송장번호로 주문을 찾는다(주문/송장 대조 패널의 연결용). */
export async function searchCsOrders(actor: Actor, q: string, limit = 10): Promise<CsOrderSearchRow[]> {
  const cleaned = (q ?? '').replace(/[,()%\\]/g, ' ').trim()
  if (!cleaned) return []
  const pattern = `%${cleaned}%`
  const { data, error } = await actor.supabase
    .from('orders')
    .select('id, order_number, customer_name, receiver_name, receiver_phone, status, carrier, tracking_number, channel, created_at')
    .eq('warehouse_id', actor.warehouseId)
    .or(
      [
        `order_number.ilike.${pattern}`,
        `customer_name.ilike.${pattern}`,
        `receiver_name.ilike.${pattern}`,
        `receiver_phone.ilike.${pattern}`,
        `tracking_number.ilike.${pattern}`,
      ].join(','),
    )
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 30))
  if (error) {
    if (isMissingRelation(error)) throw migrationRequired('주문 조회')
    throw dbError('주문 검색', error)
  }
  return (data ?? []) as CsOrderSearchRow[]
}

// ---------------------------------------------------------------------------
// 생성 · 수정 · 메모
// ---------------------------------------------------------------------------

export interface CsMutationResult {
  ticket: CsTicket
  log?: CsTicketLog | null
  audit_id?: string | null
}

export async function createCsTicket(actor: Actor, input: CreateCsTicketInput): Promise<CsMutationResult> {
  const actorName = await resolveActorName(actor, input.actor_name)

  let order: Order | null = null
  if (input.order_id) {
    order = await loadOrder(actor, input.order_id)
  } else if (input.order_number) {
    order = await findOrderByNumber(actor, input.order_number)
  }

  if (isCsDoneStatus(input.status)) {
    if (isRefundApprovalRequired(input.refund_amount ?? 0)) {
      throw conflict('CS_APPROVAL_REQUIRED', '3만 원 초과 환불은 대표 승인 카드(cs_refund) 승인 후에 완료 처리할 수 있습니다', {
        refund_amount: input.refund_amount ?? 0,
        threshold: CS_REFUND_APPROVAL_THRESHOLD,
      })
    }
    if (!input.resolution_note || !input.resolution_note.trim()) {
      throw new ApiError(400, 'VALIDATION_ERROR', '완료·종결로 등록하려면 처리결과를 입력하세요', {
        field: 'resolution_note',
        code: 'RESOLUTION_NOTE_REQUIRED',
      })
    }
  }

  const snapshot = orderSnapshot(order)
  const row = {
    warehouse_id: actor.warehouseId,
    order_id: order?.id ?? null,
    seller_account_id: order?.seller_account_id ?? null,
    order_number: order?.order_number ?? input.order_number ?? null,
    receiver_name: snapshot.receiver_name,
    order_tracking_number: snapshot.order_tracking_number,
    channel: resolveTicketChannel(input.channel, order),
    category: input.category,
    status: input.status,
    priority: input.priority,
    assignee_name: input.assignee_name ?? null,
    customer_name: input.customer_name ?? order?.customer_name ?? order?.receiver_name ?? null,
    customer_phone: input.customer_phone ?? order?.receiver_phone ?? null,
    title: input.title,
    content: input.content ?? '',
    claim_type: input.claim_type ?? null,
    claim_reason: input.claim_reason ?? null,
    return_tracking_number: input.return_tracking_number ?? null,
    return_status: input.return_status ?? 'none',
    refund_amount: input.refund_amount ?? 0,
    resolution_note: input.resolution_note ?? null,
    due_at: input.due_at ?? computeCsDueAt(input.priority),
    created_by: actor.user.id,
    created_at: nowIso(),
    updated_at: nowIso(),
    resolved_at: isCsDoneStatus(input.status) ? nowIso() : null,
  }

  const { data, error } = await actor.supabase.from('cs_tickets').insert(row).select('*').single()
  if (error || !data) {
    if (isMissingRelationOrColumn(error)) throw migrationRequired('CS 상담')
    throw dbError('CS 상담 등록', error)
  }
  const ticket = data as CsTicket

  const [log] = await insertLogs(actor, ticket.id, [
    {
      action_type: 'created',
      note: `상담 등록 — ${ticket.category} · ${ticket.title}`,
      actor_name: actorName,
      metadata: { status: ticket.status, channel: ticket.channel, order_number: ticket.order_number },
    },
  ])

  const audit_id = await writeAudit(actor, {
    action: 'cs.ticket.create',
    target_table: 'cs_tickets',
    target_id: ticket.id,
    payload: {
      title: ticket.title,
      category: ticket.category,
      status: ticket.status,
      channel: ticket.channel,
      order_number: ticket.order_number,
      refund_amount: ticket.refund_amount,
    },
    after_state: { status: ticket.status, category: ticket.category, refund_amount: ticket.refund_amount },
  })

  return { ticket, log: log ?? null, audit_id }
}

// ---------------------------------------------------------------------------
// 3만 원 초과 환불 승인 게이트
// ---------------------------------------------------------------------------

export async function hasApprovedRefundApproval(actor: Actor, ticketId: string): Promise<boolean> {
  const { data, error } = await actor.supabase
    .from('agent_approvals')
    .select('id, status, action_type, target_id, decision_note, decided_at')
    .eq('warehouse_id', actor.warehouseId)
    .eq('action_type', 'cs_refund')
    .eq('target_id', ticketId)
    .eq('status', 'approved')
    .limit(1)
  if (error) {
    if (isMissingRelation(error)) return false
    throw dbError('CS 승인 카드 확인', error)
  }
  return (data ?? []).length > 0
}

async function ensureResolveGate(
  actor: Actor,
  ticket: CsTicket,
  nextStatus: CsTicketStatus,
  nextRefundAmount: number,
): Promise<void> {
  if (!isCsDoneStatus(nextStatus)) return
  if (!isRefundApprovalRequired(nextRefundAmount)) return
  if (await hasApprovedRefundApproval(actor, ticket.id)) return
  throw conflict('CS_APPROVAL_REQUIRED', '3만 원 초과 환불은 대표 승인 카드(cs_refund) 승인 후에 완료 처리할 수 있습니다', {
    ticket_id: ticket.id,
    refund_amount: nextRefundAmount,
    threshold: CS_REFUND_APPROVAL_THRESHOLD,
    next_step: 'CS 상세에서 "환불 승인 요청"으로 승인 카드를 만들고 /approvals 에서 승인하세요.',
  })
}

export async function updateCsTicket(
  actor: Actor,
  ticketId: string,
  input: UpdateCsTicketInput,
): Promise<CsMutationResult> {
  const ticket = await loadTicketRow(actor, ticketId)
  const actorName = await resolveActorName(actor, input.actor_name ?? null)

  const has = (key: keyof UpdateCsTicketInput) => Object.prototype.hasOwnProperty.call(input, key)
  const updates: Record<string, unknown> = {}
  const logs: LogInput[] = []
  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  const stamp = nowIso()

  const setField = (key: keyof CsTicket, value: unknown, note?: { action: CsTicketLogAction; text: string }) => {
    const prev = ticket[key] ?? null
    const next = value ?? null
    if (prev === next) return
    updates[key] = next
    before[key] = prev
    after[key] = next
    if (note) logs.push({ action_type: note.action, note: note.text, actor_name: actorName, metadata: { field: key, before: prev, after: next } })
  }

  if (has('title') && input.title !== undefined) setField('title', input.title)
  if (has('content') && input.content !== undefined) setField('content', input.content)
  if (has('category') && input.category !== undefined) {
    setField('category', input.category, {
      action: 'category_change',
      text: `분류: ${ticket.category} → ${input.category}`,
    })
  }
  if (has('priority') && input.priority !== undefined) setField('priority', input.priority)
  if (has('assignee_name')) {
    setField('assignee_name', input.assignee_name ?? null, {
      action: 'assignee_change',
      text: `담당자: ${ticket.assignee_name ?? '미지정'} → ${input.assignee_name ?? '미지정'}`,
    })
  }
  if (has('customer_name')) setField('customer_name', input.customer_name ?? null)
  if (has('customer_phone')) setField('customer_phone', input.customer_phone ?? null)
  if (has('claim_type')) setField('claim_type', input.claim_type ?? null)
  if (has('claim_reason')) setField('claim_reason', input.claim_reason ?? null)

  const nextReturnTracking = has('return_tracking_number')
    ? (input.return_tracking_number ?? null)
    : (ticket.return_tracking_number ?? null)
  const nextReturnStatus = has('return_status') && input.return_status ? input.return_status : ticket.return_status
  if (has('return_tracking_number') || has('return_status')) {
    const prevTracking = ticket.return_tracking_number ?? null
    const prevStatus = ticket.return_status
    if (prevTracking !== nextReturnTracking) {
      updates.return_tracking_number = nextReturnTracking
      before.return_tracking_number = prevTracking
      after.return_tracking_number = nextReturnTracking
    }
    if (prevStatus !== nextReturnStatus) {
      updates.return_status = nextReturnStatus
      before.return_status = prevStatus
      after.return_status = nextReturnStatus
    }
    if (prevTracking !== nextReturnTracking || prevStatus !== nextReturnStatus) {
      logs.push({
        action_type: 'return_update',
        note: `반품/교환 추적: 회수 송장 ${nextReturnTracking ?? '없음'} · 상태 ${CS_RETURN_STATUS_LABEL[nextReturnStatus] ?? nextReturnStatus}`,
        actor_name: actorName,
        metadata: {
          before: { return_tracking_number: prevTracking, return_status: prevStatus },
          after: { return_tracking_number: nextReturnTracking, return_status: nextReturnStatus },
        },
      })
    }
  }

  if (has('refund_amount') && input.refund_amount !== undefined) {
    setField('refund_amount', input.refund_amount, {
      action: 'refund_update',
      text: `환불 금액: ${Number(ticket.refund_amount ?? 0).toLocaleString('ko-KR')}원 → ${Number(input.refund_amount).toLocaleString('ko-KR')}원`,
    })
  }

  if (has('resolution_note')) {
    const prevNote = ticket.resolution_note ?? null
    const nextNote = input.resolution_note ?? null
    if (prevNote !== nextNote) {
      updates.resolution_note = nextNote
      before.resolution_note = prevNote
      after.resolution_note = nextNote
    }
  }

  if (has('due_at') && input.due_at !== undefined) {
    const prevDue = ticket.due_at ?? null
    const nextDue = input.due_at ?? null
    // QA15 정보성 ③ · QA16 P3 — 저장한 값이 같은 시각인데 문자열 표기만 다른 경우(+00:00 vs .000Z),
    // 또는 서버가 넣은 초(`:31`)와 화면 폼의 분 단위(`:00`)만 다른 경우에도 due_change 로그가 남았다.
    // **분 단위로 비교**해 실제로 다른 분이 된 경우에만 저장·로그를 남긴다.
    if (!sameDueMinute(prevDue, nextDue)) {
      updates.due_at = nextDue
      before.due_at = prevDue
      after.due_at = nextDue
      logs.push({
        action_type: 'due_change',
        note: `마감 시각: ${prevDue ? formatDateTimeKst(prevDue) : '없음'} → ${nextDue ? formatDateTimeKst(nextDue) : '없음'}`,
        actor_name: actorName,
        metadata: { field: 'due_at', before: prevDue, after: nextDue },
      })
    }
  }

  const nextStatus = has('status') && input.status ? input.status : ticket.status
  const nextRefund = has('refund_amount') && input.refund_amount !== undefined ? input.refund_amount : ticket.refund_amount
  const nextResolutionNote = has('resolution_note') ? (input.resolution_note ?? null) : (ticket.resolution_note ?? null)
  if (has('status') && nextStatus !== ticket.status) {
    // 승인 게이트를 먼저 본다 — 3만 원 초과 환불이면 처리결과 유무와 관계없이 409 CS_APPROVAL_REQUIRED.
    await ensureResolveGate(actor, ticket, nextStatus, nextRefund)
    if (isCsDoneStatus(nextStatus) && !(nextResolutionNote && nextResolutionNote.trim())) {
      throw new ApiError(400, 'VALIDATION_ERROR', '완료·종결로 바꾸려면 처리결과를 입력하세요', {
        field: 'resolution_note',
        code: 'RESOLUTION_NOTE_REQUIRED',
      })
    }
    updates.status = nextStatus
    before.status = ticket.status
    after.status = nextStatus
    logs.push({
      action_type: 'status_change',
      note: `상태: ${csStatusLabel(ticket.status)} → ${csStatusLabel(nextStatus)}`,
      actor_name: actorName,
      metadata: {
        before: ticket.status,
        after: nextStatus,
        ...(nextResolutionNote ? { resolution_note: nextResolutionNote } : {}),
      },
    })
    if (isCsDoneStatus(nextStatus)) updates.resolved_at = stamp
    else if (isCsDoneStatus(ticket.status)) {
      updates.resolved_at = null
      // 완료를 되돌리면 처리결과도 비운다(다시 완료할 때 새로 적게).
      if (!has('resolution_note') && (ticket.resolution_note ?? null) !== null) {
        updates.resolution_note = null
        before.resolution_note = ticket.resolution_note ?? null
        after.resolution_note = null
      }
    }
  } else if (has('refund_amount') && isCsDoneStatus(ticket.status) && isRefundApprovalRequired(nextRefund)) {
    // 이미 완료된 티켓의 환불 금액을 3만 원 초과로 올리는 것도 승인 없이는 못 한다.
    await ensureResolveGate(actor, ticket, ticket.status, nextRefund)
  }

  if (input.note && input.note.trim()) {
    logs.push({ action_type: 'note', note: input.note.trim(), actor_name: actorName })
  }

  if (Object.keys(updates).length === 0 && logs.length === 0) {
    return { ticket, log: null, audit_id: null }
  }

  updates.updated_at = stamp

  const { data, error } = await actor.supabase
    .from('cs_tickets')
    .update(updates)
    .eq('id', ticket.id)
    .eq('warehouse_id', actor.warehouseId)
    .select('*')
    .single()
  if (error || !data) {
    if (isMissingRelationOrColumn(error)) throw migrationRequired('CS 상담')
    throw dbError('CS 상담 수정', error)
  }
  const updated = data as CsTicket

  let savedLogs: CsTicketLog[] = []
  if (logs.length > 0) savedLogs = await insertLogs(actor, ticket.id, logs)

  const audit_id =
    Object.keys(after).length > 0
      ? await writeAudit(actor, {
          action: 'cs.ticket.update',
          target_table: 'cs_tickets',
          target_id: ticket.id,
          payload: { fields: Object.keys(after), note: input.note ?? null },
          before_state: before,
          after_state: after,
        })
      : null

  return { ticket: updated, log: savedLogs.at(-1) ?? null, audit_id }
}

export async function addCsTicketNote(
  actor: Actor,
  ticketId: string,
  input: { note: string; actor_name?: string | null },
): Promise<{ ticket: CsTicket; log: CsTicketLog }> {
  const ticket = await loadTicketRow(actor, ticketId)
  const actorName = await resolveActorName(actor, input.actor_name ?? null)
  const [log] = await insertLogs(actor, ticket.id, [
    { action_type: 'note', note: input.note.trim(), actor_name: actorName },
  ])
  const stamp = nowIso()
  await actor.supabase
    .from('cs_tickets')
    .update({ updated_at: stamp })
    .eq('id', ticket.id)
    .eq('warehouse_id', actor.warehouseId)
  await writeAudit(actor, {
    action: 'cs.ticket.note',
    target_table: 'cs_tickets',
    target_id: ticket.id,
    payload: { note: input.note.trim() },
  })
  return { ticket: { ...ticket, updated_at: stamp }, log }
}

/** 임의 action_type 의 타임라인 기록 하나(예: ai_draft). 티켓 소유·창고를 확인한다. */
export async function recordCsTicketActivity(
  actor: Actor,
  ticketId: string,
  input: {
    action_type: CsTicketLogAction
    note: string | null
    actor_name?: string | null
    metadata?: Record<string, unknown>
  },
): Promise<{ ticket: CsTicket; log: CsTicketLog }> {
  const ticket = await loadTicketRow(actor, ticketId)
  const actorName = await resolveActorName(actor, input.actor_name ?? null)
  const [log] = await insertLogs(actor, ticket.id, [
    {
      action_type: input.action_type,
      note: input.note,
      actor_name: actorName,
      metadata: input.metadata,
    },
  ])
  const stamp = nowIso()
  await actor.supabase
    .from('cs_tickets')
    .update({ updated_at: stamp })
    .eq('id', ticket.id)
    .eq('warehouse_id', actor.warehouseId)
  return { ticket: { ...ticket, updated_at: stamp }, log }
}

// ---------------------------------------------------------------------------
// 주문 연결 · 해제
// ---------------------------------------------------------------------------

export async function linkCsTicketOrder(
  actor: Actor,
  ticketId: string,
  input: { order_id?: string | null; order_number?: string | null; actor_name?: string | null },
): Promise<CsMutationResult> {
  const ticket = await loadTicketRow(actor, ticketId)
  const actorName = await resolveActorName(actor, input.actor_name ?? null)
  const stamp = nowIso()

  let order: Order | null = null
  if (input.order_id) {
    order = await loadOrder(actor, input.order_id)
  } else if (input.order_number) {
    order = await findOrderByNumber(actor, input.order_number)
    if (!order) {
      throw notFound('ORDER_NOT_FOUND', `주문번호(${input.order_number})에 해당하는 주문을 찾을 수 없습니다`)
    }
  }

  if (!order) {
    // 연결 해제 — 스냅샷도 함께 지운다(고객 이름·연락처는 남긴다).
    const { data, error } = await actor.supabase
      .from('cs_tickets')
      .update({
        order_id: null,
        order_number: null,
        receiver_name: null,
        order_tracking_number: null,
        updated_at: stamp,
      })
      .eq('id', ticket.id)
      .eq('warehouse_id', actor.warehouseId)
      .select('*')
      .single()
    if (error || !data) throw dbError('CS 주문 연결 해제', error)
    const [log] = await insertLogs(actor, ticket.id, [
      {
        action_type: 'order_unlink',
        note: `주문 연결 해제 (${ticket.order_number ?? '연결 없음'})`,
        actor_name: actorName,
      },
    ])
    const audit_id = await writeAudit(actor, {
      action: 'cs.ticket.order_link',
      target_table: 'cs_tickets',
      target_id: ticket.id,
      payload: { linked: false, previous_order_number: ticket.order_number ?? null },
      before_state: { order_id: ticket.order_id, order_number: ticket.order_number },
      after_state: { order_id: null, order_number: null },
    })
    return { ticket: data as CsTicket, log: log ?? null, audit_id }
  }

  const updates: Record<string, unknown> = {
    order_id: order.id,
    order_number: order.order_number,
    receiver_name: order.receiver_name ?? null,
    order_tracking_number: order.tracking_number ?? null,
    seller_account_id: order.seller_account_id ?? ticket.seller_account_id ?? null,
    customer_name: ticket.customer_name ?? order.customer_name ?? order.receiver_name ?? null,
    customer_phone: ticket.customer_phone ?? order.receiver_phone ?? null,
    updated_at: stamp,
  }
  if (order.channel) updates.channel = normalizeCsChannel(order.channel)

  const { data, error } = await actor.supabase
    .from('cs_tickets')
    .update(updates)
    .eq('id', ticket.id)
    .eq('warehouse_id', actor.warehouseId)
    .select('*')
    .single()
  if (error || !data) throw dbError('CS 주문 연결', error)

  const [log] = await insertLogs(actor, ticket.id, [
    {
      action_type: 'order_link',
      note: `주문 연결: ${order.order_number} · ${ORDER_STATUS_LABEL[order.status] ?? order.status} · 송장 ${order.tracking_number ?? '없음'}`,
      actor_name: actorName,
      metadata: { order_id: order.id, order_number: order.order_number, tracking_number: order.tracking_number ?? null },
    },
  ])
  const audit_id = await writeAudit(actor, {
    action: 'cs.ticket.order_link',
    target_table: 'cs_tickets',
    target_id: ticket.id,
    payload: { linked: true, order_id: order.id, order_number: order.order_number },
    before_state: { order_id: ticket.order_id, order_number: ticket.order_number },
    after_state: { order_id: order.id, order_number: order.order_number },
  })
  return { ticket: data as CsTicket, log: log ?? null, audit_id }
}

// ---------------------------------------------------------------------------
// 일괄 상태 변경 / 일괄 완료
// ---------------------------------------------------------------------------

export interface CsBatchResult {
  updated: number
  updated_ids: string[]
  skipped: Array<{ id: string; order_number: string | null; title: string; reason: string; code: string }>
  audit_id: string | null
}

export async function batchUpdateCsTickets(
  actor: Actor,
  input: {
    ids: string[]
    status?: CsTicketStatus
    assignee_name?: string | null
    resolution_note?: string | null
    actor_name?: string | null
  },
): Promise<CsBatchResult> {
  const ids = Array.from(new Set(input.ids)).slice(0, 100)
  if (ids.length === 0) throw new ApiError(400, 'VALIDATION_ERROR', '선택한 상담이 없습니다')
  if (!input.status && input.assignee_name === undefined) {
    throw new ApiError(400, 'VALIDATION_ERROR', '변경할 상태나 담당자를 지정하세요')
  }
  const resolutionNote = (input.resolution_note ?? '').trim()
  if (input.status && isCsDoneStatus(input.status) && !resolutionNote) {
    throw new ApiError(400, 'VALIDATION_ERROR', '완료·종결 처리 시 처리결과를 입력하세요', {
      field: 'resolution_note',
      code: 'RESOLUTION_NOTE_REQUIRED',
    })
  }
  const actorName = await resolveActorName(actor, input.actor_name ?? null)
  const stamp = nowIso()

  const { data, error } = await actor.supabase
    .from('cs_tickets')
    .select('*')
    .eq('warehouse_id', actor.warehouseId)
    .in('id', ids)
  if (error) {
    if (isMissingRelationOrColumn(error)) throw migrationRequired('CS 상담')
    throw dbError('CS 일괄 변경 대상 조회', error)
  }
  const tickets = (data ?? []) as CsTicket[]
  const allowed: CsTicket[] = []
  const skipped: CsBatchResult['skipped'] = []

  for (const ticket of tickets) {
    if (input.status && isCsDoneStatus(input.status) && isRefundApprovalRequired(ticket.refund_amount)) {
      const approved = await hasApprovedRefundApproval(actor, ticket.id)
      if (!approved) {
        skipped.push({
          id: ticket.id,
          order_number: ticket.order_number,
          title: ticket.title,
          code: 'CS_APPROVAL_REQUIRED',
          reason: '3만 원 초과 환불 — 대표 승인 카드(cs_refund) 승인 필요',
        })
        continue
      }
    }
    allowed.push(ticket)
  }

  if (allowed.length > 0) {
    const updates: Record<string, unknown> = { updated_at: stamp }
    if (input.status) {
      updates.status = input.status
      updates.resolved_at = isCsDoneStatus(input.status) ? stamp : null
      updates.resolution_note = isCsDoneStatus(input.status) ? resolutionNote : null
    }
    if (input.assignee_name !== undefined) updates.assignee_name = input.assignee_name ?? null

    const allowedIds = allowed.map((ticket) => ticket.id)
    const { error: updateError } = await actor.supabase
      .from('cs_tickets')
      .update(updates)
      .eq('warehouse_id', actor.warehouseId)
      .in('id', allowedIds)
    if (updateError) throw dbError('CS 일괄 변경', updateError)

    for (const ticket of allowed) {
      const parts: string[] = []
      if (input.status && input.status !== ticket.status) {
        parts.push(`상태: ${csStatusLabel(ticket.status)} → ${csStatusLabel(input.status)}`)
      }
      if (input.assignee_name !== undefined && (ticket.assignee_name ?? null) !== (input.assignee_name ?? null)) {
        parts.push(`담당자: ${ticket.assignee_name ?? '미지정'} → ${input.assignee_name ?? '미지정'}`)
      }
      if (parts.length === 0 && !(input.status && isCsDoneStatus(input.status))) continue
      const doneNote = input.status && isCsDoneStatus(input.status) && resolutionNote ? ` · 처리결과: ${resolutionNote}` : ''
      const changeText = parts.length > 0 ? parts.join(' · ') : `상태: ${csStatusLabel(ticket.status)} → ${csStatusLabel(input.status!)}`
      await insertLogs(actor, ticket.id, [
        {
          action_type: 'batch_update',
          note: `일괄 변경 — ${changeText}${doneNote}`,
          actor_name: actorName,
          metadata: {
            status: input.status ?? null,
            assignee_name: input.assignee_name ?? null,
            resolution_note: input.status && isCsDoneStatus(input.status) ? resolutionNote : null,
          },
        },
      ])
    }
  }

  const audit_id = await writeAudit(actor, {
    action: 'cs.ticket.batch',
    target_table: 'cs_tickets',
    target_id: null,
    payload: {
      requested_ids: ids,
      updated_ids: allowed.map((t) => t.id),
      skipped,
      status: input.status ?? null,
      assignee_name: input.assignee_name ?? null,
    },
  })

  return { updated: allowed.length, updated_ids: allowed.map((t) => t.id), skipped, audit_id }
}

// ---------------------------------------------------------------------------
// 승인 카드 연동 — cs_refund(3만 원 초과 환불) · cs_exception(예외 보상)
// ---------------------------------------------------------------------------

const csRefundPayloadSchema = z.object({
  ticket_id: z.uuid(),
  refund_amount: z.number().int().min(1).max(1_000_000_000).optional(),
})
const csExceptionPayloadSchema = z.object({
  ticket_id: z.uuid(),
  amount: z.number().int().min(0).max(1_000_000_000).optional(),
  note: z.string().trim().max(1000).optional(),
})

export interface PreparedCsApproval {
  target_type: string
  target_id: string | null
  payload: Record<string, unknown>
  previous_state: Record<string, unknown>
}

async function assertNoPendingCsApproval(actor: Actor, ticketId: string, actionType: CsApprovalKind): Promise<void> {
  const { data, error } = await actor.supabase
    .from('agent_approvals')
    .select('id, status, expires_at')
    .eq('warehouse_id', actor.warehouseId)
    .eq('action_type', actionType)
    .eq('target_id', ticketId)
    .eq('status', 'pending')
    .limit(1)
  if (error) {
    if (isMissingRelation(error)) return
    throw dbError('CS 승인 대기 조회', error)
  }
  const row = (data ?? [])[0] as { id?: string; expires_at?: string } | undefined
  if (row?.id) {
    const expired = row.expires_at ? new Date(row.expires_at).getTime() <= Date.now() : false
    if (!expired) {
      throw conflict('APPROVAL_ALREADY_PENDING', '이 상담의 승인 요청이 이미 대기 중입니다', {
        approval_id: row.id,
        ticket_id: ticketId,
        action_type: actionType,
      })
    }
  }
}

export async function prepareCsRefund(actor: Actor, raw: Record<string, unknown>): Promise<PreparedCsApproval> {
  const parsed = csRefundPayloadSchema.safeParse(raw ?? {})
  if (!parsed.success) {
    throw new ApiError(400, 'VALIDATION_ERROR', '환불 승인 요청 payload 가 올바르지 않습니다', {
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
    })
  }
  const ticket = await loadTicketRow(actor, parsed.data.ticket_id)
  const amount = parsed.data.refund_amount ?? ticket.refund_amount
  if (!isRefundApprovalRequired(amount)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '30,000원 이하 환불은 승인 카드 없이 처리합니다', {
      refund_amount: amount,
      threshold: CS_REFUND_APPROVAL_THRESHOLD,
    })
  }
  await assertNoPendingCsApproval(actor, ticket.id, 'cs_refund')

  return {
    target_type: 'cs_ticket',
    target_id: ticket.id,
    payload: {
      ticket_id: ticket.id,
      refund_amount: amount,
    },
    previous_state: {
      ticket_title: ticket.title,
      order_number: ticket.order_number ?? null,
      customer_name: ticket.customer_name ?? null,
      status: ticket.status,
      claim_type: ticket.claim_type ?? null,
      claim_reason: ticket.claim_reason ?? null,
      refund_amount: ticket.refund_amount,
      request_amount: amount,
    },
  }
}

export async function prepareCsException(actor: Actor, raw: Record<string, unknown>): Promise<PreparedCsApproval> {
  const parsed = csExceptionPayloadSchema.safeParse(raw ?? {})
  if (!parsed.success) {
    throw new ApiError(400, 'VALIDATION_ERROR', '예외 보상 승인 요청 payload 가 올바르지 않습니다', {
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
    })
  }
  const ticket = await loadTicketRow(actor, parsed.data.ticket_id)
  await assertNoPendingCsApproval(actor, ticket.id, 'cs_exception')

  return {
    target_type: 'cs_ticket',
    target_id: ticket.id,
    payload: {
      ticket_id: ticket.id,
      amount: parsed.data.amount ?? 0,
      note: parsed.data.note ?? null,
    },
    previous_state: {
      ticket_title: ticket.title,
      order_number: ticket.order_number ?? null,
      customer_name: ticket.customer_name ?? null,
      status: ticket.status,
      refund_amount: ticket.refund_amount,
      exception_amount: parsed.data.amount ?? 0,
    },
  }
}

export function parseCsApprovalPayload(actionType: CsApprovalKind, raw: Record<string, unknown>): Record<string, unknown> {
  if (actionType === 'cs_refund') {
    const parsed = csRefundPayloadSchema.safeParse(raw ?? {})
    if (!parsed.success) {
      throw new ApiError(400, 'VALIDATION_ERROR', '환불 승인 요청 payload 가 올바르지 않습니다', {
        fieldErrors: z.flattenError(parsed.error).fieldErrors,
      })
    }
    return parsed.data as Record<string, unknown>
  }
  const parsed = csExceptionPayloadSchema.safeParse(raw ?? {})
  if (!parsed.success) {
    throw new ApiError(400, 'VALIDATION_ERROR', '예외 보상 승인 요청 payload 가 올바르지 않습니다', {
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
    })
  }
  return parsed.data as Record<string, unknown>
}

/** createApproval 직후: 티켓을 승인대기로 올리고 타임라인에 기록한다. */
export async function markCsApprovalRequested(actor: Actor, approval: AgentApproval): Promise<void> {
  if (approval.action_type !== 'cs_refund' && approval.action_type !== 'cs_exception') return
  const payload = (approval.payload ?? {}) as Record<string, unknown>
  const ticketId = typeof payload.ticket_id === 'string' ? payload.ticket_id : approval.target_id
  if (!ticketId) return
  const ticket = await loadTicketRow(actor, ticketId)
  const stamp = nowIso()
  const amount = approval.action_type === 'cs_refund' ? Number(payload.refund_amount ?? ticket.refund_amount ?? 0) : Number(payload.amount ?? 0)
  const kindLabel = approval.action_type === 'cs_refund' ? '환불' : '예외 보상'
  const actorName = await resolveActorName(actor)

  await actor.supabase
    .from('cs_tickets')
    .update({ approval_id: approval.id, status: 'waiting_approval', updated_at: stamp })
    .eq('id', ticket.id)
    .eq('warehouse_id', actor.warehouseId)

  await insertLogs(actor, ticket.id, [
    {
      action_type: 'approval_requested',
      note: `${kindLabel} 승인 요청 — ${approval.reason}`,
      actor_name: actorName,
      metadata: { approval_id: approval.id, action_type: approval.action_type, amount },
    },
  ])

  if (ticket.status !== 'waiting_approval') {
    await insertLogs(actor, ticket.id, [
      {
        action_type: 'status_change',
        note: `상태: ${csStatusLabel(ticket.status)} → ${csStatusLabel('waiting_approval')}`,
        actor_name: actorName,
        metadata: { before: ticket.status, after: 'waiting_approval', via: 'approval_request' },
      },
    ])
  }
}

/** 승인 반려: 티켓을 다시 처리중으로 내리고 타임라인에 남긴다. */
export async function onCsApprovalRejected(actor: Actor, approval: AgentApproval): Promise<void> {
  if (approval.action_type !== 'cs_refund' && approval.action_type !== 'cs_exception') return
  const payload = (approval.payload ?? {}) as Record<string, unknown>
  const ticketId = typeof payload.ticket_id === 'string' ? payload.ticket_id : approval.target_id
  if (!ticketId) return
  const { data } = await actor.supabase.from('cs_tickets').select('*').eq('id', ticketId).maybeSingle()
  if (!data) return
  const ticket = data as CsTicket
  if (ticket.warehouse_id !== actor.warehouseId) return
  if (ticket.status !== 'waiting_approval') return

  const stamp = nowIso()
  await actor.supabase
    .from('cs_tickets')
    .update({ status: 'in_progress', updated_at: stamp })
    .eq('id', ticket.id)
    .eq('warehouse_id', actor.warehouseId)

  await insertLogs(actor, ticket.id, [
    {
      action_type: 'approval_rejected',
      note: `승인 반려 — ${approval.decision_note ?? '의견 없음'}`,
      actor_name: await resolveActorName(actor),
      metadata: { approval_id: approval.id, action_type: approval.action_type },
    },
    {
      action_type: 'status_change',
      note: `상태: 승인대기 → 처리중 (승인 반려)`,
      actor_name: await resolveActorName(actor),
      metadata: { before: 'waiting_approval', after: 'in_progress', via: 'approval_rejected' },
    },
  ])
}

/** 승인 실행: 티켓을 완료로 바꾸고, 환불이면 returns 접수 1행을 연결한다. */
export async function executeCsApproval(
  actor: Actor,
  approval: AgentApproval,
): Promise<Record<string, unknown>> {
  if (approval.action_type !== 'cs_refund' && approval.action_type !== 'cs_exception') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'CS 승인이 아닙니다')
  }
  const payload = (approval.payload ?? {}) as Record<string, unknown>
  const ticketId = typeof payload.ticket_id === 'string' ? payload.ticket_id : approval.target_id
  if (!ticketId) throw notFound('CS_TICKET_NOT_FOUND', '승인 카드에 상담이 연결되어 있지 않습니다')
  const ticket = await loadTicketRow(actor, ticketId)
  const actorName = await resolveActorName(actor)
  const stamp = nowIso()
  const kind = approval.action_type

  const amount =
    kind === 'cs_refund'
      ? Number(payload.refund_amount ?? ticket.refund_amount ?? 0)
      : Number(payload.amount ?? 0)

  if (kind === 'cs_refund' && !isRefundApprovalRequired(amount)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '30,000원 이하 금액은 환불 승인 카드로 실행하지 않습니다')
  }

  const alreadyNoted = (ticket.resolution_note ?? '').trim()
  const updates: Record<string, unknown> = {
    status: 'resolved',
    resolved_at: stamp,
    updated_at: stamp,
    approval_id: approval.id,
    resolution_note: alreadyNoted
      ? ticket.resolution_note
      : `${kind === 'cs_refund' ? '환불' : '예외 보상'} 승인 완료 — ${approval.reason}`,
  }
  if (kind === 'cs_refund') updates.refund_amount = amount

  const { data, error } = await actor.supabase
    .from('cs_tickets')
    .update(updates)
    .eq('id', ticket.id)
    .eq('warehouse_id', actor.warehouseId)
    .select('*')
    .single()
  if (error || !data) throw dbError('CS 승인 실행 — 상담 갱신', error)

  let returnId: string | null = null
  if (kind === 'cs_refund' && ticket.order_id && amount > 0) {
    const { data: existingReturns, error: existingError } = await actor.supabase
      .from('returns')
      .select('id')
      .eq('warehouse_id', actor.warehouseId)
      .eq('cs_ticket_id', ticket.id)
      .limit(1)
    if (existingError && !isMissingColumn(existingError) && !isMissingRelation(existingError)) {
      throw dbError('CS 반품 연결 조회', existingError)
    }
    const existingId = ((existingReturns ?? [])[0] as { id?: string } | undefined)?.id ?? null
    if (existingId) {
      returnId = existingId
    } else {
      const returnType = ticket.claim_type === 'exchange' ? 'exchange' : 'return_only'
      const { data: createdReturn, error: returnError } = await actor.supabase
        .from('returns')
        .insert({
          warehouse_id: actor.warehouseId,
          order_id: ticket.order_id,
          cs_ticket_id: ticket.id,
          return_type: returnType,
          reason: ticket.claim_reason || ticket.title,
          quantity: 1,
          amount: -Math.abs(amount),
          status: 'accepted',
          created_by: actor.user.id,
          created_at: stamp,
          updated_at: stamp,
        })
        .select('id')
        .single()
      if (returnError) {
        if (!isMissingRelation(returnError) && !isMissingColumn(returnError)) throw dbError('CS 환불 반품 접수', returnError)
      } else {
        returnId = ((createdReturn ?? {}) as { id?: string }).id ?? null
      }
    }
  }

  await insertLogs(actor, ticket.id, [
    {
      action_type: 'approval_approved',
      note:
        kind === 'cs_refund'
          ? `환불 승인 완료 — ${amount.toLocaleString('ko-KR')}원 (승인 카드 ${approval.id.slice(0, 8)})`
          : `예외 보상 승인 완료 — ${amount ? `${amount.toLocaleString('ko-KR')}원 · ` : ''}${approval.reason}`,
      actor_name: actorName,
      metadata: { approval_id: approval.id, action_type: kind, amount, return_id: returnId },
    },
    {
      action_type: 'status_change',
      note: `상태: ${csStatusLabel(ticket.status)} → ${csStatusLabel('resolved')} (승인 완료)`,
      actor_name: actorName,
      metadata: { before: ticket.status, after: 'resolved', via: 'approval_approved' },
    },
  ])

  const audit_id = await writeAudit(actor, {
    action: 'cs.ticket.approval',
    target_table: 'cs_tickets',
    target_id: ticket.id,
    payload: { approval_id: approval.id, action_type: kind, amount, return_id: returnId },
    before_state: { status: ticket.status, refund_amount: ticket.refund_amount, approval_id: ticket.approval_id },
    after_state: { status: 'resolved', refund_amount: kind === 'cs_refund' ? amount : ticket.refund_amount, return_id: returnId },
    approval_id: approval.id,
  })

  return {
    ticket: { id: ticket.id, status: 'resolved', refund_amount: kind === 'cs_refund' ? amount : ticket.refund_amount },
    return_id: returnId,
    audit_id,
  }
}

/** MCP·화면 제목용 짧은 라벨. */
export function csApprovalTitle(kind: CsApprovalKind): string {
  return kind === 'cs_refund' ? 'CS 환불 승인 (3만 원 초과)' : 'CS 예외 보상 승인'
}

/** 승인 권한 표 — approvals.ts 가 참조한다(대표만). */
export const CS_APPROVER_ROLES: Record<CsApprovalKind, readonly Role[]> = {
  cs_refund: ['admin'],
  cs_exception: ['admin'],
}

/** 화면 상태 문구에서 쓰는 값(내보내기용). */
export const CS_APPROVAL_THRESHOLD = CS_REFUND_APPROVAL_THRESHOLD
export const csConstants = {
  CS_STATUS_LABEL,
  CS_LOG_ACTION_LABEL,
  CS_CHANNEL_LABEL,
  csChannelLabel,
}
