import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: {
    default: 'Open WMS Lite — 주문 수집 + CS 반자동',
    template: '%s | Open WMS Lite',
  },
  description:
    '1인 셀러를 위한 무료 오픈소스 WMS 1단계 — 스마트스토어·카페24 주문 수집, 엑셀 일괄 업로드, CS 티켓함, 3만 원 초과 환불 승인 게이트, AI 답변 초안.',
  applicationName: 'Open WMS Lite',
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#2563eb',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body suppressHydrationWarning className="min-h-full flex flex-col bg-white text-gray-900">
        {children}
      </body>
    </html>
  );
}
