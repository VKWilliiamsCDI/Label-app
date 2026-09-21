# Product Match — reviewer hand-off

This repo (`main`) is the source of truth for the Chemical Dynamics Product Match
tool. It started as a Lovable export and has been built out into the partner-facing
app described below. Everything is merged; nothing is waiting on a branch.

## What it is

Partner-only tool for distributor reps: show it a competitor's liquid fertilizer
label (photo, pasted text, or typed analysis) and it returns the CDI products that
replace it, with fit scores, nutrient comparison, and rate equivalence. It also
carries the full CDI catalog (turf label book, ag branded lines, and fertilizer
tags, 285 products with label images), a tank-mix calculator, price / product /
question requests routed to the right inbox, usage tracking, and a staff Insights
page.

Read `README.md` for setup and the full feature list. The history is in two merged
pull requests: #1 (everything) and #2 (Vercel config).

## Run it

Locally:

```sh
bun install            # or npm install
cp .env.example .env   # fill in at least the two VITE_PARTNER_SUPABASE_* values
bun run dev
```

Hosted: import the repo at vercel.com (Add New → Project). `vercel.json` sets the
build. Add the environment variables there.

Without the two `VITE_PARTNER_SUPABASE_*` values the login page shows a
configuration notice instead of a sign-in form, so those are the first thing to
get from the chemicaldynamics.com (partner portal) Lovable/Supabase project.

## One-time backend setup (partner-portal Supabase project)

- Run `supabase/migrations/20260918000000_requests_and_events.sql` once. It creates
  `product_prices`, `requests`, and `events` with row-level security.
- Add the app's origin to Supabase Authentication → URL configuration.
- Server env: `ANTHROPIC_API_KEY` (photo reading), `RESEND_API_KEY` +
  `PRICE_REQUEST_TO` (requests), `STAFF_EMAILS` + `SUPABASE_SERVICE_ROLE_KEY`
  (Insights). See the table in `README.md`.

## What to review

1. **Sign in** with a partner account. Confirm the hand-off from the partner
   dashboard works if that link is added (README → "Single sign-on").
2. **Match a competitor**: try photo, paste, and typed entry. Paste a Helena CoRoN
   28-0-0 label to see a recognised label lead with Heron N28. Check that the
   competitor library is never visible to reps.
3. **Catalog**: the five scopes (Turf label book / Ag branded / All branded /
   Fertilizer tags / Everything), search, brand pills, label images opening.
4. **Imported labels**: `src/data/imported/REPORT.md` lists every decision from the
   501-file OneDrive import — 154 added, 192 skipped as duplicates of current
   products, 99 older versions, 16 proofs, and **38 held back** because the printed
   grade disagrees with the label's own analysis table. Someone who knows the
   products should skim "Added" for wrong brand / turf-ag / tag-vs-branded calls and
   decide what to do with the held-back 38 (fix the tag, or force it in with a
   `labels-inbox/products.csv` row).
5. **Requests**: request a price on a product with no price; request a product
   from the match results. Confirm the emails arrive at `PRICE_REQUEST_TO`.
6. **Insights** (`/insights`) with a staff email: numbers populate after a few
   actions. This page has not yet been exercised against real data.
7. **Header / footer / login styling** against the live chemicaldynamics.com site.
   The chrome was ported from the Partnerships project; a pixel-level pass with the
   real site open is still owed.

## Decisions still open

- **Rep-only access**: the login accepts any partner-portal account. Restricting it
  to reps needs the name of the table/column that marks a user as a rep.
- **Curated picks**: `recommend: [...]` on competitor entries pins CDI products to
  the top for a known label. Only one example is set (CoRoN 28-0-0 → Heron N28).
- **Prices**: none loaded yet; every product shows "Request a price" until rows
  exist in `product_prices`.
- **Lovable**: the code no longer depends on Lovable at runtime (audit in README).
  Lovable's GitHub sync normally creates its own repo, so check whether the
  original Lovable project can be pointed at this one before editing there;
  otherwise treat GitHub as the only place to change code.

## Re-running the label import

Raw label files are not in git (the OneDrive folder "All Labels_ 9.18.26" is the
source). To import more: drop files in `labels-inbox/`, then
`python3 scripts/prepare-labels.py` and `bun run import:labels`. Needs LibreOffice
and `pip install pymupdf python-docx`; no AI key required.

## Verified before hand-off

Typecheck and production build pass; headless-browser runs cover the login gate,
matching with a recognised label, all five catalog scopes with imported images,
price and product request forms, tracking payloads, and the Insights page (with a
placeholder Supabase project, so server calls were exercised only up to the
authentication check). Not verified: anything that needs the real partner
Supabase project, Resend, or an Anthropic key.
