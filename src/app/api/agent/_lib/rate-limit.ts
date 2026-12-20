/**
 * Tiny in-memory sliding-window limiter for the login endpoint.
 * Per serverless instance only (Vercel) — good enough to blunt brute force
 * from one client, not a substitute for Supabase Auth's own limits.
 */
const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 10

const attempts = new Map<string, number[]>()

export function clientKey(request: Request, email: string): string {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  return `${ip}|${email.toLowerCase()}`
}

/** Returns true when the key is still allowed to attempt a login. */
export function allowAttempt(key: string, now = Date.now()): boolean {
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < WINDOW_MS)
  attempts.set(key, recent)
  return recent.length < MAX_ATTEMPTS
}

export function recordFailure(key: string, now = Date.now()): void {
  attempts.set(key, [...(attempts.get(key) ?? []), now])
}

export function clearAttempts(key: string): void {
  attempts.delete(key)
}

/** Test hook. */
export function resetRateLimiter(): void {
  attempts.clear()
}
