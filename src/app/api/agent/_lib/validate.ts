import { z } from 'zod'
import { ApiError } from './errors'

function toApiError(error: z.ZodError): ApiError {
  const flat = z.flattenError(error)
  return new ApiError(400, 'VALIDATION_ERROR', '요청 값이 올바르지 않습니다', {
    formErrors: flat.formErrors,
    fieldErrors: flat.fieldErrors,
  })
}

/** Parse a JSON body against a zod schema. Empty / invalid JSON → 400. */
export async function parseBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S>> {
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', '본문은 JSON 이어야 합니다')
  }
  const result = schema.safeParse(raw)
  if (!result.success) throw toApiError(result.error)
  return result.data
}

/** Parse URL search params (as a flat object) against a zod schema. */
export function parseQuery<S extends z.ZodType>(request: Request, schema: S): z.output<S> {
  const params = Object.fromEntries(new URL(request.url).searchParams.entries())
  const result = schema.safeParse(params)
  if (!result.success) throw toApiError(result.error)
  return result.data
}

// ---- shared field schemas -------------------------------------------------

export const uuid = z.uuid({ message: 'UUID 형식이어야 합니다' })
export const positiveInt = z.coerce.number().int().positive()
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이어야 합니다')
export const boolFlag = z
  .enum(['1', '0', 'true', 'false'])
  .transform((v) => v === '1' || v === 'true')
