# Label inbox

Drop label files here, then run `bun run import:labels`.

- Images (`.jpg`, `.jpeg`, `.png`, `.webp`) and PDFs are read by Claude to pull
  the guaranteed analysis, derived-from, rates and weight per gallon.
- Optional `products.csv` (see `products.example.csv`) supplies or overrides
  fields for a file, e.g. the CDI brand, whether it is a branded label or a
  fertilizer tag, or the list price unit.
- Subfolders are fine; `branded/` or `tags/` as a folder name sets the listing.

The script writes `src/data/imported/index.ts` plus the label images, and
keeps a cache in `labels-inbox/.extracted/` so re-runs only read new files.
Nothing in this folder ships to the site except what the script copies out.
