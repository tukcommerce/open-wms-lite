import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import {
  buildDuplicatesSummary,
  importOrders,
  mapRows,
  parseOrderFile,
  readTableBytes,
} from '@/lib/channels/excel-orders'
import { isChannelId, type ChannelId } from '@/lib/channels/types'
import {
  getSellerAccountMeta,
  orderChannelOfSellerChannel,
  touchSellerAccount,
} from '@/lib/channels/seller-account-store'
import { currentSessionActor } from '@/lib/web-actor'
import type { SellerChannel } from '@/types/database'

/**
 * POST /api/web/orders/import — 오픈마켓 주문 엑셀/CSV 일괄 업로드.
 *
 * 요청(둘 다 지원)
 *   - `multipart/form-data`: `file`(File), `channel`(naver|11st|esm|gmarket|auction|coupang|manual), `seller_account_id`(선택)
 *   - `application/json`: `{ channel, filename?, content }` — content 는 CSV/TSV 본문
 *
 * 응답: `{ ok: true, data: { channel, total, imported, skipped, failed, errors[], statuses, duplicates } }`
 *
 * 같은 주문번호는 건너뛰므로 같은 파일을 두 번 올려도 중복이 생기지 않는다(멱등).
 * 지원 형식: xlsx · xls · HTML 표(확장자만 xls) · CSV/TSV/EUC-KR.
 */

const CHANNEL_MESSAGE: Record<string, string> = {
  EMPTY_FILE: '빈 파일입니다. 주문 내역을 내려받은 파일을 올려 주세요',
  FILE_TOO_LARGE: '파일이 너무 큽니다(최대 5MB). 기간을 나눠 올려 주세요',
  TOO_MANY_ROWS: '한 번에 2,000행까지 올릴 수 있습니다. 기간을 나눠 올려 주세요',
  EMPTY_TABLE: '표에서 값을 찾지 못했습니다. 주문 내역 파일인지 확인해 주세요',
  HEADER_NOT_FOUND: '주문 내역 헤더(주문번호·상품명 등)를 찾지 못했습니다. 표준 양식을 내려받아 확인해 보세요',
  INVALID_XLSX: '엑셀(xlsx) 파일을 읽지 못했습니다. 다른 이름으로 저장한 뒤 다시 올려 주세요',
  INVALID_XLS: '엑셀(xls) 파일을 읽지 못했습니다. xlsx 또는 CSV 로 저장해 다시 올려 주세요',
}

function explain(message: string): string {
  const code = message.split(':')[0]
  return CHANNEL_MESSAGE[code] ?? message
}

function readChannel(value: unknown): ChannelId {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (isChannelId(raw)) return raw
  throw new ApiError(400, 'VALIDATION_ERROR', '업로드 채널을 선택해 주세요', {
    allowed: ['naver', '11st', 'esm', 'gmarket', 'auction', 'coupang', 'manual'],
  })
}

