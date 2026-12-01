import { createFileRoute } from "@tanstack/react-router";
import { Builder } from "@/components/label-studio/Builder";

export const Route = createFileRoute("/label-studio/new")({ component: NewLabel });

async function savePdf(filename: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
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
      <Builder savePdf={savePdf} />
    </div>
  );
}
