import { createContext, useContext } from "react";
import type { LabelContent } from "@/lib/label-studio/types";

/**
 * Compliance-approved label text by product id. The builders use it in place of the
 * catalog stand-ins, so approved products print without the DRAFT PROOF watermark.
 * Empty outside the app (the standalone HTML copy has no server): everything stays a draft.
 * Filled by ApprovedContentProvider (approved-content.tsx); kept apart so this file has
 * no server imports.
 */
export interface Approved {
  byProduct: Map<string, LabelContent>;
  loading: boolean;
  error: string | null;
}
export const ApprovedContext = createContext<Approved>({
  byProduct: new Map(),
  loading: false,
  error: null,
});

export const useApprovedContent = () => useContext(ApprovedContext);
