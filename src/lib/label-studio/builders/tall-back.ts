import { upcSvg } from "../barcode";
import { PANEL_DARK, WHITE, NEAR_BLACK, isHex, luminance, readable, textOn } from "../color";
import {
  resolveLabel,
  type Box,
  type Builder,
  type LabelInput,
  type Op,
  type Palette,
  type ResolvedLabel,
  type Template,
} from "../engine";
import { ghsSvg } from "../ghs";
import { PRINT } from "../print-config";
import type { Para, Run, TextBlock } from "../text";
import { netWeightLbs, type GaRow } from "../types";
import tallBackTemplate from "../templates/tall-back.json";

/** Pending Eric's approval. */
export const MOCK_STAMP = "SAMPLE — NOT FOR SALE — NO GUARANTEED ANALYSIS";

const pct = (n: number) => `${n.toFixed(2)}%`;
const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** Fill in {product_name} with the partner's product name — never CDI's. */
export function substituteName(text: string, name: string) {
  return text.replace(/\{product_name\}/g, name);
}

export function tallBackPalette(input: LabelInput): { palette: Palette; warnings: string[] } {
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

const lead = (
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

const directions: Builder = (input, inner, zone, palette) => {
  const { content } = input;
  const size = zone.font?.size ?? 7.5;
  const accent = palette["accentOnDark"] ?? WHITE;
  const leading = zone.font?.leading ?? 1.2;
  const paras: Para[] = [
    {
      runs: [{ text: input.productName, bold: true, color: accent }],
      size: size * 1.6,
      leading: 1.1,
      spaceAfter: 5,
    },
  ];
  const warnings: string[] = [];
  if (content.directions) {
    paras.push(
      lead(
        "Directions for Use:",
        substituteName(content.directions, input.productName),
        accent,
        size,
        { leading },
      ),
    );
  } else warnings.push("Directions for use are empty in label_content.");
  if (content.small_plot_rate)
    paras.push(lead("Small Plots:", content.small_plot_rate, accent, size, { leading }));
  if (content.coverage_per_unit)
    paras.push(lead("Coverage:", content.coverage_per_unit, accent, size, { leading }));
  return { blocks: [{ box: inner, paras, color: WHITE }], warnings };
};

function gaParas(rows: GaRow[], size: number): Para[] {
  const out: Para[] = [];
  for (const r of rows) {
    const name = r.symbol ? `${r.nutrient} (${r.symbol})` : r.nutrient;
    out.push({
      runs: [{ text: r.not_more_than ? `${name}, not more than` : name, bold: !r.not_more_than }],
      right: { text: pct(r.percent), bold: !r.not_more_than },
      leader: true,
      size,
      spaceAfter: r.children?.length ? 0 : 1,
    });
    for (const c of r.children ?? []) {
      out.push({
        runs: [{ text: `${pct(c.percent)} ${c.form}` }],
        indent: 0.14,
        size,
        spaceAfter: 0,
      });
    }
  }
  return out;
}

const guaranteedAnalysis: Builder = (input, inner, zone, palette) => {
  const { content } = input;
  const size = zone.font?.size ?? 7;
  const primary = palette["primary"] ?? NEAR_BLACK;
  const headerH = 0.24;
  const ops: Op[] = [
    { kind: "rect", x: inner.x, y: inner.y, w: inner.w, h: headerH, fill: primary },
  ];
  const header: TextBlock = {
    box: { x: inner.x, y: inner.y, w: inner.w, h: headerH },
    paras: [
      { runs: [{ text: "GUARANTEED ANALYSIS", bold: true }], size: 9, align: "center", leading: 1 },
    ],
    valign: "middle",
    color: palette["gaHeaderText"] ?? WHITE,
  };
  const body: Box = {
    x: inner.x,
    y: inner.y + headerH + 0.06,
    w: inner.w,
    h: inner.h - headerH - 0.06,
  };
  const paras: Para[] = [];
  const warnings: string[] = [];

  if (input.mock) {
    paras.push({
      runs: [{ text: MOCK_STAMP, bold: true }],
      size: 9,
      align: "center",
      spaceBefore: 0,
      spaceAfter: 6,
    });
  } else {
    if (!content.guaranteed_analysis.rows.length)
      warnings.push("Guaranteed analysis is empty in label_content.");
    paras.push(...gaParas(content.guaranteed_analysis.rows, size));
    if (content.guaranteed_analysis.footnote)
      paras.push({
        runs: [{ text: content.guaranteed_analysis.footnote }],
        size: size - 0.5,
        spaceBefore: 2,
        spaceAfter: 2,
      });
    if (content.derived_from)
      paras.push({
        runs: [{ text: "Derived from: ", bold: true }, { text: content.derived_from }],
        size: size - 0.5,
        spaceBefore: 2,
        spaceAfter: 3,
      });
  }
  const facts: Run[][] = [];
  if (content.weight_per_gallon_lbs != null)
    facts.push([
      { text: "Weight per gallon: ", bold: true },
      { text: `${fmt(content.weight_per_gallon_lbs)} lbs` },
    ]);
  const net = netWeightLbs(content.weight_per_gallon_lbs, input.jugSizeGal);
  if (net != null)
    facts.push([
      { text: "Net weight: ", bold: true },
      { text: `${fmt(net)} lbs (${fmt(input.jugSizeGal ?? 0)} gal)` },
    ]);
  else warnings.push("Net weight can't be calculated: needs weight per gallon and jug size.");
  if (content.storage_temp)
    facts.push([{ text: "Storage: ", bold: true }, { text: content.storage_temp }]);
  for (const runs of facts) paras.push({ runs, size: size - 0.5, spaceAfter: 0 });

  return {
    ops,
    blocks: [header, { box: body, paras, color: palette["ink"] ?? NEAR_BLACK }],
    warnings,
  };
};

const hazards: Builder = (input, inner, zone, palette) => {
  const { content } = input;
  const size = zone.font?.size ?? 6.5;
  const ink = palette["ink"] ?? NEAR_BLACK;
  const ops: Op[] = [];
  const warnings: string[] = [];
  const pic = 0.55;
  content.ghs_pictograms.forEach((code, i) => {
    const g = ghsSvg(code);
    if (g.placeholder)
      warnings.push(`GHS pictogram ${code}: official artwork not loaded yet (placeholder drawn).`);
    ops.push({
      kind: "svg",
      x: inner.x + i * (pic + 0.04),
      y: inner.y,
      w: pic,
      h: pic,
      svg: g.svg,
    });
  });
  const picsW = content.ghs_pictograms.length
    ? content.ghs_pictograms.length * (pic + 0.04) + 0.04
    : 0;
  const top: TextBlock = {
    box: {
      x: inner.x + picsW,
      y: inner.y,
      w: inner.w - picsW,
      h: content.ghs_pictograms.length ? pic : 0.4,
    },
    paras: [
      ...(content.signal_word
        ? [
            {
              runs: [{ text: content.signal_word, bold: true }],
              size: size * 1.7,
              leading: 1.05,
              spaceAfter: 1,
            },
          ]
        : []),
      ...content.hazard_statements.map((h) => ({
        runs: [{ text: h, bold: true }],
        size,
        spaceAfter: 0,
      })),
    ],
    valign: "middle",
    color: ink,
  };
  if (!content.signal_word) warnings.push("Signal word is empty in label_content.");
  const restY = top.box.y + top.box.h + 0.06;
  const p = content.precautionary;
  const paras: Para[] = [];
  if (p.storage) paras.push(lead("Storage:", p.storage, ink, size));
  if (p.disposal) paras.push(lead("Disposal:", p.disposal, ink, size));
  if (p.other) paras.push({ runs: [{ text: p.other, bold: true }], size, spaceAfter: 0 });
  const rest: TextBlock = {
    box: { x: inner.x, y: restY, w: inner.w, h: inner.y + inner.h - restY },
    paras,
    color: ink,
  };
  return { ops, blocks: [top, rest], warnings };
};

const precautions: Builder = (input, inner, zone, palette) => {
  const p = input.content.precautionary;
  const size = zone.font?.size ?? 6.5;
  const ink = palette["ink"] ?? NEAR_BLACK;
  const paras: Para[] = [
    { runs: [{ text: "PRECAUTIONARY STATEMENTS", bold: true }], size: size + 0.5, spaceAfter: 2 },
  ];
  if (p.prevention) paras.push(lead("Prevention:", p.prevention, ink, size));
  const r = p.response ?? {};
  if (r.general || r.skin || r.eyes || r.ingestion || r.inhalation) {
    paras.push(lead("Response:", r.general ?? "", ink, size, { spaceAfter: 1 }));
    const sub: [string, string | undefined][] = [
      ["If on skin:", r.skin],
      ["If in eyes:", r.eyes],
      ["If swallowed:", r.ingestion],
      ["If inhaled:", r.inhalation],
    ];
    for (const [label, body] of sub)
      if (body) paras.push(lead(label, body, ink, size, { indent: 0.08, spaceAfter: 1 }));
  }
  const warnings = p.prevention ? [] : ["Precautionary statements are empty in label_content."];
  return { blocks: [{ box: inner, paras, color: ink }], warnings };
};

const partnerLogo: Builder = (input, inner, _zone, palette) => {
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

const manufacturedFor: Builder = (input, inner, zone, palette) => {
  const { partner, content } = input;
  const size = zone.font?.size ?? 6.5;
  const warnings: string[] = [];
  const cityLine = [partner.city, [partner.state, partner.zip].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const contact = [partner.phone, partner.website].filter(Boolean).join(" | ");
  if (!partner.street || !cityLine)
    warnings.push(`${partner.name}: street address missing for MANUFACTURED FOR.`);
  const paras: Para[] = [
    {
      runs: [
        { text: "MANUFACTURED FOR: ", bold: true },
        { text: partner.legal_name ?? partner.name, bold: true },
      ],
      size,
      spaceAfter: 0,
    },
    ...[partner.street, cityLine, contact]
      .filter((l): l is string => Boolean(l))
      .map((l) => ({ runs: [{ text: l }], size, spaceAfter: 0 })),
  ];
  if (content.warranty_text)
    paras.push({ runs: [{ text: content.warranty_text }], size: size - 0.5, spaceBefore: 3 });
  else warnings.push("Warranty / limitation text is empty in label_content.");
  return { blocks: [{ box: inner, paras, color: palette["bandText"] ?? NEAR_BLACK }], warnings };
};

const upc: Builder = (input, inner, zone) => {
  if (!input.upc) return { warnings: ["No UPC on the partner SKU: barcode left out."] };
  const code = upcSvg(input.upc);
  if ("error" in code) return { warnings: [code.error] };
  const rotated = (zone.rotate ?? 0) % 180 !== 0;
  const fw = rotated ? code.hIn : code.wIn;
  const fh = rotated ? code.wIn : code.hIn;
  const warnings: string[] = [];
  if (fw > inner.w + 1e-6 || fh > inner.h + 1e-6)
    warnings.push(`Barcode (${fw.toFixed(2)} × ${fh.toFixed(2)} in) is bigger than its zone.`);
  // centred footprint; the svg op box is the unrotated symbol, rotated about its centre
  const cx = inner.x + inner.w / 2;
  const cy = inner.y + inner.h / 2;
  return {
    ops: [
      { kind: "rect", x: cx - fw / 2, y: cy - fh / 2, w: fw, h: fh, fill: WHITE },
      {
        kind: "svg",
        x: cx - code.wIn / 2,
        y: cy - code.hIn / 2,
        w: code.wIn,
        h: code.hIn,
        svg: code.svg,
        rotate: zone.rotate ?? 0,
      },
    ],
    warnings,
  };
};

export const TALL_BACK_BUILDERS: Record<string, Builder> = {
  directions,
  guaranteed_analysis: guaranteedAnalysis,
  hazards,
  precautions,
  partner_logo: partnerLogo,
  manufactured_for: manufacturedFor,
  upc,
};

export function resolveTallBack(input: LabelInput): ResolvedLabel {
  const { palette, warnings } = tallBackPalette(input);
  if (input.content.status !== "approved" && !input.mock)
    warnings.unshift(
      `label_content for ${input.content.product_id} is a draft: it can only be exported in Mock mode.`,
    );
  return resolveLabel(tallBackTemplate as Template, input, TALL_BACK_BUILDERS, palette, warnings);
}
