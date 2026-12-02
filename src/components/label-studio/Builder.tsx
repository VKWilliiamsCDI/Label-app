import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { PRODUCTS, type Product } from "@/data/products";
import {
  SQUAT_DESIGNS,
  resolveSquatDesign,
  type SquatDesign,
} from "@/lib/label-studio/builders/squat-designs";
import { resolveTallBack } from "@/lib/label-studio/builders/tall-back";
import { npkFromGa, resolveTallFront } from "@/lib/label-studio/builders/tall-front";
import type { FrontCopy, LabelInput, ResolvedLabel } from "@/lib/label-studio/engine";
import { labelsToPdf } from "@/lib/label-studio/export-pdf";
import { ICON_NAMES } from "@/lib/label-studio/icons";
import {
  analyzeImage,
  colorsFromText,
  readAsDataUrl,
  suggestPrimaryAccent,
  type ImageInfo,
} from "@/lib/label-studio/palette-from-image";
import { contentForProduct, defaultFront, partnerFromForm } from "@/lib/label-studio/stand-in";
import { upcAValid, type Benefit } from "@/lib/label-studio/types";
import { LabelPreview, type Overlays } from "./LabelPreview";
import "./builder.css";

/**
 * The label builder: pick a CDI product, upload the partner's logo and colors,
 * choose Tall or Squat, and get the label (preview + PDF).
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

const DEFAULT_PRODUCT = PRODUCTS.find((p) => p.id === "dz-18-3-6") ?? (PRODUCTS[0] as Product);
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** hand a finished file to the viewer (download / save dialog) */
export type SaveFile = (filename: string, bytes: Uint8Array, mime: string) => Promise<void>;

export interface BuilderProps {
  saveFile: SaveFile;
}

