import { z } from 'zod'
import type { Actor } from '@/app/api/agent/_lib/actor'
import { ApiError } from '@/app/api/agent/_lib/errors'
import { currentSessionActor } from '@/lib/web-actor'

/**
 * CS 웹 API 공통 — 쿠키 세션 확인 · JSON 본문 읽기 · uuid 검증.
 *
 * 다른 `/api/web/*` 라우트와 같은 규칙이다: 인증은 쿠키 세션, 창고는
 * `profiles.warehouse_id` 로 고정, 성공/실패 봉투는 `{ ok, data } / { ok:false, error }`.
 */

export async function requireCsActor(): Promise<Actor> {
  const actor = await currentSessionActor()
  if (!actor) throw new ApiError(401, 'UNAUTHORIZED', '로그인이 필요합니다')
  return actor
}

export async function readCsJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', 'JSON 본문이 필요합니다')
  }
}

export function parseCsBody<S extends z.ZodType>(schema: S, body: unknown, message = '요청 값이 올바르지 않습니다'): z.output<S> {
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new ApiError(400, 'VALIDATION_ERROR', message, {
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
      formErrors: z.flattenError(parsed.error).formErrors,
    })
  }
  return parsed.data
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function assertCsId(id: string, name = 'id'): string {
  if (!UUID_RE.test(id)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${name} 는 UUID 형식이어야 합니다`, { [name]: id })
  }
  return id
}
