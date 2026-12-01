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

## Status

1. Migration + seeds — done.
2. Tall back template — preview only, with stand-in copy.
3. Tall front template — preview only, with stand-in copy. Icons are Lucide (icons.ts); the
   Made in USA mark is a placeholder badge.
   Both are on `/label-studio/fixtures`; both need the PN 105784/105785 proofs in `fixtures/` for
   the 1/16 in overlay check.
4–7. Squat, PDF/PPTX export, mock stamp, compliance editor — to do.
