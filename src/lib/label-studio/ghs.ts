/**
 * GHS pictograms as inline SVG (100 × 100 viewBox), drawn from plain paths so the
 * PDF writer redraws them as vectors.
 *
 * The art is the official UNECE GHS pictogram set (GHS01–GHS09; public domain, the
 * files UNECE distributes), taken from the npm package @ghs-hazard-pictograms/assets
 * 2.1.0 and flattened (transforms, styles and ellipses resolved into filled paths,
 * scaled so the red diamond fills the box) — see ghs-official.json. Nothing in the
 * symbols is redrawn by hand.
 */
import OFFICIAL from "./ghs-official.json";

interface ArtPath {
  d: string;
  fill?: string;
  stroke?: string;
  sw?: number;
}

const ART = OFFICIAL as Record<string, ArtPath[]>;

export const GHS_NAMES: Record<string, string> = {
  GHS01: "Exploding bomb",
  GHS02: "Flame",
  GHS03: "Flame over circle",
  GHS04: "Gas cylinder",
  GHS05: "Corrosion",
  GHS06: "Skull and crossbones",
  GHS07: "Exclamation mark",
  GHS08: "Health hazard",
  GHS09: "Environment",
};

const pathTag = (p: ArtPath) =>
  `<path d="${p.d}" fill="${p.fill ?? "none"}"` +
  (p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.sw ?? 1}"` : "") +
  "/>";

export function ghsSvg(code: string): { svg: string; placeholder: boolean } {
  const art = ART[code];
  const body = art
    ? art.map(pathTag).join("")
    : '<polygon points="50,3 97,50 50,97 3,50" fill="#fff" stroke="#E4001B" stroke-width="7"/>' +
      `<text x="50" y="55" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" text-anchor="middle" fill="#000">${code}</text>`;
  return {
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">${body}</svg>`,
    placeholder: !art,
  };
}
