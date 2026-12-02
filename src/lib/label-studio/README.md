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
of hex codes), choose Tall (front + back) or Squat, preview, and download a PDF proof.

- Content comes from the catalog via `stand-in.ts`; compliance text it doesn't have shows as
  [bracketed] stand-ins. Until label_content is approved the PDF carries a DRAFT PROOF watermark
  (Sample mode hides the GA and drops the watermark).
- `export-pdf.ts`: one page per label at trim + bleed, TrimBox/BleedBox set, vector barcode,
  pictograms and icons, optional 0.25 pt cut line. Fonts are standard Helvetica (not embedded yet).
- Standalone copy: `STUDIO_PAGE_PASSWORD=... bun run studio:page out.html` bundles the builder into
  one encrypted HTML file that opens with the password.

## Squat designs

Three squat layouts from the Super K white-label options sheet (rev 10 26 26), picked under
Size → Squat design (and the `design` CSV column: bands / panel / cards, or 2 / 3 / 4):

- **Header bands** (`templates/squat-bands.json`): logo box + name/grade in an accent block,
  four columns with pill headings; the GA panel grows with its rows.
- **Side panel** (`squat-panel.json`): full-height primary panel with logo, name, grade, GA and
  net box; three text columns.
- **Cards** (`squat-cards.json`): big two-color name with claim chips; four tinted cards.

All three print MANUFACTURED BY Chemical Dynamics and CDI's standard Conditions of Sale. Colors
come from the partner's main + accent; text colors are moved toward black/white (keeping the hue)
until they pass WCAG AA (4.5:1 small text, 3:1 for the big name/grade), and each adjustment is
listed in the checks. Builders: `builders/squat-designs.ts`.

## Bulk from CSV

The builder's **Bulk from CSV** tab (`BulkBuilder.tsx`, `bulk.ts`): one row per partner label.
Columns are matched by name with common aliases; only `partner` is required, blanks use the tab's
defaults. `product` takes an id or brand + name (ambiguous names are flagged), `primary`/`accent`
take hex codes (blank = pulled from the logo), `logo` is the file name of an uploaded logo. Rows
with errors are listed and skipped. Download everything as one combined PDF, or a ZIP with one PDF
per row (`zip.ts`, stored). A template CSV downloads from the tab.

## Status

1. Migration + seeds — done.
   2–4. Tall back, tall front, squat templates — done, stand-in copy; need the proofs/dieline for the
   1/16 in overlay check.
2. PDF — done (fonts not embedded yet). PPTX — to do.
3. Sample mode — done (stamp wording pending compliance). Version stamp — done.
4. Compliance editor + approval gate — to do.
