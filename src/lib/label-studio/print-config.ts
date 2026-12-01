/**
 * Print specs. EVERYTHING here is a placeholder until Matt Clark (Prepress) sends
 * the dielines: bleed, safe zone, cut path and barcode size. Change them here
 * only; the preview and both exporters read this file.
 */
export const PRINT = {
  /** inches, all sides */
  bleedIn: 0.125,
  /** inches inside trim */
  safeIn: 0.125,
  cutPath: { layerName: "CutPath", strokePt: 0.25, color: "#EC008C" },
  /** regulatory text never goes smaller than this */
  minRegulatoryPt: 6,
  /** logos under this at placed size get a warning (not a block) */
  minLogoPpi: 300,
  /**
   * UPC-A: GS1 nominal (100%) symbol is 1.469 in × 1.02 in including quiet zones.
   * 80% is the usual floor. Awaiting Matt's minimum + quiet zone.
   */
  barcode: { magnification: 0.8, quietZoneModules: 9 },
} as const;

export interface FormatSpec {
  id: "tall-front" | "tall-back" | "squat";
  label: string;
  trimW: number;
  trimH: number;
  cornerRadius: number;
}

export const FORMATS: Record<FormatSpec["id"], FormatSpec> = {
  // Plot Twist Plant Juice proofs PN 105784 / 105785, Semigloss 720
  "tall-front": {
    id: "tall-front",
    label: "Tall front",
    trimW: 7,
    trimH: 6.75,
    cornerRadius: 0.125,
  },
  "tall-back": { id: "tall-back", label: "Tall back", trimW: 7, trimH: 6.75, cornerRadius: 0.125 },
  // CEIA Green Up, version 05 12.2026 — confirm against dieline
  squat: { id: "squat", label: "Squat wrap", trimW: 11, trimH: 5.5, cornerRadius: 0.125 },
};

/** CDI house info (MANUFACTURED BY block on squat labels). */
export const CDI_HOUSE = {
  name: "Chemical Dynamics",
  street: "4206 Business Lane",
  city: "Plant City",
  state: "FL",
  zip: "33566",
  phone: "813-752-4950",
} as const;
