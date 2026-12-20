/**
 * CS 답변 초안 — 8종 유형별 기본 템플릿 (순수 함수, 클라이언트에서도 쓸 수 있음)
 *
 * 환경변수(GROQ_API_KEY · OPENAI_API_KEY)가 없거나 LLM 호출이 실패하면 이 템플릿으로
 * 답변 초안을 만든다. 화면(/demo)의 3분 체험도 같은 템플릿을 쓴다.
 *
 * 유형은 CS 분류 8종과 같다: 배송문의 · 반품 · 교환 · 환불 · 상품문의 · 파손오배송 · 취소 · 기타
 */

export const DRAFT_CATEGORIES = [
  '배송문의',
  '반품',
  '교환',
  '환불',
  '상품문의',
  '파손오배송',
  '취소',
  '기타',
] as const

export type DraftCategory = (typeof DRAFT_CATEGORIES)[number]

export interface DraftOrderContext {
  order_number: string
  status: string
  carrier?: string | null
  tracking_number?: string | null
  hold_reason?: string | null
}

export interface DraftItemContext {
  product_name: string
  quantity: number
}

export interface DraftTemplateContext {
  order?: DraftOrderContext | null
  items?: DraftItemContext[]
  customer_name?: string | null
  category?: string | null
  tone?: 'polite' | 'firm'
  /** 창고 반품 주소 (설정에 있으면 안내에 넣는다) */
  return_address?: string | null
}

const KEYWORDS: Array<{ category: DraftCategory; keywords: string[] }> = [
  { category: '파손오배송', keywords: ['파손', '깨져', '깨진', '찌그러', '터져', '불량', '오배송', '다른 상품', '잘못 왔', '누락', '빠져'] },
  { category: '교환', keywords: ['교환'] },
  { category: '반품', keywords: ['반품'] },
  { category: '환불', keywords: ['환불'] },
  { category: '취소', keywords: ['취소', '주문 취소'] },
  { category: '배송문의', keywords: ['송장', '운송장', '배송', '택배', '언제', '도착', '안 왔', '안왔', '지연', '어디', '주소'] },
  { category: '상품문의', keywords: ['상품', '성분', '용량', '색상', '옵션', '사용법', '유통기한', '재고', '품절'] },
]

/** 문의 내용에서 8종 유형을 추정한다. 키워드가 없으면 fallback(티켓 분류), 그것도 없으면 '기타'. */
export function detectDraftCategory(inquiry: string, fallback?: string | null): DraftCategory {
  const text = (inquiry ?? '').toLowerCase()
  let best: { category: DraftCategory; hits: number } | null = null
  for (const rule of KEYWORDS) {
    const hits = rule.keywords.filter((keyword) => text.includes(keyword)).length
    if (hits > 0 && (!best || hits > best.hits)) best = { category: rule.category, hits }
  }
  if (best) return best.category
  if (fallback && (DRAFT_CATEGORIES as readonly string[]).includes(fallback)) return fallback as DraftCategory
  return '기타'
}

const STATUS_LINE: Record<string, string> = {
  pending: '결제 확인이 끝나 출고 준비 중입니다.',
  picking: '창고에서 상품을 준비하고 있습니다.',
  packing: '검수·포장 단계입니다. 오늘 순차 출고됩니다.',
  shipped: '발송 처리되었습니다.',
  completed: '배송이 완료된 주문입니다.',
  hold: '확인 절차로 출고를 잠시 보류하고 있습니다.',
}

function orderStatusLine(order: DraftOrderContext): string {
  if (order.status === 'shipped' && order.tracking_number) {
    return `${order.carrier ?? '택배'}로 발송되었습니다. 운송장 번호는 ${order.tracking_number} 입니다.`
  }
  if (order.status === 'hold' && order.hold_reason) {
    return `확인 절차로 출고를 잠시 보류하고 있습니다(사유: ${order.hold_reason}).`
  }
  return STATUS_LINE[order.status] ?? '주문 상태를 확인하고 있습니다.'
}

function itemLine(items: DraftItemContext[] | undefined): string {
  if (!items || items.length === 0) return ''
  return items
    .map((item) => (item.quantity > 1 ? `${item.product_name} ${item.quantity}개` : item.product_name))
    .join(', ')
}

