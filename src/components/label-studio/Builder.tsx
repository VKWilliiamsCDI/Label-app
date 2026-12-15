import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { PRODUCTS, type Product } from "@/data/products";
import { DESIGNS, type Design, type Shape } from "@/lib/label-studio/builders/designs";
import type { ResolvedLabel } from "@/lib/label-studio/engine";
import { labelsToPdf } from "@/lib/label-studio/export-pdf";
import { npkFromGa, pdfName, resolveSpec, type LabelSpec } from "@/lib/label-studio/make-label";
import {
  analyzeImage,
  colorsFromText,
  readAsDataUrl,
  suggestPrimaryAccent,
  type ImageInfo,
} from "@/lib/label-studio/palette-from-image";
import { contentForProduct, defaultCopy } from "@/lib/label-studio/stand-in";
import { labelFromTag, parseLabel, type TagLabel } from "@/lib/label-studio/tag";
import type { LabelContent } from "@/lib/label-studio/types";
import { useApprovedContent } from "./approved-context";
import { DesignSwitch } from "./DesignSwitch";
import { LabelPreview, type Overlays } from "./LabelPreview";
import "./builder.css";

/**
 * The label builder: pick a CDI product, upload the partner's logo and colors,
 * choose Tall or Squat and one of three designs, and get the label (preview + PDF).
 */

const BRAND_ORDER = [
  "CEIA",
  "Verdant",
  "Heron",
  "FLITE",
  "Dyna-Flo",
  "DynaZone",
  "Dyna Gold",
  "Dyna-Gro",
  "Dyna Green",
  "SOAR",
  "Miscellaneous",
];
/** "Heron 18-3-6 (50% SRN)": brand always shown, since many names are bare grades. */
const productLabel = (p: Product) => {
  const name = p.name.startsWith(p.brand) ? p.name : `${p.brand} ${p.name}`;
  return p.grade && p.grade !== p.name && !p.name.includes(p.grade) ? `${name} (${p.grade})` : name;
};
const GROUPS = BRAND_ORDER.map((brand) => ({
  brand,
  items: PRODUCTS.filter((p) => p.brand === brand).sort((a, b) => a.name.localeCompare(b.name)),
})).filter((g) => g.items.length);

/** letters and digits only, so "dynagold", "Dyna-Gold" and "Dyna Gold" all match */
const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");
const SEARCH_TEXT = new Map(PRODUCTS.map((p) => [p.id, squash(`${productLabel(p)} ${p.id}`)]));

const DEFAULT_PRODUCT = PRODUCTS.find((p) => p.id === "dz-18-3-6") ?? (PRODUCTS[0] as Product);

const SHAPES: [Shape, string, string][] = [
  ["tall", "Tall", "One label, 7 × 6.75 in"],
  ["squat", "Squat", "Wraparound, 11 × 5.5 in"],
];

/** hand a finished file to the viewer (download / save dialog) */
export type SaveFile = (filename: string, bytes: Uint8Array, mime: string) => Promise<void>;

export function saveErrorMessage(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === "declined") return "Download cancelled.";
  if (code === "host_unavailable")
    return "This app can't save files. Open the page in a browser or on a computer to download.";
  if (code === "rate_limited")
    return "A save is already waiting for you. Finish it, then try again.";
  const msg =
    e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? String(e));
  return `The file couldn't be saved: ${msg}`;
}

