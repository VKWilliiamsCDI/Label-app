/**
 * Text from CDI label and specimen-tag PDFs, read in the browser (or under Node for
 * tests) with pdf.js. Every page is one label.
 *
 * pdf.js returns text in drawing order, which on a multi-column label jumps between
 * columns, so the reading order is rebuilt from the layout: the page's columns are
 * the bands of text between empty vertical gutters, read left to right, each one top
 * to bottom. Within a line, cells are joined with a tab where there's a column gap
 * ("Total Nitrogen:\t7.00%"); a line that follows a clear vertical gap (a section
 * heading drawn as art, a new paragraph block) is marked `gap`. Large display type
 * (the product name and grade) is kept apart as `big`, except a signal word, which
 * stays in its column. Specimen tags printed two-up keep only the left copy.
 */
import type { TagLine } from "./tag";

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
}

export interface SourcePage {
  /** the file it came from */
  file: string;
  /** 1-based */
  page: number;
  pages: number;
  /** display type, top to bottom: "8-24-8", "Complete Liquid Supplement" */
  big: string[];
  lines: TagLine[];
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

/** Every page of a PDF, as label text. */
export async function readLabelPdf(bytes: Uint8Array, file: string): Promise<SourcePage[]> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({
    data: bytes,
    verbosity: 0,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise;
  try {
    const out: SourcePage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const tc = await page.getTextContent();
      const width = page.getViewport({ scale: 1 }).width;
      const items: Item[] = [];
      for (const it of tc.items) {
        if (!("str" in it)) continue;
        const t = it.transform as number[];
        items.push({
          str: it.str,
          x: t[4] ?? 0,
          y: t[5] ?? 0,
          w: it.width,
          size: Math.hypot(t[2] ?? 0, t[3] ?? 0) || Math.abs(t[0] ?? 0),
        });
      }
      out.push({ file, page: n, pages: doc.numPages, ...layoutText(items, width) });
      page.cleanup();
    }
    return out;
  } finally {
    await doc.destroy();
  }
}

/** First page only (the specimen-tag path). */
export async function pdfTagLines(bytes: Uint8Array): Promise<TagLine[]> {
  return (await readLabelPdf(bytes, "tag.pdf"))[0]?.lines ?? [];
}

const SIGNAL = /^(DANGER|WARNING|CAUTION)\b/;
const BIG_PT = 11;
/** section headings are set large on some labels: they are text, not display type */
const HEADING =
  /^(PRODUCT INFORMATION|DIRECTIONS|GUARANTEED ANALYSIS|APPLICATION RATES?|CROP RECOMMENDATIONS?|PRECAUTION|FIRST AID|CONDITIONS OF SALE|CONTAINER DISPOSAL|STORAGE|KEEP OUT OF|NET (WEIGHT|CONTENTS))/i;

export function layoutText(all: Item[], pageWidth: number): { big: string[]; lines: TagLine[] } {
  let items = all.filter((i) => i.str.trim());
  if (!items.length) return { big: [], lines: [] };
  // two-up sheet: the biggest, top-most text appears again further right on the same line
  const top = [...items].sort((a, b) => b.size - a.size || b.y - a.y)[0] as Item;
  const twin = items.find(
    (i) => i !== top && i.str === top.str && Math.abs(i.y - top.y) < 1 && i.x > top.x + 100,
  );
  if (twin) {
    const minX = Math.min(...items.filter((i) => i.x < twin.x).map((i) => i.x));
    const split = twin.x - (top.x - minX) - 2;
    items = items.filter((i) => i.x < split);
  }
  // display type: a tag's title is big too, but it is the whole top of the page, so a
  // tag (one column, title first) keeps it as its first lines
  const isBig = (i: Item) =>
    i.size >= BIG_PT && !SIGNAL.test(i.str.trim()) && !HEADING.test(i.str.trim());
  const bigItems = items.filter(isBig);
  const body = items.filter((i) => !isBig(i));
  const big = rows(bigItems).map((r) => joinRow(r));

  // columns: bands between empty gutters at least 4 pt wide
  const W = Math.ceil(Math.max(pageWidth, ...body.map((i) => i.x + i.w)));
  const cover = new Uint16Array(W + 1);
  for (const i of body)
    for (let x = Math.max(0, Math.floor(i.x)); x < Math.min(W, Math.ceil(i.x + i.w)); x++)
      cover[x] = (cover[x] ?? 0) + 1;
  const cuts: number[] = [];
  let start: number | null = null;
  for (let x = 0; x <= W; x++) {
    const empty = x === W || cover[x] === 0;
    if (empty && start === null) start = x;
    if (!empty && start !== null) {
      if (x - start >= 4 || start === 0) cuts.push((start + x) / 2);
      start = null;
    }
  }
  if (start !== null) cuts.push(W);
  if (cuts[0] !== 0) cuts.unshift(0);
  // a narrow band (a tag's value column, a lone number) belongs to the column on its left
  for (let k = cuts.length - 2; k >= 1; k--) {
    const lo = cuts[k] as number;
    const hi = cuts[k + 1] as number;
    const inBand = body.filter((i) => i.x + 0.5 >= lo && i.x < hi);
    const left = Math.min(...inBand.map((i) => i.x));
    const right = Math.max(...inBand.map((i) => i.x + i.w));
    if (!inBand.length || right - left < 80) cuts.splice(k, 1);
  }
  const lines: TagLine[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const lo = cuts[k] as number;
    const hi = cuts[k + 1] as number;
    const col = body.filter((i) => i.x + 0.5 >= lo && i.x < hi);
    let prevY: number | null = null;
    let prevSize = 0;
    for (const r of rows(col)) {
      const y = r[0]?.y ?? 0;
      const size = Math.max(...r.map((i) => i.size));
      const gap = prevY !== null && prevY - y > Math.max(prevSize, size) * 2.1;
      lines.push({ text: joinRow(r), size, col: k, ...(gap ? { gap: true } : {}) });
      prevY = y;
      prevSize = size;
    }
  }
  // a single-column page (a tag): its title is part of the text, at the top
  const cols = new Set(lines.map((l) => l.col)).size;
  if (cols <= 1 && bigItems.length)
    return {
      big,
      lines: [
        ...rows(bigItems).map((r) => ({
          text: joinRow(r),
          size: Math.max(...r.map((i) => i.size)),
          col: 0,
        })),
        ...lines,
      ],
    };
  return { big, lines };
}

/** group into lines, top to bottom (subscripts sit a little lower: same line) */
function rows(items: Item[]): Item[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const out: Item[][] = [];
  for (const it of sorted) {
    const row = out[out.length - 1];
    const ref = row?.[0];
    if (row && ref && Math.abs(ref.y - it.y) <= Math.max(2, Math.min(ref.size, it.size) * 0.45))
      row.push(it);
    else out.push([it]);
  }
  return out;
}

function joinRow(row: Item[]): string {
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
  return text
    .replace(/[ \u00a0]+/g, " ")
    .replace(/ ?\t ?/g, "\t")
    .trim();
}
