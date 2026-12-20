-- ============================================================================
-- Open WMS Lite — 통합 초기화 SQL (1단계: 주문 수집 + CS 관리)
-- ============================================================================
-- Supabase 대시보드 → SQL Editor → New query 에 이 파일 전체를 붙여 넣고 Run 하세요.
-- 한 번 실행하면 아래가 모두 만들어집니다.
--   · 테이블 12개 (warehouses, profiles, seller_accounts, orders, order_items,
--     cs_tickets, cs_ticket_logs, cs_drafts, returns, agent_approvals,
--     agent_audit, agent_tokens, agent_idempotency_keys)
--   · 인덱스 · RLS 정책 · 권한
--   · 회원가입 트리거(on_auth_user_created): 프로필 + 기본 창고("내 첫 스토어 창고") + 대표(admin) 권한 자동 생성
--   · 안전 초기화 함수(ensure_user_workspace()): 가입 트리거 이전 계정도 첫 로그인 때 자동 보정
--
-- 여러 번 실행해도 안전하도록(idempotent) 작성했습니다.
-- 되돌리기(전체 삭제)는 맨 아래 주석을 참고하세요.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. 확장 · 공통 함수
-- ----------------------------------------------------------------------------
create extension if not exists pgcrypto;

-- 호출한 사용자의 창고 id (RLS 정책이 쓴다)
create or replace function public.current_warehouse_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select warehouse_id from public.profiles where id = auth.uid()
$$;

-- 호출한 사용자가 대표(admin)인가
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;

-- ----------------------------------------------------------------------------
-- 1. 창고(스토어) · 프로필
-- ----------------------------------------------------------------------------
create table if not exists public.warehouses (
  id             uuid primary key default gen_random_uuid(),
  name           text not null default '내 첫 스토어 창고' check (btrim(name) <> ''),
  address        text,
  contact_phone  text,
  return_address text,
  created_at     timestamptz not null default now()
);

comment on table public.warehouses is '창고(스토어). 1인 셀러는 보통 1개. 회원가입 시 「내 첫 스토어 창고」가 자동 생성된다.';
comment on column public.warehouses.return_address is 'CS 답변 초안의 반품 안내에 쓰이는 반품 주소.';

create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text,
  full_name    text,
  role         text not null default 'staff' check (role in ('admin', 'staff')),
  warehouse_id uuid references public.warehouses (id) on delete set null,
  created_at   timestamptz not null default now()
);

comment on table public.profiles is 'auth.users 1:1 프로필. 가입 트리거가 기본 창고와 함께 admin 으로 만든다.';

