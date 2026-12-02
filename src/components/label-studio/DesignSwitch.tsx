import { DESIGNS, type Design, type Shape } from "@/lib/label-studio/builders/designs";

/** Size + design buttons that sit right above the proof, so a change is seen where it happens. */
export function DesignSwitch({
  format,
  design,
  onFormat,
  onDesign,
  label,
}: {
  format: Shape;
  design: Design;
  onFormat: (f: Shape) => void;
  onDesign: (d: Design) => void;
  label?: string;
}) {
  return (
    <div className="lsb-switch" role="group" aria-label={label ?? "Size and design"}>
      {label && <span className="lsb-switch-label">{label}</span>}
      <span className="lsb-switch-set" role="radiogroup" aria-label="Size">
        {(["tall", "squat"] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={format === f}
            onClick={() => onFormat(f)}
          >
            {f === "tall" ? "Tall" : "Squat"}
          </button>
        ))}
      </span>
      <span className="lsb-switch-set" role="radiogroup" aria-label="Design">
        {DESIGNS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={design === d.id}
            title={d.sub}
            onClick={() => onDesign(d.id)}
          >
            {d.name}
          </button>
        ))}
      </span>
    </div>
  );
}
