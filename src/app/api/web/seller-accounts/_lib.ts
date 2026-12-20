import { ApiError } from '@/app/api/agent/_lib/errors'
import type { Actor } from '@/app/api/agent/_lib/actor'
import { currentSessionActor } from '@/lib/web-actor'
import { isSellerChannel, SELLER_CHANNEL_IDS } from '@/lib/channels/seller-accounts'
import type { SellerChannel } from '@/types/database'

/** 웹 세션 actor — 없으면 401. */
export async function requireSessionActor(): Promise<Actor> {
  const actor = await currentSessionActor()
  if (!actor) throw new ApiError(401, 'UNAUTHORIZED', '로그인이 필요합니다')
  return actor
}

/** 판매 계정 생성·수정·삭제·연결 테스트는 대표(admin)만. */
export function requireAdmin(actor: Actor): void {
  if (actor.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN_ROLE', '판매 계정 관리는 대표(admin) 권한만 가능합니다')
  }
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', 'JSON 본문이 필요합니다')
  }
}

export function parseChannel(value: unknown): SellerChannel {
  if (!isSellerChannel(value)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '채널을 선택해 주세요', {
      allowed: SELLER_CHANNEL_IDS,
    })
  }
  return value
}

export function parseAccountLabel(value: unknown): string {
  const label = typeof value === 'string' ? value.trim() : ''
  if (!label) throw new ApiError(400, 'VALIDATION_ERROR', '계정 이름(account_label)을 입력해 주세요')
  if (label.length > 80) throw new ApiError(400, 'VALIDATION_ERROR', '계정 이름은 80자까지 입력할 수 있습니다')
  return label
}

export function parseSellerId(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new ApiError(400, 'VALIDATION_ERROR', '판매자 ID는 문자열이어야 합니다')
  const trimmed = value.trim()
  if (trimmed.length > 120) throw new ApiError(400, 'VALIDATION_ERROR', '판매자 ID는 120자까지 입력할 수 있습니다')
  return trimmed || null
}

/** 만료일 — YYYY-MM-DD(그날 23:59:59 KST) 또는 ISO 일시, 빈 값은 null. */
export function parseTokenExpiresAt(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') throw new ApiError(400, 'VALIDATION_ERROR', '토큰 만료일 형식이 올바르지 않습니다')
  const trimmed = value.trim()
  if (!trimmed) return null
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59+09:00` : trimmed
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(400, 'VALIDATION_ERROR', '토큰 만료일 형식이 올바르지 않습니다(YYYY-MM-DD)')
  }
  return date.toISOString()
}

export function parseClearKeys(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new ApiError(400, 'VALIDATION_ERROR', 'clear_credentials 는 배열이어야 합니다')
  return value.filter((entry): entry is string => typeof entry === 'string').slice(0, 20)
}
