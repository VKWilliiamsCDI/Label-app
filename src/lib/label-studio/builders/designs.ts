import { AA, AA_LARGE, NEAR_BLACK, WHITE, ensureContrast, textOn, tint } from "../color";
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
import { CDI_HOUSE } from "../print-config";
import { CD_WORDMARK } from "../brand";
import { layoutBlock, measure, type Para, type Run, type TextBlock } from "../text";
import { netWeightLbs, type GaRow } from "../types";
import squatBands from "../templates/squat-bands.json";
import squatCards from "../templates/squat-cards.json";
import squatPanel from "../templates/squat-panel.json";
import tallBands from "../templates/tall-bands.json";
import tallCards from "../templates/tall-cards.json";
import tallPanel from "../templates/tall-panel.json";
import { MOCK_STAMP, partnerLogo, partnerPalette, substituteName } from "./shared";

/**
 * The three label designs from the Super K white-label options sheet, each in
 * two shapes: squat (11 × 5.5 in wraparound) and tall (7 × 6.75 in, one label).
 * 2 "Header bands", 3 "Side panel", 4 "Cards". Two partner colors drive
 * everything: primary (headings, panels, rules) and accent (hero, GA). Section
 * copy follows that sheet: Product Information, Application Rates, Guaranteed
 * Analysis, Directions for Use, Manufactured by Chemical Dynamics, hazard line,
 * precautions, Conditions of Sale, net box.
 */

export type Shape = "tall" | "squat";

export type Design = "bands" | "panel" | "cards";

export const DESIGNS: { id: Design; name: string; sub: string }[] = [
  { id: "bands", name: "Header bands", sub: "Name in a color block, pill headings" },
  { id: "panel", name: "Side panel", sub: "Full-height color panel on the left" },
  { id: "cards", name: "Cards", sub: "Big two-color name, tinted cards" },
];

const SI = (what: string) => `[${what}: approved copy from compliance]`;
const pct = (n: number) => `${n.toFixed(2)}%`;
const fmt = (n: number) => String(Math.round(n * 100) / 100);
const caps = (s: string) => s.toUpperCase();

type HeaderStyle = "pill" | "accent" | "primary";

/** grade shown next to the name, unless the name already contains it */
function gradeFor(input: LabelInput) {
  const g = input.copy?.analysisLine ?? "";
  return g && !input.productName.includes(g) ? g : "";
}

/** the not-hazardous line printed in the hazard box */
const NOT_HAZ_LINE = "Product is not classified as hazardous under 29 CFR 1910.1200.";

/**
 * The hazard box, centred: the official GHS pictograms with the signal word beside
 * them (or under them when the row is too narrow), then the hazard statements under
 * the signal word. Used twice: to size the box (resolveDesign grows it and moves the
 * column under it down) and to draw it.
 */
