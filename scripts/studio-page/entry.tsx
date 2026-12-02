import { createRoot } from "react-dom/client";
import { LabelStudioApp } from "@/components/label-studio/LabelStudioApp";

/** Standalone build of the label builder (bun run studio:page). Saves through the page host's downloads capability. */
type Downloads = {
  save(o: { filename: string; data: Blob | Uint8Array; mimeType?: string }): Promise<unknown>;
};
type Host = { use(name: string): Promise<unknown> };

async function saveFile(filename: string, bytes: Uint8Array, mime: string) {
  const host = (window as unknown as { claude?: Host }).claude;
  const downloads = (await host?.use("downloads")) as Downloads | null | undefined;
  if (downloads) {
    await downloads.save({
      filename,
      data: new Blob([bytes as BlobPart], { type: mime }),
    });
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const root = document.getElementById("lsb-root");
if (root) createRoot(root).render(<LabelStudioApp saveFile={saveFile} />);