-- ----------------------------------------------------------------------------
-- 2. 판매 계정(다계정 주문 수집)
-- ----------------------------------------------------------------------------
create table if not exists public.seller_accounts (
  id               uuid primary key default gen_random_uuid(),
  warehouse_id     uuid not null references public.warehouses (id) on delete cascade,
  channel          text not null check (channel in ('naver', '11st', 'esm', 'cafe24', 'coupang', 'other')),
  account_label    text not null check (btrim(account_label) <> '' and char_length(account_label) <= 80),
  seller_id        text,
  -- 서버 전용. 클라이언트 응답에는 절대 원문을 내려주지 않는다(마스킹만). authenticated 는 칼럼 권한으로 못 읽는다.
  credentials_json jsonb not null default '{}'::jsonb,
  has_credentials  boolean not null default false,
  token_expires_at timestamptz,
  is_active        boolean not null default true,
  last_tested_at   timestamptz,
  last_sync_at     timestamptz,
  last_error       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

comment on table public.seller_accounts is '판매 채널 계정(다계정 주문 수집). 자격 증명은 서버 전용 칼럼(credentials_json)에만 둔다.';

create unique index if not exists seller_accounts_warehouse_channel_label_key
  on public.seller_accounts (warehouse_id, channel, account_label);
create index if not exists seller_accounts_warehouse_idx
  on public.seller_accounts (warehouse_id, is_active);

-- ----------------------------------------------------------------------------
-- 3. 주문 · 주문 품목
-- ----------------------------------------------------------------------------
create table if not exists public.orders (
  id                   uuid primary key default gen_random_uuid(),
  warehouse_id         uuid not null references public.warehouses (id) on delete cascade,
  order_number         text not null,
  customer_name        text,
  status               text not null default 'pending'
                         check (status in ('pending', 'picking', 'packing', 'shipped', 'completed', 'hold')),
  priority             text not null default 'normal' check (priority in ('normal', 'urgent')),
  total_weight         numeric not null default 0,
  total_volume         numeric not null default 0,
  back_order_flag      boolean not null default false,
  receiver_name        text,
  receiver_phone       text,
  receiver_address     text,
  receiver_postal_code text,
  carrier              text,
  tracking_number      text,
  channel              text,               -- naver|cafe24|11st|esm|gmarket|auction|coupang|manual
  shipping_memo        text,
  seller_account_id    uuid references public.seller_accounts (id) on delete set null,
  hold_reason          text,
  held_at              timestamptz,
  held_by              uuid references auth.users (id) on delete set null,
  held_from_status     text,
  created_at           timestamptz not null default now(),
  shipped_at           timestamptz
);

comment on table public.orders is '주문 1건(=채널 상품주문 1건). 주문번호 기준 멱등 적재 — 같은 창고의 같은 주문번호는 한 번만 들어간다.';

create unique index if not exists orders_warehouse_number_key
  on public.orders (warehouse_id, order_number);
create index if not exists orders_warehouse_status_created_idx
  on public.orders (warehouse_id, status, created_at desc);
create index if not exists orders_warehouse_channel_idx
  on public.orders (warehouse_id, channel);
create index if not exists orders_warehouse_tracking_idx
  on public.orders (warehouse_id, carrier, tracking_number)
  where tracking_number is not null;
create index if not exists orders_warehouse_held_idx
  on public.orders (warehouse_id, held_at)
  where held_at is not null;
create index if not exists orders_seller_account_idx
  on public.orders (seller_account_id);

create table if not exists public.order_items (
  id                   uuid primary key default gen_random_uuid(),
  order_id             uuid not null references public.orders (id) on delete cascade,
  sku                  text not null default '',
  product_name         text not null default '상품',
  quantity             integer not null default 0,
  picked_qty           integer not null default 0,
  location             text,
  channel_product_code text
);

comment on table public.order_items is '주문 품목. 채널에서 받은 SKU·상품명·수량을 그대로 둔다.';

create index if not exists order_items_order_idx on public.order_items (order_id);

-- ----------------------------------------------------------------------------
-- 4. CS 관리 — 상담 티켓 · 타임라인 · 답변 초안 · 반품/환불
-- ----------------------------------------------------------------------------
create table if not exists public.cs_tickets (
  id                     uuid primary key default gen_random_uuid(),
  warehouse_id           uuid not null references public.warehouses (id) on delete cascade,
  order_id               uuid references public.orders (id) on delete set null,
  seller_account_id      uuid references public.seller_accounts (id) on delete set null,
  order_number           text,
  receiver_name          text,
  order_tracking_number  text,
  channel                text not null default 'etc'
                           check (channel in ('naver', 'coupang', '11st', 'gmarket', 'auction', 'cafe24', 'esm', 'other', 'manual', 'etc')),
  category               text not null default '기타'
                           check (category in ('배송문의', '반품', '교환', '환불', '상품문의', '파손오배송', '취소', '기타')),
  status                 text not null default 'open'
                           check (status in ('open', 'in_progress', 'waiting_customer', 'waiting_approval', 'resolved', 'closed')),
  priority               text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_name          text,
  customer_name          text,
  customer_phone         text,
  title                  text not null check (btrim(title) <> ''),
  content                text not null default '',
  claim_type             text check (claim_type is null or claim_type in ('return', 'exchange', 'refund', 'cancel', 'missing', 'damaged', 'other')),
  claim_reason           text,
  return_tracking_number text,
  return_status          text not null default 'none'
                           check (return_status in ('none', 'requested', 'collected', 'in_transit', 'received', 'inspected', 'refunded', 'rejected')),
  refund_amount          integer not null default 0 check (refund_amount >= 0),
  approval_id            uuid,
  resolution_note        text,
  due_at                 timestamptz,
  created_by             uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  resolved_at            timestamptz
);

comment on table public.cs_tickets is 'CS 상담/클레임 통합 티켓 1건. 분류·상태·담당자 3축 + 주문 스냅샷.';
comment on column public.cs_tickets.refund_amount is '환불 금액(원). 30,000원 초과는 승인 카드(cs_refund) 승인 없이 완료(resolved/closed)로 바꿀 수 없다.';
comment on column public.cs_tickets.due_at is '응답 마감 시각. 등록 시 우선순위 기준(긴급 4h·높음 8h·보통 24h·낮음 48h)으로 자동 설정.';

create index if not exists cs_tickets_warehouse_created_idx on public.cs_tickets (warehouse_id, created_at desc);
create index if not exists cs_tickets_warehouse_status_idx on public.cs_tickets (warehouse_id, status);
create index if not exists cs_tickets_warehouse_due_idx on public.cs_tickets (warehouse_id, due_at) where due_at is not null;
create index if not exists cs_tickets_order_idx on public.cs_tickets (order_id) where order_id is not null;

create table if not exists public.cs_ticket_logs (
  id           uuid primary key default gen_random_uuid(),
  ticket_id    uuid not null references public.cs_tickets (id) on delete cascade,
  warehouse_id uuid not null references public.warehouses (id) on delete cascade,
  action_type  text not null
                 check (action_type in ('created', 'status_change', 'category_change', 'assignee_change', 'note',
                                        'order_link', 'order_unlink', 'return_update', 'refund_update',
                                        'approval_requested', 'approval_approved', 'approval_rejected', 'ai_draft',
                                        'batch_update', 'reopened', 'due_change', 'action_hold', 'action_release_hold')),
  note         text,
  actor_name   text,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

comment on table public.cs_ticket_logs is 'CS 티켓 처리 이력 타임라인(append-only).';

create index if not exists cs_ticket_logs_ticket_created_idx on public.cs_ticket_logs (ticket_id, created_at);
create index if not exists cs_ticket_logs_warehouse_created_idx on public.cs_ticket_logs (warehouse_id, created_at desc);

create table if not exists public.cs_drafts (
  id               uuid primary key default gen_random_uuid(),
  warehouse_id     uuid not null references public.warehouses (id) on delete cascade,
  order_id         uuid references public.orders (id) on delete set null,
  ticket_id        uuid references public.cs_tickets (id) on delete set null,
  channel          text not null default 'naver',
  customer_inquiry text not null,
  draft_text       text not null,
  status           text not null default 'draft' check (status in ('draft', 'approved', 'sent')),
  context          jsonb not null default '{}'::jsonb,
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now()
);

comment on table public.cs_drafts is 'CS 답변 초안. 자동 발송은 하지 않는다(status=draft 로만 저장).';

create index if not exists cs_drafts_warehouse_created_idx on public.cs_drafts (warehouse_id, created_at desc);
create index if not exists cs_drafts_ticket_idx on public.cs_drafts (ticket_id) where ticket_id is not null;

create table if not exists public.returns (
  id           uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references public.warehouses (id) on delete cascade,
  order_id     uuid references public.orders (id) on delete set null,
  cs_ticket_id uuid references public.cs_tickets (id) on delete set null,
  return_type  text not null check (return_type in ('return_only', 'resellable', 'dispose', 'hold', 'exchange')),
  reason       text not null,
  quantity     integer not null default 1 check (quantity >= 0),
  amount       integer not null default 0,
  status       text not null default 'requested' check (status in ('requested', 'accepted', 'rejected', 'restocked', 'disposed')),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.returns is '환불 승인(cs_refund)으로 연결되는 반품·환불 기록 1건. amount 음수 = 고객 환불.';

create index if not exists returns_warehouse_created_idx on public.returns (warehouse_id, created_at desc);
create index if not exists returns_cs_ticket_idx on public.returns (cs_ticket_id) where cs_ticket_id is not null;

-- ----------------------------------------------------------------------------
-- 5. 승인 카드 · 감사 · 에이전트 토큰 · 멱등키
-- ----------------------------------------------------------------------------
create table if not exists public.agent_approvals (
  id               uuid primary key default gen_random_uuid(),
  warehouse_id     uuid not null references public.warehouses (id) on delete cascade,
  action_type      text not null check (action_type in ('hold_release', 'cs_refund', 'cs_exception')),
  target_type      text not null default 'cs_ticket',
  target_id        uuid,
  payload          jsonb not null default '{}'::jsonb,
  previous_state   jsonb,
  reason           text not null check (btrim(reason) <> ''),
  status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'expired')),
  -- null = 웹 화면(또는 무인 에이전트) 요청. 값이 있으면 그 사람이 요청자다.
  requested_by     uuid references auth.users (id) on delete set null,
  decided_by       uuid references auth.users (id) on delete set null,
  decision_note    text,
  expires_at       timestamptz not null default (now() + interval '30 minutes'),
  decided_at       timestamptz,
  executed_at      timestamptz,
  execution_result jsonb,
  created_at       timestamptz not null default now(),
  constraint agent_approvals_separation_of_duties
    check (decided_by is null or requested_by is null or decided_by <> requested_by)
);

comment on table public.agent_approvals is '승인 카드 — 3만 원 초과 환불(cs_refund)·예외 보상(cs_exception)·보류 해제(hold_release). 승인 권한: cs_* = admin, hold_release = admin·staff.';

create index if not exists agent_approvals_warehouse_status_idx
  on public.agent_approvals (warehouse_id, status, created_at desc);
create index if not exists agent_approvals_expiry_idx
  on public.agent_approvals (status, expires_at) where status = 'pending';
create index if not exists agent_approvals_target_idx
  on public.agent_approvals (target_type, target_id);

create table if not exists public.agent_audit (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references auth.users (id) on delete set null,
  warehouse_id    uuid not null references public.warehouses (id) on delete cascade,
  action          text not null
                    check (action in ('orders.sync', 'orders.import', 'orders.hold', 'orders.hold_release',
                                      'approvals.request', 'approvals.decide', 'approvals.execute', 'cs.draft',
                                      'seller_account.create', 'seller_account.update', 'seller_account.delete', 'seller_account.test',
                                      'cs.ticket.create', 'cs.ticket.update', 'cs.ticket.note', 'cs.ticket.order_link',
                                      'cs.ticket.approval', 'cs.ticket.batch', 'cs.ticket.draft', 'cs.ticket.action',
                                      'settings.warehouse', 'agent_token.create', 'agent_token.revoke')),
  target_table    text not null,
  target_id       uuid,
  payload         jsonb not null default '{}'::jsonb,
  before_state    jsonb,
  after_state     jsonb,
  approval_id     uuid references public.agent_approvals (id) on delete set null,
  idempotency_key text,
  created_at      timestamptz not null default now()
);

comment on table public.agent_audit is '화면·에이전트 API 가 수행한 쓰기의 감사 로그.';

create index if not exists agent_audit_warehouse_created_idx on public.agent_audit (warehouse_id, created_at desc);
create index if not exists agent_audit_target_idx on public.agent_audit (target_table, target_id);

create table if not exists public.agent_tokens (
  id           uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references public.warehouses (id) on delete cascade,
  name         text not null check (btrim(name) <> '' and char_length(name) <= 80),
  token_prefix text not null check (char_length(token_prefix) between 7 and 16),
  token_hash   text not null unique check (char_length(token_hash) = 64),
  role         text not null default 'service' check (role in ('service')),
  scopes       text[] not null default '{}'::text[],
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at   timestamptz,
  revoked_at   timestamptz,
  revoked_by   uuid references auth.users (id) on delete set null
);

comment on table public.agent_tokens is '설정 화면에서 발급하는 AI 비서 연결 토큰(vwms_…). 원문은 저장하지 않고 sha256 해시만 둔다. 1토큰 = 1창고.';

create index if not exists agent_tokens_warehouse_idx on public.agent_tokens (warehouse_id, created_at desc);
create index if not exists agent_tokens_active_idx on public.agent_tokens (warehouse_id) where revoked_at is null;

create table if not exists public.agent_idempotency_keys (
  id              uuid primary key default gen_random_uuid(),
  warehouse_id    uuid not null references public.warehouses (id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 255),
  action          text not null,
  request_hash    text not null,
  status          text not null default 'in_progress' check (status in ('in_progress', 'completed', 'failed')),
  status_code     integer,
  response        jsonb,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  completed_at    timestamptz,
  unique (warehouse_id, idempotency_key)
);

comment on table public.agent_idempotency_keys is '쓰기 요청 멱등키. 같은 키 재요청은 저장된 응답을 반환한다.';

create index if not exists agent_idempotency_created_idx on public.agent_idempotency_keys (created_at);

-- ----------------------------------------------------------------------------
-- 6. 회원가입 즉시 작동 — 가입 트리거 + 안전 초기화 함수
-- ----------------------------------------------------------------------------
-- 신규 가입(auth.users insert) → 기본 창고("내 첫 스토어 창고") + 프로필(admin) 자동 생성
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wh uuid;
  v_email text;
  v_name text;
begin
  if exists (select 1 from public.profiles where id = new.id) then
    return new;
  end if;

  v_email := coalesce(new.email, '');
  v_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  if v_name is null then
    v_name := split_part(v_email, '@', 1);
  end if;

  insert into public.warehouses (name) values ('내 첫 스토어 창고') returning id into v_wh;

  insert into public.profiles (id, email, full_name, role, warehouse_id)
  values (new.id, v_email, nullif(v_name, ''), 'admin', v_wh)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 안전 초기화 — 첫 로그인 때 프로필·기본 창고·대표 권한이 없으면 멱등하게 보정한다.
-- (가입 트리거가 없거나 init.sql 적용 전에 가입한 계정을 위한 길)
create or replace function public.ensure_user_workspace()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_prof  public.profiles;
  v_email text;
  v_name  text;
  v_wh    uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if found and v_prof.warehouse_id is not null then
    return v_prof;
  end if;

  select coalesce(u.email, ''), nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), '')
    into v_email, v_name
    from auth.users u where u.id = v_uid;

  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  if v_prof.id is null then
    insert into public.warehouses (name) values ('내 첫 스토어 창고') returning id into v_wh;
    insert into public.profiles (id, email, full_name, role, warehouse_id)
    values (v_uid, v_email, coalesce(v_name, split_part(v_email, '@', 1)), 'admin', v_wh)
    returning * into v_prof;
  else
    -- 프로필은 있는데 창고가 비어 있는 경우
    if v_prof.warehouse_id is null then
      insert into public.warehouses (name) values ('내 첫 스토어 창고') returning id into v_wh;
      update public.profiles set warehouse_id = v_wh where id = v_uid returning * into v_prof;
    end if;
  end if;

  return v_prof;
