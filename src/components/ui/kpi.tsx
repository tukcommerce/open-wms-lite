import Link from 'next/link'
import type { ReactNode } from 'react'

type Tone = 'neutral' | 'info' | 'warn' | 'danger' | 'success'

const TONES: Record<Tone, { value: string; label: string; icon: string }> = {
  neutral: { value: 'text-gray-900', label: 'text-gray-500', icon: 'bg-gray-100 text-gray-500' },
  info: { value: 'text-blue-600', label: 'text-gray-500', icon: 'bg-blue-50 text-blue-600' },
  warn: { value: 'text-amber-600', label: 'text-gray-500', icon: 'bg-amber-50 text-amber-600' },
  danger: { value: 'text-red-600', label: 'text-gray-500', icon: 'bg-red-50 text-red-600' },
  success: { value: 'text-green-600', label: 'text-gray-500', icon: 'bg-green-50 text-green-600' },
}

interface KpiProps {
  label: string
  value: string | number
  unit?: string
  hint?: string
  tone?: Tone
  href?: string
  /** 카드 오른쪽 위 아이콘 (선택) — 현황판 KPI 카드에서 쓴다 */
  icon?: ReactNode
}

/**
 * KPI 한 칸 — 숫자를 크게, 이름을 작게, 단위·보조설명을 그 아래에.
 * 숫자와 라벨의 위계를 고정해 화면마다 폰트 크기가 달라지던 것을 없앤다.
 * 숫자는 `tabular-nums` 로 자릿수를 맞춰 옆 카드·목록과 세로줄이 흔들리지 않게 한다.
 */
export function Kpi({ label, value, unit, hint, tone = 'neutral', href, icon }: KpiProps) {
  const t = TONES[tone]
  const body = (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className={`text-2xl font-bold leading-none tracking-tight tabular-nums ${t.value}`}>
          {value}
          {unit && <span className="ml-1 text-xs font-medium text-gray-400">{unit}</span>}
        </p>
        <p className={`mt-1.5 truncate text-xs font-medium ${t.label}`}>{label}</p>
        {hint && <p className="mt-0.5 truncate text-[11px] text-gray-400">{hint}</p>}
      </div>
      {icon && (
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${t.icon}`}>{icon}</span>
      )}
    </div>
  )

  const className =
    'block h-full rounded-2xl border border-gray-200/80 bg-white p-4 shadow-sm transition hover:border-gray-300 hover:shadow'

  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  )
}
