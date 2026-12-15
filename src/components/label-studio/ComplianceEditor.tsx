import { useEffect, useId, useMemo, useState, type ChangeEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Product } from "@/data/products";
import { DESIGNS, type Design, type Shape } from "@/lib/label-studio/builders/designs";
import {
  approvalProblems,
  cleanContent,
  SIGNAL_WORDS,
  suggestVersion,
} from "@/lib/label-studio/content-rules";
import { saveContent, type ApprovedVersion } from "@/lib/label-studio/content.functions";
import { GHS_NAMES } from "@/lib/label-studio/ghs";
import { resolveSpec } from "@/lib/label-studio/make-label";
import { contentForProduct } from "@/lib/label-studio/stand-in";
import type { GaRow, LabelContent, Precautionary } from "@/lib/label-studio/types";
import { DesignSwitch } from "./DesignSwitch";
import { LabelPreview } from "./LabelPreview";
import "./builder.css";

/**
 * Compliance editor for one product's label_content: edit every regulated field, see the
 * label update, save a draft, or approve the text as a named version. The server stamps who
 * approved it and when; label_content_versions keeps every approved version.
 */

/** a patch that may clear optional fields by setting them to undefined */
type Loose<T> = { [K in keyof T]?: T[K] | undefined };
/** drop undefined keys (exactOptionalPropertyTypes) */
function prune<T extends object>(o: Loose<T>): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

const OVERLAYS = { bleed: false, trim: true, safe: false, zones: false };

type Saved = (LabelContent & { updated_by?: string | null; updated_at?: string }) | null;