function hazardPlan(
  input: LabelInput,
  inner: Box,
  palette: Palette,
): { ops: Op[]; blocks: TextBlock[]; need: number; warnings: string[] } {
  const c = input.content;
  const ink = palette["ink"] ?? NEAR_BLACK;
  const warnings: string[] = [];
  const statementsSize = 7;
  const centred = (texts: string[], size: number, bold: boolean, first = 0): Para[] =>
    texts.map((t, i) => ({
      runs: [{ text: t, bold }],
      size,
      leading: 1.15,
      align: "center" as const,
      spaceBefore: i === 0 ? first : 1.5,
    }));
  if (!c.signal_word && c.not_hazardous) {
    const blk: TextBlock = {
      box: { ...inner, h: 10 },
      paras: centred([NOT_HAZ_LINE], statementsSize, true),
      color: ink,
    };
    const need = layoutBlock(blk, 1).height;
    const dy = Math.max(0, (inner.h - need) / 2);
    return {
      ops: [],
      blocks: [{ ...blk, box: { ...inner, y: inner.y + dy, h: inner.h - dy } }],
      need,
      warnings,
    };
  }
  const codes = c.ghs_pictograms;
  const sigText = c.signal_word ?? "[SIGNAL WORD]";
  const sigSize = 14;
  const sigH = (sigSize * 1.05) / 72;
  const sigW = measure(sigText, sigSize, true);
  const gap = 0.05;
  const picMax = 0.5;
  const n = codes.length;
  const rowW = (pic: number) => n * pic + Math.max(0, n - 1) * gap;
  // signal word beside the pictograms when they fit at a good size, else under them
  let pic = n ? Math.min(picMax, (inner.w - sigW - 0.1 - Math.max(0, n - 1) * gap) / n) : 0;
  const inline = n === 0 || pic >= 0.4;
  if (!inline) pic = Math.min(picMax, (inner.w - Math.max(0, n - 1) * gap) / n);
  if (n && pic < 0.3)
    warnings.push(
      `GHS pictograms are only ${pic.toFixed(2)} in wide here; check the minimum size.`,
    );
  const headH = inline ? Math.max(pic, sigH) : pic + 0.04 + sigH;
  const statements = c.hazard_statements.filter(Boolean);
  const stBlock: TextBlock = {
    box: { x: inner.x, y: 0, w: inner.w, h: 10 },
    // one centred paragraph: short lists read as one statement, long ones stay compact
    paras: centred(statements.length ? [statements.join(" ")] : [], statementsSize, true, 3),
    color: ink,
  };
  const stH = statements.length ? layoutBlock(stBlock, 1).height : 0;
  const need = headH + stH;
  const top = inner.y + Math.max(0, (inner.h - need) / 2);
  const ops: Op[] = [];
  const rowX = inline
    ? inner.x + (inner.w - (rowW(pic) + (n ? 0.1 : 0) + sigW)) / 2
    : inner.x + (inner.w - rowW(pic)) / 2;
  codes.forEach((code, i) => {
    const g = ghsSvg(code);
    if (g.placeholder)
      warnings.push(`GHS pictogram ${code}: no artwork for it yet (placeholder drawn).`);
    ops.push({
      kind: "svg",
      x: rowX + i * (pic + gap),
      y: top + (inline ? (headH - pic) / 2 : 0),
      w: pic,
      h: pic,
      svg: g.svg,
    });
  });
  const sigBaseline = inline
    ? top + headH / 2 + (sigSize * 0.36) / 72
    : top + pic + 0.04 + (sigSize * 0.8) / 72;
  ops.push({
    kind: "text",
    x: inline ? rowX + rowW(pic) + (n ? 0.1 : 0) : inner.x + (inner.w - sigW) / 2,
    y: sigBaseline,
    text: sigText,
    size: sigSize,
    bold: true,
    color: palette["accentOnHazard"] ?? NEAR_BLACK,
  });
  const stTop = top + headH;
  const blocks: TextBlock[] = statements.length
    ? [{ ...stBlock, box: { x: inner.x, y: stTop, w: inner.w, h: inner.y + inner.h - stTop } }]
    : [];
  return { ops, blocks, need, warnings };
}

