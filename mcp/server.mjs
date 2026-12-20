#!/usr/bin/env node
/**
 * Open WMS Lite — 경량 MCP 서버 (stdio)
 *
 * 의존성이 없습니다(Node 18+ 내장 fetch 만 사용). stdin 으로 MCP JSON-RPC 2.0 메시지를
 * 한 줄씩 읽고 stdout 으로 응답합니다. 각 도구는 Open WMS Lite 의 REST API
 * (/api/agent/*) 를 Authorization: Bearer <OPEN_WMS_TOKEN> 으로 호출합니다.
 *
 * 환경변수
 *   OPEN_WMS_URL    — 예: https://my-open-wms.vercel.app  (필수)
 *   OPEN_WMS_TOKEN  — 설정 → 내 AI 비서 연결에서 발급한 vwms_… 토큰 (필수)
 *
 * 도구 목록
 *   list_orders · sync_orders · hold_order
 *   list_cs_tickets · get_cs_ticket · create_cs_ticket · update_cs_ticket · draft_reply
 *   list_approvals · decide_approval
 */

import { createInterface } from 'node:readline'

const SERVER_INFO = { name: 'open-wms-lite', version: '1.0.0' }
const DEFAULT_PROTOCOL = '2024-11-05'

const BASE_URL = (process.env.OPEN_WMS_URL || '').replace(/\/$/, '')
const TOKEN = process.env.OPEN_WMS_TOKEN || ''

function log(...args) {
  // stdout 은 JSON-RPC 전용 — 로그는 stderr 로 보낸다.
  console.error('[open-wms-lite-mcp]', ...args)
}

async function api(method, path, body) {
  if (!BASE_URL || !TOKEN) {
    return { ok: false, error: 'OPEN_WMS_URL 과 OPEN_WMS_TOKEN 환경변수를 설정해 주세요.' }
  }
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${TOKEN}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json || json.ok === false) {
      return {
        ok: false,
        status: res.status,
        error: json?.error?.message || `HTTP ${res.status}`,
        code: json?.error?.code,
        details: json?.error?.details,
      }
    }
    return json.data ?? json
  } catch (err) {
    return { ok: false, error: `요청 실패: ${err instanceof Error ? err.message : String(err)}` }
  }
}

