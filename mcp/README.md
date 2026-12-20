# Open WMS Lite — MCP 서버 (경량·의존성 없음)

피클·클로드 데스크톱·커서 같은 MCP 클라이언트가 Open WMS Lite 의 주문·CS 티켓을 조회·처리할 수 있게
REST API(`/api/agent/*`)를 **MCP 도구 10개**로 감싼 stdio 서버입니다. Node 18+ 만 있으면 됩니다(`npm install` 불필요).

## 준비

1. Open WMS Lite 화면 → **설정 → 2. 내 AI 비서 연결** 에서 토큰을 발급받습니다 (`vwms_…`).
2. 환경변수 두 개를 정합니다.

| 변수 | 설명 |
| --- | --- |
| `OPEN_WMS_URL` | 내 Open WMS Lite 주소 (예: `https://my-open-wms.vercel.app`) |
| `OPEN_WMS_TOKEN` | 설정 화면에서 발급한 에이전트 토큰 (`vwms_…`) |

## 클로드 데스크톱 연결 예시

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "open-wms-lite": {
      "command": "node",
      "args": ["/절대/경로/open-wms-lite/mcp/server.mjs"],
      "env": {
        "OPEN_WMS_URL": "https://my-open-wms.vercel.app",
        "OPEN_WMS_TOKEN": "vwms_여기에_발급한_토큰"
      }
    }
  }
}
```

## 직접 실행해 보기 (stdio 확인)

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | \
  OPEN_WMS_URL=https://my-open-wms.vercel.app OPEN_WMS_TOKEN=vwms_... node mcp/server.mjs
```

## 도구 목록

| 도구 | 하는 일 | 호출하는 REST API |
| --- | --- | --- |
| `list_orders` | 주문 목록 조회·검색(상태/채널/검색어) | `GET /api/agent/orders` |
| `sync_orders` | 스마트스토어·카페24 주문 수집 | `POST /api/agent/orders/sync` |
| `hold_order` | 주문 보류 / 보류해제 승인 카드 생성 | `POST /api/agent/orders/hold` |
| `list_cs_tickets` | CS 티켓 목록(마감·분류·상태 필터) | `GET /api/agent/cs/tickets` |
| `get_cs_ticket` | CS 티켓 상세(타임라인·주문·초안·승인) | `GET /api/agent/cs/tickets/{id}` |
| `create_cs_ticket` | CS 티켓 등록(주문번호 자동 연결) | `POST /api/agent/cs/tickets` |
| `update_cs_ticket` | 상태·분류·환불 금액 수정 | `PATCH /api/agent/cs/tickets/{id}` |
| `draft_reply` | AI 답변 초안 생성(발송 없음) | `POST /api/agent/cs/draft` |
| `list_approvals` | 승인 카드 목록 | `GET /api/agent/approvals` |
| `decide_approval` | 승인/반려(사람만 가능) | `POST /api/agent/approvals/{id}/decide` |

## 규칙

- **자동 발송 없음** — `draft_reply` 는 초안을 `cs_drafts` 에 저장만 합니다.
- **3만 원 초과 환불 게이트** — `refund_amount > 30,000` 인 티켓은 `cs_refund` 승인 카드가 승인돼야 완료(`resolved`/`closed`)로 바꿀 수 있습니다.
- **에이전트 토큰은 승인 결정 불가** — `decide_approval` 은 사람의 Supabase 로그인 토큰(또는 화면의 1탭 승인)으로만 됩니다.
- 전체 API 계약은 [`../docs/agent-api.md`](../docs/agent-api.md) 를 보세요.
