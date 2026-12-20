'use client'

import { useEffect, useState } from 'react'

export type ToastTone = 'success' | 'error' | 'info'

const TONE_STYLE: Record<ToastTone, string> = {
  success: 'bg-green-600 text-white',
  error: 'bg-red-600 text-white',
  info: 'bg-gray-900 text-white',
}

/**
 * 화면 아래에서 잠깐 떠오르는 알림 — 현장 화면(검수·포장·승인·입고)의 조작 피드백.
 *
 * 폼 안의 작은 글씨만으로는 장갑 낀 손으로 연속 조작할 때 결과를 놓치기 쉬워,
 * 화면 하단(모바일 탭바 위)에 3.5초 띄운다. `role="status"` 로 스크린리더에도 알린다.
 */
export function useToast() {
  const [toast, setToast] = useState<{ message: string; tone: ToastTone; id: number } | null>(null)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  return {
    toast,
    show: (message: string, tone: ToastTone = 'success') =>
      setToast({ message, tone, id: Date.now() }),
    clear: () => setToast(null),
  }
}

export function Toast({ toast }: { toast: { message: string; tone: ToastTone } | null }) {
  if (!toast) return null
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex justify-center px-4 lg:bottom-6"
    >
      <p
        className={`max-w-md rounded-xl px-4 py-2.5 text-sm font-medium shadow-lg ${TONE_STYLE[toast.tone]}`}
      >
        {toast.message}
      </p>
    </div>
  )
}
