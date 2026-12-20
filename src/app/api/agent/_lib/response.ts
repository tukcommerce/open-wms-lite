import { ApiError } from './errors'

export type ApiOk<T> = { ok: true; data: T }
export type ApiFail = {
  ok: false
  error: { code: string; message: string; details?: unknown }
}
export type ApiEnvelope<T> = ApiOk<T> | ApiFail

export function ok<T>(data: T, status = 200): Response {
  const body: ApiOk<T> = { ok: true, data }
  return Response.json(body, { status })
}

export function fail(error: ApiError): Response {
  const body: ApiFail = {
    ok: false,
    error: {
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    },
  }
  return Response.json(body, { status: error.status })
}

/** Convert any thrown value into a JSON error response. */
export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) return fail(err)
  console.error('[agent-api] unhandled error:', err)
  return fail(new ApiError(500, 'INTERNAL_ERROR', '서버 내부 오류'))
}
