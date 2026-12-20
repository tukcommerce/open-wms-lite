/**
 * 사이드바·모바일 하단 탭의 활성 판정.
 *
 * 메뉴 하나가 옛 경로까지 묶어 활성 표시할 수 있다(`match`, 예: 출고 ← /packing).
 * `href === '/'`(현황판)는 기본적으로 정확히 `/` 에서만 활성이지만, `match` 를 주면
 * (현황판 ← `/approvals`, `/calendar`) 그 경로에서도 현황판 메뉴를 활성 표시한다.
 * 순수 함수로 두어 `/packing` 에서 출고 메뉴가 켜지는지 테스트로 고정한다.
 */
export function isPathActive(pathname: string, href: string, match?: string[]): boolean {
  if (href === '/' && !match) return pathname === '/'
  const prefixes = match ?? [href]
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(prefix + '/'))
}
