# Chemical Dynamics Product Match

Rebuild the uploaded Product Match tool in this project, wearing the look of the CDI Partnerships site: deep green header bar, Poppins type, italic "CHEMICAL DYNAMICS" wordmark, light wash cards, dark footer.

## What the site will have

Front page (`/`) is the tool, with three tabs:

1. **Match a competitor** — three big buttons: photo of a label, paste label text, or type the numbers in. Results show the CDI products that replace it, with nutrient bars, why-it-matches bullets, and rate equivalence.
2. **Product catalog** — all 131 products, with a T&O / Ag switch, brand pills, and search.
3. **Mix calculator** — tank-mix math.

Shared CDI header (phone, location, wordmark, "Request a Quote") and footer wrap every page.

## Photo of a label

Take or upload a photo of a competitor label and the numbers fill in automatically. This turns on the built-in Lovable Cloud backend and uses Lovable AI to read the label — no outside account or key needed. If a photo can't be read, the page says so and offers paste/type instead.

## Design

Carry over the CDI site's colors, fonts, rounded-corner scale, and header/footer exactly. The tool's own accents (nutrient bars, brand pills for CEIA, Verdant, Heron, FLITE) are added as tokens in the site's style file so nothing is hardcoded.

## Technical notes

- Copy `src/data/products.ts`, `src/lib/matcher.ts`, `src/lib/parseLabel.ts` unchanged; port `MatchPage`, `MatchCard`, `CatalogAndMix` to the project's Tailwind v4 token names (`bg-wash`, `text-primary`, `border-border`, etc.) — no `tailwind.config.ts`, no `index.css`; tokens go in `src/styles.css` under `@theme inline`.
- Port `SiteHeader`/`SiteFooter` from the Partnerships project into `src/components/site/chrome.tsx`, adjusted to this project's routes; render them in `__root.tsx`. Load Poppins with a `<link>` in the root head.
- Rewrite `src/routes/index.tsx` as the tabbed page (client state, no router tabs) with its own `head()` metadata.
- Replace the Supabase/Anthropic edge function with a TanStack server function (`src/lib/read-label.functions.ts`) calling Lovable AI Gateway `google/gemini-3.7-flash` with the image, returning the parsed analysis via a Zod schema; handle 402/429 with clear in-app messages. Enable Lovable Cloud for this.
- Keep all matching/scoring logic byte-identical to the upload.
