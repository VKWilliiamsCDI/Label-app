-- Label Studio (staff only): compliance label text, partners, partner SKUs,
-- saved label jobs. See src/lib/label-studio/README.md.
-- Target: the chemicaldynamics.com partner-portal Supabase project (same as
-- 20260918000000_requests_and_events.sql). Partners sign in to this project as
-- `authenticated`, so NONE of these tables gets an `authenticated` policy.
-- All reads/writes go through server functions that check STAFF_EMAILS /
-- COMPLIANCE_EMAILS and then use SUPABASE_SERVICE_ROLE_KEY (the Insights pattern).
-- No existing table is touched.

-- ---------------------------------------------------------------------------
-- UPC-A check digit
-- ---------------------------------------------------------------------------
create or replace function public.upc_a_valid(upc text) returns boolean
language sql immutable as $$
  select upc ~ '^[0-9]{12}$' and (
    (10 - (
      3 * ( substr(upc,1,1)::int + substr(upc,3,1)::int + substr(upc,5,1)::int
          + substr(upc,7,1)::int + substr(upc,9,1)::int + substr(upc,11,1)::int )
      +   ( substr(upc,2,1)::int + substr(upc,4,1)::int + substr(upc,6,1)::int
          + substr(upc,8,1)::int + substr(upc,10,1)::int )
    ) % 10) % 10
  ) = substr(upc,12,1)::int
$$;

-- ---------------------------------------------------------------------------
-- label_content: one current row per CDI product. Locked compliance text.
-- product_id = Product.id in src/data (the catalog is TypeScript, not a table,
-- so there is no FK; the server function validates it with byId()).
-- ---------------------------------------------------------------------------
create table if not exists public.label_content (
  product_id                  text primary key,
  -- { rows: [{ nutrient, symbol, percent, not_more_than?: bool,
  --            children: [{ form, percent }] }], footnote: text|null }
  guaranteed_analysis         jsonb not null default '{"rows":[],"footnote":null}'::jsonb,
  directions                  text,           -- contains {product_name}
  small_plot_rate             text,
  coverage_per_unit           text,
  derived_from                text,
  non_plant_food              jsonb not null default '[]'::jsonb,  -- same row shape as GA rows
  non_plant_food_derived_from text,
  application_rates           jsonb not null default '[]'::jsonb,  -- [{ heading, body }]
  use_notes                   text,
  description                 text,
  warranty_text               text,
  precautionary               jsonb not null default '{}'::jsonb,  -- { prevention, response: {skin, eyes, ingestion, inhalation}, storage, disposal }
  signal_word                 text check (signal_word in ('DANGER','WARNING','CAUTION') or signal_word is null),
  hazard_statements           text[] not null default '{}',
  ghs_pictograms              text[] not null default '{}',        -- GHS codes, e.g. {GHS05,GHS07}
  weight_per_gallon_lbs       numeric(6,3),
  storage_temp                text,           -- not in the spec's list; printed in the tall-back GA panel
  state_reg_notes             text,
  version                     text not null default 'draft',      -- e.g. '05 12.2026'
  status                      text not null default 'draft' check (status in ('draft','approved')),
  approved_by                 text,
  approved_at                 timestamptz,
  seeded_from                 text,           -- where the draft came from (Product.src), so Eric knows what to verify
  review_notes                text,           -- gaps the seed found (N split does not add up, missing wt, ...)
  updated_by                  text,
  updated_at                  timestamptz not null default now(),
  constraint label_content_approval_complete check (
    status = 'draft' or (approved_by is not null and approved_at is not null and version <> 'draft')
  )
);
alter table public.label_content enable row level security;

-- Every approved version kept, so a job can always be re-exported with the text
-- it was approved under (label_jobs.content_version points here).
create table if not exists public.label_content_versions (
  product_id  text        not null,
  version     text        not null,
  content     jsonb       not null,           -- full label_content row at approval
  approved_by text        not null,
  approved_at timestamptz not null,
  primary key (product_id, version)
);
alter table public.label_content_versions enable row level security;

create or replace function public.label_content_snapshot() returns trigger
language plpgsql as $$
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved' or old.version is distinct from new.version) then
    insert into public.label_content_versions (product_id, version, content, approved_by, approved_at)
    values (new.product_id, new.version, to_jsonb(new), new.approved_by, new.approved_at);
  end if;
  return new;
end $$;
drop trigger if exists label_content_snapshot on public.label_content;
create trigger label_content_snapshot after insert or update on public.label_content
  for each row execute function public.label_content_snapshot();

-- ---------------------------------------------------------------------------
-- partners (seeded from partners_seed.csv)
-- ---------------------------------------------------------------------------
create table if not exists public.partners (
  id            uuid primary key default gen_random_uuid(),
  account_no    text unique,
  name          text not null,
  legal_name    text,
  logo_path     text,                         -- object key in storage bucket partner-logos; null = missing
  logo_alt_path text,
  primary_hex   text check (primary_hex   ~ '^#[0-9A-Fa-f]{6}$'),
  secondary_hex text check (secondary_hex ~ '^#[0-9A-Fa-f]{6}$'),
  accent_hex    text check (accent_hex    ~ '^#[0-9A-Fa-f]{6}$'),
  site_colors   text[] not null default '{}',
  logo_is_light boolean not null default false,
  street text, city text, state text, zip text, phone text, website text,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.partners enable row level security;

-- ---------------------------------------------------------------------------
-- partner_skus
-- ---------------------------------------------------------------------------
create table if not exists public.partner_skus (
  id                   uuid primary key default gen_random_uuid(),
  partner_id           uuid not null references public.partners (id) on delete cascade,
  product_id           text not null,         -- Product.id
  partner_product_name text not null,
  upc                  text check (upc is null or public.upc_a_valid(upc)),
  jug_size_gal         numeric(6,2) check (jug_size_gal > 0),
  created_at           timestamptz not null default now(),
  unique (partner_id, product_id, jug_size_gal)
);
create unique index if not exists partner_skus_upc_key on public.partner_skus (upc) where upc is not null;
alter table public.partner_skus enable row level security;

-- ---------------------------------------------------------------------------
-- label_jobs (saved designs)
-- ---------------------------------------------------------------------------
create table if not exists public.label_jobs (
  id                   uuid primary key default gen_random_uuid(),
  partner_id           uuid not null references public.partners (id),
  product_id           text not null,
  partner_sku_id       uuid references public.partner_skus (id),
  format               text not null check (format in ('tall','squat')),  -- tall = front + back
  partner_product_name text not null,
  tagline              text,
  -- tall front marketing copy (not compliance text)
  analysis_line        text,                  -- "18-3-6"; null = N-P-K from the guaranteed analysis
  product_type         text,                  -- "Liquid Fertilizer"
  secondary_claim      text,                  -- "Controlled-release nitrogen"
  headline             text,
  made_in_usa          boolean not null default true,
  benefits             jsonb not null default '[]'::jsonb,               -- [{ icon, line1, line2 }]
  net_contents         text,
  coverage_line        text,
  mock_mode            boolean not null default false,
  content_version      text,                  -- label_content_versions.version at export
  created_by           uuid references auth.users (id) on delete set null,
  created_by_email     text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  exported_pdf_path    text,                  -- object key in bucket label-exports
  exported_pptx_path   text
);
create index if not exists label_jobs_created_at_idx on public.label_jobs (created_at desc);
alter table public.label_jobs enable row level security;

-- ---------------------------------------------------------------------------
-- Storage: both private; the app hands out signed URLs after the staff check.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('partner-logos', 'partner-logos', false)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('label-exports', 'label-exports', false)
  on conflict (id) do nothing;
