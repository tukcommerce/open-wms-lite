const variants = {
  pending: 'bg-yellow-100 text-yellow-800',
  in_progress: 'bg-blue-100 text-blue-800',
  completed: 'bg-green-100 text-green-800',
  cancelled: 'bg-gray-100 text-gray-600',
  picking: 'bg-indigo-100 text-indigo-800',
  packing: 'bg-purple-100 text-purple-800',
  shipped: 'bg-teal-100 text-teal-800',
  hold: 'bg-amber-100 text-amber-900',
  skipped: 'bg-gray-100 text-gray-500',
  urgent: 'bg-red-100 text-red-800',
  normal: 'bg-gray-100 text-gray-600',
  standard: 'bg-gray-100 text-gray-600',
  inspection: 'bg-orange-100 text-orange-800',
  damage: 'bg-red-100 text-red-800',
  holding: 'bg-purple-100 text-purple-800',
  quarantine: 'bg-yellow-100 text-yellow-800',
  edge_match: 'bg-green-100 text-green-800',
  cloud_processed: 'bg-blue-100 text-blue-800',
  manual_required: 'bg-red-100 text-red-800',
} as const

const koreanLabels: Record<string, string> = {
  pending: '대기',
  in_progress: '진행 중',
  completed: '완료',
  cancelled: '취소',
  picking: '수집 중',
  packing: '포장 중',
  shipped: '출고 완료',
  hold: '보류',
  skipped: '건너뜀',
  urgent: '긴급',
  normal: '일반',
  standard: '일반',
  inspection: '검수',
  damage: '파손',
  holding: '보류',
  quarantine: '격리',
  edge_match: '자동 통과',
  cloud_processed: '확인 필요',
  manual_required: '수동 입력',
}

interface BadgeProps {
  variant: keyof typeof variants
  label?: string
}

export function Badge({ variant, label }: BadgeProps) {
  const displayLabel = label ?? koreanLabels[variant] ?? variant.replace(/_/g, ' ')
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${variants[variant]}`}>
      {displayLabel}
    </span>
  )
}
