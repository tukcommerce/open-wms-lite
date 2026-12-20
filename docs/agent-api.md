# Open WMS Lite Agent API (`/api/agent/*`) — 1단계 (주문 · CS)

AI 비서(피클·클로드·커서 등)와 스크립트가 이 서버의 주문·CS 기능을 호출하는 REST API입니다.
모든 응답은 같은 봉투(envelope)를 씁니다.

| 항목 | 내용 |
| --- | --- |
| Base URL | `https://<내 Open WMS Lite 주소>/api/agent` (로컬 `http://localhost:3000/api/agent`) |
| 인증 | `Authorization: Bearer <토큰>` |
| 토큰 종류 | ① **에이전트 토큰** `vwms_…` — 화면 **설정 → 내 AI 비서 연결**에서 발급. 1토큰 = 1창고, 사람 id 없음(승인 결정 불가). ② **Supabase access token** — `POST /auth/login` 으로 로그인해 받은 토큰 |
| 창고 | 토큰/프로필에 묶인 창고 하나로 고정됩니다. 요청에 `warehouse_id` 를 넣어도 무시됩니다 |
| 본문 | `Content-Type: application/json` |
| 성공 | `{ "ok": true, "data": { … } }` |
| 실패 | `{ "ok": false, "error": { "code": "…", "message": "…", "details"?: … } }` |
| 시간 | ISO 8601 (UTC). 날짜 파라미터는 `YYYY-MM-DD`, 하루 경계는 Asia/Seoul |

## 오류 코드

| HTTP | code | 뜻 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | 본문/쿼리 형식 오류. `details.fieldErrors` 에 필드별 메시지 |
| 400 | `CHANNEL_NOT_CONFIGURED` | 채널 API 자격 증명 미설정 (orders/sync) |
| 400 | `INVALID_RANGE` | from/to 날짜 형식 오류 또는 from > to |
| 400 | `CS_ACTION_NOT_ALLOWED` 와 `CS_ACTION_NO_ORDER` | CS 빠른 조치 규칙 위반 / 연결 주문 없음 |
| 401 | `UNAUTHORIZED` | 토큰 없음·만료·폐기·위조 |
| 401 | `INVALID_CREDENTIALS` | 로그인 이메일/비번 불일치 |
| 403 | `PROFILE_NOT_FOUND` `NO_WAREHOUSE` `FORBIDDEN_ROLE` `FORBIDDEN_WAREHOUSE` | 권한·창고 문제 |
| 403 | `SELF_APPROVAL` | 요청자 본인이 승인·반려 시도 (업무 분리) |
| 403 | `SERVICE_CANNOT_APPROVE` | 에이전트 토큰·서비스 토큰의 승인 결정 시도 |
| 403 | `FORBIDDEN_APPROVER` | action_type 별 승인 권한 없음 (cs_refund·cs_exception = admin 만) |
| 404 | `ORDER_NOT_FOUND` `CS_TICKET_NOT_FOUND` `APPROVAL_NOT_FOUND` `SELLER_ACCOUNT_NOT_FOUND` | 대상 없음 |
| 409 | `HOLD_NOT_ALLOWED` `NOT_HELD` | 이미 보류/출고된 주문의 보류, 보류 아닌 주문의 해제 |
| 409 | `CS_APPROVAL_REQUIRED` | 3만 원 초과 환불을 승인 카드(`cs_refund`) 승인 없이 완료(`resolved`/`closed`)로 바꾸려 함. `details.threshold` |
| 409 | `APPROVAL_EXPIRED` `APPROVAL_ALREADY_DECIDED` `APPROVAL_ALREADY_PENDING` | 승인 카드 상태 충돌 |
| 409 | `IDEMPOTENCY_KEY_REUSED` `IDEMPOTENCY_IN_PROGRESS` | 같은 멱등키로 다른 내용 / 처리 중 |
| 429 | `TOO_MANY_ATTEMPTS` | 로그인 15분 내 10회 실패 |
| 500 | `DB_ERROR` `INTERNAL_ERROR` | 서버 오류 (DB 원문은 클라이언트에 내려가지 않음) |

---

## 인증

### 1. `POST /auth/login`

```json
{ "email": "seller@example.com", "password": "••••••••" }
```

200 — `access_token` · `refresh_token` · `expires_in` · `token_type: "bearer"` · `user{ id, email, full_name, role, warehouse_id, warehouse_name }`

> 보통은 화면 설정에서 발급한 **에이전트 토큰(`vwms_…`)** 을 쓰면 로그인·갱신이 필요 없습니다. 로그인 토큰은 사람이 직접 승인할 때만 필요합니다.

### 2. `POST /auth/refresh`

```json
{ "refresh_token": "v1.MR…" }
```

