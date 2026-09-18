# Chemical Dynamics Product Match

Partner-only sales tool for Chemical Dynamics, Inc. reps. Show it a competitor's
liquid fertilizer label and it returns the CDI liquid nutritionals that do the
same job, with fit scores, nutrient bars, "why it matches" bullets and a
rate-equivalence calculation. It also carries the full CDI product catalog with
official label images and a tank-mix calculator.

Built with TanStack Start, React 19, TypeScript and Tailwind v4. Originally
built in [Lovable](https://lovable.dev); this repository is the source of truth.

## Running locally

```sh
bun install          # or: npm install
cp .env.example .env # then fill in the values below
bun run dev          # http://localhost:8080 (port printed on start)
```

Other scripts: `bun run build` (production build via Nitro), `bun run preview`,
`bun run lint`, `bun run format`. Type-check with `bunx tsc --noEmit`.

## Environment variables

| Variable                                | Where  | Purpose                                                                            |
| --------------------------------------- | ------ | ---------------------------------------------------------------------------------- |
| `VITE_PARTNER_SUPABASE_URL`             | client | Supabase URL of the **chemicaldynamics.com** project (partner accounts live there) |
| `VITE_PARTNER_SUPABASE_PUBLISHABLE_KEY` | client | Publishable (anon) key of that same project                                        |
| `LOVABLE_API_KEY`                       | server | Lovable AI gateway key used by the "Photo of label" reader                         |

`VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` are accepted as fallbacks,
but use the `VITE_PARTNER_*` names so enabling Lovable Cloud on _this_ project
never silently points the login at a different database.

## Partner login (chemicaldynamics.com)

Product Match is gated behind the same partner login as
`https://chemicaldynamics.com/auth?next=/rep-portal/dashboard`. Both sites use
the same Lovable Cloud (Supabase) project, so a rep signs in here with the
exact email and password they use on the main site. No accounts are created in
this app; password resets happen on chemicaldynamics.com.

How it works in the code:

- `src/lib/supabase.ts` creates a browser-only Supabase client from the env vars above.
- `src/lib/auth.tsx` provides `AuthProvider`, `useAuth()` and `RequireAuth`.
  Every route under `RequireAuth` (currently `/`) redirects signed-out visitors
  to `/login?next=<path>` and back again after sign-in.
- `src/routes/login.tsx` is the CDI-styled sign-in page.
- The site header shows the signed-in rep, a link back to the partner dashboard and Sign out.

### Setting it up

1. In the chemicaldynamics.com (CDI Partnerships) Lovable project, open Cloud
   settings and copy the project URL and publishable key.
2. Put them in this project's environment as `VITE_PARTNER_SUPABASE_URL` and
   `VITE_PARTNER_SUPABASE_PUBLISHABLE_KEY` (Lovable: Project settings → Environment
   variables; local: `.env`).
3. In the Supabase project's **Authentication → URL configuration**, add this
   app's origin (for example `https://match.chemicaldynamics.com/**`) to the
   redirect allow-list so password-reset and magic-link flows can land here too.

### Single sign-on from the partner dashboard

Sessions are stored per origin, so a rep who is already signed in on
chemicaldynamics.com is not automatically signed in here. The app accepts a
one-time hand-off in the URL hash, which the partner dashboard can use to open
Product Match without a second login:

```ts
// In the chemicaldynamics.com project, on the rep-portal dashboard:
const {
  data: { session },
} = await supabase.auth.getSession();
if (session) {
  const url = new URL("https://<product-match-host>/");
  url.hash = new URLSearchParams({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  }).toString();
  window.location.assign(url.toString());
}
```

`AuthProvider` calls `supabase.auth.setSession()` with those tokens, then scrubs
them from the address bar. Without the hand-off the rep simply sees `/login`.

Restricting the tool to a specific role (for example only users flagged as reps
in the main site's profile table) is a small follow-up once that table's name and
column are confirmed: check it in `RequireAuth` after `status === "signed-in"`.

## Catalog scopes, fertilizer tags and pricing

The **Product catalog** tab has five views, matching how reps sell:

| Scope           | What it shows                                                                              |
| --------------- | ------------------------------------------------------------------------------------------ |
| Turf label book | CDI-branded Turf & Ornamental labels (CEIA, Verdant, Heron, FLITE)                         |
| Ag branded      | CDI-branded agriculture labels (Dyna-Flo, DynaZone, Dyna Gold, Dyna-Gro, Dyna Green, SOAR) |
| All branded     | Every branded product                                                                      |
| Fertilizer tags | Grades sold on a plain fertilizer tag — the whole database of what CDI can supply          |
| Everything      | Branded and tags together                                                                  |

A product is a tag when it has `listing: 'tag'`. The three Dyna-Flo bulk grades are
already marked; add the rest in `src/data/fertilizerTags.ts` with the `tag({...})`
helper (only non-zero fields are needed). Tags are also candidates in _Match a
competitor_ and the mix calculator.

Every product card shows either its **list price** or **Price on request**, and a
filter narrows the catalog to one or the other.

### How a price request flows

1. The rep clicks _Request a price_ (or _Email me this price_), optionally adds a
   quantity and note, and sends.
2. `src/lib/price-request.functions.ts` verifies the rep's session, looks the product
   up in the `product_prices` table, then:
   - **list price on file** → emails the current price straight back to the rep, and
   - **no list price** → emails the request to the pricing team in `PRICE_REQUEST_TO`
     (reply-to is the rep, so answering the email answers the rep).
3. Either way the request is logged in `requests` with who asked, for what,
   and where it was routed — no more forwarding through orders.

Prices are maintained in the `product_prices` table (one row per product and unit,
keyed by the product `id` from `products.ts`), so updating a price sheet never needs
a code change. Run `supabase/migrations/20260918000000_requests_and_events.sql` once against the
partner-portal Supabase project to create both tables with row-level security
(partners can read prices and only their own requests).

## Usage tracking and the Insights page

Every meaningful action a rep takes is logged to the `events` table (fire-and-forget,
never blocks the tool): catalog searches, catalog scope switches, label images
opened, competitor labels matched (with the analysis, whether the library
recognised it, the top matches and whether the match was weak), and requests sent.
Partners can only insert their own rows; only staff read them.

`/insights` (linked in the header for staff) shows, for the last 7 / 30 / 90 days:
active partners, labels matched and the share with no close match, searches and
label opens, requests and how many are still open, activity per day, competitor
labels brought in, product gaps (weak matches — candidates for a new product), our
products surfaced first, labels opened, top searches, most active partners, and the
request queue with status.

Setup: put staff emails in `STAFF_EMAILS` (comma-separated) and the project's
`SUPABASE_SERVICE_ROLE_KEY` on the server so Insights can read every partner's
rows. Both stay server-side. Without the service key a staff member only sees their
own activity.

## Data

- `src/data/products.ts` — the 131 CDI products (T&O and Ag lines) with guaranteed analysis, derived-from, rates and weight per gallon. Matching logic in `src/lib/matcher.ts` is byte-identical to the original tool.
- `src/data/productLabels.ts` + `src/assets/product-labels/` — 118 official label images downloaded from chemicaldynamics.com, keyed by product id. Thirteen products (the three Dyna-Flo bulk grades and the Miscellaneous line) have no published label image yet.
- `src/data/competitors.ts` — the researched competitor library (Howard, BRANDT, Plant Food Systems, Wedgworth's, Harrell's, ProPlus, Diamond R). Each entry records its `status` and the label PDF it was read from.
- `src/data/competitorsMore.ts` — additional competitor labels. **Add new labels here.**

### Loading the label backlog (bulk import)

You do not need to attach labels one at a time. Put the files in `labels-inbox/`
(PDFs, Word tags, Excel or PowerPoint labels, JPG/PNG scans; subfolders are fine)
and run two commands:

```sh
python3 scripts/prepare-labels.py   # needs: pip install pymupdf python-docx, plus LibreOffice for Word/Excel files
bun run import:labels               # writes src/data/imported/ and the label images
```

**Prepare** converts Office files to PDF, renders page 1 of every file to a JPG
(so a Word tag is viewable in the catalog exactly like a printed label), reads the
text and parses the guaranteed analysis, weight per gallon, derived-from
statement and slow-release units deterministically. It also works out the brand,
product name and grade from the file name and text, and whether the file is a
finished label, a plain tag or a printer's proof. Nothing is sent to an AI model.
Results are cached in `labels-inbox/.extracted/`.

**Import** then:

- drops printer's proofs and files that are not labels,
- collapses versions of the same product (CASE / JUG / Flat Generic / Specimen /
  Word / PDF) to one, keeping the newest year and, within a year, the most
  readable format (flat generic art, then specimen sheets, then container labels),
- leaves every product already in `products.ts` untouched — the catalog holds the
  current versions — and reports those files as skipped,
- sets turf vs ag from the brand (CEIA / Verdant / Heron / FLITE are turf; SOAR,
  Dyna-Flo, Dyna Gold, DynaZone, Dyna Green and Dyna-Gro are ag branded) and marks
  unbranded files and "Tag" files as fertilizer tags,
- writes `src/data/imported/index.ts` plus resized label images, and
  `src/data/imported/REPORT.md` saying what was kept and what was skipped and why.

Review the report and the generated file (grades, product type and turf/ag are
the fields worth a glance), then commit them together with the copied images.
Optional `labels-inbox/products.csv` (see `products.example.csv`) pins the id,
brand, name, grade, listing, segment, type or weight for any file and wins over
what was read.

With `ANTHROPIC_API_KEY` set, `bun run import:labels` can instead read photos and
scans with Claude for files that were not prepared (for example phone photos of
competitor labels).

Getting a large folder here: share a OneDrive / Google Drive / Dropbox link (the
Claude Code environment's network access must allow that domain) or upload split
zips under 30 MB. The raw files are git-ignored on purpose — the OneDrive folder
stays the source of truth and only the generated data and resized images under
`src/` are committed.

### The competitor library (internal)

`src/data/competitors.ts` and `competitorsMore.ts` are never shown to reps. They
exist so a label a rep photographs, pastes or types is recognised by name: the
analysis is filled in from the library if the rep did not supply it, and any
`recommend: [...]` product ids on the entry are pinned to the top of the results
("with this label, send them to these"). Add curated picks there as you decide
them, for example:

```ts
{ id: 'helena-coron-28-0-0', brand: 'Helena', name: 'CoRoN 28-0-0', grade: '28-0-0', …, recommend: ['heron-n28', 'dz-n28'] }
```

### Adding competitor labels

Add an object to `MORE_COMPETITORS` following the existing entries. Nutrients are
percent by weight as printed (P as P₂O₅, K as K₂O); leave zeros out. Useful flags:
`srn`, `thio`, `acetate`, `wet`, `chelate`, `wt`, and `recommend` for the CDI
products to lead with. Set `status: "verified"` with the PDF link in `url` when the
numbers were read from the label; otherwise leave the "unverified" status so it is
clear the entry still needs checking.

## Lovable dependencies (audit)

The app was built in Lovable but is not tied to it. What remains, and what it means:

| Piece                                                    | Lovable-specific?                                                            | Risk if Lovable goes away                                                                                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@lovable.dev/vite-tanstack-config` (`vite.config.ts`)   | Yes — wraps TanStack Start, React, Tailwind, tsconfig paths and Nitro        | Low. It is a published npm package pinned in `bun.lock`; builds keep working. Swapping to a plain Vite config is a ~30-line change if ever wanted. |
| `src/lib/lovable-error-reporting.ts`, `error-capture.ts` | Reports runtime errors to the Lovable editor when present                    | None. Both are no-ops outside Lovable.                                                                                                             |
| Label photo reader                                       | Was Lovable-AI-only; now calls the Anthropic API first (`ANTHROPIC_API_KEY`) | None once `ANTHROPIC_API_KEY` is set.                                                                                                              |
| Partner login                                            | Supabase directly, not the Lovable Cloud SDK                                 | None. The partner portal's Supabase project is a standard Supabase project you own.                                                                |
| Hosting                                                  | Nitro output targets Cloudflare by default; Lovable publishes it for you     | Low. `bun run build` produces `.output/` you can host on Cloudflare, Vercel/Netlify (change the Nitro preset) or any Node host.                    |
| `.lovable/`, `AGENTS.md` notice, `bunfig.toml` excludes  | Editor metadata                                                              | None. Safe to delete if you leave Lovable.                                                                                                         |

Matching, product data, competitor library, catalog, mix calculator and pricing are
plain TypeScript with no Lovable dependency.

## Deployment

### Vercel (quickest way to get a test link)

`vercel.json` is already in the repo, so:

1. At vercel.com, **Add New → Project → Import** the `Chemical-Dynamics/Label-Matching-App`
   repository. Leave the detected settings alone (`vercel.json` sets install and build).
2. Under **Environment Variables** add, at minimum, `VITE_PARTNER_SUPABASE_URL` and
   `VITE_PARTNER_SUPABASE_PUBLISHABLE_KEY` (see the table above; without them the login
   page shows a configuration notice instead of a form). Add the server-side ones
   (`ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `PRICE_REQUEST_TO`, `STAFF_EMAILS`,
   `SUPABASE_SERVICE_ROLE_KEY`) when you want photo reading, requests and Insights live.
3. Click **Deploy**. Vercel gives you a `*.vercel.app` link; `main` is production and
   every other branch gets its own preview link on push.

The build runs Nitro with the `vercel` preset (Node 22 serverless function + static
assets). Redeploys happen automatically on every push.

`bun run build` produces a Nitro output in `.output/` targeting Cloudflare by
default (see `vite.config.ts`, which wraps `@lovable.dev/vite-tanstack-config`).
Publishing from Lovable works unchanged; connecting this GitHub repository to
the Lovable project keeps the two in sync.

## Project layout

```
src/
  routes/           __root.tsx (shell, AuthProvider), index.tsx (the tool), login.tsx
  components/match/ MatchPage, MatchCard, CatalogAndMix, ProductLabel
  components/site/  chrome.tsx (header / footer)
  lib/              matcher.ts, parseLabel.ts, read-label.functions.ts (AI photo reader),
                    auth.tsx, supabase.ts, pricing.ts, price-request.functions.ts
  data/             products.ts, fertilizerTags.ts, imported/ (generated), productLabels.ts,
                    competitors.ts, competitorsMore.ts (internal)
  assets/product-labels/
scripts/import-labels.ts  bulk label import (labels-inbox/ → src/data/imported/)
supabase/migrations/      pricing tables (product_prices, requests)
```
