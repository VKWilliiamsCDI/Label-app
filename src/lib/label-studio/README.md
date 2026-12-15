# Label Studio

Staff-only white-label jug label generator (spec: LABEL-STUDIO-SPEC.md, owner CDI Marketing).
Every `/label-studio` page is behind `STAFF_EMAILS`; the label_content editor also needs
`COMPLIANCE_EMAILS`. The tables (`supabase/migrations/20261201000000_label_studio.sql`) have
no `authenticated` policies because partners sign in to the same Supabase project — all
access goes through `studio.functions.ts` with the service-role key.

## How a label is drawn

```
templates/*.json      geometry in inches (trim-relative), fills, font sizes, overflow rules
builders/*.ts         content bindings: label data → text blocks + vector ops
engine.ts             resolveLabel(): one ResolvedLabel (ops in inches) per label
text.ts               line breaking with Helvetica metrics, shrink-to-fit, 6 pt floor for regulatory text
LabelPreview.tsx      SVG preview of a ResolvedLabel (PDF and PPTX exporters will read the same object)
print-config.ts       bleed / safe zone / cut path / barcode size — placeholders until Prepress dielines
```

Lines are broken once, in `text.ts`, and every renderer draws those lines, so preview,
PDF and PPTX can't drift. The preview font is Arimo (Helvetica widths).

## Data

- `label_content` drafts are seeded from the TypeScript catalog: `bun run studio:seed content`
  (never overwrites existing rows; gaps go in `review_notes`).
- Partners: `bun run studio:seed partners partners_seed.csv --logos <dir>`.
- Both take `--dry-run`.

## Builder

`/label-studio/new` (`components/label-studio/Builder.tsx`): pick any of the 285 catalog products,
upload a logo (its colors are pulled automatically) and/or a color scheme (an image, or a text file
of hex codes), choose Tall or Squat and one of three designs, preview, and download a PDF proof.

- Content comes from the catalog via `stand-in.ts`; compliance text it doesn't have shows as
  [bracketed] stand-ins. Until label_content is approved the PDF carries a DRAFT PROOF watermark
  (Sample mode hides the GA and drops the watermark).
- `export-pdf.ts`: one page per label at trim + bleed, TrimBox/BleedBox set, vector barcode,
  pictograms and icons, optional 0.25 pt cut line. Fonts are standard Helvetica (not embedded yet).
- Standalone copy: `STUDIO_PAGE_PASSWORD=... bun run studio:page out.html` bundles the builder into
  one encrypted HTML file that opens with the password.

## Brand

The builder UI follows the CDI Brand Book (version one): CD Green `#1B7962`, Anti-Flash White
`#EFF4F2`, Smoky Black `#2A2B2B`, with Foam Green / Turf Green / Deep Stone / Ivory; Proxima Nova
with the guide's fallbacks Arial / Helvetica; heavy uppercase headings ending in a period and the
leaf mark. Logo artwork lives in `src/assets/brand/` and `brand.ts` (extracted from the guide's own
vectors). On labels, the MANUFACTURED BY block uses the real CDI wordmark — never re-typed or
recolored (guide: Logo Misuse) — at or above its 1.26 in print minimum.

## Designs

Three designs from the Super K white-label options sheet (rev 10 26 26), each in both shapes —
**Tall** (one 7 × 6.75 in label) and **Squat** (11 × 5.5 in wraparound) — picked under
"Size and design" (and the `format` + `design` CSV columns: bands / panel / cards, or 2 / 3 / 4):

- **Header bands** (`templates/{tall,squat}-bands.json`): logo box + name/grade in an accent
  block, pill headings; the GA panel grows with its rows.
- **Side panel** (`*-panel.json`): full-height primary panel with logo, name, grade, GA and net
  box; text columns beside it.
- **Cards** (`*-cards.json`): big two-color name with claim chips; tinted cards.

All print MANUFACTURED BY Chemical Dynamics and CDI's standard Conditions of Sale. Colors come
from the partner's main + accent; text colors are moved toward black/white (keeping the hue)
until they pass WCAG AA (4.5:1 small text, 3:1 for the big name/grade), and each adjustment is
listed in the checks. Builders: `builders/designs.ts`.

The earlier tall front + back pair (Plot Twist proofs) and its barcode were replaced by these.

## Bulk from CSV

The builder's **Bulk from CSV** tab (`BulkBuilder.tsx`, `bulk.ts`): one row per partner label.
Columns are matched by name with common aliases; only `partner` is required, blanks use the tab's
defaults. `product` takes an id or brand + name (ambiguous names are flagged), `primary`/`accent`
take hex codes (blank = pulled from the logo), `logo` is the file name of an uploaded logo.
Logos can be uploaded as images or as ZIPs of images (any folders; matched by file name, any case,
with or without extension), and the CSV step also takes one ZIP holding the CSV plus its logos
(`unzip.ts`: stored/deflated entries via the built-in DecompressionStream; no ZIP64 or passwords). Rows
with errors are listed and skipped. Download everything as one combined PDF, or a ZIP with one PDF
per row (`zip.ts`, stored). A template CSV downloads from the tab.

## Compliance review

`/label-studio/compliance` (tab shown only to `COMPLIANCE_EMAILS`) lists every catalog product
as Not started / Waiting for approval / Approved. `/label-studio/compliance/<product id>`
(`ComplianceEditor.tsx`) edits every label_content field with a live preview, starting from the
saved row, the catalog + printed-label copy (`stand-in.ts`), or an uploaded label PDF (`tag.ts`).

- **Save draft** writes the row as `draft`. **Approve as version** (e.g. `01 12.2026`) needs the
  "I checked this text" box and no blocking problems (`content-rules.ts`: no [bracketed]
  stand-ins, a GA, a signal word when hazards are set, an unused version name). The server
  (`content.functions.ts`) re-checks all of that and stamps `approved_by` / `approved_at` from
  the caller; the `label_content_snapshot` trigger copies it to `label_content_versions`.
- Who can approve: anyone in `COMPLIANCE_EMAILS`.
- The builders (single and bulk) print a product's **latest approved version**
  (`ApprovedContentProvider`), without the DRAFT PROOF stamp. Saving a new draft doesn't pull the
  approved version out of print; approving the draft replaces it. Text read from an uploaded
  file in the builder is always a draft. The standalone HTML copy has no server, so it is
  always draft.
- Needs `supabase/migrations/20261215000000_label_content_not_hazardous.sql`.

## Status

1. Migration + seeds — done.
   2–4. Tall and squat templates — three designs each, stand-in copy; need dielines to confirm sizes.
2. PDF — done (fonts not embedded yet). PPTX — to do.
3. Sample mode — done (stamp wording pending compliance). Version stamp — done.
4. Compliance editor + approval gate — done (see Compliance review below).