function makeBuilders(style: HeaderStyle): Record<string, Builder> {
  const header = (text: string, palette: Palette, size: number): Para =>
    style === "pill"
      ? {
          runs: [{ text: caps(text), bold: true, color: palette["pillText"] ?? WHITE }],
          size: size + 0.5,
          leading: 1.1,
          bg: { fill: palette["primary"] ?? NEAR_BLACK, radius: 0.2, padX: 0.1, padY: 0.035 },
          spaceBefore: 5,
          spaceAfter: 3,
          keepWithNext: true,
        }
      : {
          runs: [
            {
              text: caps(text),
              bold: true,
              color: palette[style === "accent" ? "accentText" : "primaryText"] ?? NEAR_BLACK,
            },
          ],
          size: size + 2.5,
          leading: 1.1,
          spaceBefore: 6,
          spaceAfter: 2,
          keepWithNext: true,
        };

  const lead = (label: string, body: string, size: number, extra: Partial<Para> = {}): Para => ({
    runs: [{ text: `${label} `, bold: true }, { text: body }],
    size,
    spaceAfter: 2,
    ...extra,
  });
  const sub = (label: string, body: string, size: number): Para => ({
    runs: [{ text: `${label} `, italic: true }, { text: body }],
    size,
    spaceAfter: 1.5,
  });

  const description = (input: LabelInput) => input.content.description ?? SI("Product information");
  const ratesParas = (input: LabelInput, size: number): Para[] => {
    const rates = input.content.application_rates;
    if (!rates.length) return [{ runs: [{ text: SI("Application rates") }], size }];
    const generic = (h: string) => /^(application rates?|rates?|general)$/i.test(h.trim());
    return rates.map((r) => ({
      runs: [
        ...(generic(r.heading) ? [] : [{ text: `${r.heading}: `, bold: true }]),
        { text: substituteName(r.body, input.productName) },
      ],
      size,
      spaceAfter: 2,
    }));
  };
  /** directions plus any use notes (tank mix, timing) printed on the label */
  const directionsText = (input: LabelInput) =>
    substituteName(
      [input.content.directions, input.content.use_notes].filter(Boolean).join(" "),
      input.productName,
    );

  /** GA rows with a hairline under each and the value right-aligned in color */
  function gaRuled(
    input: LabelInput,
    size: number,
    value: string,
    rule: string,
    text?: string,
  ): Para[] {
    const ga = input.content.guaranteed_analysis;
    if (input.mock)
      return [
        {
          runs: [{ text: MOCK_STAMP, bold: true }],
          size: size + 0.5,
          align: "center",
          spaceAfter: 4,
        },
      ];
    const rowPara = (r: GaRow): Para[] => {
      const name = r.symbol ? `${r.nutrient} (${r.symbol})` : r.nutrient;
      const out: Para[] = [
        {
          runs: [
            {
              text: r.not_more_than ? `${name}, not more than` : name,
              ...(text ? { color: text } : {}),
            },
          ],
          right: { text: pct(r.percent), bold: true, color: value },
          rule: { color: rule, weightPt: 0.6 },
          size,
          spaceAfter: 1.5,
        },
      ];
      for (const c of r.children ?? [])
        out.push({
          runs: [{ text: `${pct(c.percent)} ${c.form}`, ...(text ? { color: text } : {}) }],
          indent: 0.12,
          size: size - 0.5,
          spaceAfter: 0.5,
        });
      return out;
    };
    const paras = ga.rows.flatMap(rowPara);
    if (!paras.length) paras.push({ runs: [{ text: SI("Guaranteed analysis") }], size });
    if (ga.footnote) paras.push({ runs: [{ text: ga.footnote }], size: size - 1, spaceBefore: 2 });
    if (input.content.derived_from)
      paras.push({
        runs: [{ text: `Derived From: ${input.content.derived_from}` }],
        size: size - 1,
        spaceBefore: 3,
      });
    return paras;
  }

  const gaHeader = (palette: Palette, size: number, color?: string): Para => ({
    runs: [
      {
        text: "GUARANTEED ANALYSIS",
        bold: true,
        color: color ?? palette["accentText"] ?? NEAR_BLACK,
      },
    ],
    size: size + 3,
    leading: 1.1,
    spaceAfter: 3,
  });

  const precautions = (input: LabelInput, size: number, withKeep: boolean): Para[] => {
    const p = input.content.precautionary;
    const r = p.response ?? {};
    const out: Para[] = [];
    if (p.prevention) out.push(lead("PREVENTION:", p.prevention, size));
    if (r.general) out.push(lead("RESPONSE:", r.general, size));
    if (r.ingestion) out.push(sub("If swallowed:", r.ingestion, size));
    if (r.skin) out.push(sub("If on skin (or hair):", r.skin, size));
    if (r.inhalation) out.push(sub("If inhaled:", r.inhalation, size));
    if (r.eyes) out.push(sub("If in eyes:", r.eyes, size));
    if (p.storage) out.push(lead("STORAGE:", p.storage, size));
    if (p.disposal) out.push(lead("CONTAINER DISPOSAL:", p.disposal, size));
    if (withKeep && p.other)
      out.push({ runs: [{ text: p.other }], size: size - 0.8, spaceBefore: 5 });
    return out;
  };

  const block = (
    inner: Box,
    paras: Para[],
    color: string,
    valign?: TextBlock["valign"],
  ): TextBlock => ({
    box: inner,
    paras,
    color,
    ...(valign ? { valign } : {}),
  });

  const b: Record<string, Builder> = {
    /** logo on a white ground (the logo box in every design) */
    logo_on_white: (input, inner, zone, palette) =>
      partnerLogo(input, inner, zone, {
        ...palette,
        band: WHITE,
        bandText: palette["muted"] ?? "#8A8A8A",
      }),

    /** design 2: name + grade pill (beside it, or under it when narrow) + claims line, in the accent block */
    hero_bands: (input, inner, _zone, palette) => {
      const onHero = palette["heroText"] ?? WHITE;
      const grade = gradeFor(input);
      const claims = (input.copy?.claims ?? []).filter(Boolean).map(caps).join("  |  ");
      const subH = claims ? 0.28 : 0;
      const room = inner.h - subH;
      const pillW = (sz: number) => (grade ? measure(grade, sz * 0.66, true) + 0.3 : 0);
      const nameW = (sz: number) => measure(input.productName, sz, true);
      const sideBySide = (sz: number) =>
        nameW(sz) + (grade ? 0.16 + pillW(sz) : 0) <= inner.w && sz / 72 <= room;
      const stacked = (sz: number) =>
        Math.max(nameW(sz), pillW(sz)) <= inner.w &&
        (sz + (grade ? sz * 0.66 * 1.25 + 4 : 0)) / 72 <= room;
      let s = 60;
      while (s > 18 && !sideBySide(s)) s -= 1;
      let stack = false;
      if (grade && s < 34) {
        let t = 60;
        while (t > 18 && !stacked(t)) t -= 1;
        if (t > s) {
          s = t;
          stack = true;
        }
      }
      const gs = s * 0.66;
      const ph = (gs * 1.25) / 72;
      const nameH = s / 72;
      const blockH = stack ? nameH + 4 / 72 + ph : nameH;
      const top = inner.y + (room - blockH) / 2;
      const baseline = top + nameH * 0.8;
      const rowW = stack ? nameW(s) : nameW(s) + (grade ? 0.16 + pillW(s) : 0);
      const nameX = inner.x + (inner.w - rowW) / 2;
      const ops: Op[] = [
        {
          kind: "text",
          x: nameX,
          y: baseline,
          text: input.productName,
          size: s,
          bold: true,
          color: onHero,
        },
      ];
      if (grade) {
        const gx = stack ? inner.x + (inner.w - pillW(s)) / 2 : nameX + nameW(s) + 0.16;
        const py = stack ? top + nameH + 4 / 72 : baseline - nameH * 0.72 + (nameH * 0.72 - ph) / 2;
        ops.push({ kind: "rect", x: gx, y: py, w: pillW(s), h: ph, fill: WHITE, radius: 0.06 });
        ops.push({
          kind: "text",
          x: gx + 0.15,
          y: py + ph * 0.5 + (gs * 0.36) / 72,
          text: grade,
          size: gs,
          bold: true,
          color: palette["accentOnWhite"] ?? NEAR_BLACK,
        });
      }
      const blocks: TextBlock[] = claims
        ? [
            block(
              { x: inner.x, y: inner.y + inner.h - subH, w: inner.w, h: subH },
              [{ runs: [{ text: claims, bold: true }], size: 9.5, noWrap: true, align: "center" }],
              onHero,
              "bottom",
            ),
          ]
        : [];
      return { ops, blocks };
    },

    /** design 3: name then grade, stacked on the side panel */
    name_stack: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 40;
      const grade = gradeFor(input);
      const paras: Para[] = [
        { runs: [{ text: input.productName, bold: true }], size: s, leading: 1.0, align: "center" },
      ];
      if (grade)
        paras.push({
          runs: [{ text: grade, bold: true, color: palette["accentOnPanel"] ?? WHITE }],
          size: s * 1.25,
          leading: 1.0,
          noWrap: true,
          align: "center",
        });
      return { blocks: [block(inner, paras, palette["panelText"] ?? WHITE, "middle")] };
    },

    /** design 4: "Super K 0-0-24" on one line, name in primary, grade in accent */
    name_inline: (input, inner, zone, palette) => {
      const grade = gradeFor(input);
      const runs: Run[] = [
        { text: input.productName, bold: true, color: palette["nameText"] ?? NEAR_BLACK },
      ];
      if (grade)
        runs.push({ text: ` ${grade}`, bold: true, color: palette["accentOnWhite"] ?? NEAR_BLACK });
      return {
        blocks: [
          block(
            inner,
            [{ runs, size: zone.font?.size ?? 64, leading: 1.0, noWrap: true, align: "center" }],
            NEAR_BLACK,
            "middle",
          ),
        ],
      };
    },

    /** design 4: claim chips */
    chips: (input, inner, _zone, palette) => {
      let claims = (input.copy?.claims ?? []).filter(Boolean).slice(0, 3).map(caps);
      if (!claims.length) return {};
      const warnings: string[] = [];
      const gap = 0.1;
      const padX = (sz: number) => (sz / 72) * 1.6;
      const total = (list: string[], sz: number) =>
        list.reduce((w, c) => w + measure(c, sz, true) + 2 * padX(sz), 0) + gap * (list.length - 1);
      let size = 9;
      while (size > 6 && total(claims, size) > inner.w) size -= 0.25;
      while (claims.length > 1 && total(claims, size) > inner.w) {
        warnings.push(
          `Claim "${claims[claims.length - 1]}" doesn't fit beside the others; left off.`,
        );
        claims = claims.slice(0, -1);
      }
      const ops: Op[] = [];
      let x = inner.x;
      for (const c of claims) {
        const w = measure(c, size, true) + 2 * padX(size);
        ops.push({
          kind: "rect",
          x,
          y: inner.y,
          w,
          h: inner.h,
          fill: palette["tintP"] ?? "#EEE",
          radius: inner.h / 2,
        });
        ops.push({
          kind: "text",
          x: x + padX(size),
          y: inner.y + inner.h / 2 + (size * 0.36) / 72,
          text: c,
          size,
          bold: true,
          color: palette["primaryText"] ?? NEAR_BLACK,
        });
        x += w + gap;
      }
      return { ops, warnings };
    },

    info_rates: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 8;
      const ink = palette["ink"] ?? NEAR_BLACK;
      return {
        blocks: [
          block(
            inner,
            [
              { ...header("Product information", palette, s), spaceBefore: 0 },
              { runs: [{ text: description(input) }], size: s + 0.5, leading: 1.3, spaceAfter: 2 },
              header("Application rates", palette, s),
              ...ratesParas(input, s - 1),
            ],
            ink,
          ),
        ],
      };
    },

    info_directions: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 8;
      return {
        blocks: [
          block(
            inner,
            [
              { ...header("Product information", palette, s), spaceBefore: 0 },
              { runs: [{ text: description(input) }], size: s + 0.5, leading: 1.35, spaceAfter: 4 },
              { ...header("Directions for use", palette, s), spaceBefore: 10 },
              { runs: [{ text: directionsText(input) }], size: s + 0.5, leading: 1.35 },
            ],
            palette["ink"] ?? NEAR_BLACK,
          ),
        ],
      };
    },

    rates: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 7.8;
      return {
        blocks: [
          block(
            inner,
            [
              { ...header("Application rates", palette, s), spaceBefore: 0 },
              ...ratesParas(input, s + 0.5),
            ],
            palette["ink"] ?? NEAR_BLACK,
          ),
        ],
      };
    },

    ga_ruled: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 7.5;
      const accent = palette["accentText"] ?? NEAR_BLACK;
      return {
        blocks: [
          block(
            inner,
            [gaHeader(palette, s), ...gaRuled(input, s, accent, accent)],
            palette["ink"] ?? NEAR_BLACK,
          ),
        ],
      };
    },

    ga_directions: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 7.5;
      const accent = palette["accentText"] ?? NEAR_BLACK;
      return {
        blocks: [
          block(
            inner,
            [
              gaHeader(palette, s),
              ...gaRuled(input, s, accent, palette["ruleOnCard"] ?? "#9AA5A0"),
              { ...header("Directions for use", palette, s), spaceBefore: 9 },
              { runs: [{ text: directionsText(input) }], size: s + 0.5, leading: 1.3 },
            ],
            palette["ink"] ?? NEAR_BLACK,
          ),
        ],
      };
    },

    /** design 2: GA in a tinted panel that grows with its rows, then directions under it */
    ga_directions_bands: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 7.5;
      const accent = palette["accentText"] ?? NEAR_BLACK;
      const group = { id: "ga", fill: palette["tintA"] ?? "#FDECDE", radius: 0.08, pad: 0.1 };
      const ga = [gaHeader(palette, s), ...gaRuled(input, s, accent, accent)].map((p) => ({
        ...p,
        group,
      }));
      return {
        blocks: [
          block(
            inner,
            [
              ...ga,
              { ...header("Directions for use", palette, s), spaceBefore: 8 },
              { runs: [{ text: directionsText(input) }], size: s, leading: 1.3 },
            ],
            palette["ink"] ?? NEAR_BLACK,
          ),
        ],
      };
    },

    ga_on_panel: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 7.5;
      const t = palette["panelText"] ?? WHITE;
      return {
        blocks: [
          block(
            inner,
            [
              {
                runs: [{ text: "GUARANTEED ANALYSIS", bold: true }],
                size: s + 2.5,
                leading: 1.1,
                spaceAfter: 4,
              },
              ...gaRuled(input, s + 0.5, t, t, t),
            ],
            t,
          ),
        ],
      };
    },

    directions: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 7.5;
      return {
        blocks: [
          block(
            inner,
            [
              { ...header("Directions for use", palette, s), spaceBefore: 0 },
              { runs: [{ text: directionsText(input) }], size: s, leading: 1.3 },
            ],
            palette["ink"] ?? NEAR_BLACK,
          ),
        ],
      };
    },

    /**
     * MANUFACTURED BY / the CDI wordmark / address / weight per gallon. The wordmark is the
     * brand guide's own artwork (never re-typed or recolored), at or above its 1.26 in
     * print minimum, and only ever on this light panel.
     */
    mfg_cdi: (input, inner, _zone, palette) => {
      const wt = input.content.weight_per_gallon_lbs;
      const ink = palette["ink"] ?? NEAR_BLACK;
      const warnings: string[] =
        wt == null ? ["Weight per gallon is missing for this product."] : [];
      const capH = (6.5 * 1.2) / 72;
      const gap = 0.05;
      const logoW = Math.min(inner.w * 0.88, 1.9);
      const logoH = (logoW * CD_WORDMARK.pxH) / CD_WORDMARK.pxW;
      if (logoW < CD_WORDMARK.minPrintWidthIn - 1e-6)
        warnings.push(
          `CDI logo is ${logoW.toFixed(2)} in wide, under the brand guide's ${CD_WORDMARK.minPrintWidthIn} in print minimum.`,
        );
      const restParas: Para[] = [
        {
          runs: [
            {
              text: `${CDI_HOUSE.street} | ${CDI_HOUSE.city}, ${CDI_HOUSE.state} ${CDI_HOUSE.zip} | ${CDI_HOUSE.phone}`,
            },
          ],
          size: 6,
          align: "center",
          leading: 1.2,
        },
        ...(wt != null
          ? [
              {
                runs: [{ text: `Weight per gallon: ${fmt(wt)} lbs` }],
                size: 6,
                align: "center" as const,
                leading: 1.2,
              },
            ]
          : []),
      ];
      const restH = layoutBlock(
        { box: { ...inner, h: 10 }, paras: restParas, color: ink },
        1,
      ).height;
      const total = capH + gap + logoH + gap + restH;
      const top = inner.y + Math.max(0, (inner.h - total) / 2);
      const restY = top + capH + gap + logoH + gap;
      return {
        ops: [
          {
            kind: "image",
            x: inner.x + (inner.w - logoW) / 2,
            y: top + capH + gap,
            w: logoW,
            h: logoH,
            href: CD_WORDMARK.src,
          },
        ],
        blocks: [
          block(
            { x: inner.x, y: top, w: inner.w, h: capH },
            [{ runs: [{ text: "MANUFACTURED BY" }], size: 6.5, align: "center", leading: 1.2 }],
            ink,
          ),
          block(
            { x: inner.x, y: restY, w: inner.w, h: Math.max(0.05, inner.y + inner.h - restY) },
            restParas,
            ink,
          ),
        ],
        warnings,
      };
    },

    /** the hazard box: pictograms + signal word, the hazard statements under them, centred */
    hazard_line: (input, inner, _zone, palette) => {
      const { ops, blocks, warnings } = hazardPlan(input, inner, palette);
      return { ops, blocks, warnings };
    },

    precautions_keep: (input, inner, zone, palette) => ({
      blocks: [
        block(
          inner,
          precautions(input, zone.font?.size ?? 6.8, true),
          palette["ink"] ?? NEAR_BLACK,
        ),
      ],
    }),

    precautions_conditions: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 6.8;
      return {
        blocks: [
          block(
            inner,
            [
              ...precautions(input, s, false),
              { ...header("Conditions of sale", palette, s), spaceBefore: 10 },
              {
                runs: [{ text: input.content.warranty_text ?? SI("Conditions of sale") }],
                size: s - 0.3,
                leading: 1.15,
              },
            ],
            palette["ink"] ?? NEAR_BLACK,
          ),
        ],
      };
    },

    keep_away: (input, inner, zone, palette) => {
      const t = input.content.precautionary.other;
      return t
        ? {
            blocks: [
              block(
                inner,
                [{ runs: [{ text: t }], size: zone.font?.size ?? 6 }],
                palette["ink"] ?? NEAR_BLACK,
                "bottom",
              ),
            ],
          }
        : {};
    },

    conditions: (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 6.8;
      return {
        blocks: [
          block(
            inner,
            [
              { ...header("Conditions of sale", palette, s), spaceBefore: 0 },
              {
                runs: [{ text: input.content.warranty_text ?? SI("Conditions of sale") }],
                size: s,
                leading: 1.17,
              },
            ],
            palette["ink"] ?? NEAR_BLACK,
          ),
        ],
      };
    },
  };

  /** tall: precautions, the keep-away line and Conditions of Sale in one column */
  b["precautions_all"] = (input, inner, zone, palette) => {
    const s = zone.font?.size ?? 6.5;
    const keep = input.content.precautionary.other;
    return {
      blocks: [
        block(
          inner,
          [
            ...precautions(input, s, false),
            ...(keep ? [{ runs: [{ text: keep }], size: s - 0.5, spaceBefore: 3 }] : []),
            { ...header("Conditions of sale", palette, s), spaceBefore: 8 },
            {
              runs: [{ text: input.content.warranty_text ?? SI("Conditions of sale") }],
              size: s - 0.3,
              leading: 1.15,
            },
          ],
          palette["ink"] ?? NEAR_BLACK,
        ),
      ],
    };
  };

  /** tall side panel: product information, directions and rates in one column */
  b["info_directions_rates"] = (input, inner, zone, palette) => {
    const s = zone.font?.size ?? 7.5;
    return {
      blocks: [
        block(
          inner,
          [
            { ...header("Product information", palette, s), spaceBefore: 0 },
            { runs: [{ text: description(input) }], size: s + 0.5, leading: 1.3, spaceAfter: 2 },
            { ...header("Directions for use", palette, s), spaceBefore: 8 },
            { runs: [{ text: directionsText(input) }], size: s, leading: 1.3, spaceAfter: 2 },
            { ...header("Application rates", palette, s), spaceBefore: 8 },
            ...ratesParas(input, s - 0.5),
          ],
          palette["ink"] ?? NEAR_BLACK,
        ),
      ],
    };
  };

  /**
   * All the label's running text in reading order, poured through the zone's columns:
   * product information, rates, the GA panel (bands / cards), directions, hazard
   * statements, precautions, Conditions of Sale. The side-panel design keeps its GA on
   * the panel, so it leaves the GA out here.
   */
  const flowBody =
    (withGa: boolean): Builder =>
    (input, _inner, zone, palette) => {
      const s = zone.font?.size ?? 7;
      const ink = palette["ink"] ?? NEAR_BLACK;
      // product information only when the catalog has a description for it
      const desc = input.content.description;
      const paras: Para[] = desc
        ? [
            header("Product information", palette, s),
            { runs: [{ text: desc }], size: s, leading: 1.15, spaceAfter: 2 },
          ]
        : [];
      const rates: Para[] = input.content.application_rates.length
        ? [
            header("Application rates", palette, s),
            ...ratesParas(input, s).map((p) => ({ ...p, leading: 1.12 })),
          ]
        : [];
      // only when the original label has a directions section
      const dirText = directionsText(input);
      const directions: Para[] = dirText
        ? [
            header("Directions for use", palette, s),
            { runs: [{ text: dirText }], size: s, leading: 1.12, spaceAfter: 2 },
          ]
        : [];
      if (withGa) {
        const accent = palette["accentText"] ?? NEAR_BLACK;
        const group = {
          id: "ga",
          fill: style === "pill" ? (palette["tintA"] ?? "#FDECDE") : (palette["card"] ?? WHITE),
          radius: 0.08,
          pad: style === "pill" ? 0.1 : 0.02,
        };
        const ga = [
          { ...gaHeader(palette, s), spaceBefore: 8 },
          ...gaRuled(
            input,
            s,
            accent,
            style === "pill" ? accent : (palette["ruleOnCard"] ?? "#9AA5A0"),
          ),
        ].map((p) => ({ ...p, group }));
        paras.push(...rates, ...ga, ...directions);
      } else {
        paras.push(...directions, ...rates);
      }
      paras.push(
        header("Precautions", palette, s),
        ...precautions(input, s, true).map((p, i) => ({
          ...p,
          leading: 1.12,
          ...(i === 0 ? { spaceBefore: 0 } : {}),
        })),
        header("Conditions of sale", palette, s),
        {
          runs: [{ text: input.content.warranty_text ?? SI("Conditions of sale") }],
          size: s,
          leading: 1.1,
        },
      );
      // whatever opens the first column starts at its top
      if (paras[0]) paras[0] = { ...paras[0], spaceBefore: 0 };
      const boxes = zone.columns ?? [];
      if (!boxes.length) throw new Error(`Flow zone ${zone.id} has no columns`);
      return { flow: { boxes, paras, color: ink } };
    };
  b["flow_body"] = flowBody(true);
  b["flow_body_no_ga"] = flowBody(false);

  const netBox =
    (colorKey: string): Builder =>
    (input, inner, zone, palette) => {
      const s = zone.font?.size ?? 8;
      const net = netWeightLbs(input.content.weight_per_gallon_lbs, input.jugSizeGal);
      const contents =
        input.copy?.netContents ??
        (input.jugSizeGal != null
          ? `${fmt(input.jugSizeGal)} gal (${(input.jugSizeGal * 3.78541).toFixed(2)} L)`
          : "");
      const row = (label: string, value: string): Para => ({
        runs: [{ text: `${label} ` }, { text: value, bold: true }],
        size: s,
        leading: zone.font?.leading ?? 1.35,
      });
      return {
        blocks: [
          block(
            inner,
            [
              row("Net Weight:", net != null ? `${fmt(net)} lbs` : ""),
              row("Net Contents:", contents),
              row("Lot Number:", ""),
            ],
            palette[colorKey] ?? NEAR_BLACK,
            "middle",
          ),
        ],
        warnings: net == null ? ["Net weight needs weight per gallon and a jug size."] : [],
      };
    };
  b["net_box"] = netBox("ink");
  b["net_box_panel"] = netBox("panelText");
  return b;
}

