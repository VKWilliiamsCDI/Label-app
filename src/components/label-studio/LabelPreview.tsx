import { useId } from "react";
import type { Op, ResolvedLabel } from "@/lib/label-studio/engine";
import { PRINT } from "@/lib/label-studio/print-config";

/** Arimo / Liberation Sans / Arial all share Helvetica's widths, which the line breaker uses. */
export const LABEL_FONT = "Arimo, 'Liberation Sans', Arial, Helvetica, sans-serif";

export interface Overlays {
  bleed: boolean;
  trim: boolean;
  safe: boolean;
  zones: boolean;
}

/**
 * The resolved layout is in inches; the SVG is drawn in points (72 per inch).
 * Chrome drops <image> elements under about half a user unit, so inch units
 * lost the small benefit icons.
 */
const K = 72;
const u = (inches: number) => inches * K;

const svgHref = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function DrawOp({ op }: { op: Op }) {
  switch (op.kind) {
    case "rect":
      return (
        <rect
          x={u(op.x)}
          y={u(op.y)}
          width={u(op.w)}
          height={u(op.h)}
          rx={op.radius ? u(op.radius) : undefined}
          fill={op.fill ?? "none"}
          stroke={op.stroke}
          strokeWidth={op.strokePt}
        />
      );
    case "text":
      return (
        <text
          x={u(op.x)}
          y={u(op.y)}
          fontSize={op.size}
          fontWeight={op.bold ? 700 : 400}
          fontStyle={op.italic ? "italic" : undefined}
          fill={op.color}
          fontFamily={LABEL_FONT}
          xmlSpace="preserve"
        >
          {op.text}
        </text>
      );
    case "image":
      return (
        <image
          href={op.href}
          x={u(op.x)}
          y={u(op.y)}
          width={u(op.w)}
          height={u(op.h)}
          preserveAspectRatio="xMidYMid meet"
        />
      );
    case "svg": {
      const cx = u(op.x + op.w / 2);
      const cy = u(op.y + op.h / 2);
      return (
        <image
          href={svgHref(op.svg)}
          x={u(op.x)}
          y={u(op.y)}
          width={u(op.w)}
          height={u(op.h)}
          preserveAspectRatio="xMidYMid meet"
          transform={op.rotate ? `rotate(${op.rotate} ${cx} ${cy})` : undefined}
        />
      );
    }
    case "line":
      return (
        <line
          x1={u(op.x1)}
          y1={u(op.y1)}
          x2={u(op.x2)}
          y2={u(op.y2)}
          stroke={op.stroke}
          strokeWidth={op.strokePt}
        />
      );
  }
}

/**
 * True-proportion SVG of a resolved label, 1 user unit = 1 pt, origin at the
 * top-left of trim. Bleed shows as a tinted margin, trim as the CutPath line,
 * the safe zone dashed.
 */
export function LabelPreview({
  label,
  overlays,
  className,
}: {
  label: ResolvedLabel;
  overlays: Overlays;
  className?: string;
}) {
  const clipId = useId();
  const { format } = label;
  const b = u(label.bleed);
  const s = u(label.safe);
  const W = u(format.trimW);
  const H = u(format.trimH);
  const r = u(format.cornerRadius);
  return (
    <svg
      viewBox={`${-b} ${-b} ${W + 2 * b} ${H + 2 * b}`}
      className={className}
      role="img"
      aria-label={`${format.label} label preview, ${format.trimW} by ${format.trimH} inches`}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={-b} y={-b} width={W + 2 * b} height={H + 2 * b} />
        </clipPath>
      </defs>
      <rect x={-b} y={-b} width={W + 2 * b} height={H + 2 * b} fill="#fff" />
      <g clipPath={`url(#${clipId})`}>
        {label.zones.map((z) => (
          <g key={z.id} data-zone={z.id}>
            {z.ops.map((op, i) => (
              <DrawOp key={i} op={op} />
            ))}
          </g>
        ))}
        <DrawOp op={label.stamp} />
      </g>

      {overlays.bleed && (
        <path
          d={`M${-b} ${-b}h${W + 2 * b}v${H + 2 * b}h${-(W + 2 * b)}z M0 0v${H}h${W}v${-H}z`}
          fill="#00AEEF"
          fillOpacity={0.18}
          fillRule="evenodd"
          pointerEvents="none"
        />
      )}
      {overlays.zones &&
        label.zones.map((z) => (
          <g key={z.id} pointerEvents="none">
            <rect
              x={u(z.box.x)}
              y={u(z.box.y)}
              width={u(z.box.w)}
              height={u(z.box.h)}
              fill="none"
              stroke={z.overflow ? "#E4001B" : "#7A7A7A"}
              strokeWidth={0.6}
              strokeDasharray="2 1.5"
            />
            <text
              x={u(z.box.x) + 2}
              y={u(z.box.y) + 6.5}
              fontSize={5}
              fill={z.overflow ? "#E4001B" : "#7A7A7A"}
              fontFamily={LABEL_FONT}
            >
              {z.id}
            </text>
          </g>
        ))}
      {overlays.safe && (
        <rect
          x={s}
          y={s}
          width={W - 2 * s}
          height={H - 2 * s}
          rx={Math.max(0, r - s)}
          fill="none"
          stroke="#00A651"
          strokeWidth={0.75}
          strokeDasharray="4.5 3"
          pointerEvents="none"
        />
      )}
      {overlays.trim && (
        <rect
          x={0}
          y={0}
          width={W}
          height={H}
          rx={r}
          fill="none"
          stroke={PRINT.cutPath.color}
          strokeWidth={Math.max(PRINT.cutPath.strokePt, 0.75)}
          pointerEvents="none"
        />
      )}
    </svg>
  );
}