end;
$$;

grant execute on function public.ensure_user_workspace() to authenticated;

-- ----------------------------------------------------------------------------
-- 7. RLS — 창고 단위 격리
-- ----------------------------------------------------------------------------
alter table public.warehouses            enable row level security;
alter table public.profiles              enable row level security;
alter table public.seller_accounts       enable row level security;
alter table public.orders                enable row level security;
alter table public.order_items           enable row level security;
alter table public.cs_tickets            enable row level security;
alter table public.cs_ticket_logs        enable row level security;
alter table public.cs_drafts             enable row level security;
alter table public.returns               enable row level security;
alter table public.agent_approvals       enable row level security;
alter table public.agent_audit           enable row level security;
alter table public.agent_tokens          enable row level security;
alter table public.agent_idempotency_keys enable row level security;

-- warehouses
drop policy if exists warehouses_select_own on public.warehouses;
create policy warehouses_select_own on public.warehouses
  for select to authenticated
  using (id = public.current_warehouse_id());

drop policy if exists warehouses_update_admin on public.warehouses;
create policy warehouses_update_admin on public.warehouses
  for update to authenticated
  using (id = public.current_warehouse_id() and public.is_admin())
  with check (id = public.current_warehouse_id() and public.is_admin());

-- profiles
drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- seller_accounts: 자격 증명 칼럼은 authenticated 에 열지 않는다(칼럼 권한은 아래 8번).
drop policy if exists seller_accounts_select_warehouse on public.seller_accounts;
create policy seller_accounts_select_warehouse on public.seller_accounts
  for select to authenticated
  using (warehouse_id = public.current_warehouse_id());

