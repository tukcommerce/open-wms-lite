/**
 * 로그인 없이 열려 있어야 하는 **정적 메타 파일**.
 *
 * 프록시(middleware)는 비로그인 요청을 전부 `/login` 으로 돌린다. 그런데 브라우저와
 * 크롤러가 로그인 전에 먼저 찾는 파일(웹 앱 매니페스트·robots·sitemap·파비콘·서비스
 * 워커)까지 리다이렉트되면 PWA 설치·검색 노출·아이콘이 조용히 깨진다(2026-12-17
 * 제미나이 검토 Major).
 *
 * 규칙
 *   - `/manifest.webmanifest`·`/manifest.json` — Next `app/manifest.ts` 가 만드는 주소
 *   - `/robots.txt`·`/sitemap.xml` — 크롤러
 *   - `/favicon.ico`·`/icons/**`·`/apple-touch-icon*` — 아이콘
 *   - `/sw.js` — 검수 PWA 서비스 워커(public/sw.js)
 *   - 확장자가 붙은 경로 일반 — 정적 파일 요청이므로 앱 라우트가 아니다(404 면 404).
 *
 * 앱 화면 경로는 확장자가 없으므로 이 규칙에 걸리지 않는다 — 비로그인 화면 요청은
 * 여전히 `/login` 으로 보낸다.
 */

/** 확장자로 끝나는 마지막 조각 — `/sw.js`, `/manifest.webmanifest`, `/robots.txt`. */
const FILE_EXTENSION = /\.[a-z0-9]{2,12}$/i

/** 명시 목록(확장자 규칙에 안 걸리는 것들 — 혹시 모를 변형 포함). */
const EXACT_PATHS = new Set([
  '/manifest.webmanifest',
  '/manifest.json',
  '/manifest',
  '/robots.txt',
  '/sitemap.xml',
  '/sitemap-0.xml',
  '/favicon.ico',
  '/browserconfig.xml',
])

const PREFIXES = ['/icons/', '/.well-known/', '/apple-touch-icon']

export function isPublicAssetPath(pathname: string): boolean {
  if (!pathname) return false
  if (EXACT_PATHS.has(pathname)) return true
  if (PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true
  const last = pathname.split('/').filter(Boolean).pop() ?? ''
  return FILE_EXTENSION.test(last)
}