### 3. `GET /me`

토큰의 사용자·창고 요약. 에이전트 토큰이면 `{ id: null, full_name: "에이전트 토큰", role: "admin", warehouse_id, warehouse_name, service_token: true }`.

---

## 주문 (1단계: 주문 수집)

### 4. `GET /orders?status=&channel=&q=&limit=&offset=`

| 파라미터 | 설명 |
| --- | --- |
| `status` | `pending` `picking` `packing` `shipped` `completed` `hold` |
| `channel` | `naver` `cafe24` `11st` `esm` `gmarket` `auction` `coupang` `manual` (묶음: `esm`→지마켓·옥션, `other`→쿠팡·직접등록) |
| `q` | 주문번호·고객명·수령인·연락처·송장번호 부분 검색 |
| `limit` | 1~100 (기본 30) |
| `offset` | 기본 0 |

```json
{
  "ok": true,
  "data": {
    "count": 12, "limit": 30, "offset": 0,
    "orders": [
      {
        "id": "ffffffff-…", "order_number": "20261220-0001", "status": "pending",
        "channel": "naver", "customer_name": "김주문", "receiver_name": "김주문",
        "receiver_phone": "010-1234-5678", "receiver_address": "서울시 중구 …",
        "tracking_number": null, "carrier": null, "shipping_memo": "문 앞에 두세요",
        "hold_reason": null, "created_at": "2026-12-20T01:20:00.000Z",
        "items": [ { "id": "…", "sku": "CR-001", "product_name": "수분크림 50ml", "quantity": 1 } ]
      }
    ]
  }
}
```

### 5. `POST /orders/sync` — 채널 주문 수집 (admin)

```json
{ "channel": "all", "from": "2026-12-13", "to": "2026-12-20", "seller_account_id": "선택" }
```

- `channel` ∈ `all | naver | cafe24 | 11st | esm | coupang`. 스마트스토어·카페24는 API 수집, 11번가·ESM·쿠팡은 `status: "limited"`(엑셀 업로드 안내)를 돌려줍니다.
- 설정 화면에 등록한 판매 계정이 있으면 그 자격 증명으로, 없으면 환경변수로 수집합니다.
- 같은 주문번호는 건너뛰므로 여러 번 호출해도 중복이 생기지 않습니다(멱등).

```json
{ "ok": true, "data": { "from": "2026-12-13", "to": "2026-12-20", "channels": [ { "channel": "naver", "status": "ok", "total": 8, "synced": 3, "skipped": 5, "failed": 0, "message": "신규 3건 · 중복 5건" } ], "audit_id": "…" } }
```

### 6. `POST /orders/hold` — 주문 보류 / 보류해제 요청

```json
{ "order_id": "ffffffff-…", "action": "hold", "reason": "주소 불명 — 고객 확인 필요" }
```

- `action: "hold"`(기본): 즉시 실행. 미발송(`pending`·`picking`·`packing`)만 가능하며 `hold_reason` 이 필요합니다. 출고완료·이미 보류는 `409 HOLD_NOT_ALLOWED`.
- `action: "release"`: **승인 카드(`hold_release`)를 만듭니다.** 화면의 오늘 할 일에서 승인하면 `held_from_status` 로 복귀합니다.

---

## CS (1단계: 단순 CS 반자동)

### 7. `GET /cs/tickets?status=&category=&channel=&due=&q=&from=&to=&limit=&offset=`

- `status`: `open` `in_progress` `waiting_customer` `waiting_approval` `resolved` `closed`
- `category`: `배송문의` `반품` `교환` `환불` `상품문의` `파손오배송` `취소` `기타`
- `due`: `overdue`(기한 초과) · `soon`(4시간 이내) · `risk`(둘 다) — 완료 상태는 제외
- `from`/`to`: `YYYY-MM-DD` (Asia/Seoul 하루 경계, 포함)

### 8. `POST /cs/tickets` — 상담 티켓 등록

```json
{
  "title": "배송이 언제 출고되나요?",
  "content": "어제 주문했는데 아직 송장이 없어요.",
  "category": "배송문의",
  "priority": "normal",
  "order_number": "20261220-0001",
  "refund_amount": 0
}
```

`order_number` 를 정확히 적으면 주문을 찾아 자동 연결하고 수령인·연락처·송장·채널을 스냅샷으로 복사합니다.
응답: `{ "ticket": { … }, "log": { … }, "audit_id": "…" }` (201).
`due_at` 을 비우면 우선순위 기준(긴급 4h · 높음 8h · 보통 24h · 낮음 48h)으로 자동 설정됩니다.

### 9. `GET /cs/tickets/{id}` — 상세

`{ ticket, logs[], drafts[], approvals[], order: { order, items[] } | null, returns[] }`