drop policy if exists seller_accounts_update_tracking on public.seller_accounts;
create policy seller_accounts_update_tracking on public.seller_accounts
  for update to authenticated
  using (warehouse_id = public.current_warehouse_id())
  with check (warehouse_id = public.current_warehouse_id());

-- orders · order_items
drop policy if exists orders_warehouse_all on public.orders;
create policy orders_warehouse_all on public.orders
  for all to authenticated
  using (warehouse_id = public.current_warehouse_id())
  with check (warehouse_id = public.current_warehouse_id());

drop policy if exists order_items_warehouse_all on public.order_items;
create policy order_items_warehouse_all on public.order_items
  for all to authenticated
  using (exists (select 1 from public.orders o where o.id = order_items.order_id and o.warehouse_id = public.current_warehouse_id()))
  with check (exists (select 1 from public.orders o where o.id = order_items.order_id and o.warehouse_id = public.current_warehouse_id()));

-- cs_tickets · cs_ticket_logs · cs_drafts · returns
drop policy if exists cs_tickets_warehouse_all on public.cs_tickets;
create policy cs_tickets_warehouse_all on public.cs_tickets
  for all to authenticated
  using (warehouse_id = public.current_warehouse_id())
  with check (warehouse_id = public.current_warehouse_id());

drop policy if exists cs_ticket_logs_warehouse_select on public.cs_ticket_logs;
create policy cs_ticket_logs_warehouse_select on public.cs_ticket_logs
  for select to authenticated
  using (warehouse_id = public.current_warehouse_id());

