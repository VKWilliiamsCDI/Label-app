import { useMemo, useState, type ChangeEvent } from "react";
import { PRODUCTS, type Product } from "@/data/products";
import {
  buildRows,
  readBulkCsv,
  templateCsv,
  TEMPLATE_COLUMNS,
  type BulkRow,
  type ParsedCsv,
} from "@/lib/label-studio/bulk";
import { SQUAT_DESIGNS, type SquatDesign } from "@/lib/label-studio/builders/squat-designs";
import { labelsToPdf } from "@/lib/label-studio/export-pdf";
import { inputFor, resolveFor, slug } from "@/lib/label-studio/make-label";
import { analyzeImage, readAsDataUrl, type ImageInfo } from "@/lib/label-studio/palette-from-image";
import type { SaveFile } from "./Builder";
import { LabelPreview } from "./LabelPreview";

/**
 * Bulk partner labels: one CSV row per partner label + a batch of logo files →
 * every label at once, as one PDF or a ZIP with one PDF per partner.
 */

const DEFAULT_PRODUCT = PRODUCTS.find((p) => p.id === "dz-18-3-6") ?? (PRODUCTS[0] as Product);
const OVERLAYS = { bleed: false, trim: true, safe: false, zones: false };
const MAX_ROWS = 300;

const errMessage = (e: unknown) => {
  const code = (e as { code?: string } | null)?.code;
  if (code === "declined") return "Download cancelled.";
  if (code === "host_unavailable")
    return "This app can't save files. Open the page in a browser or on a computer.";
  if (code === "rate_limited")
    return "A save is already waiting for you. Finish it, then try again.";
  return e instanceof Error
    ? e.message
    : ((e as { message?: string } | null)?.message ?? String(e));
};

