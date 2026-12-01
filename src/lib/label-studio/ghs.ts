/**
 * GHS pictograms as inline SVG (100 × 100 viewBox: red diamond, black symbol).
 * GHS07 (exclamation mark) is drawn here. The other pictograms still need the
 * official UNECE artwork (public domain) dropped in — until then they render
 * as a labelled placeholder and the preview warns.
 */

const DIAMOND =
  '<polygon points="50,3 97,50 50,97 3,50" fill="#fff" stroke="#E4001B" stroke-width="7" stroke-linejoin="miter"/>';

const SYMBOLS: Record<string, string> = {
  GHS07:
    '<rect x="44.5" y="24" width="11" height="36" rx="3" fill="#000"/><circle cx="50" cy="71" r="6.5" fill="#000"/>',
};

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

export function ghsSvg(code: string): { svg: string; placeholder: boolean } {
  const symbol = SYMBOLS[code];
  const body =
    symbol ??
    `<text x="50" y="55" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" text-anchor="middle" fill="#000">${code}</text>`;
  return {
    svg: `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">${DIAMOND}${body}</svg>`,
    placeholder: !symbol,
  };
}
