/**
 * 미들웨어가 검증한 로그인 사용자 id 를 서버 컴포넌트·라우트 핸들러로 넘기는 내부 헤더.
 *
 * 요청마다 미들웨어가 Supabase Auth 로 세션을 검증(`getUser`)한 뒤 이 헤더를 **덮어써**
 * 설정한다. 서버 페이지(`currentSessionActor`)는 같은 요청에서 `getUser()` 를 한 번 더
 * 호출하지 않고 이 값으로 `profiles` 만 읽는다.
 *
 * 클라이언트가 임의로 보낼 수 있는 헤더이므로, 미들웨어가 지나지 않는 경로(`/api/web` 등)에는
 * 쓰지 않고 각 라우트가 `auth.getUser()` 로 직접 검증한다.
 */
export const SESSION_USER_HEADER = 'x-wms-auth-user'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function sessionUserFromHeaderValue(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim()
  return UUID_RE.test(trimmed) ? trimmed : null
}