### 10. `PATCH /cs/tickets/{id}` — 수정

`{ "status": "resolved", "resolution_note": "환불 처리 완료", "refund_amount": 45000, … }`

- 완료(`resolved`)·종결(`closed`)로 바꿀 때 `resolution_note`(처리결과)가 필요합니다.
- **`refund_amount > 30,000` 이면 `cs_refund` 승인 카드가 `approved` 상태여야 합니다.** 아니면 `409 CS_APPROVAL_REQUIRED`.
  → `POST /approvals` 로 카드를 만들고(`action_type: "cs_refund"`, `payload: { ticket_id, refund_amount }`) 사람(대표)이 승인합니다.

### 11. `POST /cs/draft` — AI 답변 초안 (발송 없음)

```json
{ "customer_inquiry": "송장번호 알려주세요", "ticket_id": "선택", "order_id": "선택", "tone": "polite", "channel": "naver" }
```

- 환경변수 `GROQ_API_KEY` 또는 `OPENAI_API_KEY` 가 있으면 실제 LLM 을 호출하고, 없으면 **8종 유형별 템플릿**으로 만듭니다.
- `cs_drafts` 에 `status: "draft"` 로 저장만 합니다. 응답에 `sent: false`, `context.engine`(groq|openai|template) 이 들어갑니다.
- `GET /cs/draft?status=&order_id=&limit=` 로 저장된 초안 목록을 조회합니다.

---

## 승인 카드 (3만 원 초과 환불 · 예외 보상 · 보류 해제)

### 12. `GET /approvals?status=&action_type=&limit=`

조회 전에 만료된 대기 카드를 `expired` 로 정리합니다.

### 13. `POST /approvals`

```json
{ "action_type": "cs_refund", "payload": { "ticket_id": "…", "refund_amount": 45000 }, "reason": "3만 원 초과 환불 승인" }
```

| action_type | payload | 대상 | 승인 권한 |
| --- | --- | --- | --- |
| `cs_refund` | `{ ticket_id, refund_amount, note? }` | CS 티켓 (금액 > 30,000원만) | admin |
| `cs_exception` | `{ ticket_id, amount?, note? }` | CS 티켓 | admin |
| `hold_release` | `{ order_id }` | 보류 중인 주문 | admin · staff |

`cs_refund`·`cs_exception` 카드를 만들면 티켓이 `waiting_approval` 로 올라가고 타임라인에 기록됩니다.

### 14. `POST /approvals/{id}/decide`

```json
{ "decision": "approve", "decision_note": "확인" }
```

- 에이전트 토큰(`vwms_…`)은 결정할 수 없습니다 → `403 SERVICE_CANNOT_APPROVE`. **사람(대표)의 Supabase 로그인 토큰** 또는 화면의 1탭 승인으로 결정합니다.
- 요청자 본인은 결정할 수 없습니다 → `403 SELF_APPROVAL` (화면에서 만든 카드는 `requested_by: null` 이라 대표가 직접 승인 가능).
- 승인하면 그 자리에서 실행됩니다: `cs_refund`/`cs_exception` → 티켓 `resolved` + (환불이면) `returns` 1행 연결, `hold_release` → 주문을 `held_from_status` 로 복귀.

---

## 멱등키

`orders/hold` · `approvals` 쓰기는 `Idempotency-Key` 헤더(또는 본문 `idempotency_key`, 8~255자 `A-Za-z0-9._:-`)를 받습니다.
같은 키 + 같은 본문 → 첫 응답을 그대로 반환(`idempotent_replay: true`), 같은 키 + 다른 본문 → `409 IDEMPOTENCY_KEY_REUSED`.

---

## 빠른 예시 (에이전트 토큰)

```bash
BASE=https://my-open-wms.vercel.app
TOKEN=vwms_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

# 내 정보
curl -s $BASE/api/agent/me -H "Authorization: Bearer $TOKEN"

# 최근 주문 10건
curl -s "$BASE/api/agent/orders?limit=10" -H "Authorization: Bearer $TOKEN"

# CS 티켓 등록
curl -s $BASE/api/agent/cs/tickets -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"배송 문의","content":"언제 출고되나요?","category":"배송문의","order_number":"20261220-0001"}'

# 답변 초안
curl -s $BASE/api/agent/cs/draft -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"ticket_id":"<티켓 id>","customer_inquiry":"언제 출고되나요?"}'
```

## MCP 서버

같은 기능을 MCP 도구 10개로 쓸 수 있습니다 — [`../mcp/README.md`](../mcp/README.md).
`mcp/server.mjs` 를 `OPEN_WMS_URL`·`OPEN_WMS_TOKEN` 환경변수로 실행해 클로드 데스크톱 등에 붙입니다.
