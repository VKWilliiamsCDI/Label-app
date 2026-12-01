import { AA_LARGE, NEAR_BLACK, WHITE, readable } from "../color";
import {
  resolveLabel,
  type Builder,
  type FrontCopy,
  type LabelInput,
  type Op,
  type ResolvedLabel,
  type Template,
} from "../engine";
import { iconSvg } from "../icons";
import type { Para, Run, TextBlock } from "../text";
import tallFrontTemplate from "../templates/tall-front.json";
import { partnerLogo, partnerPalette } from "./shared";

const L_PER_GAL = 3.78541;
const fmt = (n: number) => String(Math.round(n * 100) / 100);

function front(input: LabelInput): FrontCopy {
  if (!input.front)
    throw new Error("The tall front needs front copy (tagline, benefits, headline).");
  return input.front;
}

/** "18-3-6" from the Total N / P2O5 / K2O rows. */
export function npkFromGa(input: LabelInput): string | null {
  const rows = input.content.guaranteed_analysis.rows;
  const find = (sym: string) => rows.find((r) => r.symbol === sym)?.percent ?? 0;
  const [n, p, k] = [find("N"), find("P2O5"), find("K2O")];
  return n || p || k ? `${fmt(n)}-${fmt(p)}-${fmt(k)}` : null;
}

export function netContentsLine(copy: FrontCopy, jugGal: number | null): string | null {
  if (copy.netContents) return copy.netContents;
  if (jugGal == null) return null;
  return `${fmt(jugGal)} GAL (${(jugGal * L_PER_GAL).toFixed(2)} L)`;
}

const tagline: Builder = (input, inner, zone, palette) => ({
  blocks: [
    {
      box: inner,
      paras: [
        {
          runs: [{ text: front(input).tagline, bold: true }],
          size: zone.font?.size ?? 17,
          leading: zone.font?.leading ?? 1.1,
          align: "right",
        },
      ],
      valign: "middle",
      color: palette["bandText"] ?? WHITE,
    },
  ],
});

/** Product name on one line: second word in the accent color, the rest in primary. */
const hero: Builder = (input, inner, zone, palette) => {
  const words = input.productName.trim().split(/\s+/);
  const primary = palette["heroPrimary"] ?? NEAR_BLACK;
  const accent = palette["heroAccent"] ?? primary;
  const runs: Run[] = words.map((w, i) => ({
    text: i < words.length - 1 ? `${w} ` : w,
    bold: true,
    color: i === 1 ? accent : primary,
  }));
  return {
    blocks: [
      {
        box: inner,
        paras: [
          { runs, size: zone.font?.size ?? 50, leading: zone.font?.leading ?? 1, noWrap: true },
        ],
        valign: "middle",
        color: primary,
      },
    ],
  };
};

const analysisLine: Builder = (input, inner, zone, palette) => {
  const copy = front(input);
  const size = zone.font?.size ?? 20;
  const analysis = copy.analysisLine ?? npkFromGa(input);
  const warnings = analysis
    ? []
    : ["No N-P-K for the analysis line: set it on the job or fill in the GA."];
  const runs: Run[] = [];
  if (analysis)
    runs.push({ text: analysis, bold: true, color: palette["heroPrimary"] ?? NEAR_BLACK });
  runs.push({ text: `${analysis ? "  /  " : ""}${copy.productType}`, bold: false });
  return {
    blocks: [
      {
        box: inner,
        paras: [{ runs, size, leading: zone.font?.leading ?? 1, noWrap: true }],
        valign: "middle",
        color: NEAR_BLACK,
      },
    ],
    warnings,
  };
};

const secondaryClaim: Builder = (input, inner, zone) => {
  const claim = front(input).secondaryClaim;
  if (!claim) return {};
  return {
    blocks: [
      {
        box: inner,
        paras: [
          {
            runs: [{ text: claim, bold: true }],
            size: zone.font?.size ?? 12,
            leading: zone.font?.leading ?? 1.1,
            align: "right",
          },
        ],
        valign: "middle",
        color: NEAR_BLACK,
      },
    ],
  };
};

