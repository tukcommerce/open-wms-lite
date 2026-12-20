import type { MetadataRoute } from 'next'

/** 소개 페이지(/)·체험(/demo)은 열고, 로그인 후 업무 화면은 검색엔진에 노출하지 않는다. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: ['/', '/demo', '/login'], disallow: ['/today', '/orders', '/cs', '/settings', '/api', '/auth'] }],
  }
}
