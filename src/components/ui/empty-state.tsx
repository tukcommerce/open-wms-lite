import Link from 'next/link'
import type { ReactNode } from 'react'

interface EmptyStateProps {
  title: string
  description?: string
  icon?: ReactNode
  action?: { href: string; label: string }
  /** 작은 카드 안(선반 배치도 등)에서 쓰는 축소판 */
  compact?: boolean
}

/** 빈 상태 — "데이터가 없습니다" 한 줄 대신 무엇이 없는지·다음에 뭘 할지 보여 준다. */
export function EmptyState({ title, description, icon, action, compact = false }: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-gray-50/60 text-center ${
        compact ? 'gap-1 p-4' : 'gap-2 px-6 py-10'
      }`}
    >
      {icon && <div className="text-gray-300">{icon}</div>}
      <p className={`font-medium text-gray-700 ${compact ? 'text-xs' : 'text-sm'}`}>{title}</p>
      {description && <p className={`text-gray-500 ${compact ? 'text-[11px]' : 'text-xs'}`}>{description}</p>}
      {action && (
        <Link
          href={action.href}
          className="mt-1 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-blue-700 ring-1 ring-blue-200 hover:bg-blue-50"
        >
          {action.label}
        </Link>
      )}
    </div>
  )
}
