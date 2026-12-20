# Open WMS Lite — 1단계: 주문 수집 + CS 반자동 (무료 오픈소스)

1인 셀러를 위한 **무료 오픈소스 WMS 1단계**입니다.
스마트스토어·카페24 주문을 모으고, 오픈마켓 주문 엑셀을 한 번에 올리고,
CS 티켓을 한 곳에서 처리하고, **AI 답변 초안**과 **3만 원 초과 환불 승인 게이트**까지 한 화면에서 다룹니다.

- 🧪 **로그인 없이 3분 체험**: 배포 후 `https://<내 주소>/demo` (첫 화면·로그인 화면에 버튼이 있습니다)
- 🌐 라이브 예시: 커뮤니티 [open-wms-community.vercel.app](https://open-wms-community.vercel.app)
- 📄 라이선스: MIT
- 🤝 **2~8단계(재고·패킹·송장·광고 자동화)는 오픈 WMS 커뮤니티에서 단계별 스터디로 이어집니다.**

---

## 무엇이 되나요? (메뉴 딱 4개)

| 메뉴 | 내용 |
| --- | --- |
| **오늘 할 일** (`/today`) | 승인 대기 카드 · 마감 임박/초과 CS · 보류 주문 · 오늘 들어온 주문 요약 |
| **주문 수집** (`/orders`) | 스마트스토어·카페24 API 동기화, 11번가·ESM PLUS·쿠팡·스마트스토어·표준 양식 **엑셀/CSV 일괄 업로드**, 주문번호 멱등(중복 방지), 보류/보류해제 요청 |
| **CS 관리** (`/cs`) | CS 티켓함(분류 8종·상태·우선순위), 마감 시계, 3만 원 초과 환불 승인 게이트, 빠른 조치(발송보류/보류해제/취소·환불 메모), **문의 일괄 가져오기**(엑셀/CSV), **AI 답변 초안**(실LLM 또는 8종 유형 템플릿) |
| **설정** (`/settings`) | 내 스토어(판매 계정) 관리, 내 AI 비서 연결 토큰(`vwms_…`) 발급·폐기, 창고·반품 주소, AI 답변 엔진 상태 |

### 무료(1단계) / 유료(2~8단계) 경계

- **무료 오픈소스**: 주문 수집 + 단순 CS 반자동(이 저장소의 전부).
- **2~8단계**: 대시보드 고도화, 재고/LOT/로케이션/입고 ASN, 피킹리스트 PDF, 포장검수 OCR, 송장출력/택배사 API, 정산·비용, 상세페이지, 콘텐츠, 광고 자동화 → 오픈 WMS 커뮤니티의 단계별 스터디/컨설팅에서 다룹니다.
  이 저장소는 정책에 맞춰 2~8단계 전용 페이지·API·MCP 도구를 과감히 덜어냈습니다.

---

## 첫 설치 10분 키트 — 3단계

### ① Supabase 무료로 만들기 & `supabase/init.sql` 한 번 복붙 실행

1. [supabase.com](https://supabase.com) → **New project** (무료 플랜 OK) → 프로젝트를 만듭니다.
2. 왼쪽 **SQL Editor → New query** → 이 저장소의 [`supabase/init.sql`](./supabase/init.sql) 전체를 붙여 넣고 **Run**.
   - 테이블 13개 · 인덱스 · RLS · 권한 · 회원가입 트리거가 한 번에 만들어집니다(여러 번 실행해도 안전).
   - **회원가입 트리거**가 프로필 + 기본 창고(「내 첫 스토어 창고」) + 대표(admin) 권한을 자동으로 만들어 줍니다.
     (혹시 가입 트리거 전에 만든 계정이 있어도 첫 로그인 때 자동으로 보정됩니다.)
3. **Authentication → Providers → Email** 이 켜져 있는지 확인합니다.
   - **Authentication → URL Configuration**
     - `Site URL`: `https://<배포 도메인>` (로컬은 `http://localhost:3000`)
     - `Redirect URLs`: `https://<배포 도메인>/auth/callback`, `http://localhost:3000/auth/callback` 추가
   - 빠른 시작을 원하면 `Authentication → Sign In / Providers → Email → Confirm email` 을 끄면 가입 즉시 로그인됩니다.
4. **Project Settings → API** 에서 세 값 복사: `Project URL` · `anon public` · `service_role`.

> **같은 Supabase 프로젝트를 다른 앱과 함께 쓴다면** — 이 저장소의 `supabase/init-lite-schema.sql` 을 실행해 `lite` 스키마에 분리하고, 환경변수 `NEXT_PUBLIC_DB_SCHEMA=lite` 와 **Project Settings → Data API → Exposed schemas** 의 `lite` 추가만 하면 됩니다. (이 변형은 `auth.users` 트리거를 걸지 않고, 로그인 때 `lite.ensure_user_workspace()` 가 프로필·기본 창고를 자동 생성합니다.)

### ② Vercel Deploy 버튼 클릭

아래 버튼으로 저장소를 Vercel 로 가져오고, 위에서 복사한 3개 값을 환경변수에 넣으면 배포 끝입니다.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Ftukcommerce%2Fopen-wms-lite&env=NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY,SUPABASE_SERVICE_ROLE_KEY,GROQ_API_KEY&envDescription=NEXT_PUBLIC_SUPABASE_URL%2C%20NEXT_PUBLIC_SUPABASE_ANON_KEY%2C%20SUPABASE_SERVICE_ROLE_KEY%20%ED%95%84%EC%88%98%20%2F%20GROQ_API_KEY%20%EC%84%A0%ED%83%9D&envLink=https%3A%2F%2Fgithub.com%2Ftukcommerce%2Fopen-wms-lite%23환경변수)

또는 Vercel 대시보드 → **Add New → Project** → 이 저장소를 Import → Framework 는 Next.js 자동 인식 → 환경변수 입력 → **Deploy**.

배포가 끝나면:
1. Supabase **URL Configuration** 의 `Site URL`·`Redirect URLs` 에 실제 도메인(`https://<프로젝트>.vercel.app`)을 반영합니다.
2. `https://<도메인>/api/health` 가 `{"ok":true,…,"configured":{"supabase":true,"service_role":true,…}}` 인지 확인합니다.
3. `https://<도메인>/demo` 에서 로그인 없이 3분 체험을 해 보고, `/login` 에서 **회원가입** → 가입 즉시 「내 첫 스토어 창고」와 함께 시작됩니다.

### ③ 내 AI 비서에게 초대장 문장 복사해서 맡기기

1. 화면 **설정 → 2. 내 AI 비서 연결**에서 토큰 이름을 넣고 **토큰 발급**.
2. 화면에 나오는 **초대장 문장**(토큰·서버 주소·규칙)을 복사합니다.
3. 피클·클로드·커서 같은 내 AI 비서 채팅창에 그대로 붙여넣으면 연결 끝.
   - REST API 전체 계약: [`docs/agent-api.md`](./docs/agent-api.md)
   - MCP 서버(클로드 데스크톱 등): [`mcp/README.md`](./mcp/README.md)

> 규칙: AI 초안은 **저장만** 하고 자동 발송하지 않습니다. **3만 원 초과 환불·예외 보상은 대표(admin)가 승인 카드에서 승인**해야 완료됩니다. 에이전트 토큰은 승인 결정을 할 수 없습니다.

---

## 환경변수

`.env.example` 을 복사해 `.env.local` 로 쓰면 됩니다.

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | ✔ | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✔ | anon public 키 (브라우저 공개 값) |
| `SUPABASE_SERVICE_ROLE_KEY` | ✔ | **서버 전용.** 판매 계정 자격 증명 저장·조회, 에이전트 토큰 인증 |
| `NEXT_PUBLIC_DB_SCHEMA` | 선택 | Supabase 스키마 이름 (기본 `public`). 한 프로젝트를 다른 앱과 함께 쓸 때 `lite` 처럼 분리합니다 (`supabase/init-lite-schema.sql`) |
| `GROQ_API_KEY` | 선택 | 있으면 AI 답변 초안에 Groq LLM 사용 ([무료 키 발급](https://console.groq.com/keys)) |
| `OPENAI_API_KEY` | 선택 | 있으면 OpenAI LLM 사용. 둘 다 없으면 8종 유형별 템플릿으로 초안을 만듭니다 |
| `AI_MODEL` | 선택 | 모델 변경 (기본: groq=`llama-3.3-70b-versatile`, openai=`gpt-4o-mini`) |
| `NAVER_CLIENT_ID` / `NAVER_CLIENT_SECRET` | 선택 | 판매 계정을 화면에서 등록하지 않고 환경변수 한 벌로 스마트스토어를 수집할 때 |
| `CAFE24_MALL_ID` / `CAFE24_ACCESS_TOKEN` | 선택 | 위와 같음 — 카페24 |
| `NEXT_PUBLIC_SITE_URL` | 선택 | 초대장 문장·문서 링크에 쓰는 공개 주소 (비우면 요청 호스트 사용) |

> Supabase 값이 비어 있어도 `npm run build` 와 `/`, `/login`, `/demo` 의 정적 화면은 렌더됩니다. 로그인 이후 기능은 Supabase 설정이 필요합니다.

---

## 로컬에서 실행하기

```bash
cp .env.example .env.local   # 값 채우기
npm install
npm run dev                  # http://localhost:3000
```

검증 명령:

```bash
npx tsc --noEmit     # 타입 검사
npm test             # 핵심 유닛 테스트 (vitest)
npm run build        # 프로덕션 빌드
npm run lint
```

---

## 주문 수집 방법

| 채널 | 방법 |
| --- | --- |
| 스마트스토어 | **API 동기화** — 설정 → 내 스토어에 `Client ID`·`Client Secret` 등록 (또는 환경변수). 네이버 커머스API |
| 카페24 | **API 동기화** — 설정 → 내 스토어에 `Mall ID`·`Access Token` 등록. Admin API(`mall.read_order` 권한 필요) |
| 11번가 · ESM PLUS(지마켓·옥션) · 쿠팡 · 스마트스토어 | **엑셀/CSV 일괄 업로드** — 셀러오피스에서 내려받은 파일 그대로 업로드 (xlsx · xls · HTML 표 · CSV/TSV/EUC-KR) |
| 직접 등록 | 표준 양식 CSV — 주문 수집 → 엑셀 탭에서 "표준 양식(샘플 CSV) 내려받기" |

- **멱등**: 같은 창고의 같은 주문번호는 한 번만 들어갑니다(DB 유니크 인덱스 + 코드 건너뛰기). 같은 파일을 두 번 올려도 중복이 생기지 않고, 중복 주문번호 목록을 알려 줍니다.
- **판매 계정(다계정)**: 스마트스토어 여러 개, ESM 여러 개를 계정별로 등록해 주문을 귀속시킬 수 있습니다. 자격 증명은 서버 전용 칼럼에만 저장하고 화면에는 마스킹(`••••••••1234`)만 보입니다.

## CS 관리 흐름

1. 문의가 들어오면 **CS 관리 → + 신규 상담** (한 건 빠른 등록) 또는 **문의 일괄 가져오기**(엑셀/CSV).
2. 분류 8종(배송문의·반품·교환·환불·상품문의·파손오배송·취소·기타)과 우선순위에 따라 **응답 마감 시각**이 자동 설정됩니다(긴급 4h·높음 8h·보통 24h·낮음 48h).
3. 티켓 상세에서 **상태 변경 · 빠른 조치(발송보류 / 보류해제 요청 / 취소·환불 메모) · 주문 연결 · 타임라인 메모**.
4. **AI 답변 초안 생성** — 주문 상태·송장·상품을 근거로 초안을 만들고 복사합니다. 자동 발송은 없습니다.
5. **3만 원 초과 환불**: `환불 승인 요청` → 승인 카드(`cs_refund`) 생성 → **오늘 할 일**의 승인 대기에서 대표가 승인 → 티켓이 완료되고 `returns` 기록이 연결됩니다. 승인 없이 완료로 바꾸려 하면 `409 CS_APPROVAL_REQUIRED` 로 막힙니다.
6. **보류해제**도 승인 카드(`hold_release`)로 요청하고 승인 시 원래 상태로 복귀합니다.

## AI 에이전트·AI 비서 연결

- 설정 화면에서 토큰(`vwms_…`)을 발급하면 그 토큰으로 `/api/agent/*` REST API 를 호출할 수 있습니다.
- `GET /api/agent/orders`, `POST /api/agent/orders/sync`, `POST /api/agent/orders/hold`, `GET/POST /api/agent/cs/tickets`, `GET/PATCH /api/agent/cs/tickets/{id}`, `POST /api/agent/cs/draft`, `GET/POST /api/agent/approvals`, `POST /api/agent/approvals/{id}/decide` 등.
- 경량 MCP 서버 [`mcp/server.mjs`](./mcp/server.mjs) 는 의존성 없이(Node 18+) `OPEN_WMS_URL`·`OPEN_WMS_TOKEN` 만으로 동작합니다.
- 전체 문서: [`docs/agent-api.md`](./docs/agent-api.md) · [`mcp/README.md`](./mcp/README.md)

## 폴더 구조

```
open-wms-lite/
├─ supabase/init.sql            # 통합 SQL 한 파일 (public 스키마 · 테이블·RLS·회원가입 트리거·권한)
├─ supabase/init-lite-schema.sql # 같은 내용을 `lite` 스키마에 분리 (여러 앱이 한 Supabase 프로젝트를 쓸 때)
├─ src/app/
│  ├─ page.tsx                  # 첫 화면(소개) — 로그인 없이 "3분 체험하기" 버튼
│  ├─ demo/page.tsx             # 로그인 없는 /demo 3분 체험 (샘플 주문 10건·CS 5건)
│  ├─ (auth)/login · reset-password
│  ├─ (main)/today · orders · orders/[id] · cs · cs/new · cs/import · cs/[id] · settings
│  └─ api/
│     ├─ agent/*                # AI 에이전트용 REST API (Bearer 토큰)
│     ├─ web/*                  # 화면용 API (쿠키 세션)
│     ├─ onboarding · health
├─ src/lib/                     # 채널 수집(naver·cafe24·excel), 파서, CS 상수·초안, supabase
├─ src/components/              # UI (승인 대기 큐, 레이아웃, 공통 컴포넌트)
├─ docs/agent-api.md            # Agent API 문서
├─ mcp/                         # 경량 MCP 서버(stdio, 의존성 없음)
├─ tests/                       # 핵심 유닛 테스트 (vitest)
└─ .env.example · LICENSE (MIT) · vercel.json
```

## 라이선스

[MIT](./LICENSE) — 자유롭게 내 가게에 맞게 고쳐 쓰세요. 2~8단계 기능은 [오픈 WMS 커뮤니티](https://open-wms-community.vercel.app)에서 이어집니다.
