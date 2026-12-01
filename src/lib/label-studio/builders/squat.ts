import { NEAR_BLACK, WHITE } from "../color";
import {
  resolveLabel,
  type Box,
  type Builder,
  type LabelInput,
  type Op,
  type ResolvedLabel,
  type Template,
} from "../engine";
import { ghsSvg } from "../ghs";
import type { Para, TextBlock } from "../text";
import { netWeightLbs } from "../types";
import squatTemplate from "../templates/squat.json";
import { lead, partnerLogo, partnerPalette } from "./shared";
import { MOCK_STAMP, gaParas, substituteName } from "./tall-back";

const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** Header bar in the partner color with a centred caption; returns the box under it. */
function headerBar(
  inner: Box,
  y: number,
  text: string,
  palette: Record<string, string>,
): { ops: Op[]; block: TextBlock; bottom: number } {
  const h = 0.2;
  return {
    ops: [{ kind: "rect", x: inner.x, y, w: inner.w, h, fill: palette["primary"] ?? NEAR_BLACK }],
    block: {
      box: { x: inner.x, y, w: inner.w, h },
      paras: [{ runs: [{ text, bold: true }], size: 8, align: "center", leading: 1 }],
      valign: "middle",
      color: palette["gaHeaderText"] ?? WHITE,
    },
    bottom: y + h + 0.05,
  };
}

