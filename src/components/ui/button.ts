/**
 * 버튼 클래스 — 크기·색·비활성 표현을 한 곳에.
 *
 * 현장 화면(검수·포장·승인)은 장갑 낀 손으로 누르므로 기본 높이를 44px(min-h-11)로
 * 두고, 비활성일 때는 회색 배경 + `cursor-not-allowed` + `title` 안내를 같이 쓴다.
 */

const base =
  'inline-flex items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed'

export const btn = {
  primary: `${base} min-h-11 bg-blue-600 px-4 text-white hover:bg-blue-700 disabled:bg-gray-200 disabled:text-gray-500`,
  dark: `${base} min-h-11 bg-gray-900 px-4 text-white hover:bg-gray-800 disabled:bg-gray-200 disabled:text-gray-500`,
  secondary: `${base} min-h-11 border border-gray-300 bg-white px-4 text-gray-700 hover:bg-gray-50 disabled:border-gray-200 disabled:text-gray-400`,
  danger: `${base} min-h-11 bg-red-600 px-4 text-white hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-500`,
  warn: `${base} min-h-11 bg-amber-600 px-4 text-white hover:bg-amber-700 disabled:bg-gray-200 disabled:text-gray-500`,
  success: `${base} min-h-11 bg-green-600 px-4 text-white hover:bg-green-700 disabled:bg-gray-200 disabled:text-gray-500`,
  ghost: `${base} min-h-9 px-3 text-gray-600 hover:bg-gray-100 disabled:text-gray-300`,
  small: `${base} min-h-9 px-3 text-xs`,
} as const

/** 비활성 사유 툴팁 — `disabled` 인 버튼에 붙인다. */
export function disabledHint(reason: string | null): { title?: string } {
  return reason ? { title: reason } : {}
}
