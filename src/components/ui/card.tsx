import type { ReactNode } from 'react'

interface CardProps {
  title?: string
  description?: string
  actions?: ReactNode
  children: ReactNode
  /** 본문 패딩 없이(표를 꽉 채울 때) */
  flush?: boolean
  className?: string
}

/**
 * 공통 카드 — 여백·테두리·그림자를 한 곳에서 정한다.
 * 화면마다 `rounded-lg`/`rounded-xl`, `border-gray-200`/`border-gray-100` 이 섞여
 * 들쭉날쭉하던 것을 이 컴포넌트로 통일한다.
 */
export function Card({ title, description, actions, children, flush = false, className = '' }: CardProps) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3 sm:px-5">
          <div>
            {title && <h2 className="text-sm font-semibold text-gray-900">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-gray-500">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? '' : 'p-4 sm:p-5'}>{children}</div>
    </section>
  )
}
