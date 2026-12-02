import { useState } from "react";
import { Builder, type SaveFile } from "./Builder";
import { BulkBuilder } from "./BulkBuilder";

/** Single label or bulk from a CSV, sharing one save function. */
export function LabelStudioApp({ saveFile }: { saveFile: SaveFile }) {
  const [mode, setMode] = useState<"one" | "bulk">("one");
  return (
    <div>
      <div className="lsb-tabs" role="tablist" aria-label="Label Studio mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "one"}
          onClick={() => setMode("one")}
        >
          One label
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "bulk"}
          onClick={() => setMode("bulk")}
        >
          Bulk from CSV
        </button>
      </div>
      {/* keep both mounted so switching tabs doesn't lose work */}
      <div hidden={mode !== "one"}>
        <Builder saveFile={saveFile} />
      </div>
      <div hidden={mode !== "bulk"}>
        <BulkBuilder saveFile={saveFile} />
      </div>
    </div>
  );
}