drop policy if exists cs_ticket_logs_warehouse_insert on public.cs_ticket_logs;
create policy cs_ticket_logs_warehouse_insert on public.cs_ticket_logs
  for insert to authenticated
  with check (warehouse_id = public.current_warehouse_id());

drop policy if exists cs_drafts_warehouse_all on public.cs_drafts;
create policy cs_drafts_warehouse_all on public.cs_drafts
  for all to authenticated
  using (warehouse_id = public.current_warehouse_id())
  with check (warehouse_id = public.current_warehouse_id());

drop policy if exists returns_warehouse_all on public.returns;
create policy returns_warehouse_all on public.returns
  for all to authenticated
  using (warehouse_id = public.current_warehouse_id())
  with check (warehouse_id = public.current_warehouse_id());

-- agent_approvals
drop policy if exists agent_approvals_warehouse_all on public.agent_approvals;
create policy agent_approvals_warehouse_all on public.agent_approvals
  for all to authenticated
  using (warehouse_id = public.current_warehouse_id())
  with check (warehouse_id = public.current_warehouse_id());

-- agent_audit
drop policy if exists agent_audit_warehouse_select on public.agent_audit;
create policy agent_audit_warehouse_select on public.agent_audit
  for select to authenticated
  using (warehouse_id = public.current_warehouse_id());