/** Four icons in accent circles, each over a two-line caption. A rule above separates the row. */
const benefits: Builder = (input, inner, zone, palette) => {
  const list = front(input).benefits.slice(0, 4);
  const warnings: string[] = [];
  if (list.length !== 4)
    warnings.push(`The benefit row takes 4 icons; this job has ${list.length}.`);
  const accent = palette["accent"] ?? NEAR_BLACK;
  const iconColor = palette["accentIcon"] ?? WHITE;
  const ops: Op[] = [
    {
      kind: "line",
      x1: inner.x,
      y1: inner.y,
      x2: inner.x + inner.w,
      y2: inner.y,
      stroke: "#C8C8C8",
      strokePt: 0.75,
    },
  ];
  const blocks: TextBlock[] = [];
  const col = inner.w / 4;
  const d = 0.78;
  const top = inner.y + 0.14;
  list.forEach((b, i) => {
    const cx = inner.x + col * i + col / 2;
    ops.push({ kind: "rect", x: cx - d / 2, y: top, w: d, h: d, radius: d / 2, fill: accent });
    const svg = iconSvg(b.icon, iconColor);
    if (svg) ops.push({ kind: "svg", x: cx - 0.22, y: top + d / 2 - 0.22, w: 0.44, h: 0.44, svg });
    else warnings.push(`Benefit icon "${b.icon}" isn't in the icon set.`);
    const paras: Para[] = [
      {
        runs: [{ text: b.line1, bold: true }],
        size: zone.font?.size ?? 9,
        align: "center",
        leading: 1.12,
      },
    ];
    if (b.line2)
      paras.push({
        runs: [{ text: b.line2 }],
        size: zone.font?.size ?? 9,
        align: "center",
        leading: 1.12,
      });
    const ty = top + d + 0.1;
    blocks.push({
      box: { x: cx - col / 2 + 0.06, y: ty, w: col - 0.12, h: inner.y + inner.h - ty },
      paras,
      color: NEAR_BLACK,
    });
  });
  return { ops, blocks, warnings };
};

const headline: Builder = (input, inner, zone, palette) => {
  const copy = front(input);
  const size = zone.font?.size ?? 17;
  const coverage = copy.coverageLine ?? input.content.coverage_per_unit;
  const paras: Para[] = [
    {
      runs: [{ text: copy.headline, bold: true }],
      size,
      leading: zone.font?.leading ?? 1.08,
      spaceAfter: 4,
    },
  ];
  if (coverage) paras.push({ runs: [{ text: coverage }], size: size * 0.6, leading: 1.15 });
  return { blocks: [{ box: inner, paras, valign: "middle", color: palette["bandText"] ?? WHITE }] };
};

/** Placeholder mark: outlined badge. Swap for the approved artwork. */
const madeInUsa: Builder = (input, inner, _zone, palette) => {
  if (!front(input).madeInUsa) return {};
  const ink = palette["bandText"] ?? WHITE;
  const s = Math.min(inner.w, inner.h);
  const box = { x: inner.x + (inner.w - s) / 2, y: inner.y + (inner.h - s) / 2, w: s, h: s };
  return {
    ops: [{ kind: "rect", ...box, stroke: ink, strokePt: 1.5, radius: s / 2 }],
    blocks: [
      {
        box: { x: box.x + 0.08, y: box.y, w: box.w - 0.16, h: box.h },
        paras: [
          { runs: [{ text: "MADE IN" }], size: 7, align: "center", leading: 1.1 },
          { runs: [{ text: "USA", bold: true }], size: 17, align: "center", leading: 1 },
        ],
        valign: "middle",
        color: ink,
      },
    ],
    warnings: [
      "Made in USA mark is a placeholder badge: needs the approved artwork (and Eric's OK on the claim).",
    ],
  };
};

const netContents: Builder = (input, inner, zone, palette) => {
  const line = netContentsLine(front(input), input.jugSizeGal);
  if (!line)
    return { warnings: ["Net contents missing: set the jug size on the partner SKU or the job."] };
  const m = line.match(/^(.*?)\s*(\(.*\))$/);
  const size = zone.font?.size ?? 15;
  const paras: Para[] = [
    { runs: [{ text: "NET CONTENTS" }], size: 7, align: "right", leading: 1.1, spaceAfter: 1 },
    {
      runs: [{ text: m?.[1] ?? line, bold: true }],
      size,
      align: "right",
      leading: zone.font?.leading ?? 1.05,
    },
  ];
  if (m?.[2]) paras.push({ runs: [{ text: m[2] }], size: 8, align: "right", leading: 1.1 });
  return { blocks: [{ box: inner, paras, valign: "middle", color: palette["bandText"] ?? WHITE }] };
};

export const TALL_FRONT_BUILDERS: Record<string, Builder> = {
  partner_logo: partnerLogo,
  tagline,
  hero,
  analysis_line: analysisLine,
  secondary_claim: secondaryClaim,
  benefits,
  headline,
  made_in_usa: madeInUsa,
  net_contents: netContents,
};

export function resolveTallFront(input: LabelInput): ResolvedLabel {
  const { palette, warnings } = partnerPalette(input);
  const primary = palette.primary;
  // hero text is large (≥ 18 pt bold), so AA-large 3:1 applies on the white body
  const heroPrimary = readable(primary, WHITE, "Hero / analysis color", AA_LARGE);
  const heroAccent = readable(palette.accent, WHITE, "Hero second word", AA_LARGE, [
    heroPrimary.color,
  ]);
  const accentIcon = readable(WHITE, palette.accent, "Benefit icon on the accent circle", AA_LARGE);
  for (const r of [heroPrimary, heroAccent, accentIcon]) if (r.warning) warnings.push(r.warning);
  return resolveLabel(
    tallFrontTemplate as Template,
    input,
    TALL_FRONT_BUILDERS,
    {
      ...palette,
      heroPrimary: heroPrimary.color,
      heroAccent: heroAccent.color,
      accentIcon: accentIcon.color,
    },
    warnings,
  );
}
