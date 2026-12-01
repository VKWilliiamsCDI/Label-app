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

const svgHref = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function DrawOp({ op }: { op: Op }) {
  switch (op.kind) {
    case "rect":
      return (
        <rect
          x={op.x}
          y={op.y}
          width={op.w}
          height={op.h}
          rx={op.radius}
          fill={op.fill ?? "none"}
          stroke={op.stroke}
          strokeWidth={op.strokePt ? op.strokePt / 72 : undefined}
        />
      );
    case "text":
      return (
        <text
          x={op.x}
          y={op.y}
          fontSize={op.size / 72}
          fontWeight={op.bold ? 700 : 400}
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
          x={op.x}
          y={op.y}
          width={op.w}
          height={op.h}
          preserveAspectRatio="xMidYMid meet"
        />
      );
    case "svg": {
      const cx = op.x + op.w / 2;
      const cy = op.y + op.h / 2;
      return (
        <image
          href={svgHref(op.svg)}
          x={op.x}
          y={op.y}
          width={op.w}
          height={op.h}
          preserveAspectRatio="xMidYMid meet"
          transform={op.rotate ? `rotate(${op.rotate} ${cx} ${cy})` : undefined}
        />
      );
    }
    case "line":
      return (
        <line
          x1={op.x1}
          y1={op.y1}
          x2={op.x2}
          y2={op.y2}
          stroke={op.stroke}
          strokeWidth={op.strokePt / 72}
        />
      );
  }
}

/**
 * True-proportion SVG of a resolved label, 1 user unit = 1 inch, origin at the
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
  const { format, bleed, safe } = label;
  const W = format.trimW;
  const H = format.trimH;
  const r = format.cornerRadius;
  return (
    <svg
      viewBox={`${-bleed} ${-bleed} ${W + 2 * bleed} ${H + 2 * bleed}`}
      className={className}
      role="img"
      aria-label={`${format.label} label preview, ${W} by ${H} inches`}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={-bleed} y={-bleed} width={W + 2 * bleed} height={H + 2 * bleed} />
        </clipPath>
      </defs>
      <rect x={-bleed} y={-bleed} width={W + 2 * bleed} height={H + 2 * bleed} fill="#fff" />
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
          d={`M${-bleed} ${-bleed}h${W + 2 * bleed}v${H + 2 * bleed}h${-(W + 2 * bleed)}z M0 0v${H}h${W}v${-H}z`}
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
              x={z.box.x}
              y={z.box.y}
              width={z.box.w}
              height={z.box.h}
              fill="none"
              stroke={z.overflow ? "#E4001B" : "#7A7A7A"}
              strokeWidth={0.6 / 72}
              strokeDasharray="0.03 0.02"
            />
            <text
              x={z.box.x + 0.03}
              y={z.box.y + 0.09}
              fontSize={5 / 72}
              fill={z.overflow ? "#E4001B" : "#7A7A7A"}
              fontFamily={LABEL_FONT}
            >
              {z.id}
            </text>
          </g>
        ))}
      {overlays.safe && (
        <rect
          x={safe}
          y={safe}
          width={W - 2 * safe}
          height={H - 2 * safe}
          rx={Math.max(0, r - safe)}
          fill="none"
          stroke="#00A651"
          strokeWidth={0.75 / 72}
          strokeDasharray="0.06 0.04"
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
          strokeWidth={Math.max(PRINT.cutPath.strokePt, 0.75) / 72}
          pointerEvents="none"
        />
      )}
    </svg>
  );
}
