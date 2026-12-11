/**
 * Text lines from a specimen tag PDF, read in the browser (or under Node for tests)
 * with pdf.js. Only the first page is read. Tags are often printed two-up on a
 * landscape sheet; when the title appears twice side by side, only the left copy is
 * kept. Each line's cells are joined with a tab wherever the tag leaves a column gap
 * ("Total Nitrogen:\t7.00%"), which is what the parser in tag.ts reads.
 */
import type { TagLine } from "./tag";

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
}

let pdfjsPromise: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | null = null;

/** pdf.js with its worker loaded on the main thread (one file, no worker URL to host) */
function loadPdfjs() {
  pdfjsPromise ??= (async () => {
    const worker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    (globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = worker;
    return import("pdfjs-dist/legacy/build/pdf.mjs");
  })();
  return pdfjsPromise;
}

export async function pdfTagLines(bytes: Uint8Array): Promise<TagLine[]> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({
    data: bytes,
    verbosity: 0,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise;
  try {
    const page = await doc.getPage(1);
    const tc = await page.getTextContent();
    const items: Item[] = [];
    for (const it of tc.items) {
      if (!("str" in it)) continue;
      const t = it.transform as number[];
      items.push({
        str: it.str,
        x: t[4] ?? 0,
        y: t[5] ?? 0,
        w: it.width,
        size: Math.abs(t[3] ?? t[0] ?? 0) || Math.abs(t[0] ?? 0),
      });
    }
    return linesFromItems(items);
  } finally {
    await doc.destroy();
  }
}

export function linesFromItems(all: Item[]): TagLine[] {
  const items = all.filter((i) => i.str.trim());
  if (!items.length) return [];
  // two-up sheet: the biggest, top-most text appears again further right on the same line
  const top = [...items].sort((a, b) => b.size - a.size || b.y - a.y)[0] as Item;
  const twin = items.find(
    (i) => i !== top && i.str === top.str && Math.abs(i.y - top.y) < 1 && i.x > top.x + 100,
  );
  let keep = items;
  if (twin) {
    const minX = Math.min(...items.filter((i) => i.x < twin.x).map((i) => i.x));
    const split = twin.x - (top.x - minX) - 2;
    keep = items.filter((i) => i.x < split);
  }
  // group into lines, top to bottom (subscripts sit a little lower: same line)
  const sorted = [...keep].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    const ref = row?.[0];
    if (row && ref && Math.abs(ref.y - it.y) <= Math.max(2.5, Math.min(ref.size, it.size) * 0.4))
      row.push(it);
    else rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let text = "";
    let end = -Infinity;
    for (const it of row) {
      const gap = it.x - end;
      if (text) {
        if (gap > Math.max(4, it.size * 0.6)) text += "\t";
        else if (gap > it.size * 0.12 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += " ";
      }
      text += it.str;
      end = it.x + it.w;
    }
    return {
      text: text
        .replace(/[ \u00a0]+/g, " ")
        .replace(/ ?\t ?/g, "\t")
        .trim(),
      size: Math.max(...row.map((i) => i.size)),
    };
  });
}
