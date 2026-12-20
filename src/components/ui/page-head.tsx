import Link from 'next/link'
import type { ReactNode } from 'react'

export interface Crumb {
  label: string
  href?: string
}

interface PageHeadProps {
  title: string
  description?: string
  /** 상위 경로 — 예: [{label:'홈', href:'/'}, {label:'주문', href:'/orders'}] */
  crumbs?: Crumb[]
  actions?: ReactNode
}

/**
 * 화면 제목 블록 (데스크톱).
 *
 * 예전에는 상단바(TopBar)가 H1 을 그리고 화면 본문이 또 H1 을 그려 같은 이름이 두 번
 * 보였고(QA P3 #16), 화면마다 제목 크기·여백이 달랐다. 이제 **상단바는 브레드크럼만**,
 * 제목은 이 컴포넌트 한 곳에서 그린다. 모바일은 `Header` 가 짧은 제목을 맡는다.
 */
export function PageHead({ title, description, crumbs, actions }: PageHeadProps) {
  return (
    <div className="mb-6 hidden lg:block">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="현재 위치" className="mb-2 flex items-center gap-1 text-xs text-gray-500">
          {crumbs.map((crumb, index) => (
            <span key={`${crumb.label}-${index}`} className="flex items-center gap-1">
              {index > 0 && <span className="text-gray-300">/</span>}
              {crumb.href ? (
                <Link href={crumb.href} className="rounded hover:text-gray-900 hover:underline">
                  {crumb.label}
                </Link>
              ) : (
                <span className="font-medium text-gray-700">{crumb.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-gray-500">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}