const TOOLS = [
  {
    name: 'list_orders',
    description: '주문 목록을 조회합니다(최신순, 품목 포함). 주문번호·고객명·연락처·송장번호 부분 검색과 상태·채널 필터를 지원합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['pending', 'picking', 'packing', 'shipped', 'completed', 'hold'], description: '주문 상태 필터' },
        channel: { type: 'string', description: '채널 필터 (naver, cafe24, 11st, esm, gmarket, auction, coupang, manual)' },
        q: { type: 'string', description: '검색어 (주문번호·고객명·수령인·연락처·송장번호)' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
        offset: { type: 'integer', minimum: 0, default: 0 },
      },
    },
    handler: (a) => {
      const p = new URLSearchParams()
      for (const key of ['status', 'channel', 'q', 'limit', 'offset']) if (a[key] !== undefined && a[key] !== '') p.set(key, String(a[key]))
      const qs = p.toString()
      return api('GET', `/api/agent/orders${qs ? `?${qs}` : ''}`)
    },
  },
  {
    name: 'sync_orders',
    description: '스마트스토어·카페24 주문을 API로 수집합니다(관리자 권한). 11번가·ESM·쿠팡은 엑셀 업로드 안내를 돌려줍니다. 같은 주문번호는 건너뜁니다.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: { type: 'string', enum: ['all', 'naver', 'cafe24', '11st', 'esm', 'coupang'], default: 'all' },
        from: { type: 'string', description: 'YYYY-MM-DD (기본 7일 전)' },
        to: { type: 'string', description: 'YYYY-MM-DD (기본 오늘)' },
        seller_account_id: { type: 'string', description: '판매 계정 id (선택)' },
      },
    },
    handler: (a) =>
      api('POST', '/api/agent/orders/sync', {
        channel: a.channel || 'all',
        ...(a.from ? { from: a.from } : {}),
        ...(a.to ? { to: a.to } : {}),
        ...(a.seller_account_id ? { seller_account_id: a.seller_account_id } : {}),
      }),
  },
  {
    name: 'hold_order',
    description: '주문을 발송보류(hold) 하거나(action=hold) 보류해제 승인 카드를 만듭니다(action=release). 보류에는 사유(reason)가 필요합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: '주문 id (UUID)' },
        action: { type: 'string', enum: ['hold', 'release'], default: 'hold' },
        reason: { type: 'string', description: '보류 사유 (action=hold 필수)' },
      },
      required: ['order_id'],
    },
    handler: (a) =>
      api('POST', '/api/agent/orders/hold', {
        order_id: a.order_id,
        action: a.action || 'hold',
        ...(a.reason ? { reason: a.reason } : {}),
      }),
  },
  {
    name: 'list_cs_tickets',
    description: 'CS 상담 티켓 목록을 조회합니다. 상태·분류·채널·마감(overdue/soon/risk)·검색어 필터를 지원합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'open|in_progress|waiting_customer|waiting_approval|resolved|closed' },
        category: { type: 'string', description: '배송문의|반품|교환|환불|상품문의|파손오배송|취소|기타' },
        due: { type: 'string', enum: ['overdue', 'soon', 'risk', 'all'] },
        q: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 30 },
        offset: { type: 'integer', minimum: 0, default: 0 },
      },
    },
    handler: (a) => {
      const p = new URLSearchParams()
      for (const key of ['status', 'category', 'due', 'q', 'limit', 'offset']) if (a[key] !== undefined && a[key] !== '') p.set(key, String(a[key]))
      const qs = p.toString()
      return api('GET', `/api/agent/cs/tickets${qs ? `?${qs}` : ''}`)
    },
  },
  {
    name: 'get_cs_ticket',
    description: 'CS 상담 티켓 상세(타임라인·연결 주문·초안·승인 카드·반품)를 조회합니다.',
    inputSchema: { type: 'object', properties: { ticket_id: { type: 'string' } }, required: ['ticket_id'] },
    handler: (a) => api('GET', `/api/agent/cs/tickets/${encodeURIComponent(a.ticket_id)}`),
  },
  {
    name: 'create_cs_ticket',
    description: 'CS 상담 티켓을 만듭니다. order_number 를 주면 주문을 자동 연결합니다. 3만 원 초과 환불은 완료로 바로 등록할 수 없습니다.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        category: { type: 'string', enum: ['배송문의', '반품', '교환', '환불', '상품문의', '파손오배송', '취소', '기타'], default: '기타' },
        priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
        order_number: { type: 'string' },
        customer_name: { type: 'string' },
        customer_phone: { type: 'string' },
        refund_amount: { type: 'integer', minimum: 0, default: 0 },
        claim_type: { type: 'string', enum: ['return', 'exchange', 'refund', 'cancel', 'missing', 'damaged', 'other'] },
        claim_reason: { type: 'string' },
      },
      required: ['title'],
    },
    handler: (a) => api('POST', '/api/agent/cs/tickets', a),
  },
  {
    name: 'update_cs_ticket',
    description: 'CS 티켓의 상태·분류·담당자·환불 금액 등을 수정합니다. 3만 원 초과 환불을 완료(resolved/closed)로 바꾸려면 cs_refund 승인 카드가 승인돼 있어야 합니다(아니면 409 CS_APPROVAL_REQUIRED).',
    inputSchema: {
      type: 'object',
      properties: {
        ticket_id: { type: 'string' },
        status: { type: 'string', enum: ['open', 'in_progress', 'waiting_customer', 'waiting_approval', 'resolved', 'closed'] },
        category: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] },
        assignee_name: { type: 'string' },
        refund_amount: { type: 'integer', minimum: 0 },
        resolution_note: { type: 'string', description: '완료·종결로 바꿀 때 필수' },
        note: { type: 'string' },
      },
      required: ['ticket_id'],
    },
    handler: ({ ticket_id, ...rest }) => api('PATCH', `/api/agent/cs/tickets/${encodeURIComponent(ticket_id)}`, rest),
  },
  {
    name: 'draft_reply',
    description: '고객 문의에 대한 CS 답변 초안을 만듭니다(저장만 하고 자동 발송하지 않음). ticket_id·order_id 를 주면 주문·송장 정보를 근거로 씁니다.',
    inputSchema: {
      type: 'object',
      properties: {
        customer_inquiry: { type: 'string' },
        ticket_id: { type: 'string' },
        order_id: { type: 'string' },
        tone: { type: 'string', enum: ['polite', 'firm'], default: 'polite' },
        channel: { type: 'string', default: 'naver' },
      },
      required: ['customer_inquiry'],
    },
    handler: (a) =>
      api('POST', '/api/agent/cs/draft', {
        customer_inquiry: a.customer_inquiry,
        ...(a.ticket_id ? { ticket_id: a.ticket_id } : {}),
        ...(a.order_id ? { order_id: a.order_id } : {}),
        ...(a.tone ? { tone: a.tone } : {}),
        ...(a.channel ? { channel: a.channel } : {}),
      }),
  },
  {
    name: 'list_approvals',
    description: '승인 카드(3만 원 초과 환불·예외 보상·보류 해제) 목록을 조회합니다. 기본은 대기(pending) 중인 카드입니다.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['pending', 'approved', 'rejected', 'expired'], default: 'pending' },
        action_type: { type: 'string', enum: ['hold_release', 'cs_refund', 'cs_exception'] },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      },
    },
    handler: (a) => {
      const p = new URLSearchParams()
      p.set('status', a.status || 'pending')
      if (a.action_type) p.set('action_type', a.action_type)
      if (a.limit) p.set('limit', String(a.limit))
      return api('GET', `/api/agent/approvals?${p.toString()}`)
    },
  },
  {
    name: 'decide_approval',
    description: '승인 카드를 승인(approve) 또는 반려(reject)합니다. 사람(대표)만 결정할 수 있으며, 에이전트 토큰으로는 결정할 수 없습니다. 반려에는 decision_note 가 필요합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        approval_id: { type: 'string' },
        decision: { type: 'string', enum: ['approve', 'reject'] },
        decision_note: { type: 'string' },
      },
      required: ['approval_id', 'decision'],
    },
    handler: (a) =>
      api('POST', `/api/agent/approvals/${encodeURIComponent(a.approval_id)}/decide`, {
        decision: a.decision,
        ...(a.decision_note ? { decision_note: a.decision_note } : {}),
      }),
  },
]

