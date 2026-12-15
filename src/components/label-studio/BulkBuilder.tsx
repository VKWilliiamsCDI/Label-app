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
import { DESIGNS, type Design, type Shape } from "@/lib/label-studio/builders/designs";
import { labelsToPdf } from "@/lib/label-studio/export-pdf";
import { PPTX_MIME, inputFor, pdfName, resolveSpec } from "@/lib/label-studio/make-label";
import { analyzeImage, readAsDataUrl, type ImageInfo } from "@/lib/label-studio/palette-from-image";
import { isZip, logoMime, toDataUrl, unzip } from "@/lib/label-studio/unzip";
import { saveErrorMessage, type SaveFile } from "./Builder";
import { DesignSwitch } from "./DesignSwitch";
import { LabelPreview } from "./LabelPreview";

/**
 * Bulk partner labels: one CSV row per partner label + a batch of logo files →
 * every label at once, as one PDF, a ZIP with one PDF per partner, or one PowerPoint.
 */

const DEFAULT_PRODUCT = PRODUCTS.find((p) => p.id === "dz-18-3-6") ?? (PRODUCTS[0] as Product);
const OVERLAYS = { bleed: false, trim: true, safe: false, zones: false };
const MAX_ROWS = 300;

export function BulkBuilder({ saveFile }: { saveFile: SaveFile }) {
  const [csvName, setCsvName] = useState("");
  const [csv, setCsv] = useState<ParsedCsv | null>(null);
  const [csvErr, setCsvErr] = useState("");
  const [logos, setLogos] = useState<Map<string, ImageInfo>>(new Map());
  const [logoErr, setLogoErr] = useState("");
  const [productId, setProductId] = useState(DEFAULT_PRODUCT.id);
  const [format, setFormat] = useState<"tall" | "squat">("tall");
  const [design, setDesign] = useState<Design>("bands");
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
  /** size / design picked for one row on the proof toolbar; beats the CSV */
  const [overrides, setOverrides] = useState<Record<number, { format: Shape; design: Design }>>({});
  const rows: BulkRow[] = useMemo(
    () =>
      (csv ? buildRows(csv, defaults, logos) : []).map((r) => {
        const o = overrides[r.line];
        return o && r.spec ? { ...r, spec: { ...r.spec, ...o } } : r;
      }),
    [csv, defaults, logos, overrides],
  );
  const ready = rows.filter((r) => r.spec);
  const current = rows[selected] ?? rows[0];
  const preview = useMemo(() => {
    if (!current?.spec) return [];
    try {
      return [
        {
          title: `${current.spec.format === "tall" ? "Tall" : "Squat"} · ${DESIGNS.find((d) => d.id === current.spec?.design)?.name ?? ""}`,
          label: resolveSpec(current.spec),
        },
      ];
    } catch {
      return [];
    }
  }, [current]);

  const [logoNote, setLogoNote] = useState("");

  /** read logo images (from files or a zip) into the name → image map */
  async function addLogos(items: { name: string; data: () => Promise<string> }[], from: string) {
    const next = new Map(logos);
    const bad: string[] = [];
    for (const it of items) {
      try {
        next.set(it.name.toLowerCase(), await analyzeImage(await it.data()));
      } catch {
        bad.push(it.name);
      }
    }
    setLogos(next);
    const ok = items.length - bad.length;
    setLogoNote(
      `${ok} logo${ok === 1 ? "" : "s"} added${from ? ` from ${from}` : ""}. ${next.size} in all.`,
    );
    if (bad.length) setLogoErr(`Couldn't read: ${bad.join(", ")}. Use PNG, JPG, SVG or WebP.`);
  }

  const zipLogos = async (bytes: Uint8Array) =>
    (await unzip(bytes, (n) => !!logoMime(n))).map((e) => ({
      name: e.name,
      data: () => toDataUrl(e.data, logoMime(e.name) ?? "image/png"),
    }));

  /** a .csv, or a .zip holding one .csv plus its logos */
  async function onCsv(e: ChangeEvent<HTMLInputElement>) {
    setCsvErr("");
    const file = e.target.files?.[0];
    if (!file) return;
    let text: string;
    try {
      if (isZip(file)) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const csvs = await unzip(bytes, (n) => /\.csv$/i.test(n));
        if (!csvs.length) {
          setCsvErr(`${file.name} has no .csv file in it.`);
          return;
        }
        if (csvs.length > 1) {
          setCsvErr(
            `${file.name} has ${csvs.length} CSV files (${csvs.map((c) => c.path).join(", ")}); put just one in the ZIP.`,
          );
          return;
        }
        text = new TextDecoder().decode((csvs[0] as { data: Uint8Array }).data);
        const found = await zipLogos(bytes);
        if (found.length) await addLogos(found, file.name);
      } else text = await file.text();
    } catch (err) {
      setCsvErr(err instanceof Error ? err.message : String(err));
      return;
    }
    const parsed = readBulkCsv(text);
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
    setOverrides({});
    setSelected(0);
    setStatus(null);
  }

  /** logo images and/or .zip files of logos */
  async function onLogos(e: ChangeEvent<HTMLInputElement>) {
    setLogoErr("");
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!files.length) return;
    const items: { name: string; data: () => Promise<string> }[] = [];
    const zips: string[] = [];
    try {
      for (const f of files) {
        if (isZip(f)) {
          const found = await zipLogos(new Uint8Array(await f.arrayBuffer()));
          if (!found.length) setLogoErr(`${f.name} has no PNG, JPG, SVG or WebP files in it.`);
          items.push(...found);
          zips.push(f.name);
        } else items.push({ name: f.name, data: () => readAsDataUrl(f) });
      }
    } catch (err) {
      setLogoErr(err instanceof Error ? err.message : String(err));
      return;
    }
    if (items.length) await addLogos(items, zips.join(", "));
  }

  async function makePdf(row: BulkRow) {
    if (!row.spec) throw new Error(`Row ${row.line} has errors.`);
    const input = inputFor(row.spec);
    const draft = input.content.status !== "approved" && !input.mock;
    const bytes = await labelsToPdf([resolveSpec(row.spec)], {
      cutPath: true,
      draftWatermark: draft,
      title: `${row.partner} ${input.productName}`,
    });
    return { bytes, name: pdfName(row.spec, draft) };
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
      setStatus({ kind: "err", text: saveErrorMessage(e) });
    }
  }

  /** every ready row as one PowerPoint, a slide per label */
  async function downloadPptx() {
    if (!ready.length) return;
    try {
      const labels = [];
      const drafts: boolean[] = [];
      const notes: string[] = [];
      for (const [i, row] of ready.entries()) {
        if (!row.spec) continue;
        setStatus({ kind: "busy", text: `Building ${i + 1} of ${ready.length}: ${row.partner}…` });
        const input = inputFor(row.spec);
        const label = resolveSpec(row.spec);
        labels.push(label);
        drafts.push(input.content.status !== "approved" && !input.mock);
        notes.push(
          [
            `${row.partner} · ${input.productName} (CSV row ${row.line})`,
            ...(label.warnings.length ? ["Checks before print:", ...label.warnings] : []),
          ].join("\n"),
        );
      }
      setStatus({ kind: "busy", text: "Building the PowerPoint…" });
      const { labelsToPptx } = await import("@/lib/label-studio/export-pptx");
      const stamp = new Date().toISOString().slice(0, 10);
      const bytes = await labelsToPptx(labels, {
        cutPath: true,
        draftWatermark: drafts,
        title: `Partner labels ${stamp}`,
        notes,
      });
      await saveFile(`partner-labels-${stamp}.pptx`, bytes, PPTX_MIME);
      setStatus({
        kind: "ok",
        text: `Saved partner-labels-${stamp}.pptx (${labels.length} slides)`,
      });
    } catch (e) {
      setStatus({ kind: "err", text: saveErrorMessage(e) });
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
      setStatus({ kind: "err", text: saveErrorMessage(e) });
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
          <label htmlFor="lsb-bulk-csv">CSV, or a ZIP with the CSV and its logos</label>
          <input
            id="lsb-bulk-csv"
            type="file"
            accept=".csv,text/csv,.zip,application/zip"
            onChange={onCsv}
          />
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
              <b>format</b> is tall or squat; <b>design</b> is bands, panel or cards (2, 3, 4);{" "}
              <b>claims</b> are separated by |; <b>logo</b> is the file name of a logo you upload in
              step 2; <b>sample</b> is yes or no.
            </p>
          </details>
        </section>

        <section className="lsb-card">
          <h2>2. Logos</h2>
          <label htmlFor="lsb-bulk-logos">Logo files or ZIPs of logos (select many)</label>
          <input
            id="lsb-bulk-logos"
            type="file"
            multiple
            accept="image/png,image/jpeg,image/svg+xml,image/webp,.zip,application/zip"
            onChange={onLogos}
          />
          <p className="lsb-hint">
            Matched to the CSV's logo column by file name (any folder in the ZIP, any case, with or
            without the extension). Upload more any time; they add up.
          </p>
          {logoNote && <p className="lsb-ok">{logoNote}</p>}
          {logos.size > 0 && (
            <button
              type="button"
              className="lsb-link"
              style={{ padding: 0 }}
              onClick={() => {
                setLogos(new Map());
                setLogoNote("");
              }}
            >
              Clear all logos
            </button>
          )}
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
                ["tall", "Tall", "7 × 6.75 in"],
                ["squat", "Squat", "11 × 5.5 in"],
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
          <label id="lsb-bulk-design-label">Design (rows that don't say)</label>
          <div
            className="lsb-seg lsb-seg3"
            role="radiogroup"
            aria-labelledby="lsb-bulk-design-label"
          >
            {DESIGNS.map((d) => (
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
        {current?.spec && (
          <div className="lsb-bar">
            <DesignSwitch
              label={`Row ${current.line}:`}
              format={current.spec.format}
              design={current.spec.design}
              onFormat={(f) =>
                setOverrides((o) => ({
                  ...o,
                  [current.line]: { format: f, design: current.spec?.design ?? "bands" },
                }))
              }
              onDesign={(d) =>
                setOverrides((o) => ({
                  ...o,
                  [current.line]: { format: current.spec?.format ?? "tall", design: d },
                }))
              }
            />
            {overrides[current.line] && (
              <button
                type="button"
                className="lsb-link"
                onClick={() =>
                  setOverrides((o) => {
                    const next = { ...o };
                    delete next[current.line];
                    return next;
                  })
                }
              >
                Back to the CSV's choice
              </button>
            )}
          </div>
        )}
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
            <button
              type="button"
              className="lsb-primary lsb-secondary"
              disabled={busy || !ready.length}
              onClick={downloadPptx}
            >
              All in one PowerPoint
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
                        ? `${r.spec.format} · ${DESIGNS.find((d) => d.id === r.spec?.design)?.name ?? ""}`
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