export function Builder({ saveFile }: { saveFile: SaveFile }) {
  const [productId, setProductId] = useState(DEFAULT_PRODUCT.id);
  const [find, setFind] = useState("");
  // every word typed must appear (spaces and dashes ignored)
  const { shownGroups, matchCount } = useMemo(() => {
    const words = find.split(/\s+/).map(squash).filter(Boolean);
    if (!words.length) return { shownGroups: GROUPS, matchCount: PRODUCTS.length };
    const hit = (p: Product) => {
      const t = SEARCH_TEXT.get(p.id) ?? "";
      return words.every((w) => t.includes(w)) || t.includes(words.join(""));
    };
    const count = PRODUCTS.filter(hit).length;
    // nothing matches: keep the current pick listed so the select still shows it
    const keep = (p: Product) => hit(p) || (!count && p.id === productId);
    return {
      shownGroups: GROUPS.map((g) => ({ ...g, items: g.items.filter(keep) })).filter(
        (g) => g.items.length,
      ),
      matchCount: count,
    };
  }, [find, productId]);
  const onFind = (v: string) => {
    setFind(v);
    const words = v.split(/\s+/).map(squash).filter(Boolean);
    if (!words.length) return;
    const first = PRODUCTS.find((p) => {
      const t = SEARCH_TEXT.get(p.id) ?? "";
      return words.every((w) => t.includes(w)) || t.includes(words.join(""));
    });
    const cur = SEARCH_TEXT.get(productId) ?? "";
    const curOk = words.every((w) => cur.includes(w)) || cur.includes(words.join(""));
    if (first && !curOk) setProductId(first.id);
  };
  // a current label or specimen tag, once read, supplies the product and its label content;
  // a multi-page PDF or a ZIP gives several, and one is chosen
  const [sources, setSources] = useState<TagLabel[]>([]);
  const [tag, setTag] = useState<TagLabel | null>(null);
  const [tagBusy, setTagBusy] = useState(false);
  const [tagErr, setTagErr] = useState("");
  const product = useMemo(
    () => tag?.product ?? PRODUCTS.find((p) => p.id === productId) ?? DEFAULT_PRODUCT,
    [productId, tag],
  );
  // compliance-approved text wins over the catalog stand-ins; text read from a file stays a draft
  const approved = useApprovedContent();
  const approvedContent = approved.byProduct.get(product.id) ?? null;
  const content = useMemo(
    () => tag?.content ?? approvedContent ?? contentForProduct(product),
    [product, tag, approvedContent],
  );

  function pickSource(read: TagLabel | null) {
    setTag(read);
    if (!read) return;
    setFind("");
    if (read.matched) setProductId(read.product.id);
  }

  async function onTag(e: ChangeEvent<HTMLInputElement>) {
    setTagErr("");
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!files.length) return;
    setTagBusy(true);
    try {
      const { readLabelPdf } = await import("@/lib/label-studio/tag-pdf");
      const pdfs: { name: string; bytes: Uint8Array }[] = [];
      for (const f of files) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        if (/\.zip$/i.test(f.name) || f.type.includes("zip")) {
          const { unzip } = await import("@/lib/label-studio/unzip");
          for (const z of await unzip(bytes, (n) => /\.pdf$/i.test(n)))
            pdfs.push({ name: z.name, bytes: z.data });
        } else pdfs.push({ name: f.name, bytes });
      }
      pdfs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const read: TagLabel[] = [];
      let unreadable = 0;
      let empty = 0;
      for (const pdf of pdfs) {
        try {
          for (const pg of await readLabelPdf(pdf.bytes, pdf.name)) {
            const data = parseLabel(pg.lines, pg.big);
            if (!pg.lines.length || (!data.title && !data.rows.length)) {
              empty++;
              continue;
            }
            read.push(
              labelFromTag(data, pdf.name, pg.pages > 1 ? { n: pg.page, of: pg.pages } : undefined),
            );
          }
        } catch (err) {
          console.error(err);
          unreadable++;
        }
      }
      const skipped = [
        unreadable
          ? `${unreadable} file${unreadable === 1 ? "" : "s"} couldn't be read as a PDF`
          : "",
        empty ? `${empty} page${empty === 1 ? "" : "s"} had no label text (scanned?)` : "",
      ]
        .filter(Boolean)
        .join("; ");
      if (!pdfs.length) setTagErr("No PDFs in that ZIP.");
      else if (!read.length)
        setTagErr(
          unreadable === pdfs.length
            ? "That file couldn't be read as a PDF."
            : "No label text found (a scanned PDF?). Use the label's original PDF.",
        );
      else if (skipped) setTagErr(`Skipped: ${skipped}.`);
      setSources(read);
      pickSource(read[0] ?? null);
    } catch (err) {
      console.error(err);
      setTagErr(
        err instanceof Error && /ZIP/.test(err.message)
          ? err.message
          : "That file couldn't be read.",
      );
    } finally {
      setTagBusy(false);
    }
  }

  const [format, setFormat] = useState<Shape>("tall");
  const [design, setDesign] = useState<Design>("bands");
  const [productName, setProductName] = useState(product.name);
  const [partnerName, setPartnerName] = useState("");
  const [logo, setLogo] = useState<ImageInfo | null>(null);
  const [swatches, setSwatches] = useState<string[]>([]);
  const [primary, setPrimary] = useState("#1B7962");
  const [accent, setAccent] = useState("#F08020");
  const [jugGal, setJugGal] = useState("2.5");
  const [mock, setMock] = useState(false);
  const [analysis, setAnalysis] = useState("");
  const [claimsText, setClaimsText] = useState("");
  const [overlays, setOverlays] = useState<Overlays>({
    bleed: true,
    trim: true,
    safe: false,
    zones: false,
  });
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);
  const [fileErr, setFileErr] = useState("");

  // a new product resets the name, analysis and claims to its defaults
  useEffect(() => {
    setProductName(product.name);
    setAnalysis("");
    setClaimsText(
      (tag?.claims.length ? tag.claims : (defaultCopy(product, content).claims ?? [])).join(", "),
    );
  }, [product, content, tag]);

  const spec: LabelSpec = useMemo(
    () => ({
      product,
      labelName: productName,
      partner: { name: partnerName.trim() || "Partner name", primary, accent },
      logo,
      format,
      design,
      jugGal: Number(jugGal) > 0 ? Number(jugGal) : null,
      mock,
      content,
      copy: {
        ...(analysis.trim() ? { analysisLine: analysis.trim() } : {}),
        claims: claimsText
          .split(/[,|]/)
          .map((c) => c.trim())
          .filter(Boolean),
      },
    }),
    [
      product,
      productName,
      partnerName,
      primary,
      accent,
      logo,
      format,
      design,
      jugGal,
      mock,
      analysis,
      claimsText,
      content,
    ],
  );

  const label: ResolvedLabel | null = useMemo(() => {
    try {
      return resolveSpec(spec);
    } catch (e) {
      console.error(e);
      return null;
    }
  }, [spec]);

  async function onLogo(e: ChangeEvent<HTMLInputElement>) {
    setFileErr("");
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const info = await analyzeImage(await readAsDataUrl(file));
      setLogo(info);
      if (info.colors.length && !swatches.length) {
        setSwatches(info.colors);
        const s = suggestPrimaryAccent(info.colors);
        if (s.primary) setPrimary(s.primary);
        if (s.accent) setAccent(s.accent);
      }
    } catch {
      setFileErr("That logo couldn't be read. Use a PNG, JPG, SVG or WebP file.");
    }
  }

  async function onPalette(e: ChangeEvent<HTMLInputElement>) {
    setFileErr("");
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const colors = file.type.startsWith("image/")
        ? (await analyzeImage(await readAsDataUrl(file))).colors
        : colorsFromText(await file.text());
      if (!colors.length) {
        setFileErr(
          "No colors found in that file. Use an image, or a text file of hex codes like #2E5E2B.",
        );
        return;
      }
      setSwatches(colors);
      const s = suggestPrimaryAccent(colors);
      if (s.primary) setPrimary(s.primary);
      if (s.accent) setAccent(s.accent);
    } catch {
      setFileErr("That color file couldn't be read.");
    }
  }

  async function download() {
    if (!label) return;
    setStatus({ kind: "busy", text: "Building the PDF…" });
    try {
      const draft = content.status !== "approved" && !mock;
      const bytes = await labelsToPdf([label], {
        cutPath: overlays.trim,
        draftWatermark: draft,
        title: `${spec.labelName} ${format}`,
      });
      const name = pdfName(spec, draft);
      await saveFile(name, bytes, "application/pdf");
      setStatus({ kind: "ok", text: `Saved ${name}` });
    } catch (e) {
      setStatus({ kind: "err", text: saveErrorMessage(e) });
    }
  }

  const hex = (v: string, set: (h: string) => void) =>
    /^#[0-9a-f]{6}$/i.test(v) && set(v.toUpperCase());

  return (
    <div className="lsb">
      <form className="lsb-form" onSubmit={(e) => e.preventDefault()}>
        <section className="lsb-card">
          <h2>1. Product</h2>
          <label htmlFor="lsb-find">Search products</label>
          <input
            id="lsb-find"
            type="search"
            placeholder="e.g. dynagold corn, 18-3-6, k-sil"
            value={find}
            onChange={(e) => onFind(e.target.value)}
            aria-describedby="lsb-find-hint"
          />
          <p className="lsb-hint" id="lsb-find-hint" aria-live="polite">
            {find
              ? matchCount
                ? `${matchCount} match${matchCount === 1 ? "" : "es"} in the list below`
                : "No matches: try fewer letters"
              : `All ${PRODUCTS.length} products`}
          </p>
          <label htmlFor="lsb-product">CDI product</label>
          <select
            id="lsb-product"
            value={tag && !tag.matched ? "__tag" : productId}
            onChange={(e) => {
              if (e.target.value === "__tag") return;
              setTag(null);
              setSources([]);
              setProductId(e.target.value);
            }}
          >
            {tag && !tag.matched ? (
              <option value="__tag">From your file: {tag.tag.title || "product"}</option>
            ) : null}
            {shownGroups.map((g) => (
              <optgroup key={g.brand} label={g.brand}>
                {g.items.map((p) => (
                  <option key={p.id} value={p.id}>
                    {productLabel(p)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p className="lsb-hint">
            {product.brand} · {product.grade}
            {(content.weight_per_gallon_lbs ?? product.wt)
              ? ` · ${content.weight_per_gallon_lbs ?? product.wt} lb/gal`
              : " · weight per gallon missing"}
          </p>
          <ApprovalNote
            content={content}
            fromFile={!!tag}
            approvedElsewhere={!!tag && !!approvedContent}
            loadError={approved.error}
          />
          <label htmlFor="lsb-tag">
            Or start from a current label or specimen tag (PDF or ZIP)
          </label>
          <input
            id="lsb-tag"
            type="file"
            multiple
            accept="application/pdf,.pdf,application/zip,.zip"
            onChange={onTag}
            disabled={tagBusy}
            aria-describedby="lsb-tag-hint"
          />
          <div id="lsb-tag-hint" aria-live="polite">
            {tagBusy ? <p className="lsb-hint">Reading the labels…</p> : null}
            {tagErr ? <p className="lsb-err">{tagErr}</p> : null}
            {sources.length > 1 ? (
              <>
                <label htmlFor="lsb-source">Label from your file ({sources.length} read)</label>
                <select
                  id="lsb-source"
                  value={tag ? sources.indexOf(tag) : -1}
                  onChange={(e) => pickSource(sources[Number(e.target.value)] ?? null)}
                >
                  {tag ? null : <option value={-1}>Choose a label…</option>}
                  {sources.map((src, k) => (
                    <option key={`${src.source}-${k}`} value={k}>
                      {src.matched
                        ? `${src.product.brand} ${src.product.name}`
                        : src.tag.title || "Product"}
                      {src.matched ? "" : " (not in the catalog)"} · {src.source}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            {tag ? (
              <div className="lsb-ok">
                <p className="lsb-tag-sum">
                  {tag.summary}.{" "}
                  <button
                    type="button"
                    className="lsb-link"
                    onClick={() => {
                      setTag(null);
                      setSources([]);
                    }}
                  >
                    Stop using the file
                  </button>
                </p>
                {tag.notes.length ? (
                  <ul className="lsb-tag-notes">
                    {tag.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : (
              <p className="lsb-hint">
                Upload a CDI label (one PDF, a multi-page PDF, or a ZIP of PDFs) and the new label
                is made from what it prints: analysis, derived from, lb/gal, directions, rates,
                hazards and precautions.
              </p>
            )}
          </div>
          <label htmlFor="lsb-name">Name on the label</label>
          <input
            id="lsb-name"
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
          />
        </section>

        <section className="lsb-card">
          <h2>2. Partner brand</h2>
          <label htmlFor="lsb-partner">Partner company</label>
          <input
            id="lsb-partner"
            value={partnerName}
            placeholder="e.g. Plot Twist"
            onChange={(e) => setPartnerName(e.target.value)}
          />
          <label htmlFor="lsb-logo">Logo</label>
          <input
            id="lsb-logo"
            type="file"
            accept="image/png,image/jpeg,image/svg+xml,image/webp"
            onChange={onLogo}
          />
          {logo && (
            <div className="lsb-logo">
              <img src={logo.href} alt="Uploaded logo" />
              <span>
                {logo.pxW} × {logo.pxH} px
              </span>
              <button type="button" className="lsb-link" onClick={() => setLogo(null)}>
                Remove
              </button>
            </div>
          )}
          <label htmlFor="lsb-palette">Color scheme</label>
          <input
            id="lsb-palette"
            type="file"
            accept="image/*,.txt,.css,.json,.csv,.ase"
            onChange={onPalette}
          />
          <p className="lsb-hint">
            An image of the brand colors, or a text file of hex codes. A logo upload also pulls its
            colors.
          </p>
          {swatches.length > 0 && (
            <div className="lsb-swatches" aria-label="Colors found">
              {swatches.map((c) => (
                <span key={c} className="lsb-swatch">
                  <i style={{ background: c }} />
                  {c}
                  <button
                    type="button"
                    onClick={() => setPrimary(c)}
                    aria-label={`Use ${c} as main color`}
                  >
                    Main
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccent(c)}
                    aria-label={`Use ${c} as accent`}
                  >
                    Accent
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="lsb-colors">
            <label>
              Main color
              <span>
                <input
                  type="color"
                  value={primary}
                  onChange={(e) => setPrimary(e.target.value.toUpperCase())}
                />
                <input
                  value={primary}
                  aria-label="Main color hex"
                  onChange={(e) => hex(e.target.value, setPrimary)}
                />
              </span>
            </label>
            <label>
              Accent
              <span>
                <input
                  type="color"
                  value={accent}
                  onChange={(e) => setAccent(e.target.value.toUpperCase())}
                />
                <input
                  value={accent}
                  aria-label="Accent hex"
                  onChange={(e) => hex(e.target.value, setAccent)}
                />
              </span>
            </label>
          </div>
          {fileErr && <p className="lsb-err">{fileErr}</p>}
        </section>

        <section className="lsb-card">
          <h2>3. Size and design</h2>
          <div className="lsb-seg" role="radiogroup" aria-label="Label size">
            {SHAPES.map(([id, name, sub]) => (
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
          <label id="lsb-design-label">Design</label>
          <div className="lsb-seg lsb-seg3" role="radiogroup" aria-labelledby="lsb-design-label">
            {DESIGNS.map((d) => (
              <button
                key={d.id}
                type="button"
                role="radio"
                aria-checked={design === d.id}
                onClick={() => setDesign(d.id)}
              >
                <b title={d.sub}>{d.name}</b>
              </button>
            ))}
          </div>
          <label htmlFor="lsb-jug">Jug size (gal)</label>
          <input
            id="lsb-jug"
            inputMode="decimal"
            value={jugGal}
            onChange={(e) => setJugGal(e.target.value)}
          />
          <label className="lsb-check">
            <input type="checkbox" checked={mock} onChange={(e) => setMock(e.target.checked)} />
            Sample mode (hides the guaranteed analysis, stamps SAMPLE)
          </label>
        </section>

        <section className="lsb-card">
          <h2>4. Copy by the name</h2>
          <label htmlFor="lsb-analysis">Analysis</label>
          <input
            id="lsb-analysis"
            value={analysis}
            placeholder={npkFromGa(content) ?? "e.g. 0-0-24"}
            onChange={(e) => setAnalysis(e.target.value)}
          />
          <label htmlFor="lsb-claims">Claims (comma separated)</label>
          <input
            id="lsb-claims"
            value={claimsText}
            placeholder="Foliar potassium, Near 6.5 pH, No chloride"
            onChange={(e) => setClaimsText(e.target.value)}
          />
          <p className="lsb-hint">
            Cards shows up to three as chips; Header bands prints them on one line under the name.
          </p>
        </section>
      </form>

      <div className="lsb-out">
        <div className="lsb-bar">
          <DesignSwitch format={format} design={design} onFormat={setFormat} onDesign={setDesign} />
          <div className="lsb-toggles">
            {(
              [
                ["bleed", "Bleed"],
                ["trim", "Cut line"],
                ["safe", "Safe zone"],
              ] as const
            ).map(([k, t]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={overlays[k]}
                  onChange={(e) => setOverlays({ ...overlays, [k]: e.target.checked })}
                />
                {t}
              </label>
            ))}
          </div>
          <button
            type="button"
            className="lsb-primary"
            onClick={download}
            disabled={status?.kind === "busy" || !label}
          >
            {status?.kind === "busy" ? "Building…" : "Download PDF"}
          </button>
        </div>
        {status && status.kind !== "busy" && (
          <p className={status.kind === "err" ? "lsb-err" : "lsb-ok"}>{status.text}</p>
        )}
        {label && (
          <div className={`lsb-sheets lsb-${format}`}>
            <figure>
              <LabelPreview label={label} overlays={overlays} className="lsb-svg" />
              <figcaption>
                {format === "tall" ? "Tall" : "Squat"} ·{" "}
                {DESIGNS.find((d) => d.id === design)?.name} · {label.format.trimW} ×{" "}
                {label.format.trimH} in
              </figcaption>
            </figure>
          </div>
        )}
        <div className="lsb-checks">
          <h3>Checks before print</h3>
          <ul>
            {(label?.warnings ?? []).map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="lsb-hint">
            Directions, hazard and precaution text in [brackets] are stand-ins until compliance
            approves each product's copy. Until then the PDF is stamped DRAFT PROOF unless Sample
            mode is on. Products with approved text print without the stamp.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Under the product picker: is this label's text approved, and by whom. */
function ApprovalNote({
  content,
  fromFile,
  approvedElsewhere,
  loadError,
}: {
  content: LabelContent;
  fromFile: boolean;
  approvedElsewhere: boolean;
  loadError: string | null;
}) {
  if (content.status === "approved")
    return (
      <p className="lsb-ok">
        Approved text, version {content.version}
        {content.approved_by ? ` by ${content.approved_by}` : ""}
        {content.approved_at ? ` on ${new Date(content.approved_at).toLocaleDateString()}` : ""}.
        The PDF prints without the DRAFT PROOF stamp.
      </p>
    );
  return (
    <p className="lsb-hint">
      {fromFile
        ? approvedElsewhere
          ? "Text read from your file is a draft. This product has approved text: pick it from the list again to use it."
          : "Text read from your file is a draft until compliance approves it."
        : "Draft text: not yet approved by compliance, so the PDF is stamped DRAFT PROOF."}
      {loadError ? ` (Approved text couldn't be loaded: ${loadError})` : ""}
    </p>
  );
}
