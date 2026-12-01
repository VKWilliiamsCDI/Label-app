/** WCAG contrast helpers for text on partner-colored bands. */

export const NEAR_BLACK = "#1A1A1A";
export const WHITE = "#FFFFFF";
/** fill for the dark directions panel on the tall back */
export const PANEL_DARK = "#141414";

function channel(v: number) {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const m = hex.replace("#", "");
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** AA for normal text */
export const AA = 4.5;

/** White or near-black, whichever reads better on `bg`. */
export function textOn(bg: string): string {
  return contrast(WHITE, bg) >= contrast(NEAR_BLACK, bg) ? WHITE : NEAR_BLACK;
}

/**
 * Use `preferred` on `bg` if it passes AA, else fall back to white/near-black.
 * Returns the color used and a warning when the fallback kicked in.
 */
export function readable(
  preferred: string,
  bg: string,
  what: string,
  /** 4.5 for normal text; 3 for large text (18 pt+, or 14 pt+ bold) */
  min: number = AA,
  /** tried in order before falling back to white / near-black */
  fallbacks: string[] = [],
): { color: string; warning?: string } {
  if (contrast(preferred, bg) >= min) return { color: preferred };
  const color = fallbacks.find((c) => contrast(c, bg) >= min) ?? textOn(bg);
  const name = color === WHITE ? "white" : color === NEAR_BLACK ? "near-black" : color;
  return {
    color,
    warning: `${what}: ${preferred} on ${bg} is ${contrast(preferred, bg).toFixed(1)}:1 (under AA ${min}:1), switched to ${name}.`,
  };
}

/** AA for large text (18 pt+, or 14 pt+ bold) */
export const AA_LARGE = 3;

export const isHex = (v: unknown): v is string =>
  typeof v === "string" && /^#[0-9A-Fa-f]{6}$/.test(v);
