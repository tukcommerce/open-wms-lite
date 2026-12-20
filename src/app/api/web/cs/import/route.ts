import { writeAudit } from '@/app/api/agent/_lib/audit'
import { createCsTicket } from '@/app/api/agent/_lib/cs-tickets'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { readTableBytes } from '@/lib/channels/excel-orders'
import { mapInquiryTable, INQUIRY_MAX_ROWS } from '@/lib/cs/inquiry-import'
import { requireCsActor } from '../_lib'

/**
 * POST /api/web/cs/import — 문의 일괄 가져오기 (엑셀/CSV 업로드)
 *
 * 요청
 *   - `multipart/form-data`: `file`(File)
 *   - `application/json`: `{ filename?, content }` — CSV/TSV 본문
 *
 * 표의 헤더(제목·문의내용·분류·고객명·연락처·주문번호·채널·우선순위·환불금액·마감 …)를
 * 관대하게 찾아 CS 티켓으로 등록한다. 주문번호가 있으면 주문을 자동 연결한다.
 * 3만 원 초과 환불 티켓은 승인 카드 없이 완료로 등록할 수 없다(등록 자체는 '미처리'로 들어간다).
 */

const PARSE_MESSAGE: Record<string, string> = {
  EMPTY_FILE: '빈 파일입니다. 문의 내역 파일을 올려 주세요',
  FILE_TOO_LARGE: '파일이 너무 큽니다(최대 5MB). 기간을 나눠 올려 주세요',
  EMPTY_TABLE: '표에서 값을 찾지 못했습니다. 문의 내역 파일인지 확인해 주세요',
}

function explain(message: string): string {
  const code = message.split(':')[0]
  return PARSE_MESSAGE[code] ?? message
}

export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const contentType = request.headers.get('content-type') ?? ''
    let filename = 'inquiries'
    let bytes: Uint8Array

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData().catch(() => null)
      if (!form) throw new ApiError(400, 'VALIDATION_ERROR', '업로드 내용을 읽지 못했습니다')
      const file = form.get('file')
      if (!(file instanceof File)) throw new ApiError(400, 'VALIDATION_ERROR', '업로드할 파일(file)이 없습니다')
      filename = file.name || 'inquiries'
      bytes = new Uint8Array(await file.arrayBuffer())
    } else {
      const body = (await request.json().catch(() => null)) as { filename?: unknown; content?: unknown } | null
      if (!body || typeof body.content !== 'string' || body.content.trim() === '') {
        throw new ApiError(400, 'VALIDATION_ERROR', 'content(CSV 본문)가 필요합니다')
      }
      if (typeof body.filename === 'string') filename = body.filename
      bytes = new TextEncoder().encode(body.content)
    }

    let format: string
    let table: string[][]
    try {
      const parsed = readTableBytes(bytes)
      format = parsed.format
      table = parsed.table
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      throw new ApiError(400, 'IMPORT_PARSE_FAILED', explain(message))
    }

    // 헤더 행 찾기 — 앞 10행 안에서 제목/문의내용/내용 열이 있는 행.
    const HEADER_WORDS = ['제목', '문의제목', '문의내용', '상담내용', '내용', '문의']
    const headerIndex = table.slice(0, 10).findIndex((row) => row.some((cell) => HEADER_WORDS.includes(cell.trim())))
    if (headerIndex < 0) {
      throw new ApiError(
        400,
        'IMPORT_PARSE_FAILED',
        '문의 내역 헤더(제목·문의내용 등)를 찾지 못했습니다. 문의 일괄 가져오기 양식을 내려받아 확인해 보세요',
      )
    }
    const headers = table[headerIndex].map((value) => value.trim())
    const rows = table
      .slice(headerIndex + 1)
      .map((row) => {
        const cells = [...row]
        while (cells.length < headers.length) cells.push('')
        return cells.slice(0, headers.length).map((value) => value.trim())
      })
      .filter((row) => row.some((value) => value !== ''))

    if (rows.length > INQUIRY_MAX_ROWS) {
      throw new ApiError(400, 'IMPORT_PARSE_FAILED', `한 번에 ${INQUIRY_MAX_ROWS}행까지 올릴 수 있습니다 (${rows.length}행)`)
    }

    const mapped = mapInquiryTable({ headers, rows })
    const errors = [...mapped.errors]
    const created: Array<{ id: string; title: string; order_number: string | null; category: string }> = []

    for (const ticket of mapped.tickets) {
      try {
        const result = await createCsTicket(actor, {
          title: ticket.title,
          content: ticket.content,
          category: ticket.category,
          status: 'open',
          priority: ticket.priority,
          channel: ticket.channel,
          customer_name: ticket.customer_name ?? null,
          customer_phone: ticket.customer_phone ?? null,
          order_id: null,
          order_number: ticket.order_number ?? null,
          assignee_name: ticket.assignee_name ?? null,
          claim_type: ticket.claim_type ?? null,
          claim_reason: ticket.claim_reason ?? null,
          return_tracking_number: null,
          return_status: 'none',
          refund_amount: ticket.refund_amount,
          resolution_note: null,
          due_at: ticket.due_at ?? undefined,
          actor_name: null,
        })
        created.push({
          id: result.ticket.id,
          title: result.ticket.title,
          order_number: result.ticket.order_number,
          category: result.ticket.category,
        })
      } catch (err) {
        errors.push({ row: ticket.line, reason: err instanceof Error ? err.message : '등록하지 못했습니다' })
      }
    }

    const audit_id = await writeAudit(actor, {
      action: 'cs.ticket.batch',
      target_table: 'cs_tickets',
      target_id: null,
      payload: {
        source: 'web.cs_import',
        filename,
        format,
        total: rows.length,
        imported: created.length,
        failed: errors.length,
      },
    })

    return ok({
      filename,
      format,
      total: rows.length,
      imported: created.length,
      failed: errors.length,
      errors: errors.slice(0, 50),
      tickets: created,
      audit_id,
    })
  } catch (err) {
    return errorResponse(err)
  }
}