function bodyForCategory(category: DraftCategory, ctx: DraftTemplateContext, inquiry: string): string[] {
  const order = ctx.order ?? null
  const shipped = order?.status === 'shipped' || order?.status === 'completed'
  const returnAddress = ctx.return_address?.trim()
  const newline = '\n'

  switch (category) {
    case '배송문의': {
      if (order?.tracking_number) {
        return [
          `운송장 번호(${order.tracking_number})로 ${order.carrier ?? '택배'} 배송조회가 가능합니다.`,
          '물량이 많은 시간대에는 집하·배송 정보 반영이 1~2영업일 늦어질 수 있습니다.',
        ]
      }
      if (order?.status === 'shipped' || order?.status === 'completed') {
        return ['발송 처리된 주문입니다. 운송장 번호는 곧 안내드리겠습니다.']
      }
      return [
        '출고 준비가 완료되는 대로 운송장 번호를 안내드리겠습니다.',
        '보통 오후 2시 이전 주문은 당일 출고됩니다.',
      ]
    }
    case '반품':
      return [
        `반품은 상품 수령 후 7일 이내에 접수할 수 있습니다.${returnAddress ? ` 반품 주소는 ${returnAddress} 입니다.` : ''}`,
        '상품 상태와 파손 여부를 사진으로 보내주시면 반품 접수 후 수거 일정을 안내드리겠습니다.',
      ]
    case '교환':
      return [
        '교환은 재고 상황에 따라 진행됩니다. 원하시는 옵션(색상·사이즈)을 알려주시면 재고 확인 후 절차를 안내드리겠습니다.',
        '파손·오배송으로 인한 교환은 사진 확인 후 왕복 배송비 없이 처리해 드립니다.',
      ]
    case '환불':
      return [
        shipped
          ? `이미 발송된 주문은 반품 상품이 도착·확인된 뒤 환불이 진행됩니다. 보통 2~3영업일 내 확인되며, 카드 취소는 카드사에 따라 3~5영업일 걸릴 수 있습니다.${returnAddress ? ` 반품 주소는 ${returnAddress} 입니다.` : ''}`
          : '출고 전 주문이라 결제 취소로 바로 처리해 드릴 수 있습니다. 취소를 원하시면 회신 부탁드립니다.',
      ]
    case '상품문의':
      return [
        '문의하신 상품 정보를 확인했습니다. 상세 성분·용량·사용법은 상품 페이지에서도 확인하실 수 있습니다.',
        inquiry.trim() ? '추가로 궁금하신 점이 있으면 편하게 남겨 주세요.' : '확인되는 대로 자세히 안내드리겠습니다.',
      ]
    case '파손오배송':
      return [
        '이용에 불편을 드려 죄송합니다. 받으신 상품의 파손·오배송 여부를 확인하기 위해 사진(상품 전체와 파손 부분)을 보내주시면 바로 확인하겠습니다.',
        '확인 후 재발송 또는 환불 중 원하시는 방법으로 처리해 드리겠습니다.',
      ]
    case '취소':
      return [
        shipped
          ? '이미 발송이 시작된 주문이라 발송 중 취소가 어렵습니다. 상품 수령 후 반품·환불로 도와드리겠습니다.'
          : '출고 전이라면 결제 취소로 바로 처리해 드릴 수 있습니다. 취소를 원하시면 회신 부탁드립니다.',
      ]
    case '기타':
    default:
      return [
        '문의 주신 내용을 확인했습니다. 확인되는 대로 정확한 안내를 드리겠습니다.',
        newline ? '조금만 기다려 주시면 담당자가 바로 답변드리겠습니다.' : '',
      ].filter(Boolean)
  }
}

/** 8종 유형별 템플릿으로 자연스러운 답변 초안을 만든다. */
export function buildTemplateDraft(inquiry: string, ctx: DraftTemplateContext = {}): { category: DraftCategory; text: string } {
  const category = detectDraftCategory(inquiry, ctx.category)
  const tone = ctx.tone === 'firm' ? 'firm' : 'polite'
  const who = ctx.customer_name?.trim() ? `${ctx.customer_name.trim()} 고객님` : '고객님'
  const lines: string[] = []

  lines.push(`안녕하세요, ${who}. 주문 문의 주셔서 감사합니다.`)
  if (category === '파손오배송') {
    lines.push(tone === 'firm' ? '파손·오배송 접수 내용을 확인했습니다.' : '불편을 드리게 되어 정말 죄송합니다.')
  }

  const order = ctx.order ?? null
  if (order) {
    lines.push('')
    lines.push(`▪ 주문번호: ${order.order_number}`)
    const goods = itemLine(ctx.items)
    if (goods) lines.push(`▪ 상품: ${goods}`)
    lines.push(`▪ 현재 상태: ${orderStatusLine(order)}`)
  }

  lines.push('')
  lines.push(...bodyForCategory(category, ctx, inquiry))

  lines.push('')
  lines.push('추가로 궁금한 점이 있으시면 언제든 회신 부탁드립니다. 감사합니다.')

  return { category, text: lines.join('\n') }
}

/** LLM에 보내는 시스템 프롬프트 — 사실만 쓰고 지어내지 말 것. */
export const DRAFT_SYSTEM_PROMPT = [
  '당신은 한국 온라인 셀러의 CS 담당자입니다.',
  '고객 문의에 답할 정중한 한국어 답변 초안을 작성하세요.',
  '규칙:',
  '- 아래 제공된 주문 정보(주문번호·상태·송장·상품)에 없는 사실을 지어내지 마세요.',
  '- 인사 → 주문 확인 → 문의 유형별 안내 → 마무리 순서로, 6~10줄의 짧고 자연스러운 문장으로 쓰세요.',
  '- 이모지와 과한 느낌표는 쓰지 말고, 실제 셀러가 쓴 것처럼 읽히게 쓰세요.',
  '- 답변 초안만 출력하세요(설명·제목·머리말 없이).',
].join('\n')

export function buildDraftUserPrompt(inquiry: string, ctx: DraftTemplateContext): string {
  const category = detectDraftCategory(inquiry, ctx.category)
  const parts: string[] = [`[문의 유형] ${category}`, `[고객 문의] ${inquiry.trim() || '(내용 없음)'}`]
  if (ctx.customer_name) parts.push(`[고객명] ${ctx.customer_name}`)
  if (ctx.order) {
    parts.push(
      `[주문] 번호 ${ctx.order.order_number} / 상태 ${ctx.order.status}` +
        (ctx.order.tracking_number ? ` / 운송장 ${ctx.order.carrier ?? '택배'} ${ctx.order.tracking_number}` : '') +
        (ctx.order.hold_reason ? ` / 보류 사유 ${ctx.order.hold_reason}` : ''),
    )
  }
  if (ctx.items && ctx.items.length > 0) {
    parts.push(`[상품] ${itemLine(ctx.items)}`)
  }
  if (ctx.return_address) parts.push(`[반품 주소] ${ctx.return_address}`)
  parts.push(`[톤] ${ctx.tone === 'firm' ? '단호·간결하게 (사과·보상 표현 최소화)' : '정중·친절하게'}`)
  return parts.join('\n')
}