export function Builder({ saveFile }: BuilderProps) {
  const [productId, setProductId] = useState(DEFAULT_PRODUCT.id);
  const product = useMemo(
    () => PRODUCTS.find((p) => p.id === productId) ?? DEFAULT_PRODUCT,
    [productId],
  );
  const content = useMemo(() => contentForProduct(product), [product]);

  const [format, setFormat] = useState<"tall" | "squat">("tall");
  const [design, setDesign] = useState<SquatDesign>("bands");
  const [productName, setProductName] = useState(product.name);
  const [partnerName, setPartnerName] = useState("");
  const [street, setStreet] = useState("");
  const [cityLine, setCityLine] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [logo, setLogo] = useState<ImageInfo | null>(null);
  const [swatches, setSwatches] = useState<string[]>([]);
  const [primary, setPrimary] = useState("#2E5E2B");
  const [accent, setAccent] = useState("#F2A900");
  const [jugGal, setJugGal] = useState("2.5");
  const [upc, setUpc] = useState("");
  const [mock, setMock] = useState(false);
  const [front, setFront] = useState<FrontCopy>(() => defaultFront(product, content));
  const [claimsText, setClaimsText] = useState(() => (front.claims ?? []).join(", "));
  const [overlays, setOverlays] = useState<Overlays>({
    bleed: true,
    trim: true,
    safe: false,
    zones: false,
  });
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "busy"; text: string } | null>(null);
  const [fileErr, setFileErr] = useState("");

  // a new product resets the name and the front copy defaults
  useEffect(() => {
    setProductName(product.name);
    const f = defaultFront(product, content);
    setFront(f);
    setClaimsText((f.claims ?? []).join(", "));
  }, [product, content]);

  const jug = Number(jugGal) > 0 ? Number(jugGal) : null;
  const upcClean = upc.replace(/\D/g, "");
  const upcOk = !upcClean || upcAValid(upcClean);

  const input: LabelInput = useMemo(
    () => ({
      content,
      partner: partnerFromForm({
        name: partnerName.trim() || "Partner name",
        primary,
        accent,
        logoIsLight: logo?.light ?? false,
        street,
        cityLine,
        phone,
        website,
      }),
      productName: productName.trim() || product.name,
      upc: upcClean && upcOk ? upcClean : null,
      jugSizeGal: jug,
      logo: logo ? { href: logo.href, pxW: logo.pxW, pxH: logo.pxH } : null,
      mock,
      front: {
        ...front,
        analysisLine: front.analysisLine || npkFromGa({ content } as LabelInput) || "",
        claims: claimsText
          .split(/[,|]/)
          .map((c) => c.trim())
          .filter(Boolean),
      },
    }),
    [
      content,
      partnerName,
      primary,
      accent,
      logo,
      street,
      cityLine,
      phone,
      website,
      productName,
      product,
      upcClean,
      upcOk,
      jug,
      mock,
      front,
      claimsText,
    ],
  );

  const labels: { title: string; label: ResolvedLabel }[] = useMemo(() => {
    try {
      return format === "tall"
        ? [
            { title: "Front", label: resolveTallFront(input) },
            { title: "Back", label: resolveTallBack(input) },
          ]
        : [{ title: "Wraparound", label: resolveSquatDesign(input, design) }];
    } catch (e) {
      console.error(e);
      return [];
    }
  }, [format, design, input]);

  const checks = useMemo(() => {
    const all = labels.flatMap((l) =>
      l.label.warnings.map((w) => `${labels.length > 1 ? `${l.title}: ` : ""}${w}`),
    );
    if (!upcOk) all.unshift(`UPC ${upc} isn't a valid 12-digit UPC-A.`);
    return [...new Set(all)];
  }, [labels, upcOk, upc]);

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
          "No colors found in that file. Use an image, or a text file with hex codes like #2E5E2B.",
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
    setStatus({ kind: "busy", text: "Building the PDF…" });
    try {
      const draft = content.status !== "approved" && !mock;
      const bytes = await labelsToPdf(
        labels.map((l) => l.label),
        { cutPath: overlays.trim, draftWatermark: draft, title: `${input.productName} ${format}` },
      );
      const kind = format === "squat" ? `squat-${design}` : format;
      const name = `${slug(input.partner.name)}-${slug(input.productName)}-${kind}${draft ? "-draft" : ""}.pdf`;
      await saveFile(name, bytes, "application/pdf");
      setStatus({ kind: "ok", text: `Saved ${name}` });
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      const msg =
        e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? String(e));
      setStatus({
        kind: "err",
        text:
          code === "declined"
            ? "Download cancelled."
            : code === "host_unavailable"
              ? "This app can't save files. Open the page in a browser or on a computer to download the PDF."
              : code === "rate_limited"
                ? "A save is already waiting for you. Finish it, then try again."
                : `The PDF couldn't be saved: ${msg}`,
      });
    }
  }

  const setBenefit = (i: number, patch: Partial<Benefit>) =>
    setFront((f) => ({
      ...f,
      benefits: f.benefits.map((b, j) => (j === i ? { ...b, ...patch } : b)),
    }));

  return (
    <div className="lsb">
      <form className="lsb-form" onSubmit={(e) => e.preventDefault()}>
        <section className="lsb-card">
          <h2>1. Product</h2>
          <label htmlFor="lsb-product">CDI product</label>
          <select id="lsb-product" value={productId} onChange={(e) => setProductId(e.target.value)}>
            {GROUPS.map((g) => (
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
            {product.wt ? ` · ${product.wt} lb/gal` : " · weight per gallon missing"}
          </p>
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
                {logo.pxW} × {logo.pxH} px{logo.light ? " · light logo, needs a dark band" : ""}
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
            An image of the brand colors, or a text file with hex codes. A logo upload also pulls
            its colors.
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
                  onChange={(e) =>
                    /^#[0-9a-f]{6}$/i.test(e.target.value) &&
                    setPrimary(e.target.value.toUpperCase())
                  }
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
                  onChange={(e) =>
                    /^#[0-9a-f]{6}$/i.test(e.target.value) &&
                    setAccent(e.target.value.toUpperCase())
                  }
                />
              </span>
            </label>
          </div>
          {fileErr && <p className="lsb-err">{fileErr}</p>}
          <details>
            <summary>Address for MANUFACTURED FOR</summary>
            <label htmlFor="lsb-street">Street</label>
            <input id="lsb-street" value={street} onChange={(e) => setStreet(e.target.value)} />
            <label htmlFor="lsb-city">City, state ZIP</label>
            <input id="lsb-city" value={cityLine} onChange={(e) => setCityLine(e.target.value)} />
            <label htmlFor="lsb-phone">Phone</label>
            <input id="lsb-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <label htmlFor="lsb-web">Website</label>
            <input id="lsb-web" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </details>
        </section>

        <section className="lsb-card">
          <h2>3. Size</h2>
          <div className="lsb-seg" role="radiogroup" aria-label="Label size">
            {(
              [
                ["tall", "Tall", "Front + back, 7 × 6.75 in"],
                ["squat", "Squat", "Wraparound, 11 × 5.5 in"],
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
          {format === "squat" && (
            <>
              <label id="lsb-design-label">Squat design</label>
              <div
                className="lsb-seg lsb-seg3"
                role="radiogroup"
                aria-labelledby="lsb-design-label"
              >
                {SQUAT_DESIGNS.map((d) => (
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
            </>
          )}
          <div className="lsb-two">
            <label>
              Jug size (gal)
              <input
                inputMode="decimal"
                value={jugGal}
                onChange={(e) => setJugGal(e.target.value)}
              />
            </label>
            <label>
              UPC (12 digits)
              <input
                inputMode="numeric"
                value={upc}
                placeholder="optional"
                onChange={(e) => setUpc(e.target.value)}
                aria-invalid={!upcOk}
              />
            </label>
          </div>
          <label className="lsb-check">
            <input type="checkbox" checked={mock} onChange={(e) => setMock(e.target.checked)} />
            Sample mode (hides the guaranteed analysis, stamps SAMPLE)
          </label>
        </section>

        <details className="lsb-card">
          <summary>
            <h2>
              4. Marketing copy{" "}
              {format === "squat" ? "(squat: name, analysis, claims)" : "(tall front)"}
            </h2>
          </summary>
          <label htmlFor="lsb-claims">Claims (squat chips / header line, comma separated)</label>
          <input
            id="lsb-claims"
            value={claimsText}
            placeholder="Foliar potassium, Near 6.5 pH, No chloride"
            onChange={(e) => setClaimsText(e.target.value)}
          />
          <label htmlFor="lsb-tag">Tagline</label>
          <input
            id="lsb-tag"
            value={front.tagline}
            onChange={(e) => setFront({ ...front, tagline: e.target.value })}
          />
          <div className="lsb-two">
            <label>
              Analysis
              <input
                value={front.analysisLine ?? ""}
                placeholder={npkFromGa({ content } as LabelInput) ?? ""}
                onChange={(e) => setFront({ ...front, analysisLine: e.target.value })}
              />
            </label>
            <label>
              Product type
              <input
                value={front.productType}
                onChange={(e) => setFront({ ...front, productType: e.target.value })}
              />
            </label>
          </div>
          <label htmlFor="lsb-claim">Secondary claim</label>
          <input
            id="lsb-claim"
            value={front.secondaryClaim ?? ""}
            onChange={(e) => setFront({ ...front, secondaryClaim: e.target.value })}
          />
          <label htmlFor="lsb-head">Headline</label>
          <input
            id="lsb-head"
            value={front.headline}
            onChange={(e) => setFront({ ...front, headline: e.target.value })}
          />
          <fieldset>
            <legend>Benefit icons</legend>
            {front.benefits.map((b, i) => (
              <div className="lsb-benefit" key={i}>
                <select
                  aria-label={`Icon ${i + 1}`}
                  value={b.icon}
                  onChange={(e) => setBenefit(i, { icon: e.target.value })}
                >
                  {ICON_NAMES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={`Benefit ${i + 1} line 1`}
                  value={b.line1}
                  onChange={(e) => setBenefit(i, { line1: e.target.value })}
                />
                <input
                  aria-label={`Benefit ${i + 1} line 2`}
                  value={b.line2 ?? ""}
                  onChange={(e) => setBenefit(i, { line2: e.target.value })}
                />
              </div>
            ))}
          </fieldset>
          <label className="lsb-check">
            <input
              type="checkbox"
              checked={front.madeInUsa}
              onChange={(e) => setFront({ ...front, madeInUsa: e.target.checked })}
            />
            Made in USA mark
          </label>
        </details>
      </form>

      <div className="lsb-out">
        <div className="lsb-bar">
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
            disabled={status?.kind === "busy" || !labels.length}
          >
            {status?.kind === "busy" ? "Building…" : "Download PDF"}
          </button>
        </div>
        {status && status.kind !== "busy" && (
          <p className={status.kind === "err" ? "lsb-err" : "lsb-ok"}>{status.text}</p>
        )}
        <div className={`lsb-sheets lsb-${format}`}>
          {labels.map((l) => (
            <figure key={l.title}>
              <LabelPreview label={l.label} overlays={overlays} className="lsb-svg" />
              <figcaption>
                {l.title} · {l.label.format.trimW} × {l.label.format.trimH} in
              </figcaption>
            </figure>
          ))}
        </div>
        <div className="lsb-checks">
          <h3>Checks before print</h3>
          <ul>
            {checks.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="lsb-hint">
            Directions, hazard and precaution text in [brackets] are stand-ins until compliance
            approves each product's copy. Until then the PDF is stamped DRAFT PROOF unless Sample
            mode is on.
          </p>
        </div>
      </div>
    </div>
  );
}
