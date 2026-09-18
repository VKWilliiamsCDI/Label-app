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

## Data

- `src/data/products.ts` — the 131 CDI products (T&O and Ag lines) with guaranteed analysis, derived-from, rates and weight per gallon. Matching logic in `src/lib/matcher.ts` is byte-identical to the original tool.
- `src/data/productLabels.ts` + `src/assets/product-labels/` — 118 official label images downloaded from chemicaldynamics.com, keyed by product id. Thirteen products (the three Dyna-Flo bulk grades and the Miscellaneous line) have no published label image yet.
- `src/data/competitors.ts` — the researched competitor library (Howard, BRANDT, Plant Food Systems, Wedgworth's, Harrell's, ProPlus, Diamond R). Each entry records its `status` and the label PDF it was read from.
- `src/data/competitorsMore.ts` — additional competitor labels. **Add new labels here.**

### Adding competitor labels

Three ways, from quickest to most rigorous:

1. **In the app.** Read a label with Photo / Paste / Type it in, then click
   _Copy as library entry_ above the results. Paste the JSON into
   `src/data/competitorsMore.ts` and fill in `brand` and, ideally, `url`.
2. **By hand.** Add an object to `MORE_COMPETITORS` following the existing
   entries. Nutrients are percent by weight as printed (P as P₂O₅, K as K₂O);
   leave zeros out. Useful flags: `srn`, `thio`, `acetate`, `wet`, `chelate`, `wt`.
3. **From the label PDF.** Same as above, but set `status: "verified"` and put
   the PDF link in `url`. Only verified entries get the green badge in the
   picker; anything else shows "confirm" and a notice above the results so a
   rep double-checks before quoting.

Entries with `hasData: false` still appear in the picker (greyed out, "label
needed") so it is obvious what is missing.

## Deployment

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
  lib/              matcher.ts, parseLabel.ts, read-label.functions.ts (AI photo reader), auth.tsx, supabase.ts
  data/             products.ts, productLabels.ts, competitors.ts, competitorsMore.ts
  assets/product-labels/
```