const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]))

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

async function handleRequest(msg) {
  const { id, method, params } = msg

  if (method === 'initialize') {
    const protocolVersion = params?.protocolVersion || DEFAULT_PROTOCOL
    return {
      jsonrpc: '2.0',
      id,
      result: { protocolVersion, capabilities: { tools: {} }, serverInfo: SERVER_INFO },
    }
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) },
    }
  }
  if (method === 'tools/call') {
    const name = params?.name
    const args = params?.arguments || {}
    const tool = TOOL_MAP.get(name)
    if (!tool) {
      return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: `알 수 없는 도구: ${name}` }] } }
    }
    const result = await tool.handler(args)
    const isError = Boolean(result && typeof result === 'object' && result.ok === false)
    const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2)
    return {
      jsonrpc: '2.0',
      id,
      result: { ...(isError ? { isError: true } : {}), content: [{ type: 'text', text }] },
    }
  }
  if (method && method.startsWith('notifications/')) {
    return null // 알림은 응답하지 않는다
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
}

const rl = createInterface({ input: process.stdin, terminal: false })
let pending = 0
let closed = false
function maybeExit() {
  if (closed && pending === 0) process.exit(0)
}

async function processLine(line) {
  const trimmed = line.trim()
  if (!trimmed) return
  let msg
  try {
    msg = JSON.parse(trimmed)
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    return
  }
  // 배치(배열)도 처리
  const messages = Array.isArray(msg) ? msg : [msg]
  for (const one of messages) {
    if (!one || typeof one !== 'object') continue
    try {
      const response = await handleRequest(one)
      if (response) send(response)
    } catch (err) {
      log('처리 오류:', err)
      if (one.id !== undefined) {
        send({ jsonrpc: '2.0', id: one.id, error: { code: -32603, message: err instanceof Error ? err.message : String(err) } })
      }
    }
  }
}

rl.on('line', (line) => {
  pending += 1
  processLine(line)
    .catch((err) => log('라인 처리 오류:', err))
    .finally(() => {
      pending -= 1
      maybeExit()
    })
})

// stdin 이 닫혀도 처리 중인 요청이 끝날 때까지 기다린다(파이프 테스트에서 응답이 잘리지 않게).
rl.on('close', () => {
  closed = true
  maybeExit()
})
if (!BASE_URL || !TOKEN) log('경고: OPEN_WMS_URL 또는 OPEN_WMS_TOKEN 이 비어 있습니다. 도구 호출이 실패합니다.')
