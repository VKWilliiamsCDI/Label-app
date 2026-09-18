-- Product Match: partner list prices, the request pipeline, and usage events.
-- Apply to the chemicaldynamics.com (partner portal) Supabase project.

-- ---------------------------------------------------------------------------
-- List prices partners can see. Maintained by staff via the dashboard.
-- ---------------------------------------------------------------------------
create table if not exists public.product_prices (
  product_id     text        not null,             -- matches Product.id in src/data
  unit           text        not null default 'per gallon',
  price          numeric(10, 2) not null,
  currency       text        not null default 'USD',
  effective_date date,
  notes          text,
  updated_at     timestamptz not null default now(),
  primary key (product_id, unit)
);
alter table public.product_prices enable row level security;
drop policy if exists "Partners can read prices" on public.product_prices;
create policy "Partners can read prices" on public.product_prices for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- One pipeline for everything a rep asks for: a price, a product we don't
-- have, or a question for inside sales. Each is routed by kind (see
-- src/lib/requests.functions.ts) and logged here so nothing is lost in email.
-- ---------------------------------------------------------------------------
create table if not exists public.requests (
  id              uuid        primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  kind            text        not null check (kind in ('price', 'product', 'question')),
  requester_id    uuid        not null references auth.users (id) on delete cascade,
  requester_email text,
  product_id      text,                          -- for price requests / questions about a product
  product_name    text,
  subject         text        not null,
  details         jsonb       not null default '{}'::jsonb, -- quantity, note, competitor analysis, etc.
  routed_to       text        not null,          -- 'pricing' | 'product' | 'support' | 'rep'
  emailed         boolean     not null default false,
  status          text        not null default 'new',   -- new | in-progress | answered | closed
  assigned_to     text,
  answer          text,
  answered_at     timestamptz
);
create index if not exists requests_created_at_idx on public.requests (created_at desc);
create index if not exists requests_kind_status_idx on public.requests (kind, status);
alter table public.requests enable row level security;
drop policy if exists "Partners can file their own requests" on public.requests;
create policy "Partners can file their own requests" on public.requests for insert to authenticated with check (requester_id = auth.uid());
drop policy if exists "Partners can see their own requests" on public.requests;
create policy "Partners can see their own requests" on public.requests for select to authenticated using (requester_id = auth.uid());
-- Staff work the queue through the dashboard or the service role (Insights page).

-- ---------------------------------------------------------------------------
-- Usage events: what reps search for, which products they open, which
-- competitor labels they match. Powers the staff Insights page.
-- ---------------------------------------------------------------------------
create table if not exists public.events (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    uuid references auth.users (id) on delete set null,
  user_email text,
  event      text  not null,          -- search | scope | product_view | label_open | match | request
  props      jsonb not null default '{}'::jsonb
);
create index if not exists events_created_at_idx on public.events (created_at desc);
create index if not exists events_event_idx on public.events (event, created_at desc);
alter table public.events enable row level security;
drop policy if exists "Partners can log their own events" on public.events;
create policy "Partners can log their own events" on public.events for insert to authenticated with check (user_id = auth.uid());
-- No select policy for partners: only staff (service role) read events.