drop policy if exists agent_audit_warehouse_insert on public.agent_audit;
create policy agent_audit_warehouse_insert on public.agent_audit
  for insert to authenticated
  with check (warehouse_id = public.current_warehouse_id() and (user_id is null or user_id = auth.uid()));

-- agent_tokens — 같은 창고의 대표(admin)만
drop policy if exists agent_tokens_admin_select on public.agent_tokens;
create policy agent_tokens_admin_select on public.agent_tokens
  for select to authenticated
  using (public.is_admin() and warehouse_id = public.current_warehouse_id());

drop policy if exists agent_tokens_admin_insert on public.agent_tokens;
create policy agent_tokens_admin_insert on public.agent_tokens
  for insert to authenticated
  with check (public.is_admin() and warehouse_id = public.current_warehouse_id() and (created_by is null or created_by = auth.uid()));

drop policy if exists agent_tokens_admin_update on public.agent_tokens;
create policy agent_tokens_admin_update on public.agent_tokens
  for update to authenticated
  using (public.is_admin() and warehouse_id = public.current_warehouse_id())
  with check (public.is_admin() and warehouse_id = public.current_warehouse_id());

-- agent_idempotency_keys
drop policy if exists agent_idempotency_warehouse_all on public.agent_idempotency_keys;
create policy agent_idempotency_warehouse_all on public.agent_idempotency_keys
  for all to authenticated
  using (warehouse_id = public.current_warehouse_id())
  with check (warehouse_id = public.current_warehouse_id());

