import { z } from 'zod'
import type { CsDraft, CsDraftStatus, CsTicket } from '@/types/database'
import type { Actor } from './actor'
import { writeAudit } from './audit'
import { dbError, forbiddenWarehouse, isMissingRelation, notFound } from './errors'
import { loadOrder, loadOrderItems } from './warehouse'
import {
  buildDraftUserPrompt,
  buildTemplateDraft,
  detectDraftCategory,
  DRAFT_SYSTEM_PROMPT,
  type DraftCategory,
  type DraftTemplateContext,
} from '@/lib/cs/draft-template'

/**
 * CS 답변 초안 — 실LLM(OpenAI/Groq) + 8종 유형 템플릿 폴백
 *
 * · 환경변수 GROQ_API_KEY 또는 OPENAI_API_KEY 가 있으면 실제 LLM 을 호출해 초안을 만든다.
 * · 키가 없거나 호출이 실패하면 lib/cs/draft-template.ts 의 8종 유형별 템플릿으로 만든다.
 * · 초안은 cs_drafts 에 status='draft' 로 저장만 한다. **자동 발송은 없다.**
 */

const CHANNELS = ['naver', 'coupang', '11st', 'gmarket', 'auction', 'cafe24', 'esm', 'etc', 'manual', 'other'] as const

export const draftReplySchema = z.object({
  order_id: z.uuid().nullish(),
  /** CS 티켓 상세에서 만든 초안이면 그 티켓(cs_tickets.id)에 연결한다. */
  ticket_id: z.uuid().nullish(),
  channel: z.enum(CHANNELS).default('naver'),
  /** 고객 문의 원문(필수). 어떤 말에 답하는지가 초안의 뼈대다. */
  customer_inquiry: z.string().trim().min(2, '고객 문의 내용이 필요합니다').max(4000),
  /** 'polite'(기본) | 'firm' */
  tone: z.enum(['polite', 'firm']).default('polite'),
  customer_name: z.string().trim().max(40).nullish(),
})

export type DraftReplyInput = z.output<typeof draftReplySchema>

export type DraftEngine = 'groq' | 'openai' | 'template'

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions'
const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions'

/** 지금 설정된 AI 엔진(키 원문은 내려보내지 않는다). */
export function aiDraftEngine(): { engine: DraftEngine; model: string } {
  const preferred = (process.env.AI_MODEL ?? '').trim()
  if (process.env.GROQ_API_KEY?.trim()) {
    return { engine: 'groq', model: preferred || 'llama-3.3-70b-versatile' }
  }
  if (process.env.OPENAI_API_KEY?.trim()) {
    return { engine: 'openai', model: preferred || 'gpt-4o-mini' }
  }
  return { engine: 'template', model: '기본 템플릿(8종 유형)' }
}

async function callLlm(
  engine: Exclude<DraftEngine, 'template'>,
  model: string,
  inquiry: string,
  ctx: DraftTemplateContext,
): Promise<string | null> {
  const apiKey = engine === 'groq' ? process.env.GROQ_API_KEY?.trim() : process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return null
  const endpoint = engine === 'groq' ? GROQ_ENDPOINT : OPENAI_ENDPOINT

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_tokens: 700,
        messages: [
          { role: 'system', content: DRAFT_SYSTEM_PROMPT },
          { role: 'user', content: buildDraftUserPrompt(inquiry, ctx) },
        ],
      }),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      console.warn(`[cs-draft] ${engine} 호출 실패 ${res.status}: ${text.slice(0, 200)}`)
      return null
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
    const text = data.choices?.[0]?.message?.content?.trim()
    return text && text.length > 0 ? text : null
  } catch (err) {
    console.warn(`[cs-draft] ${engine} 호출 예외:`, err instanceof Error ? err.message : String(err))
    return null
  } finally {
    clearTimeout(timer)
  }
}

export interface DraftReplyContext {
  order: { id: string; order_number: string; status: string; carrier: string | null; tracking_number: string | null } | null
  items: Array<{ sku: string; product_name: string; quantity: number; picked_qty: number }>
  hold_reason: string | null
  ticket: { id: string; status: string; category: string; refund_amount: number; return_tracking_number: string | null } | null
  category: DraftCategory
  engine: DraftEngine
  model: string
  llm_error: string | null
}

export interface DraftReplyResult {
  draft: {
    id?: string
    ticket_id?: string | null
    channel: string
    status: CsDraftStatus
    customer_inquiry: string
    draft_text: string
  }
  context: DraftReplyContext
  persisted: boolean
  warning: string | null
  audit_id: string | null
  /** 발송은 하지 않았다는 사실을 응답에도 남긴다. */
  sent: false
  next_step: string
}

/** 창고의 반품 주소(설정 화면에서 저장). 없으면 null. */
async function loadReturnAddress(actor: Actor): Promise<string | null> {
  try {
    const { data } = await actor.supabase
      .from('warehouses')
      .select('return_address')
      .eq('id', actor.warehouseId)
      .maybeSingle()
    return ((data as { return_address?: string | null } | null)?.return_address ?? null) || null
  } catch {
    return null
  }
}

