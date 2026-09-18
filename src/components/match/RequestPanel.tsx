import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/track";
import {
  submitRequest,
  type RequestKind,
  type SubmitRequestResult,
} from "@/lib/requests.functions";

/**
 * "We don't have it? Ask for it." Reps can request a product built for a
 * label we can't match, or send inside sales a question, without leaving the
 * tool. Details are pre-filled from whatever they were looking at.
 */
export function RequestPanel({
  kind,
  title,
  hint,
  defaultSubject = "",
  context = {},
  productId,
  compact = false,
}: {
  kind: RequestKind;
  title: string;
  hint?: string;
  defaultSubject?: string;
  context?: Record<string, string | number | boolean | null>;
  productId?: string;
  compact?: boolean;
}) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState(defaultSubject);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SubmitRequestResult | null>(null);

  const send = async () => {
    const accessToken = session?.access_token;
    if (!accessToken) {
      setResult({ ok: false, error: "Sign in again to send this." });
      return;
    }
    setBusy(true);
    try {
      track("request", { kind, product_id: productId ?? null });
      setResult(
        await submitRequest({
          data: {
            kind,
            accessToken,
            subject,
            details: { ...context, note },
            ...(productId ? { productId } : {}),
          },
        }),
      );
    } catch (e) {
      setResult({
        ok: false,
        error: e instanceof Error ? e.message : "Could not send the request.",
      });
    } finally {
      setBusy(false);
    }
  };

  if (result?.ok) {
    return (
      <div
        className={`rounded-xl border border-line bg-cdi-soft px-3 py-2.5 text-[13px] ${compact ? "" : "mt-4"}`}
      >
        {result.emailed
          ? kind === "product"
            ? "Sent to the product team — you'll hear back with what we can build or the closest match we already make."
            : "Sent to inside sales — they'll get back to you."
          : result.logged
            ? "Logged — the team will follow up."
            : "Not delivered: requests are not configured on this deployment yet."}
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border border-dashed border-line bg-panel px-3 py-2.5 text-[13px] ${compact ? "" : "mt-4"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <b>{title}</b>
          {hint && <span className="ml-2 text-ink-3">{hint}</span>}
        </div>
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-md border border-cdi px-2.5 py-1 text-[12.5px] font-bold text-cdi hover:bg-cdi-soft"
          >
            {kind === "product" ? "Request a product" : "Ask inside sales"}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 grid gap-1.5">
          <input
            className="input px-2 py-1 text-[12.5px]"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={
              kind === "product"
                ? "What do you need? e.g. 18-3-6 with 6% Fe for a golf account"
                : "Your question"
            }
          />
          <textarea
            className="input min-h-[60px] px-2 py-1 text-[12.5px]"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Account, volume, timing, anything else that helps (optional)"
          />
          {result?.error && (
            <div className="rounded-md bg-amber-soft px-2 py-1 text-[12px] text-amber">
              {result.error}
            </div>
          )}
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={send}
              disabled={busy || !subject.trim()}
              className="rounded-md bg-cdi px-2.5 py-1 text-[12.5px] font-bold text-primary-foreground disabled:opacity-55"
            >
              {busy ? "Sending…" : "Send"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md border border-line px-2.5 py-1 text-[12.5px] font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