-- ----------------------------------------------------------------------------
-- 8. 권한(grant) — PostgREST(anon/authenticated) · service_role
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array[
    'warehouses','profiles','orders','order_items','cs_tickets','cs_ticket_logs','cs_drafts','returns',
    'agent_approvals','agent_audit','agent_tokens','agent_idempotency_keys'
  ]
  loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- seller_accounts: 자격 증명 칼럼(credentials_json)은 authenticated 에게 열지 않는다.
revoke all on public.seller_accounts from anon;
revoke select, insert, update, delete on public.seller_accounts from authenticated;
grant select (
  id, warehouse_id, channel, account_label, seller_id, has_credentials,
  token_expires_at, is_active, last_tested_at, last_sync_at, last_error,
  created_at, updated_at
) on public.seller_accounts to authenticated;
grant update (last_sync_at, last_error, last_tested_at, token_expires_at)
  on public.seller_accounts to authenticated;
grant all on public.seller_accounts to service_role;

-- auth.users 를 읽어야 하는 함수(security definer)는 소유자(postgres) 권한으로 실행된다.
grant execute on function public.current_warehouse_id() to authenticated, anon;
grant execute on function public.is_admin() to authenticated, anon;

-- ----------------------------------------------------------------------------
-- 9. 확인 쿼리 (실행 후 결과를 눈으로 확인해 보세요)
-- ----------------------------------------------------------------------------
-- select table_name from information_schema.tables
--  where table_schema = 'public' order by 1;
-- select proname from pg_proc where proname in ('handle_new_user','ensure_user_workspace');
--
-- 되돌리기(전체 삭제 — 데이터가 모두 사라집니다):
-- drop trigger if exists on_auth_user_created on auth.users;
-- drop function if exists public.handle_new_user();
-- drop function if exists public.ensure_user_workspace();
-- drop table if exists public.agent_idempotency_keys, public.agent_tokens, public.agent_audit,
--   public.agent_approvals, public.returns, public.cs_drafts, public.cs_ticket_logs,
--   public.cs_tickets, public.order_items, public.orders, public.seller_accounts,
--   public.profiles, public.warehouses cascade;
-- ============================================================================
