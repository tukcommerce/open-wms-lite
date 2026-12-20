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
