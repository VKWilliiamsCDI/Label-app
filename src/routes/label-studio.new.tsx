import { createFileRoute } from "@tanstack/react-router";
import { ApprovedContentProvider } from "@/components/label-studio/approved-content";
import { LabelStudioApp } from "@/components/label-studio/LabelStudioApp";

export const Route = createFileRoute("/label-studio/new")({ component: NewLabel });

async function saveFile(filename: string, bytes: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function NewLabel() {
  return (
    <div className="mt-6">
      <h1 className="mb-4 text-3xl font-extrabold tracking-tight">Build a label</h1>
      <ApprovedContentProvider>
        <LabelStudioApp saveFile={saveFile} />
      </ApprovedContentProvider>
    </div>
  );
}
