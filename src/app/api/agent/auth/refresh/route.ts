import { z } from 'zod'
import { withPublic } from '../../_lib/auth'
import { ApiError } from '../../_lib/errors'
import { ok } from '../../_lib/response'
import { createAnonClient } from '../../_lib/supabase'
import { parseBody } from '../../_lib/validate'

const schema = z.object({
  refresh_token: z.string().min(1, 'refresh_token 이 필요합니다'),
})

/** POST /api/agent/auth/refresh {refresh_token} → new token pair. */
export const POST = withPublic(async (request) => {
  const { refresh_token } = await parseBody(request, schema)

  const anon = createAnonClient()
  const { data, error } = await anon.auth.refreshSession({ refresh_token })
  if (error || !data?.session) {
    throw new ApiError(401, 'UNAUTHORIZED', 'refresh_token 이 유효하지 않거나 만료되었습니다')
  }

  const session = data.session
  return ok({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: session.expires_in,
    expires_at: session.expires_at ?? null,
    token_type: 'bearer',
  })
})