export function BulkBuilder({ saveFile }: { saveFile: SaveFile }) {
  const [csvName, setCsvName] = useState("");
  const [csv, setCsv] = useState<ParsedCsv | null>(null);
  const [csvErr, setCsvErr] = useState("");
  const [logos, setLogos] = useState<Map<string, ImageInfo>>(new Map());
  const [logoErr, setLogoErr] = useState("");
  const [productId, setProductId] = useState(DEFAULT_PRODUCT.id);
  const [format, setFormat] = useState<"tall" | "squat">("tall");
  const [design, setDesign] = useState<SquatDesign>("bands");
  const [jugGal, setJugGal] = useState("2.5");
  const [mock, setMock] = useState(false);
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);

  const defaults = useMemo(
    () => ({
      product: PRODUCTS.find((p) => p.id === productId) ?? DEFAULT_PRODUCT,
      format,
      design,
      jugGal: Number(jugGal) > 0 ? Number(jugGal) : null,
      mock,
    }),
    [productId, format, design, jugGal, mock],
  );
  const rows: BulkRow[] = useMemo(
    () => (csv ? buildRows(csv, defaults, logos) : []),
    [csv, defaults, logos],
  );
  const ready = rows.filter((r) => r.spec);
  const current = rows[selected] ?? rows[0];
  const preview = useMemo(() => {
    if (!current?.spec) return [];
    try {
      return resolveFor(current.spec.format, inputFor(current.spec), current.spec.design);
    } catch {
      return [];
    }
  }, [current]);

  async function onCsv(e: ChangeEvent<HTMLInputElement>) {
    setCsvErr("");
    const file = e.target.files?.[0];
    if (!file) return;
    const parsed = readBulkCsv(await file.text());
    if ("error" in parsed) {
      setCsv(null);
      setCsvErr(parsed.error);
      return;
    }
    if (parsed.rows.length > MAX_ROWS) {
      setCsvErr(`That CSV has ${parsed.rows.length} rows; up to ${MAX_ROWS} at a time.`);
      return;
    }
    setCsvName(file.name);
    setCsv(parsed);
    setSelected(0);
    setStatus(null);
  }

  async function onLogos(e: ChangeEvent<HTMLInputElement>) {
    setLogoErr("");
    const files = [...(e.target.files ?? [])];
    if (!files.length) return;
    const next = new Map(logos);
    const bad: string[] = [];
    for (const f of files) {
      try {
        next.set(f.name.toLowerCase(), await analyzeImage(await readAsDataUrl(f)));
      } catch {
        bad.push(f.name);
      }
    }
    setLogos(next);
    if (bad.length) setLogoErr(`Couldn't read: ${bad.join(", ")}. Use PNG, JPG, SVG or WebP.`);
  }

  async function makePdf(row: BulkRow) {
    if (!row.spec) throw new Error(`Row ${row.line} has errors.`);
    const input = inputFor(row.spec);
    const draft = input.content.status !== "approved" && !input.mock;
    const labels = resolveFor(row.spec.format, input, row.spec.design).map((l) => l.label);
    const bytes = await labelsToPdf(labels, {
      cutPath: true,
      draftWatermark: draft,
      title: `${row.partner} ${input.productName}`,
    });
    return {
      bytes,
      name: `${slug(row.partner)}-${slug(input.productName)}-${row.spec.format === "squat" ? `squat-${row.spec.design ?? "bands"}` : "tall"}${draft ? "-draft" : ""}.pdf`,
    };
  }

  async function downloadOne(asZip: boolean) {
    if (!ready.length) return;
    try {
      const files: { name: string; data: Uint8Array }[] = [];
      for (const [i, row] of ready.entries()) {
        setStatus({ kind: "busy", text: `Building ${i + 1} of ${ready.length}: ${row.partner}…` });
        const { bytes, name } = await makePdf(row);
        let unique = name;
        for (let n = 2; files.some((f) => f.name === unique); n++)
          unique = name.replace(/\.pdf$/, `-${n}.pdf`);
        files.push({ name: unique, data: bytes });
      }
      const stamp = new Date().toISOString().slice(0, 10);
      if (asZip) {
        const { zip } = await import("@/lib/label-studio/zip");
        setStatus({ kind: "busy", text: "Zipping…" });
        await saveFile(`partner-labels-${stamp}.zip`, zip(files), "application/zip");
        setStatus({
          kind: "ok",
          text: `Saved ${files.length} PDFs in partner-labels-${stamp}.zip`,
        });
      } else {
        setStatus({ kind: "busy", text: "Combining into one PDF…" });
        const { PDFDocument } = await import("pdf-lib");
        const all = await PDFDocument.create();
        all.setTitle(`Partner labels ${stamp}`);
        for (const f of files) {
          const doc = await PDFDocument.load(f.data);
          for (const pg of await all.copyPages(doc, doc.getPageIndices())) all.addPage(pg);
        }
        await saveFile(`partner-labels-${stamp}.pdf`, await all.save(), "application/pdf");
        setStatus({
          kind: "ok",
          text: `Saved partner-labels-${stamp}.pdf (${files.length} labels, ${all.getPageCount()} pages)`,
        });
      }
    } catch (e) {
      setStatus({ kind: "err", text: errMessage(e) });
    }
  }

  async function downloadTemplate() {
    try {
      await saveFile(
        "partner-labels-template.csv",
        new TextEncoder().encode(templateCsv()),
        "text/csv",
      );
    } catch (e) {
      setStatus({ kind: "err", text: errMessage(e) });
    }
  }

  const busy = status?.kind === "busy";
  const withErrors = rows.filter((r) => r.errors.length).length;

  return (
    <div className="lsb">
      <form className="lsb-form" onSubmit={(e) => e.preventDefault()}>
        <section className="lsb-card">
          <h2>1. Partner CSV</h2>
          <p className="lsb-hint" style={{ marginTop: 0 }}>
            One row per partner label. Only <b>partner</b> is required; blank cells use the defaults
            below.
          </p>
          <label htmlFor="lsb-bulk-csv">CSV file</label>
          <input id="lsb-bulk-csv" type="file" accept=".csv,text/csv" onChange={onCsv} />
          {csvName && csv && (
            <p className="lsb-hint">
              {csvName}: {csv.rows.length} rows
              {csv.unknown.length ? `. Ignored columns: ${csv.unknown.join(", ")}` : ""}
            </p>
          )}
          {csvErr && <p className="lsb-err">{csvErr}</p>}
          <button
            type="button"
            className="lsb-link"
            onClick={downloadTemplate}
            style={{ marginTop: 8, padding: 0 }}
          >
            Download a template CSV
          </button>
          <details>
            <summary>Columns</summary>
            <p className="lsb-hint">
              {TEMPLATE_COLUMNS.join(", ")}. <b>product</b> takes the id or brand + name ("Heron
              18-3-6"); <b>primary</b>/<b>accent</b> take hex codes (blank = from the logo);{" "}
              <b>format</b> is tall or squat; <b>design</b> (squat) is bands, panel or cards (2, 3,
              4); <b>claims</b> are separated by |; <b>logo</b> is the file name of a logo you
              upload in step 2; <b>sample</b> is yes or no.
            </p>
          </details>
        </section>

        <section className="lsb-card">
          <h2>2. Logos</h2>
          <label htmlFor="lsb-bulk-logos">Logo files (select many at once)</label>
          <input
            id="lsb-bulk-logos"
            type="file"
            multiple
            accept="image/png,image/jpeg,image/svg+xml,image/webp"
            onChange={onLogos}
          />
          <p className="lsb-hint">
            Matched to the CSV's logo column by file name.{" "}
            {logos.size ? `${logos.size} uploaded.` : ""}
          </p>
          {logoErr && <p className="lsb-err">{logoErr}</p>}
        </section>

        <section className="lsb-card">
          <h2>3. Defaults for blank cells</h2>
          <label htmlFor="lsb-bulk-product">Product</label>
          <select
            id="lsb-bulk-product"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
          >
            {PRODUCTS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name.startsWith(p.brand) ? p.name : `${p.brand} ${p.name}`}
              </option>
            ))}
          </select>
          <div
            className="lsb-seg"
            role="radiogroup"
            aria-label="Default size"
            style={{ marginTop: 10 }}
          >
            {(
              [
                ["tall", "Tall", "Front + back"],
                ["squat", "Squat", "Wraparound"],
              ] as const
            ).map(([id, name, sub]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={format === id}
                onClick={() => setFormat(id)}
              >
                <b>{name}</b>
                <small>{sub}</small>
              </button>
            ))}
          </div>
          <label id="lsb-bulk-design-label">Squat design (rows that don't say)</label>
          <div
            className="lsb-seg lsb-seg3"
            role="radiogroup"
            aria-labelledby="lsb-bulk-design-label"
          >
            {SQUAT_DESIGNS.map((d) => (
              <button
                key={d.id}
                type="button"
                role="radio"
                aria-checked={design === d.id}
                onClick={() => setDesign(d.id)}
              >
                <b>{d.name}</b>
              </button>
            ))}
          </div>
          <label htmlFor="lsb-bulk-jug">Jug size (gal)</label>
          <input
            id="lsb-bulk-jug"
            inputMode="decimal"
            value={jugGal}
            onChange={(e) => setJugGal(e.target.value)}
          />
          <label className="lsb-check">
            <input type="checkbox" checked={mock} onChange={(e) => setMock(e.target.checked)} />
            Sample mode for rows that don't say
          </label>
        </section>
      </form>

      <div className="lsb-out">
        <div className="lsb-bar">
          <p className="lsb-hint" style={{ margin: 0 }}>
            {rows.length
              ? `${ready.length} of ${rows.length} labels ready${withErrors ? `, ${withErrors} with errors (skipped)` : ""}`
              : "Upload a CSV to start."}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="lsb-primary"
              disabled={busy || !ready.length}
              onClick={() => downloadOne(false)}
            >
              All in one PDF
            </button>
            <button
              type="button"
              className="lsb-primary lsb-secondary"
              disabled={busy || !ready.length}
              onClick={() => downloadOne(true)}
            >
              ZIP, one PDF each
            </button>
          </div>
        </div>
        {status && (
          <p
            className={
              status.kind === "err" ? "lsb-err" : status.kind === "ok" ? "lsb-ok" : "lsb-hint"
            }
          >
            {status.text}
          </p>
        )}

        {rows.length > 0 && (
          <div className="lsb-table-wrap">
            <table className="lsb-table">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Partner</th>
                  <th>Label</th>
                  <th>Size</th>
                  <th>Colors</th>
                  <th>Logo</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr
                    key={r.line}
                    aria-selected={i === selected}
                    onClick={() => setSelected(i)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && setSelected(i)}
                  >
                    <td>{r.line}</td>
                    <td>{r.partner}</td>
                    <td>{r.spec ? `${r.spec.labelName} · ${r.spec.product.brand}` : "—"}</td>
                    <td>
                      {r.spec
                        ? r.spec.format === "squat"
                          ? `squat · ${SQUAT_DESIGNS.find((d) => d.id === r.spec?.design)?.name ?? ""}`
                          : "tall"
                        : "—"}
                    </td>
                    <td>
                      {r.spec && (
                        <span className="lsb-dots">
                          <i
                            style={{ background: r.spec.partner.primary }}
                            title={r.spec.partner.primary}
                          />
                          <i
                            style={{ background: r.spec.partner.accent }}
                            title={r.spec.partner.accent}
                          />
                        </span>
                      )}
                    </td>
                    <td>{r.spec?.logo ? "✓" : r.logoName ? "missing" : "none"}</td>
                    <td className={r.errors.length ? "lsb-bad" : "lsb-good"}>
                      {r.errors.length
                        ? r.errors[0]
                        : r.notes.length
                          ? `Ready · ${r.notes.length} note${r.notes.length > 1 ? "s" : ""}`
                          : "Ready"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {current && (
          <>
            <div className={`lsb-sheets lsb-${current.spec?.format ?? "tall"}`}>
              {preview.map((l) => (
                <figure key={l.title}>
                  <LabelPreview label={l.label} overlays={OVERLAYS} className="lsb-svg" />
                  <figcaption>
                    Row {current.line} · {current.partner} · {l.title}
                  </figcaption>
                </figure>
              ))}
              {!preview.length && (
                <p className="lsb-hint" style={{ color: "#fff" }}>
                  Row {current.line} can't be drawn: {current.errors.join(" ")}
                </p>
              )}
            </div>
            {(() => {
              const msgs = [
                ...new Set([
                  ...current.errors,
                  ...current.notes,
                  ...preview.flatMap((l) =>
                    l.label.warnings.map((w) => (preview.length > 1 ? `${l.title}: ${w}` : w)),
                  ),
                ]),
              ];
              return msgs.length ? (
                <div className="lsb-checks">
                  <h3>Row {current.line} checks</h3>
                  <ul>
                    {msgs.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              ) : null;
            })()}
          </>
        )}
      </div>
    </div>
  );
}
