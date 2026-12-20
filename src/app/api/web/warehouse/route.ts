import { z } from 'zod'
import { writeAudit } from '@/app/api/agent/_lib/audit'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { requireAdmin, requireSessionActor } from '../seller-accounts/_lib'

/**
 * /api/web/warehouse — 내 창고(스토어) 기본 정보.
 *
 * GET   : 창고 이름 · 주소 · 연락처 · 반품 주소
 * PATCH : 수정(대표 admin). 반품 주소는 CS 답변 초안의 반품 안내 문구에 쓰인다.
 */

const schema = z.object({
  name: z.string().trim().min(1, '창고 이름을 입력하세요').max(80).optional(),
  address: z.string().trim().max(300).nullish(),
  contact_phone: z.string().trim().max(40).nullish(),
  return_address: z.string().trim().max(300).nullish(),
})

const clean = (v: string | null | undefined) => (v === undefined ? undefined : v && v.trim() ? v.trim() : null)

export async function GET(): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    const { data, error } = await actor.supabase
      .from('warehouses')
      .select('id, name, address, contact_phone, return_address, created_at')
      .eq('id', actor.warehouseId)
      .maybeSingle()
    if (error || !data) throw new ApiError(404, 'NOT_FOUND', '창고 정보를 찾을 수 없습니다')
    return ok({ warehouse: data })
  } catch (err) {
    return errorResponse(err)
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const actor = await requireSessionActor()
    requireAdmin(actor)
    const body = await request.json().catch(() => null)
    const parsed = schema.safeParse(body ?? {})
    if (!parsed.success) {
      throw new ApiError(400, 'VALIDATION_ERROR', '창고 정보가 올바르지 않습니다', {
        fieldErrors: z.flattenError(parsed.error).fieldErrors,
      })
    }
    const p = parsed.data
    const patch: Record<string, unknown> = {}
    if (p.name !== undefined) patch.name = p.name
    if ('address' in p) patch.address = clean(p.address)
    if ('contact_phone' in p) patch.contact_phone = clean(p.contact_phone)
    if ('return_address' in p) patch.return_address = clean(p.return_address)
    if (Object.keys(patch).length === 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', '변경할 값이 없습니다')
    }

    const { data, error } = await actor.supabase
      .from('warehouses')
      .update(patch)
      .eq('id', actor.warehouseId)
      .select('id, name, address, contact_phone, return_address, created_at')
      .single()
    if (error || !data) throw new ApiError(500, 'DB_ERROR', '창고 정보를 저장하지 못했습니다')

    const audit_id = await writeAudit(actor, {
      action: 'settings.warehouse',
      target_table: 'warehouses',
      target_id: actor.warehouseId,
      payload: { changed: Object.keys(patch) },
    })

    return ok({ warehouse: data, audit_id })
  } catch (err) {
    return errorResponse(err)
  }
}