export async function POST(request: Request): Promise<Response> {
  try {
    const actor = await currentSessionActor()
    if (!actor) throw new ApiError(401, 'UNAUTHORIZED', '로그인이 필요합니다')

    const contentType = request.headers.get('content-type') ?? ''
    let channelValue: unknown
    let sellerAccountIdValue: unknown
    let filename = 'upload'
    let bytes: Uint8Array

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData().catch(() => null)
      if (!form) throw new ApiError(400, 'VALIDATION_ERROR', '업로드 내용을 읽지 못했습니다')
      channelValue = form.get('channel')
      sellerAccountIdValue = form.get('seller_account_id')
      const file = form.get('file')
      if (!(file instanceof File)) {
        throw new ApiError(400, 'VALIDATION_ERROR', '업로드할 파일(file)이 없습니다')
      }
      filename = file.name || 'upload'
      bytes = new Uint8Array(await file.arrayBuffer())
    } else {
      const body = (await request.json().catch(() => null)) as
        | { channel?: unknown; filename?: unknown; content?: unknown; seller_account_id?: unknown }
        | null
      if (!body) throw new ApiError(400, 'VALIDATION_ERROR', 'JSON 본문이 필요합니다')
      channelValue = body.channel
      sellerAccountIdValue = body.seller_account_id
      if (typeof body.filename === 'string') filename = body.filename
      if (typeof body.content !== 'string' || body.content.trim() === '') {
        throw new ApiError(400, 'VALIDATION_ERROR', 'content(CSV 본문)가 필요합니다')
      }
      bytes = new TextEncoder().encode(body.content)
    }

    // 엑셀 업로드도 판매 계정에 귀속시킬 수 있다(ESM PLUS 등 오픈 API 가 없는 채널).
    let sellerAccountId: string | null = null
    let accountChannel: string | null = null
    const sellerAccountIdRaw =
      typeof sellerAccountIdValue === 'string' && sellerAccountIdValue.trim() !== ''
        ? sellerAccountIdValue.trim()
        : null
    if (sellerAccountIdRaw) {
      const account = await getSellerAccountMeta(actor.supabase, sellerAccountIdRaw, actor.warehouseId)
      if (!account) {
        throw new ApiError(404, 'SELLER_ACCOUNT_NOT_FOUND', '판매 계정을 찾을 수 없습니다')
      }
      if (!account.is_active) {
        throw new ApiError(400, 'VALIDATION_ERROR', '비활성화된 판매 계정입니다. 설정에서 활성화해 주세요')
      }
      sellerAccountId = account.id
      accountChannel = account.channel
    }

    const channel = readChannel(
      typeof channelValue === 'string' && channelValue.trim() !== ''
        ? channelValue
        : accountChannel
          ? orderChannelOfSellerChannel(accountChannel as SellerChannel)
          : channelValue,
    )

    if (accountChannel) {
      const accountOrderChannel = orderChannelOfSellerChannel(accountChannel as SellerChannel)
      const esmFamily = accountChannel === 'esm' && ['esm', 'gmarket', 'auction'].includes(channel)
      if (accountOrderChannel !== channel && !esmFamily) {
        throw new ApiError(400, 'VALIDATION_ERROR', '판매 계정의 채널과 업로드 채널이 다릅니다', {
          account_channel: accountChannel,
          channel,
        })
      }
    }

    let table
    try {
      readTableBytes(bytes) // 형식 판별(형식 오류를 먼저 한국어로 안내)
      table = parseOrderFile({ filename, bytes })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      throw new ApiError(400, 'IMPORT_PARSE_FAILED', explain(message))
    }

    const mapped = mapRows(table, channel)
    if (mapped.orders.length === 0) {
      return ok({
        channel,
        total: table.rows.length,
        imported: 0,
        skipped: 0,
        failed: mapped.errors.length,
        errors: mapped.errors.slice(0, 50),
        statuses: mapped.statuses,
        duplicates: buildDuplicatesSummary(mapped.fileDuplicates, []),
        format: table.format,
      })
    }

    const result = await importOrders(actor.supabase, actor.warehouseId, channel, mapped, table.rows.length, {
      sellerAccountId,
    })

    if (sellerAccountId) {
      await touchSellerAccount(actor.supabase, actor.warehouseId, sellerAccountId, {
        last_sync_at: new Date().toISOString(),
        last_error: null,
      })
    }

    const audit_id = await writeAudit(actor, {
      action: 'orders.import',
      target_table: 'orders',
      target_id: null,
      payload: {
        source: 'web.orders_import',
        filename,
        file_name: filename,
        format: table.format,
        channel,
        seller_account_id: sellerAccountId,
        total: result.total,
        imported: result.imported,
        skipped: result.skipped,
        failed: result.failed,
        errors: result.errors.slice(0, 20),
        duplicates_total: result.duplicates?.total ?? 0,
        duplicates_in_file: result.duplicates?.in_file.count ?? 0,
        duplicates_in_db: result.duplicates?.in_db.count ?? 0,
        duplicate_order_numbers: result.duplicates?.order_numbers ?? [],
      },
    })

    return ok({ ...result, format: table.format, seller_account_id: sellerAccountId, audit_id })
  } catch (err) {
    return errorResponse(err)
  }
}
