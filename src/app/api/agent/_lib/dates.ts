const SEOUL = 'Asia/Seoul'
const DAY_MS = 24 * 60 * 60 * 1000

/** Today's calendar date in the warehouse timezone, as YYYY-MM-DD. */
export function todayInSeoul(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SEOUL,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** [start, end) ISO timestamps covering one Seoul calendar day. */
export function seoulDayRange(date: string): { start: string; end: string } {
  const start = new Date(`${date}T00:00:00+09:00`)
  const end = new Date(start.getTime() + DAY_MS)
  return { start: start.toISOString(), end: end.toISOString() }
}