const STYLE: Record<Design, HeaderStyle> = { bands: "pill", panel: "accent", cards: "primary" };
const TEMPLATES: Record<Shape, Record<Design, Template>> = {
  squat: {
    bands: squatBands as Template,
    panel: squatPanel as Template,
    cards: squatCards as Template,
  },
  tall: {
    bands: tallBands as Template,
    panel: tallPanel as Template,
    cards: tallCards as Template,
  },
};

/**
 * Grow the hazard box to hold its pictograms, signal word and statements, and start
 * the body column under it that much lower. Capped at 60% of that column; past the
 * cap the statements shrink (not under 6 pt) and the checks flag anything that
 * still doesn't fit.
 */
function fitHazardBox(template: Template, input: LabelInput, palette: Palette): Template {
  const t: Template = JSON.parse(JSON.stringify(template));
  const haz = t.zones.find((z) => z.content === "hazard_line");
  const body = t.zones.find((z) => z.columns?.length);
  if (!haz) return t;
  const pad = { t: 0, r: 0, b: 0, l: 0, ...haz.padding };
  const innerW = haz.box.w - pad.l - pad.r;
  const { need } = hazardPlan(
    input,
    { x: 0, y: 0, w: innerW, h: haz.box.h - pad.t - pad.b },
    palette,
  );
  const col = body?.columns?.find(
    (c) => Math.abs(c.x - haz.box.x) < 0.12 && c.y >= haz.box.y + haz.box.h - 1e-6,
  );
  const bottom = col ? col.y + col.h : haz.box.y + haz.box.h;
  const gapBelow = col ? col.y - (haz.box.y + haz.box.h) : 0;
  const maxH = col ? (bottom - haz.box.y) * 0.6 : haz.box.h;
  const h = Math.min(maxH, Math.max(haz.box.h, need + pad.t + pad.b + 0.02));
  haz.box.h = h;
  haz.regulatory = true;
  if (col) {
    col.y = haz.box.y + h + gapBelow;
    col.h = bottom - col.y;
  }
  return t;
}

