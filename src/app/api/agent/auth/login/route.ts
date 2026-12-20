import { z } from 'zod'
import { withPublic } from '../../_lib/auth'
import { ApiError } from '../../_lib/errors'
import { loadUserSummary } from '../../_lib/me'
import { allowAttempt, clearAttempts, clientKey, recordFailure } from '../../_lib/rate-limit'
import { ok } from '../../_lib/response'
import { createAgentClient, createAnonClient } from '../../_lib/supabase'
import { parseBody } from '../../_lib/validate'

const schema = z.object({
  email: z.email({ message: '이메일 형식이어야 합니다' }),
  password: z.string().min(1, '비밀번호를 입력하세요'),
})

/**
 * POST /api/agent/auth/login {email, password}
 * The app never talks to Supabase directly (architecture A), so the WMS
 * server performs the password sign-in and hands back the session tokens.
 */
export const POST = withPublic(async (request) => {
  const { email, password } = await parseBody(request, schema)
  const key = clientKey(request, email)

  if (!allowAttempt(key)) {
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', '로그인 시도가 너무 많습니다. 15분 후 다시 시도하세요')
  }

  const anon = createAnonClient()
  const { data, error } = await anon.auth.signInWithPassword({ email, password })
  if (error || !data?.session) {
    recordFailure(key)
    throw new ApiError(401, 'INVALID_CREDENTIALS', '이메일 또는 비밀번호가 올바르지 않습니다')
  }
  clearAttempts(key)

  const session = data.session
  const user = await loadUserSummary(createAgentClient(session.access_token), session.user.id)

  return ok({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: session.expires_in,
    expires_at: session.expires_at ?? null,
    token_type: 'bearer',
    user,
  })
})
