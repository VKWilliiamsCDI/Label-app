/**
 * GHS pictograms as inline SVG (100 × 100 viewBox: red diamond, black symbol), drawn
 * from plain paths so the PDF writer can redraw them as vectors.
 *
 * Drawn: GHS03 flame over circle, GHS05 corrosion, GHS07 exclamation mark, GHS08 health
 * hazard — the four that appear on CDI's labels. They are simplified renderings of the
 * UNECE symbols; for final print, swap in the official UNECE artwork (public domain).
 * Any other code renders as a labelled placeholder and the preview warns.
 */

const DIAMOND =
  '<polygon points="50,3 97,50 50,97 3,50" fill="#fff" stroke="#E4001B" stroke-width="7" stroke-linejoin="miter"/>';

const FLAME =
  "M50 14C53 22 61 26 61 35C61 40 58 43 55 44C57 40 56 35 52 32C52 38 47 40 46 45C45 40 43 37 40 36C41 41 38 44 39 48C34 45 33 40 33 36C33 27 44 23 50 14Z";

const SYMBOLS: Record<string, string> = {
  // flame over circle (oxidizer)
  GHS03:
    `<path fill="#000" d="${FLAME}"/>` +
    '<circle cx="50" cy="58" r="11" fill="none" stroke="#000" stroke-width="5"/>' +
    '<rect x="30" y="73" width="40" height="5" fill="#000"/>',
  // corrosion: two tubes pouring onto a surface and a hand
  GHS05:
    '<path fill="#000" d="M24 28L40 24L41 29L25 33Z"/>' +
    '<path fill="#000" d="M56 24L72 28L71 33L55 29Z"/>' +
    '<path fill="#000" d="M30 36L31 40M33 38L33 43M37 37L36 42" stroke="#000" stroke-width="2"/>' +
    '<path fill="#000" d="M62 36L62 41M66 37L67 42M70 36L71 40" stroke="#000" stroke-width="2"/>' +
    '<path fill="#000" d="M20 52L42 52L40 58L22 58Z"/>' +
    '<path fill="#000" d="M26 51C27 47 30 46 31 49C32 46 35 46 36 50Z"/>' +
    '<path fill="#000" d="M56 50L76 50C80 50 80 56 76 56L70 56L70 60L58 60C55 60 54 56 56 54Z"/>' +
    '<path fill="#000" d="M61 49C62 45 66 45 67 48C68 45 71 45 72 49Z"/>' +
    '<rect x="18" y="64" width="64" height="5" fill="#000"/>',
  // exclamation mark (irritant, harmful)
  GHS07:
    '<rect x="44.5" y="24" width="11" height="36" rx="3" fill="#000"/><circle cx="50" cy="71" r="6.5" fill="#000"/>',
  // health hazard: torso with a star burst on the chest
  GHS08:
    '<circle cx="50" cy="27" r="9" fill="#000"/>' +
    '<path fill="#000" d="M30 76C30 52 36 40 50 40C64 40 70 52 70 76Z"/>' +
    '<path fill="#fff" d="M50 47L53 55L61 53L56 59L63 64L55 64L56 72L50 66L44 72L45 64L37 64L44 59L39 53L47 55Z"/>',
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