/** CS 답변 초안 생성 + 저장(발송 없음). */
export async function draftReply(actor: Actor, input: DraftReplyInput): Promise<DraftReplyResult> {
  let ticket: CsTicket | null = null
  if (input.ticket_id) {
    const { data, error } = await actor.supabase.from('cs_tickets').select('*').eq('id', input.ticket_id).maybeSingle()
    if (error) {
      if (!isMissingRelation(error)) throw dbError('CS 상담 조회', error)
    } else if (data) {
      const row = data as CsTicket
      if (row.warehouse_id !== actor.warehouseId) throw forbiddenWarehouse()
      ticket = row
    }
    if (!ticket) throw notFound('CS_TICKET_NOT_FOUND', 'CS 상담을 찾을 수 없습니다')
  }

  const customerName = input.customer_name ?? ticket?.customer_name ?? null
  const orderId = input.order_id ?? ticket?.order_id ?? null
  const order = orderId ? await loadOrder(actor, orderId) : null
  const items = order ? await loadOrderItems(actor, order.id) : []
  const returnAddress = await loadReturnAddress(actor)

  const templateCtx: DraftTemplateContext = {
    customer_name: customerName,
    category: ticket?.category ?? null,
    tone: input.tone,
    return_address: returnAddress,
    order: order
      ? {
          order_number: order.order_number,
          status: order.status,
          carrier: order.carrier ?? null,
          tracking_number: order.tracking_number ?? null,
          hold_reason: order.hold_reason ?? null,
        }
      : null,
    items: items.map((item) => ({ product_name: item.product_name, quantity: item.quantity })),
  }

  const category = detectDraftCategory(input.customer_inquiry, ticket?.category ?? null)
  const { engine, model } = aiDraftEngine()

  let draftText: string | null = null
  let llm_error: string | null = null
  if (engine !== 'template') {
    draftText = await callLlm(engine, model, input.customer_inquiry, templateCtx)
    if (!draftText) llm_error = `${engine} 호출에 실패해 기본 템플릿으로 대체했습니다`
  }
  const usedEngine: DraftEngine = draftText ? engine : 'template'
  if (!draftText) draftText = buildTemplateDraft(input.customer_inquiry, templateCtx).text

  const context: DraftReplyContext = {
    order: order
      ? {
          id: order.id,
          order_number: order.order_number,
          status: order.status,
          carrier: order.carrier ?? null,
          tracking_number: order.tracking_number ?? null,
        }
      : null,
    items: items.map((item) => ({
      sku: item.sku,
      product_name: item.product_name,
      quantity: item.quantity,
      picked_qty: item.picked_qty,
    })),
    hold_reason: order?.hold_reason ?? null,
    ticket: ticket
      ? {
          id: ticket.id,
          status: ticket.status,
          category: ticket.category,
          refund_amount: Number(ticket.refund_amount ?? 0),
          return_tracking_number: ticket.return_tracking_number ?? null,
        }
      : null,
    category,
    engine: usedEngine,
    model: usedEngine === 'template' ? aiDraftEngine().model : model,
    llm_error,
  }

  const { data, error } = await actor.supabase
    .from('cs_drafts')
    .insert({
      warehouse_id: actor.warehouseId,
      order_id: order?.id ?? null,
      ticket_id: ticket?.id ?? null,
      channel: input.channel,
      customer_inquiry: input.customer_inquiry,
      draft_text: draftText,
      status: 'draft',
      context: context as unknown as Record<string, unknown>,
      created_by: actor.user.id,
    })
    .select('*')
    .single()

  if (error || !data) {
    if (isMissingRelation(error)) {
      return {
        draft: { ticket_id: ticket?.id ?? null, channel: input.channel, status: 'draft', customer_inquiry: input.customer_inquiry, draft_text: draftText },
        context,
        persisted: false,
        warning: 'cs_drafts 테이블이 없어 초안이 저장되지 않았습니다. supabase/init.sql 을 실행한 뒤 다시 시도하세요.',
        audit_id: null,
        sent: false,
        next_step: '이 텍스트를 그대로 복사해 답변하세요.',
      }
    }
    throw dbError('CS 초안 저장', error)
  }

  const saved = data as CsDraft
  const audit_id = await writeAudit(actor, {
    action: 'cs.draft',
    target_table: 'cs_drafts',
    target_id: saved.id,
    payload: {
      order_id: saved.order_id,
      ticket_id: saved.ticket_id ?? null,
      channel: saved.channel,
      category,
      engine: usedEngine,
      inquiry_length: input.customer_inquiry.length,
      status: saved.status,
    },
    after_state: { status: 'draft' },
  })

  return {
    draft: {
      id: saved.id,
      ticket_id: saved.ticket_id ?? null,
      channel: saved.channel,
      status: saved.status,
      customer_inquiry: saved.customer_inquiry,
      draft_text: saved.draft_text,
    },
    context,
    persisted: true,
    warning: llm_error,
    audit_id,
    sent: false,
    next_step: '사람이 검토 후 채널에서 발송한다(자동 발송 없음).',
  }
}

export interface ListDraftsOptions {
  status?: CsDraftStatus
  order_id?: string
  ticket_id?: string
  limit?: number
}

export async function listDrafts(actor: Actor, options: ListDraftsOptions = {}) {
  let query = actor.supabase
    .from('cs_drafts')
    .select('id, order_id, ticket_id, channel, customer_inquiry, draft_text, status, created_at')
    .eq('warehouse_id', actor.warehouseId)
  if (options.status) query = query.eq('status', options.status)
  if (options.order_id) query = query.eq('order_id', options.order_id)
  if (options.ticket_id) query = query.eq('ticket_id', options.ticket_id)
  const { data, error } = await query.order('created_at', { ascending: false }).limit(options.limit ?? 20)
  if (error) {
    if (isMissingRelation(error)) return { drafts: [], count: 0, warning: 'cs_drafts 테이블이 없습니다. supabase/init.sql 을 실행하세요.' }
    throw dbError('CS 초안 조회', error)
  }
  const drafts = (data ?? []) as Array<Partial<CsDraft>>
  return { drafts, count: drafts.length, warning: null }
}
