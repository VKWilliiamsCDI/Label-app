// platform-neutral build: same output in SSR and the browser
import { toSVG } from "bwip-js/generic";
import { PRINT } from "./print-config";
import { upcAValid } from "./types";

/** GS1 UPC-A X-dimension at 100% magnification, inches */
const MODULE_IN = 0.013;

/**
 * UPC-A as vector SVG (bwip-js). The SVG is 113 modules wide (95 + 9-module
 * quiet zone each side) and sized here to the configured magnification.
 * Sizes wait on Matt's minimum barcode size and quiet zone.
 */
export function upcSvg(upc: string): { svg: string; wIn: number; hIn: number } | { error: string } {
  if (!upcAValid(upc)) return { error: `UPC ${upc} isn't a valid 12-digit UPC-A (check digit).` };
  // height 24 → total symbol ≈ 78 modules tall incl. digits, i.e. GS1's 1.469 × 1.02 in at 100%
  const svg = toSVG({ bcid: "upca", text: upc, includetext: true, scale: 1, height: 24 });
  const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const wMod = vb ? Number(vb[1]) : 113;
  const hMod = vb ? Number(vb[2]) : 78;
  const mag = PRINT.barcode.magnification;
  return { svg, wIn: wMod * MODULE_IN * mag, hIn: hMod * MODULE_IN * mag };
}
