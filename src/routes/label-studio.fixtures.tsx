import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { LabelPreview, type Overlays } from "@/components/label-studio/LabelPreview";
import { resolveTallBack } from "@/lib/label-studio/builders/tall-back";
import { resolveTallFront } from "@/lib/label-studio/builders/tall-front";
import {
  PLOT_TWIST_TALL_FRONT_INPUT,
  PLOT_TWIST_TALL_INPUT,
} from "@/lib/label-studio/fixtures/plot-twist";
import { PRINT } from "@/lib/label-studio/print-config";

/**
 * Acceptance fixtures: each template rebuilt from its reference proof, to overlay
 * on the proof PDF (panel edges and text within 1/16 in).
 */
export const Route = createFileRoute("/label-studio/fixtures")({ component: Fixtures });

const FIXTURES = {
  "tall-front": {
    title: "Tall front · Plot Twist Plant Juice",
    resolve: (mock: boolean) => resolveTallFront({ ...PLOT_TWIST_TALL_FRONT_INPUT, mock }),
  },
  "tall-back": {
    title: "Tall back · Plot Twist Plant Juice",
    resolve: (mock: boolean) => resolveTallBack({ ...PLOT_TWIST_TALL_INPUT, mock }),
  },
} as const;
type FixtureId = keyof typeof FIXTURES;

const OVERLAY_LABELS: [keyof Overlays, string][] = [
  ["bleed", "Bleed"],
  ["trim", "Trim / cut path"],
  ["safe", "Safe zone"],
  ["zones", "Zone outlines"],
];

function Fixtures() {
  const [overlays, setOverlays] = useState<Overlays>({
    bleed: true,
    trim: true,
    safe: true,
    zones: false,
  });
  const [mock, setMock] = useState(false);
  const [which, setWhich] = useState<FixtureId>("tall-front");
  const label = useMemo(() => FIXTURES[which].resolve(mock), [which, mock]);
  return (
    <div className="mt-6">
      <div className="flex gap-1.5" role="group" aria-label="Fixture">
        {(Object.keys(FIXTURES) as FixtureId[]).map((id) => (
          <button
            key={id}
            onClick={() => setWhich(id)}
            className={`rounded-lg border px-3 py-1.5 text-[13px] font-bold ${which === id ? "border-cdi bg-cdi text-primary-foreground" : "border-line bg-panel"}`}
          >
            {id === "tall-front" ? "Tall front" : "Tall back"}
          </button>
        ))}
      </div>
      <h1 className="mt-4 text-3xl font-extrabold tracking-tight">{FIXTURES[which].title}</h1>
      <p className="mt-1 max-w-[75ch] text-sm text-ink-2">
        {label.format.trimW} × {label.format.trimH} in trim, {PRINT.bleedIn} in bleed,{" "}
        {PRINT.safeIn} in safe zone (placeholders until Matt's dielines). Reference:{" "}
        {label.reference}. The copy is stand-in text of about the right length, not compliance text.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
        {OVERLAY_LABELS.map(([k, text]) => (
          <label key={k} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={overlays[k]}
              onChange={(e) => setOverlays((o) => ({ ...o, [k]: e.target.checked }))}
            />
            {text}
          </label>
        ))}
        <label className="flex items-center gap-1.5 font-semibold">
          <input type="checkbox" checked={mock} onChange={(e) => setMock(e.target.checked)} />
          Mock / sample mode
        </label>
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-xl border border-line bg-paper p-4">
          <LabelPreview label={label} overlays={overlays} className="h-auto w-full" />
        </div>
        <aside>
          <h2 className="text-[11px] font-bold tracking-widest text-ink-3 uppercase">Checks</h2>
          {label.warnings.length ? (
            <ul className="mt-2 space-y-2 text-[13px]">
              {label.warnings.map((w) => (
                <li key={w} className="rounded-lg bg-amber-soft px-3 py-2 text-amber">
                  {w}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[13px] text-ink-3">No warnings.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
