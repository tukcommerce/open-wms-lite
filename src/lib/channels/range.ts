import { toSeoulIso } from '@/lib/naver-commerce'

/**
 * 수집 조회 구간 계산 — 채널 공통 (KST 달력 날짜 기준).
 *
 * 화면·API 모두 `YYYY-MM-DD` 두 개(from·to)로 구간을 받는다. 서버가 어느
 * 타임존에서 돌든 '오늘'과 '7일 전'이 KST 기준이 되도록 여기서만 계산한다.
 */

export const SEOUL = 'Asia/Seoul'
const DAY_MS = 24 * 60 * 60 * 1000

/** 오늘 날짜(YYYY-MM-DD, KST). */
export function todayInSeoul(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SEOUL,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** 달력 날짜 이동. UTC 자정 기준으로 계산해 오프셋에 흔들리지 않게 한다. */
export function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10)
}

/** 두 날짜 사이 일수(같은 날 = 0). */
export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS)
}

export interface SyncRange {
  /** YYYY-MM-DD (Asia/Seoul). 기본 7일 전. */
  from?: string
  /** YYYY-MM-DD. 기본 오늘. to 당일 24:00 까지 포함. */
  to?: string
}

export interface WindowRange {
  from: string
  to: string
  fromIso: string
  toIso: string
}

/**
 * 조회 구간: from 00:00 KST ~ to 다음날 00:00 KST(= to 당일까지 포함).
 * 형식이 틀리거나 from > to 면 한국어 메시지로 던진다(라우트가 400 으로 바꾼다).
 */
export function syncWindowRange(range: SyncRange = {}, now = new Date()): WindowRange {
  const to = range.to ?? todayInSeoul(now)
  const from = range.from ?? shiftDay(to, -7)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new Error('INVALID_RANGE: from/to 는 YYYY-MM-DD 형식이어야 합니다')
  }
  if (new Date(`${from}T00:00:00+09:00`).getTime() > new Date(`${to}T00:00:00+09:00`).getTime()) {
    throw new Error('INVALID_RANGE: from 은 to 보다 늦을 수 없습니다')
  }
  return { from, to, fromIso: toSeoulIso(from), toIso: toSeoulIso(shiftDay(to, 1)) }
}
