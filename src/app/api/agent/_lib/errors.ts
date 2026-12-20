export type AgentErrorCode =
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'TOO_MANY_ATTEMPTS'
  | 'PROFILE_NOT_FOUND'
  | 'NO_WAREHOUSE'
  | 'FORBIDDEN_WAREHOUSE'
  | 'FORBIDDEN_ROLE'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'ORDER_NOT_FOUND'
  | 'ORDER_ITEM_NOT_FOUND'
  | 'INVALID_TRANSITION'
  | 'HOLD_NOT_ALLOWED'
  | 'NOT_HELD'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IDEMPOTENCY_IN_PROGRESS'
  | 'APPROVAL_NOT_FOUND'
  | 'APPROVAL_EXPIRED'
  | 'APPROVAL_ALREADY_DECIDED'
  | 'APPROVAL_ALREADY_PENDING'
  | 'APPROVAL_EXECUTION_FAILED'
  | 'SELF_APPROVAL'
  | 'SERVICE_CANNOT_APPROVE'
  | 'FORBIDDEN_APPROVER'
  | 'CS_TICKET_NOT_FOUND'
  | 'CS_APPROVAL_REQUIRED'
  | 'CS_ACTION_NO_ORDER'
  | 'CS_ACTION_NOT_ALLOWED'
  | 'CHANNEL_NOT_CONFIGURED'
  | 'CONFIG_ERROR'
  | 'CHANNEL_NOT_IMPLEMENTED'
  | 'INVALID_RANGE'
  | 'IMPORT_PARSE_FAILED'
  | 'SELLER_ACCOUNT_NOT_FOUND'
  | 'SELLER_ACCOUNT_DUPLICATE'
  | 'DB_ERROR'
  | 'MIGRATION_REQUIRED'
  | 'INTERNAL_ERROR'

/**
 * Error that maps directly to an HTTP response.
 * Thrown anywhere inside a handler; the wrapper turns it into
 * `{ ok: false, error: { code, message, details? } }`.
 */
export class ApiError extends Error {
  readonly status: number
  readonly code: AgentErrorCode
  readonly details?: unknown

  constructor(status: number, code: AgentErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export const unauthorized = (message = '인증이 필요합니다') => new ApiError(401, 'UNAUTHORIZED', message)

export const forbiddenWarehouse = () =>
  new ApiError(403, 'FORBIDDEN_WAREHOUSE', '다른 창고의 자원에는 접근할 수 없습니다')

export const notFound = (code: AgentErrorCode, message: string) => new ApiError(404, code, message)

export const conflict = (code: AgentErrorCode, message: string, details?: unknown) =>
  new ApiError(409, code, message, details)

/** 새 칼럼이 없을 때(마이그레이션 전). */
export function isMissingColumn(error: { message: string; code?: string } | null): boolean {
  return (
    !!error &&
    (error.code === '42703' || error.code === 'PGRST204' || /column .* does not exist/i.test(error.message))
  )
}

/** 테이블이 없을 때(supabase/init.sql 미적용). */
export function isMissingRelation(error: { message: string; code?: string } | null): boolean {
  return (
    !!error &&
    (error.code === '42P01' ||
      error.code === 'PGRST205' ||
      /relation .* does not exist|could not find the table/i.test(error.message))
  )
}

/**
 * Wrap a Supabase/PostgREST error object into an ApiError (500).
 * The database message is logged server-side only — it is not echoed to clients.
 */
export function dbError(context: string, error: { message: string; code?: string } | null): ApiError {
  if (error) {
    console.error(`[agent-api] ${context} 실패:`, error.message, error.code ? `(code ${error.code})` : '')
  }
  return new ApiError(500, 'DB_ERROR', `${context} 실패`)
}

export function migrationRequired(what: string): ApiError {
  return new ApiError(
    503,
    'MIGRATION_REQUIRED',
    `${what} 기능을 쓰려면 Supabase SQL Editor 에서 supabase/init.sql 을 먼저 실행해야 합니다`,
  )
}
