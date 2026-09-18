-- Product Match pricing: list prices partners can see, and the price-request log.
-- Apply to the chemicaldynamics.com (partner portal) Supabase project.

create table if not exists public.product_prices (
  product_id     text        not null,             -- matches Product.id in src/data/products.ts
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
create policy "Partners can read prices"
  on public.product_prices for select
  to authenticated
  using (true);

-- Prices are maintained by staff through the Supabase dashboard / service role.

create table if not exists public.price_requests (
  id              uuid        primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  requester_id    uuid        not null references auth.users (id) on delete cascade,
  requester_email text,
  product_id      text        not null,
  product_name    text        not null,
  quantity        text,
  note            text,
  -- 'rep'     = a list price existed and was sent straight back to the rep
  -- 'pricing' = no list price; routed to the pricing team (PRICE_REQUEST_TO)
  routed_to       text        not null check (routed_to in ('rep', 'pricing')),
  status          text        not null default 'new',   -- new | quoted | closed
  emailed         boolean     not null default false
);

create index if not exists price_requests_created_at_idx on public.price_requests (created_at desc);

alter table public.price_requests enable row level security;

drop policy if exists "Partners can file their own price requests" on public.price_requests;
create policy "Partners can file their own price requests"
  on public.price_requests for insert
  to authenticated
  with check (requester_id = auth.uid());

drop policy if exists "Partners can see their own price requests" on public.price_requests;
create policy "Partners can see their own price requests"
  on public.price_requests for select
  to authenticated
  using (requester_id = auth.uid());