export function resolveDesign(input: LabelInput, shape: Shape, design: Design): ResolvedLabel {
  const { palette: base, warnings } = partnerPalette(input);
  if (input.content.status !== "approved" && !input.mock)
    warnings.unshift(
      `label_content for ${input.content.product_id} is a draft: it can only be exported in Mock mode.`,
    );
  const P = base.primary;
  const A = base.accent;
  const tintP = tint(P, 0.86);
  const tintA = tint(A, 0.85);
  const card = tint(P, 0.92);
  // WCAG AA: 4.5:1 for text under 14 pt bold; 3:1 for the big name / grade
  const check = (color: string, bg: string, min: number, what: string) => {
    const r = ensureContrast(color, bg, min, what);
    if (r.warning) warnings.push(r.warning);
    return r.color;
  };
  const ground = design === "cards" ? card : WHITE;
  const ink = check(P, ground, AA, "Body text");
  const palette: Palette = {
    ...base,
    white: WHITE,
    ink,
    muted: "#8A8A8A",
    tintP,
    tintA,
    card,
    pillText: textOn(P),
    heroText: textOn(A),
    panelText: textOn(P),
    ruleOnCard: tint(P, 0.55),
    stamp: ink,
  };
  palette["primaryText"] =
    design === "panel" ? ink : check(P, design === "cards" ? card : tintP, AA, "Primary headings");
  palette["accentText"] = check(
    A,
    design === "bands" ? tintA : ground,
    AA,
    "Accent headings and GA values",
  );
  palette["accentOnHazard"] = check(A, design === "bands" ? tintA : WHITE, AA, "Signal word");
  if (design === "bands")
    palette["accentOnWhite"] = check(A, WHITE, AA_LARGE, "Grade in the white pill");
  if (design === "cards")
    palette["accentOnWhite"] = check(A, WHITE, AA_LARGE, "Grade next to the name");
  if (design === "panel")
    palette["accentOnPanel"] = check(A, P, AA_LARGE, "Grade on the side panel");
  if (design === "cards") palette["nameText"] = check(P, WHITE, AA_LARGE, "Product name");
  return resolveLabel(
    fitHazardBox(TEMPLATES[shape][design], input, palette),
    input,
    makeBuilders(STYLE[design]),
    palette,
    warnings,
  );
}
