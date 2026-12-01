import { PANEL_DARK, WHITE, NEAR_BLACK, isHex, luminance, readable, textOn } from "../color";
import type { Builder, LabelInput, Palette } from "../engine";
import { PRINT } from "../print-config";
import type { Para } from "../text";

/** Builders and colors used by more than one template. */

/** Partner colors after contrast checks; every template starts from this. */
export function partnerPalette(input: LabelInput): { palette: Palette; warnings: string[] } {
  const warnings: string[] = [];
  const { partner } = input;
  let primary = partner.primary_hex ?? "";
  if (!isHex(primary)) {
    warnings.push(`${partner.name} has no primary color; using near-black.`);
    primary = "#2B2B2B";
  }
  const accentRaw = isHex(partner.accent_hex) ? partner.accent_hex : primary;
  const accentOnDark = readable(accentRaw, PANEL_DARK, "Accent text on the dark panel");
  if (accentOnDark.warning) warnings.push(accentOnDark.warning);
  const band = primary;
  return {
    palette: {
      primary,
      accent: accentRaw,
      accentOnDark: accentOnDark.color,
      panel_dark: PANEL_DARK,
      white: WHITE,
      band,
      bandText: textOn(band),
      gaHeaderText: textOn(primary),
      ink: NEAR_BLACK,
      stamp: textOn(band),
    },
    warnings,
  };
}

export const lead = (
  label: string,
  body: string | null | undefined,
  leadColor: string,
  size: number,
  extra: Partial<Para> = {},
): Para => ({
  runs: [{ text: `${label} `, bold: true, color: leadColor }, { text: body ?? "" }],
  size,
  spaceAfter: 3,
  ...extra,
});

export const partnerLogo: Builder = (input, inner, _zone, palette) => {
  const band = palette["band"] ?? WHITE;
  const bandIsDark = luminance(band) < 0.2;
  const warnings: string[] = [];
  const { logo, partner } = input;
  if (!logo) {
    warnings.push(`${partner.name}: no logo on file. Placeholder drawn.`);
    const color = palette["bandText"] ?? NEAR_BLACK;
    return {
      ops: [{ kind: "rect", ...inner, stroke: color, strokePt: 0.75, radius: 0.04 }],
      blocks: [
        {
          box: { x: inner.x + 0.05, y: inner.y, w: inner.w - 0.1, h: inner.h },
          paras: [
            { runs: [{ text: partner.name.toUpperCase(), bold: true }], size: 9, align: "center" },
            { runs: [{ text: "logo" }], size: 6, align: "center" },
          ],
          valign: "middle",
          color,
        },
      ],
      warnings,
    };
  }
  if (partner.logo_is_light && !bandIsDark)
    warnings.push(
      `${partner.name}'s logo is white but the band ${band} is light: add a dark variant or a darker primary color.`,
    );
  if (!partner.logo_is_light && bandIsDark)
    warnings.push(
      `${partner.name}'s logo is dark on a dark band ${band}: check it reads, or upload a light variant.`,
    );
  const k = Math.min(inner.w / logo.pxW, inner.h / logo.pxH);
  const w = logo.pxW * k;
  const h = logo.pxH * k;
  const ppi = logo.pxW / w;
  if (ppi < PRINT.minLogoPpi)
    warnings.push(
      `Logo is ${Math.round(ppi)} ppi at placed size (under ${PRINT.minLogoPpi}). Request a vector or larger file.`,
    );
  return {
    ops: [
      {
        kind: "image",
        x: inner.x + (inner.w - w) / 2,
        y: inner.y + (inner.h - h) / 2,
        w,
        h,
        href: logo.href,
      },
    ],
    warnings,
  };
};
