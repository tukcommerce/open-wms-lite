// Supabase public config — values come from env only (NEXT_PUBLIC_* are inlined
// into the client bundle at build time).
//
// IMPORTANT: NEXT_PUBLIC_* are inlined ONLY via *literal*
// `process.env.NEXT_PUBLIC_FOO` access. A dynamic lookup (process.env[name]) is not
// statically analyzable, so it stays undefined on the client. Keep these literal.
//
// No hardcoded project fallback: a stale project ref/key baked into code silently
// points the app at the wrong database (this file used to fall back to a dead
// project). Set both values in .env.local (local) or in the Vercel project env;
// when they are missing the Supabase client fails loudly instead of guessing.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''

// 기본은 public 스키마 — 일반 오픈소스 설치(supabase/init.sql)는 이대로 동작한다.
// 같은 Supabase 프로젝트의 다른 스키마(예: `lite`)에 이 앱의 테이블을 따로 두고 싶을 때만
// NEXT_PUBLIC_DB_SCHEMA=lite 처럼 지정한다(공용 체험 서버는 supabase/init-lite-schema.sql + 이 값).
export const DB_SCHEMA = process.env.NEXT_PUBLIC_DB_SCHEMA || 'public'

/** supabase-js 클라이언트 옵션 — 모든 .from()/.rpc() 가 이 스키마를 바라본다. */
export const DB_OPTIONS = { schema: DB_SCHEMA } as const
