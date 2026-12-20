import Link from 'next/link'
import { COMMUNITY_URL, GITHUB_URL, STAGES_NOTICE } from '@/lib/site'

/**
 * 첫 화면 — 로그인 없이 누구나 보는 소개 페이지.
 * 로그인한 사람은 미들웨어가 `/today`(오늘 할 일)로 보낸다.
 */
export const metadata = { title: '주문 수집 + CS 반자동 오픈소스' }

const FEATURES = [
  {
    badge: '01',
    title: '오늘 할 일',
    desc: '승인 대기·마감 임박 CS·보류 주문을 한 화면에 모아 오늘 처리할 일만 보여 줍니다.',
  },
  {
    badge: '02',
    title: '주문 수집',
    desc: '스마트스토어·카페24 API 동기화, 11번가·ESM·쿠팡·표준 양식 엑셀/CSV 일괄 업로드. 같은 주문번호는 자동으로 건너뜁니다.',
  },
  {
    badge: '03',
    title: 'CS 관리',
    desc: 'CS 티켓함, 마감 시계, 발송보류·보류해제, 문의 일괄 가져오기, AI 답변 초안, 3만 원 초과 환불 승인 게이트.',
  },
  {
    badge: '04',
    title: '설정',
    desc: '내 스토어(판매 계정) 관리, AI 비서 연결 토큰 발급, 창고·반품 주소, AI 답변 키 상태.',
  },
]

const STEPS = [
  {
    step: '①',
    title: 'Supabase 무료로 만들기',
    desc: 'supabase.com 에서 프로젝트 하나를 만들고, supabase/init.sql 한 파일을 SQL Editor 에 붙여 넣어 한 번 실행합니다.',
  },
  {
    step: '②',
    title: 'Vercel Deploy 버튼 클릭',
    desc: '저장소를 Vercel 로 가져와 Supabase 주소·키 3개만 넣으면 배포 끝. 무료 도메인이 나옵니다.',
  },
  {
    step: '③',
    title: '내 AI 비서에게 초대장 문장 맡기기',
    desc: '설정 → 내 AI 비서 연결에서 토큰을 발급하고 초대장 문장을 복사해 피클·클로드 등 내 AI 비서에게 붙여넣으면 연결 완료.',
  },
]

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">W</span>
            <span className="text-base font-bold tracking-tight text-gray-900">Open WMS Lite</span>
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-200">1단계 · 무료 오픈소스</span>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100">
              로그인
            </Link>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 sm:inline-flex"
            >
              GitHub
            </a>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="bg-white">
          <div className="mx-auto max-w-5xl px-4 pb-16 pt-14 text-center sm:px-6 sm:pt-20">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-700">
              셀러를 위한 무료 오픈소스 · Open WMS 1단계
            </p>
            <h1 className="mx-auto mt-5 max-w-3xl text-3xl font-extrabold leading-tight tracking-tight text-gray-900 sm:text-5xl">
              주문 수집과 CS 답변,
              <br className="hidden sm:block" /> 엑셀 대신 <span className="text-blue-600">내 서버</span>에서 자동으로
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-gray-600 sm:text-lg">
              스마트스토어·카페24 주문을 모으고, CS 티켓을 한 곳에서 처리하고, AI 답변 초안과
              <strong className="font-semibold text-gray-800"> 3만 원 초과 환불 승인 게이트</strong>까지.
              비개발자도 10분이면 내 인스턴스를 띄웁니다.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/demo"
                className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-blue-600 px-6 text-base font-bold text-white shadow-sm transition hover:bg-blue-700 sm:w-auto"
              >
                로그인 없이 3분 체험하기
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-gray-300 bg-white px-6 text-base font-semibold text-gray-800 hover:bg-gray-50 sm:w-auto"
              >
                내 서버로 시작하기 (회원가입)
              </Link>
            </div>
            <p className="mt-3 text-xs text-gray-500">체험은 브라우저 안에서만 동작하며 아무것도 저장되지 않습니다.</p>

            <div className="mx-auto mt-12 grid max-w-2xl grid-cols-3 gap-3 text-left">
              {[
                ['10건', '샘플 주문으로 조회·검색'],
                ['5건', '샘플 CS 티켓으로 처리 체험'],
                ['0원', '무료 오픈소스(MIT)'],
              ].map(([value, label]) => (
                <div key={label} className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                  <p className="text-xl font-bold text-gray-900">{value}</p>
                  <p className="mt-1 text-xs text-gray-600">{label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
          <h2 className="text-center text-2xl font-bold tracking-tight text-gray-900">메뉴는 딱 4개</h2>
          <p className="mt-2 text-center text-sm text-gray-600">1단계에 필요한 것만 남기고 군더더기를 덜어냈습니다.</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold text-blue-700">
                  {feature.badge}
                </span>
                <h3 className="mt-3 text-lg font-bold text-gray-900">{feature.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{feature.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Install */}
        <section className="border-y border-gray-200 bg-white">
          <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
            <h2 className="text-center text-2xl font-bold tracking-tight text-gray-900">첫 설치 10분 키트</h2>
            <p className="mt-2 text-center text-sm text-gray-600">SQL 파일 하나, Deploy 버튼 한 번, 초대장 문장 한 줄.</p>
            <ol className="mt-8 grid gap-4 sm:grid-cols-3">
              {STEPS.map((item) => (
                <li key={item.step} className="rounded-2xl border border-gray-200 bg-gray-50 p-5">
                  <p className="text-2xl font-bold text-blue-600">{item.step}</p>
                  <h3 className="mt-2 font-bold text-gray-900">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{item.desc}</p>
                </li>
              ))}
            </ol>
            <div className="mt-8 text-center">
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-gray-900 px-5 text-sm font-semibold text-white hover:bg-gray-800"
              >
                README · 설치 안내 보기 (GitHub)
              </a>
            </div>
          </div>
        </section>

        {/* Community */}
        <section className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
          <div className="rounded-3xl border border-blue-200 bg-blue-50 p-6 sm:p-8">
            <h2 className="text-xl font-bold text-gray-900">2~8단계는 오픈 WMS 커뮤니티에서 이어집니다</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-700">{STAGES_NOTICE}</p>
            <p className="mt-1 text-sm text-gray-700">
              재고·LOT·로케이션·입고 ASN, 피킹리스트, 포장검수 OCR, 송장 출력, 정산·광고 자동화 같은 다음 단계는
              단계별 스터디·컨설팅에서 다룹니다.
            </p>
            <a
              href={COMMUNITY_URL}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              오픈 WMS 커뮤니티 둘러보기 →
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-2 px-4 py-8 text-center text-xs text-gray-500 sm:px-6">
          <p>Open WMS Lite · MIT License · 1단계(주문 수집 + 단순 CS 반자동) 무료 오픈소스</p>
          <p>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="underline hover:text-gray-700">
              github.com/tukcommerce/open-wms-lite
            </a>
            {' · '}
            <a href={COMMUNITY_URL} target="_blank" rel="noreferrer" className="underline hover:text-gray-700">
              open-wms-community.vercel.app
            </a>
          </p>
        </div>
      </footer>
    </div>
  )
}