export function ComplianceEditor({
  product,
  saved,
  versions,
  token,
}: {
  product: Product;
  saved: Saved;
  versions: ApprovedVersion[];
  token: string;
}) {
  const qc = useQueryClient();
  const start = useMemo(() => saved ?? contentForProduct(product), [saved, product]);
  const [c, setC] = useState<LabelContent>(start);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    setC(start);
    setDirty(false);
  }, [start]);
  const edit = (patch: Partial<LabelContent>) => {
    setC((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };
  const editPrec = (patch: Loose<Precautionary>) =>
    edit({ precautionary: prune({ ...c.precautionary, ...patch }) });
  const editResp = (patch: Loose<NonNullable<Precautionary["response"]>>) =>
    editPrec({ response: prune({ ...c.precautionary.response, ...patch }) });

  const [version, setVersion] = useState(() => suggestVersion(versions.map((v) => v.version)));
  const [checked, setChecked] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);
  const [fileErr, setFileErr] = useState("");
  const [format, setFormat] = useState<Shape>("tall");
  const [design, setDesign] = useState<Design>("bands");

  const problems = useMemo(() => approvalProblems(cleanContent(c), version), [c, version]);
  const latest = versions[0];

  const label = useMemo(() => {
    try {
      return resolveSpec({
        product,
        partner: { name: "Partner", primary: "#1B7962", accent: "#F08020" },
        logo: null,
        format,
        design,
        jugGal: 2.5,
        mock: false,
        content: c,
      });
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [product, format, design, c]);

  // the builder's "draft: Mock mode only" line is what this page is here to fix
  const warnings = (label?.warnings ?? []).filter((w) => !w.startsWith("label_content for "));

  async function save(approve: boolean) {
    setStatus({ kind: "busy", text: approve ? "Approving…" : "Saving…" });
    try {
      const r = await saveContent({
        data: {
          accessToken: token,
          productId: product.id,
          content: c,
          ...(approve ? { approveAs: version.trim() } : {}),
        },
      });
      if (!r.ok) {
        setStatus({ kind: "err", text: r.error });
        return;
      }
      setStatus({
        kind: "ok",
        text: approve
          ? `Approved as version ${r.row.version}. Labels for this product now print without the DRAFT PROOF stamp.`
          : latest
            ? `Draft saved. Version ${latest.version} stays the printed text until this draft is approved.`
            : "Draft saved.",
      });
      setChecked(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["label-content", token, product.id] }),
        qc.invalidateQueries({ queryKey: ["label-content-status"] }),
        qc.invalidateQueries({ queryKey: ["label-content-approved"] }),
      ]);
    } catch (e) {
      setStatus({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    }
  }

  async function fromPdf(e: ChangeEvent<HTMLInputElement>) {
    setFileErr("");
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const { readLabelPdf } = await import("@/lib/label-studio/tag-pdf");
      const { labelFromTag, parseLabel } = await import("@/lib/label-studio/tag");
      const pages = await readLabelPdf(new Uint8Array(await file.arrayBuffer()), file.name);
      const read = pages
        .map((pg) => labelFromTag(parseLabel(pg.lines, pg.big), file.name))
        .filter((t) => t.tag.title || t.tag.rows.length);
      const pick = read.find((t) => t.matched && t.product.id === product.id) ?? read[0];
      if (!pick) {
        setFileErr(
          "No label text found in that PDF (a scanned file?). Use the label's original PDF.",
        );
        return;
      }
      if (pick.product.id !== product.id)
        setFileErr(
          `Heads up: that PDF reads as ${pick.tag.title || "another product"}, not ${product.name}. Check the text before saving.`,
        );
      edit({ ...pick.content, product_id: product.id });
    } catch (err) {
      console.error(err);
      setFileErr("That file couldn't be read as a PDF.");
    }
  }

  return (
    <div className="lsb lsc">
      <div className="lsb-form lsc-form">
        <section className="lsb-card lsc-status">
          <h2>Status</h2>
          <p>
            {latest ? (
              <>
                Printing: version <b>{latest.version}</b>, approved by {latest.approved_by} on{" "}
                {new Date(latest.approved_at).toLocaleDateString()}.
              </>
            ) : (
              "Not approved yet: labels for this product print with the DRAFT PROOF stamp."
            )}
          </p>
          <p className="lsb-hint">
            {saved
              ? saved.status === "approved"
                ? "The text below is the approved version."
                : `The text below is a saved draft${saved.updated_by ? ` (last saved by ${saved.updated_by})` : ""}.`
              : "Nothing saved yet: the text below is the catalog and printed-label copy, with [bracketed] stand-ins where there's no source."}
            {dirty ? " You have unsaved changes." : ""}
          </p>
          {saved?.review_notes || c.review_notes ? (
            <p className="lsb-hint lsc-notes">Notes: {c.review_notes ?? saved?.review_notes}</p>
          ) : null}
          <div className="lsc-row">
            <label className="lsb-secondary lsc-file">
              Fill from a label PDF
              <input type="file" accept="application/pdf,.pdf" onChange={fromPdf} hidden />
            </label>
            <button
              type="button"
              className="lsb-secondary"
              onClick={() => edit(contentForProduct(product))}
            >
              Reset to catalog text
            </button>
            {saved && dirty ? (
              <button
                type="button"
                className="lsb-secondary"
                onClick={() => {
                  setC(start);
                  setDirty(false);
                }}
              >
                Undo my changes
              </button>
            ) : null}
          </div>
          {fileErr ? <p className="lsb-err">{fileErr}</p> : null}
        </section>

        <section className="lsb-card">
          <h2>Guaranteed analysis</h2>
          <GaEditor
            rows={c.guaranteed_analysis.rows}
            onChange={(rows) => edit({ guaranteed_analysis: { ...c.guaranteed_analysis, rows } })}
          />
          <Text
            label="Derived from"
            value={c.derived_from}
            onChange={(v) => edit({ derived_from: v })}
          />
          <Text
            label="GA footnote"
            value={c.guaranteed_analysis.footnote}
            onChange={(v) =>
              edit({ guaranteed_analysis: { ...c.guaranteed_analysis, footnote: v } })
            }
          />
          <details>
            <summary>Non-plant food ingredients</summary>
            <GaEditor rows={c.non_plant_food} onChange={(rows) => edit({ non_plant_food: rows })} />
            <Text
              label="Non-plant food derived from"
              value={c.non_plant_food_derived_from}
              onChange={(v) => edit({ non_plant_food_derived_from: v })}
            />
          </details>
          <div className="lsc-row">
            <Line
              label="Weight per gallon (lb)"
              value={c.weight_per_gallon_lbs === null ? "" : String(c.weight_per_gallon_lbs)}
              onChange={(v) => edit({ weight_per_gallon_lbs: v.trim() ? Number(v) : null })}
              inputMode="decimal"
            />
            <Line
              label="Storage temperature"
              value={c.storage_temp ?? ""}
              onChange={(v) => edit({ storage_temp: v || null })}
            />
          </div>
        </section>

        <section className="lsb-card">
          <h2>Directions and rates</h2>
          <Text
            label="Directions for use ({product_name} is replaced by the partner's product name)"
            value={c.directions}
            onChange={(v) => edit({ directions: v })}
            rows={5}
          />
          <RatesEditor
            rates={c.application_rates}
            onChange={(application_rates) => edit({ application_rates })}
          />
          <Text label="Use notes" value={c.use_notes} onChange={(v) => edit({ use_notes: v })} />
          <div className="lsc-row">
            <Line
              label="Small-plot rate"
              value={c.small_plot_rate ?? ""}
              onChange={(v) => edit({ small_plot_rate: v || null })}
            />
            <Line
              label="Coverage per jug"
              value={c.coverage_per_unit ?? ""}
              onChange={(v) => edit({ coverage_per_unit: v || null })}
            />
          </div>
          <Text
            label="Description"
            value={c.description}
            onChange={(v) => edit({ description: v })}
          />
        </section>

        <section className="lsb-card">
          <h2>Hazards</h2>
          <div className="lsc-row">
            <div>
              <label htmlFor="lsc-signal">Signal word</label>
              <select
                id="lsc-signal"
                value={
                  c.signal_word && SIGNAL_WORDS.includes(c.signal_word as never)
                    ? c.signal_word
                    : ""
                }
                onChange={(e) => edit({ signal_word: e.target.value || null })}
              >
                <option value="">None</option>
                {SIGNAL_WORDS.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
              {c.signal_word && !SIGNAL_WORDS.includes(c.signal_word as never) ? (
                <p className="lsb-err">Now: {c.signal_word}. Pick one.</p>
              ) : null}
            </div>
            <label className="lsb-check">
              <input
                type="checkbox"
                checked={!!c.not_hazardous}
                onChange={(e) => edit({ not_hazardous: e.target.checked })}
              />
              Not classified as hazardous under 29 CFR 1910.1200
            </label>
          </div>
          <Text
            label="Hazard statements (one per line)"
            value={c.hazard_statements.join("\n") || null}
            onChange={(v) =>
              edit({ hazard_statements: (v ?? "").split("\n").filter((s) => s.trim()) })
            }
            rows={3}
          />
          <fieldset>
            <legend>GHS pictograms</legend>
            <div className="lsc-ghs">
              {Object.entries(GHS_NAMES).map(([code, name]) => (
                <label key={code} className="lsb-check">
                  <input
                    type="checkbox"
                    checked={c.ghs_pictograms.includes(code)}
                    onChange={(e) =>
                      edit({
                        ghs_pictograms: e.target.checked
                          ? [...c.ghs_pictograms, code].sort()
                          : c.ghs_pictograms.filter((g) => g !== code),
                      })
                    }
                  />
                  {code} {name}
                </label>
              ))}
            </div>
          </fieldset>
        </section>

        <section className="lsb-card">
          <h2>Precautions</h2>
          <Text
            label="Prevention"
            value={c.precautionary.prevention ?? null}
            onChange={(v) => editPrec({ prevention: v ?? undefined })}
          />
          <Text
            label="Response (general)"
            value={c.precautionary.response?.general ?? null}
            onChange={(v) => editResp({ general: v ?? undefined })}
          />
          {(
            [
              ["skin", "If on skin"],
              ["eyes", "If in eyes"],
              ["ingestion", "If swallowed"],
              ["inhalation", "If inhaled"],
            ] as const
          ).map(([k, name]) => (
            <Text
              key={k}
              label={name}
              value={c.precautionary.response?.[k] ?? null}
              onChange={(v) => editResp({ [k]: v ?? undefined })}
              rows={2}
            />
          ))}
          <Text
            label="Storage"
            value={c.precautionary.storage ?? null}
            onChange={(v) => editPrec({ storage: v ?? undefined })}
            rows={2}
          />
          <Text
            label="Disposal"
            value={c.precautionary.disposal ?? null}
            onChange={(v) => editPrec({ disposal: v ?? undefined })}
            rows={2}
          />
          <Text
            label="Other (keep out of reach of children, read the SDS)"
            value={c.precautionary.other ?? null}
            onChange={(v) => editPrec({ other: v ?? undefined })}
            rows={2}
          />
        </section>

        <section className="lsb-card">
          <h2>Other text</h2>
          <Text
            label="Conditions of sale / warranty"
            value={c.warranty_text}
            onChange={(v) => edit({ warranty_text: v })}
            rows={4}
          />
          <Text
            label="State registration notes"
            value={c.state_reg_notes}
            onChange={(v) => edit({ state_reg_notes: v })}
          />
          <Text
            label="Review notes (not printed)"
            value={c.review_notes ?? null}
            onChange={(v) => edit({ review_notes: v })}
          />
        </section>
      </div>

      <div className="lsb-out">
        <section className="lsb-card lsc-approve">
          <h2>Save or approve</h2>
          <button
            type="button"
            className="lsb-secondary"
            onClick={() => save(false)}
            disabled={status?.kind === "busy"}
          >
            Save draft
          </button>
          <label htmlFor="lsc-version">Version name</label>
          <input
            id="lsc-version"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            aria-describedby="lsc-version-hint"
          />
          <p className="lsb-hint" id="lsc-version-hint">
            Number and month.year, e.g. 01 12.2026. It prints in the label's version stamp.
          </p>
          {problems.length ? (
            <ul className="lsb-err lsc-problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          <label className="lsb-check">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
            />
            I checked this text against the approved source.
          </label>
          <button
            type="button"
            className="lsb-primary"
            onClick={() => save(true)}
            disabled={status?.kind === "busy" || !checked || problems.length > 0}
          >
            Approve as version {version.trim() || "…"}
          </button>
          {status && (
            <p
              className={
                status.kind === "err" ? "lsb-err" : status.kind === "ok" ? "lsb-ok" : "lsb-hint"
              }
            >
              {status.text}
            </p>
          )}
          {versions.length ? (
            <details>
              <summary>Approved versions ({versions.length})</summary>
              <ul className="lsc-versions">
                {versions.map((v) => (
                  <li key={v.version}>
                    {v.version} · {v.approved_by} · {new Date(v.approved_at).toLocaleString()}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
        <DesignSwitch format={format} design={design} onFormat={setFormat} onDesign={setDesign} />
        {label && (
          <div className={`lsb-sheets lsb-${format}`}>
            <figure>
              <LabelPreview label={label} overlays={OVERLAYS} className="lsb-svg" />
              <figcaption>
                Preview with a sample partner · {format === "tall" ? "Tall" : "Squat"} ·{" "}
                {DESIGNS.find((d) => d.id === design)?.name}
              </figcaption>
            </figure>
          </div>
        )}
        {warnings.length ? (
          <div className="lsb-checks">
            <h3>Layout checks</h3>
            <ul>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Text({
  label,
  value,
  onChange,
  rows = 3,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  rows?: number;
}) {
  const id = useId();
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={rows}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      />
    </>
  );
}

function Line({
  label,
  value,
  onChange,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  inputMode?: "decimal";
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function Mini({ children, child }: { children: ReactNode; child?: boolean }) {
  return <div className={child ? "lsc-mini lsc-child" : "lsc-mini"}>{children}</div>;
}

/** Rows of nutrient / symbol / percent, each with indented forms. */
function GaEditor({ rows, onChange }: { rows: GaRow[]; onChange: (rows: GaRow[]) => void }) {
  const set = (i: number, patch: Loose<GaRow>) =>
    onChange(rows.map((r, k) => (k === i ? prune<GaRow>({ ...r, ...patch }) : r)));
  const pct = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return (
    <div className="lsc-ga">
      {rows.map((r, i) => (
        <div key={i} className="lsc-ga-row">
          <Mini>
            <input
              aria-label="Nutrient"
              placeholder="Total Nitrogen"
              value={r.nutrient}
              onChange={(e) => set(i, { nutrient: e.target.value })}
            />
            <input
              aria-label="Symbol"
              placeholder="N"
              value={r.symbol ?? ""}
              onChange={(e) => set(i, { symbol: e.target.value || undefined })}
              className="lsc-sym"
            />
            <input
              aria-label="Percent"
              type="number"
              step="any"
              min={0}
              value={String(r.percent)}
              onChange={(e) => set(i, { percent: pct(e.target.value) })}
              className="lsc-pct"
            />
            <label className="lsb-check" title="Printed as 'not more than'">
              <input
                type="checkbox"
                checked={!!r.not_more_than}
                onChange={(e) => set(i, { not_more_than: e.target.checked || undefined })}
              />
              max
            </label>
            <button
              type="button"
              className="lsb-link"
              aria-label={`Remove ${r.nutrient || "row"}`}
              onClick={() => onChange(rows.filter((_, k) => k !== i))}
            >
              Remove
            </button>
          </Mini>
          {(r.children ?? []).map((ch, j) => (
            <Mini key={j} child>
              <span className="lsc-indent" aria-hidden>
                ↳
              </span>
              <input
                aria-label="Form"
                placeholder="Urea Nitrogen"
                value={ch.form}
                onChange={(e) =>
                  set(i, {
                    children: r.children?.map((x, k) =>
                      k === j ? { ...x, form: e.target.value } : x,
                    ),
                  })
                }
              />
              <input
                aria-label="Form percent"
                type="number"
                step="any"
                min={0}
                value={String(ch.percent)}
                onChange={(e) =>
                  set(i, {
                    children: r.children?.map((x, k) =>
                      k === j ? { ...x, percent: pct(e.target.value) } : x,
                    ),
                  })
                }
                className="lsc-pct"
              />
              <button
                type="button"
                className="lsb-link"
                onClick={() => set(i, { children: r.children?.filter((_, k) => k !== j) })}
              >
                Remove
              </button>
            </Mini>
          ))}
          <button
            type="button"
            className="lsb-link"
            onClick={() => set(i, { children: [...(r.children ?? []), { form: "", percent: 0 }] })}
          >
            + Add a form under {r.nutrient || "this row"}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="lsb-link"
        onClick={() => onChange([...rows, { nutrient: "", percent: 0 }])}
      >
        + Add a row
      </button>
    </div>
  );
}

function RatesEditor({
  rates,
  onChange,
}: {
  rates: { heading: string; body: string }[];
  onChange: (r: { heading: string; body: string }[]) => void;
}) {
  const set = (i: number, patch: Partial<{ heading: string; body: string }>) =>
    onChange(rates.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <fieldset>
      <legend>Application rates</legend>
      {rates.map((r, i) => (
        <div key={i} className="lsc-rate">
          <input
            aria-label="Rate heading"
            placeholder="Turf"
            value={r.heading}
            onChange={(e) => set(i, { heading: e.target.value })}
          />
          <textarea
            aria-label="Rate text"
            rows={2}
            value={r.body}
            onChange={(e) => set(i, { body: e.target.value })}
          />
          <button
            type="button"
            className="lsb-link"
            onClick={() => onChange(rates.filter((_, k) => k !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="lsb-link"
        onClick={() => onChange([...rates, { heading: "", body: "" }])}
      >
        + Add a rate
      </button>
    </fieldset>
  );
}
