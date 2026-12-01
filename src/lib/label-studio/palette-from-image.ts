/** Browser-only helpers for the builder: read a logo / palette file into colors. */

export interface ImageInfo {
  href: string;
  pxW: number;
  pxH: number;
  /** mostly white or very light artwork — needs a dark band */
  light: boolean;
  /** dominant colors, most common first, near-whites dropped */
  colors: string[];
}

const toHex = (r: number, g: number, b: number) =>
  "#" +
  [r, g, b]
    .map((v) => Math.round(v).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

const lum = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error("Couldn't read the file."));
    fr.readAsDataURL(file);
  });
}

export async function analyzeImage(href: string): Promise<ImageInfo> {
  const img = new Image();
  img.src = href;
  await img.decode();
  const pxW = img.naturalWidth || 1000;
  const pxH = img.naturalHeight || 1000;
  const k = Math.min(1, 120 / Math.max(pxW, pxH));
  const w = Math.max(1, Math.round(pxW * k));
  const h = Math.max(1, Math.round(pxH * k));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { href, pxW, pxH, light: false, colors: [] };
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let opaque = 0;
  let lumSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 0];
    if (a < 128) continue;
    opaque++;
    lumSum += lum(r, g, b);
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cur = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    cur.n++;
    cur.r += r;
    cur.g += g;
    cur.b += b;
    buckets.set(key, cur);
  }
  const ranked = [...buckets.values()]
    .map((v) => ({ n: v.n, r: v.r / v.n, g: v.g / v.n, b: v.b / v.n }))
    .filter((c) => lum(c.r, c.g, c.b) < 0.93)
    .sort((a, b) => b.n - a.n);
  const picked: { r: number; g: number; b: number }[] = [];
  for (const c of ranked) {
    if (picked.every((p) => Math.hypot(p.r - c.r, p.g - c.g, p.b - c.b) > 48)) picked.push(c);
    if (picked.length >= 6) break;
  }
  return {
    href,
    pxW,
    pxH,
    light: opaque > 0 && lumSum / opaque > 0.78,
    colors: picked.map((c) => toHex(c.r, c.g, c.b)),
  };
}

/** Hex codes from a text palette (CSS, JSON, a list, an exported swatch file). */
export function colorsFromText(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/#?\b([0-9a-f]{6})\b/gi)) {
    const h = `#${(m[1] ?? "").toUpperCase()}`;
    if (!out.includes(h)) out.push(h);
  }
  return out.slice(0, 8);
}

const sat = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx ? (mx - mn) / mx : 0;
};
const lumHex = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return lum((n >> 16) & 255, (n >> 8) & 255, n & 255);
};

/** Pick a band color (darker, common) and an accent (most colorful of the rest). */
export function suggestPrimaryAccent(colors: string[]): { primary?: string; accent?: string } {
  const primary = colors.find((c) => lumHex(c) < 0.55) ?? colors[0];
  const rest = colors.filter((c) => c !== primary);
  const accent = [...rest].sort((a, b) => sat(b) - sat(a))[0] ?? primary;
  return { ...(primary ? { primary } : {}), ...(accent ? { accent } : {}) };
}