/** Left panel: GA, non-plant food, derived from, application rates, then MANUFACTURED FOR at the foot. */
const squatLeft: Builder = (input, inner, zone, palette) => {
  const { content, partner } = input;
  const size = zone.font?.size ?? 6.5;
  const ink = palette["ink"] ?? NEAR_BLACK;
  const warnings: string[] = [];
  const head = headerBar(inner, inner.y, "GUARANTEED ANALYSIS", palette);
  const ops: Op[] = [...head.ops];
  const paras: Para[] = [];
  if (input.mock) {
    paras.push({
      runs: [{ text: MOCK_STAMP, bold: true }],
      size: 8,
      align: "center",
      spaceAfter: 6,
    });
  } else {
    if (!content.guaranteed_analysis.rows.length) warnings.push("Guaranteed analysis is empty.");
    paras.push(...gaParas(content.guaranteed_analysis.rows, size));
    if (content.guaranteed_analysis.footnote)
      paras.push({
        runs: [{ text: content.guaranteed_analysis.footnote }],
        size: size - 0.5,
        spaceBefore: 2,
      });
    if (content.derived_from)
      paras.push({
        runs: [{ text: "Derived from: ", bold: true }, { text: content.derived_from }],
        size: size - 0.5,
        spaceBefore: 2,
        spaceAfter: 3,
      });
    if (content.non_plant_food.length) {
      paras.push({
        runs: [{ text: "NON-PLANT FOOD INGREDIENTS", bold: true }],
        size,
        spaceBefore: 3,
        spaceAfter: 1,
      });
      paras.push(...gaParas(content.non_plant_food, size));
      if (content.non_plant_food_derived_from)
        paras.push({
          runs: [
            { text: "Derived from: ", bold: true },
            { text: content.non_plant_food_derived_from },
          ],
          size: size - 0.5,
          spaceBefore: 2,
          spaceAfter: 3,
        });
    }
  }
  for (const r of content.application_rates)
    paras.push(lead(`${r.heading}:`, r.body, ink, size - 0.5, { spaceBefore: 2, spaceAfter: 1 }));
  if (content.directions)
    paras.push(
      lead("Directions:", substituteName(content.directions, input.productName), ink, size - 0.5, {
        spaceBefore: 2,
      }),
    );

  const mfgH = 0.62;
  const cityLine = [partner.city, [partner.state, partner.zip].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const contact = [partner.phone, partner.website].filter(Boolean).join(" | ");
  const mfg: TextBlock = {
    box: { x: inner.x, y: inner.y + inner.h - mfgH, w: inner.w, h: mfgH },
    paras: [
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
    ],
    valign: "bottom",
    color: ink,
  };
  if (!partner.street) warnings.push(`${partner.name}: address missing for MANUFACTURED FOR.`);
  const body: TextBlock = {
    box: {
      x: inner.x,
      y: head.bottom,
      w: inner.w,
      h: inner.y + inner.h - mfgH - 0.06 - head.bottom,
    },
    paras,
    color: ink,
  };
  return { ops, blocks: [head.block, body, mfg], warnings };
};

const squatName: Builder = (input, inner, zone, palette) => {
  const words = input.productName.trim().split(/\s+/);
  const ink = palette["bandText"] ?? WHITE;
  const paras: Para[] = [
    {
      runs: words.map((w, i) => ({ text: i < words.length - 1 ? `${w} ` : w, bold: true })),
      size: zone.font?.size ?? 34,
      leading: zone.font?.leading ?? 1,
      align: "center",
      spaceAfter: 4,
    },
  ];
  const npk = input.front?.analysisLine ?? null;
  const type = input.front?.productType;
  if (npk || type)
    paras.push({
      runs: [{ text: [npk, type].filter(Boolean).join("  /  ") }],
      size: 12,
      align: "center",
      leading: 1.1,
    });
  return { blocks: [{ box: inner, paras, valign: "middle", color: ink }] };
};

const squatDescription: Builder = (input, inner, zone, palette) => {
  const text = input.content.description ?? input.front?.secondaryClaim ?? "";
  if (!text) return { warnings: ["No product description for the center panel."] };
  return {
    blocks: [
      {
        box: inner,
        paras: [
          {
            runs: [{ text }],
            size: zone.font?.size ?? 11,
            leading: zone.font?.leading ?? 1.25,
            align: "center",
          },
        ],
        color: palette["bandText"] ?? WHITE,
      },
    ],
  };
};

const squatPrecautions: Builder = (input, inner, zone, palette) => {
  const { content } = input;
  const p = content.precautionary;
  const size = zone.font?.size ?? 6.5;
  const ink = palette["ink"] ?? NEAR_BLACK;
  const paras: Para[] = [];
  if (content.warranty_text)
    paras.push({ runs: [{ text: content.warranty_text }], size: size - 0.5, spaceAfter: 4 });
  paras.push({
    runs: [{ text: "PRECAUTIONARY STATEMENTS", bold: true }],
    size: size + 0.5,
    spaceAfter: 2,
  });
  if (p.prevention) paras.push(lead("Prevention:", p.prevention, ink, size));
  const r = p.response ?? {};
  const resp = [
    r.general,
    r.skin && `If on skin: ${r.skin}`,
    r.eyes && `If in eyes: ${r.eyes}`,
    r.ingestion && `If swallowed: ${r.ingestion}`,
    r.inhalation && `If inhaled: ${r.inhalation}`,
  ]
    .filter(Boolean)
    .join(" ");
  if (resp) paras.push(lead("Response:", resp, ink, size));
  if (p.storage) paras.push(lead("Storage:", p.storage, ink, size));
  if (p.disposal) paras.push(lead("Disposal:", p.disposal, ink, size));
  if (p.other) paras.push({ runs: [{ text: p.other, bold: true }], size, spaceAfter: 0 });
  return { blocks: [{ box: inner, paras, color: ink }] };
};

const squatHazard: Builder = (input, inner, zone, palette) => {
  const { content } = input;
  const ink = palette["ink"] ?? NEAR_BLACK;
  const size = zone.font?.size ?? 6.5;
  const ops: Op[] = [];
  const warnings: string[] = [];
  const pic = Math.min(0.62, inner.h);
  content.ghs_pictograms.forEach((code, i) => {
    const g = ghsSvg(code);
    if (g.placeholder) warnings.push(`GHS pictogram ${code}: official artwork not loaded yet.`);
    ops.push({
      kind: "svg",
      x: inner.x + i * (pic + 0.04),
      y: inner.y + (inner.h - pic) / 2,
      w: pic,
      h: pic,
      svg: g.svg,
    });
  });
  if (!content.ghs_pictograms.length)
    warnings.push("No GHS pictograms set (add them in label_content if the SDS calls for any).");
  const used = content.ghs_pictograms.length * (pic + 0.04);
  return {
    ops,
    blocks: [
      {
        box: { x: inner.x + used, y: inner.y, w: inner.w - used, h: inner.h },
        paras: [
          ...(content.signal_word
            ? [
                {
                  runs: [{ text: content.signal_word, bold: true }],
                  size: 13,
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
      },
    ],
    warnings,
  };
};

const squatFields: Builder = (input, inner, zone, palette) => {
  const ink = palette["ink"] ?? NEAR_BLACK;
  const size = zone.font?.size ?? 8;
  const net = netWeightLbs(input.content.weight_per_gallon_lbs, input.jugSizeGal);
  const contents =
    input.front?.netContents ??
    (input.jugSizeGal != null
      ? `${fmt(input.jugSizeGal)} gal (${(input.jugSizeGal * 3.78541).toFixed(2)} L)`
      : null);
  const warnings: string[] = [];
  if (net == null) warnings.push("Net weight needs weight per gallon and a jug size.");
  const row = (label: string, value: string | null): Para => ({
    runs: [{ text: `${label} `, bold: true }, { text: value ?? "________________" }],
    size,
    spaceAfter: 2,
  });
  const ops: Op[] = [
    {
      kind: "line",
      x1: inner.x,
      y1: inner.y,
      x2: inner.x + inner.w,
      y2: inner.y,
      stroke: "#9A9A9A",
      strokePt: 0.5,
    },
  ];
  return {
    ops,
    blocks: [
      {
        box: { x: inner.x, y: inner.y + 0.06, w: inner.w, h: inner.h - 0.06 },
        paras: [
          row("Net Weight:", net != null ? `${fmt(net)} lbs` : null),
          row("Net Contents:", contents),
          row("Lot Number:", null),
        ],
        valign: "middle",
        color: ink,
      },
    ],
    warnings,
  };
};

export const SQUAT_BUILDERS: Record<string, Builder> = {
  squat_left: squatLeft,
  partner_logo: partnerLogo,
  squat_name: squatName,
  squat_description: squatDescription,
  squat_precautions: squatPrecautions,
  squat_hazard: squatHazard,
  squat_fields: squatFields,
};

export function resolveSquat(input: LabelInput): ResolvedLabel {
  const { palette, warnings } = partnerPalette(input);
  if (input.content.status !== "approved" && !input.mock)
    warnings.unshift(
      `label_content for ${input.content.product_id} is a draft: it can only be exported in Mock mode.`,
    );
  return resolveLabel(squatTemplate as Template, input, SQUAT_BUILDERS, palette, warnings);
}
