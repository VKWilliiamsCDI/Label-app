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
} as const;

export interface FormatSpec {
  id: "tall" | "squat";
  label: string;
  trimW: number;
  trimH: number;
  cornerRadius: number;
}

export const FORMATS: Record<FormatSpec["id"], FormatSpec> = {
  // one label on the tall jug; same trim as the Plot Twist proofs (PN 105784/105785)
  tall: { id: "tall", label: "Tall", trimW: 7, trimH: 6.75, cornerRadius: 0.125 },
  // wraparound on the squat jug — confirm against dieline
  squat: { id: "squat", label: "Squat", trimW: 11, trimH: 5.5, cornerRadius: 0.125 },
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
