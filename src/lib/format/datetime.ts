/**
 * 날짜·시간 표기 — **항상 Asia/Seoul(KST, +9)** 로 찍는다.
 *
 * DB 의 `timestamptz` 는 UTC 로 저장되고, 서버 컴포넌트는 UTC 런타임에서 돈다.
 * 예전 화면은 `created_at.slice(0, 10)` 로 잘라 2026-12-15T18:30Z( = 12-16 03:30 KST)
 * 주문을 "2026-12-15" 로 보여 줬다 — 하루 앞선 날짜. 여기서 한 곳에서만 포맷한다.
 */

const TIME_ZONE = 'Asia/Seoul'
const LOCALE = 'ko-KR'

function kstParts(iso: string | Date | null | undefined) {
  if (iso === null || iso === undefined || iso === '') return null
  const date = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const parts = new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
  }
}

/** 2026-12-16. 날짜만 있는 값(YYYY-MM-DD)은 그대로 돌려준다. */
export function formatDateKst(iso: string | Date | null | undefined): string {
  if (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const p = kstParts(iso)
  return p ? `${p.year}-${p.month}-${p.day}` : '—'
}

/** 2026-12-16 03:30 */
export function formatDateTimeKst(iso: string | Date | null | undefined): string {
  const p = kstParts(iso)
  return p ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` : '—'
}

/** 03:30 */
export function formatTimeKst(iso: string | Date | null | undefined): string {
  const p = kstParts(iso)
  return p ? `${p.hour}:${p.minute}` : '—'
}

/** 12-16 03:30 — 목록처럼 좁은 곳. */
export function formatMonthDayTimeKst(iso: string | Date | null | undefined): string {
  const p = kstParts(iso)
  return p ? `${p.month}-${p.day} ${p.hour}:${p.minute}` : '—'
}

/** 2026-12-16 (수) — 사람이 요일까지 볼 때. */
export function formatDateWithWeekdayKst(iso: string | Date | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return '—'
  const date = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).format(date)
}

export const KST_TIME_ZONE = TIME_ZONE

/**
 * `<input type="datetime-local">` 값 — KST 벽시계 기준 `YYYY-MM-DDTHH:mm`.
 * 예: 2026-12-19T03:30:00Z → '2026-12-19T12:30'.
 */
export function toKstDateTimeLocal(iso: string | Date | null | undefined): string {
  const p = kstParts(iso)
  return p && p.hour !== '' ? `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` : ''
}

/** datetime-local 값(KST 벽시계)을 UTC ISO 로. 비었거나 잘못된 값이면 null. */
export function kstDateTimeLocalToIso(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) return null
  const date = new Date(`${trimmed.slice(0, 16)}:00+09:00`)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
