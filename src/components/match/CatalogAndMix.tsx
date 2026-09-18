import { useMemo, useState } from 'react';
import { PRODUCTS, TNO_BRANDS, AG_BRANDS, CATALOG_SCOPES, CatalogScope, inScope, brandColor, byId, Product } from '@/data/products';
import { NUT, NPFI, NUT_LABEL, NPFI_LABEL, fmt, typeLabel } from '@/lib/matcher';
import { useAuth } from '@/lib/auth';
import { usePrices, formatPrice, ProductPrice } from '@/lib/pricing';
import { requestPrice, PriceRequestResult } from '@/lib/price-request.functions';
import { ProductLabel } from './ProductLabel';

export function Catalog() {
  const [scope, setScope] = useState<CatalogScope>('turf');
  const [q, setQ] = useState('');
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [priceFilter, setPriceFilter] = useState<'any' | 'priced' | 'request'>('any');
  const { byProduct: prices } = usePrices();
  const scoped = useMemo(() => PRODUCTS.filter(p => inScope(p, scope)), [scope]);
  const brands = useMemo(() => Array.from(new Set(scoped.map(p => p.brand))).sort((a, b) => [...TNO_BRANDS, ...AG_BRANDS].indexOf(a) - [...TNO_BRANDS, ...AG_BRANDS].indexOf(b)), [scoped]);
  const list = useMemo(() => scoped.filter(p => {
    if (off[p.brand]) return false;
    if (priceFilter === 'priced' && !prices.has(p.id)) return false;
    if (priceFilter === 'request' && prices.has(p.id)) return false;
    return !q || [p.brand, p.name, p.grade, p.derived, p.desc, p.type, p.chelate].join(' ').toLowerCase().includes(q.toLowerCase());
  }), [scoped, q, off, priceFilter, prices]);
  return (
    <section>
      <div className="my-1.5 flex flex-wrap gap-1.5">
        {CATALOG_SCOPES.map(([key, label, hint]) => (
          <button key={key} onClick={() => { setScope(key); setOff({}); }} title={hint} className={`rounded-lg border px-3 py-1.5 text-[13px] font-bold ${scope === key ? 'border-cdi bg-cdi text-primary-foreground' : 'border-line bg-panel'}`}>{label}</button>
        ))}
      </div>
      <div className="my-2 mb-3.5 flex flex-wrap items-center gap-2">
        <input value={q} onChange={e => setQ(e.target.value)} className="input w-auto min-w-[180px]" placeholder="Search product, grade, nutrient, ingredient…" />
        <select value={priceFilter} onChange={e => setPriceFilter(e.target.value as typeof priceFilter)} className="input w-auto text-[13px]" aria-label="Filter by pricing">
          <option value="any">Priced or not</option>
          <option value="priced">Has a list price</option>
          <option value="request">Request a price</option>
        </select>
        {brands.length > 1 && brands.map(b => { const on = !off[b]; const col = brandColor(b); return <button key={b} onClick={() => setOff({ ...off, [b]: on })} className="rounded-full border px-3 py-1.5 text-[13px] font-semibold" style={on ? { background: col, color: '#fff', borderColor: col } : { borderColor: 'var(--line)' }}>{b}</button>; })}
        <span className="text-xs text-ink-3">{list.length} of {scoped.length}</span>
      </div>
      {scoped.length === 0 && <p className="rounded-xl border border-dashed border-line bg-panel px-4 py-6 text-center text-sm text-ink-3">No fertilizer tags loaded yet — add them in <code>src/data/fertilizerTags.ts</code>.</p>}
      <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">{list.map(p => <ProductCard key={p.id} p={p} prices={prices.get(p.id) ?? []} />)}</div>
    </section>
  );
}

function PriceBlock({ p, prices }: { p: Product; prices: ProductPrice[] }) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PriceRequestResult | null>(null);
  const hasPrice = prices.length > 0;
  const send = async () => {
    const accessToken = session?.access_token;
    if (!accessToken) { setResult({ ok: false, error: 'Sign in again to request a price.' }); return; }
    setBusy(true);
    try { setResult(await requestPrice({ data: { productId: p.id, accessToken, quantity, note } })); }
    catch (e) { setResult({ ok: false, error: e instanceof Error ? e.message : 'Could not send the request.' }); }
    finally { setBusy(false); }
  };
  return (
    <div className="mt-2 rounded-lg border border-line bg-paper px-2.5 py-2 text-[13px]">
      {hasPrice ? (
        <div>
          {prices.map(pr => <div key={pr.unit} className="flex items-baseline justify-between gap-2"><b className="tabular-nums">{formatPrice(pr)}</b>{pr.effective_date && <span className="text-[11px] text-ink-3">as of {pr.effective_date}</span>}</div>)}
          {prices[0]?.notes && <div className="text-[11.5px] text-ink-3">{prices[0].notes}</div>}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2"><span className="font-semibold text-ink-2">Price on request</span></div>
      )}
      {result?.ok ? (
        <div className="mt-1.5 rounded-md bg-cdi-soft px-2 py-1.5 text-[12.5px]">
          {result.routedTo === 'rep'
            ? (result.emailed ? 'Current price emailed to you.' : 'Current price is shown above.')
            : (result.emailed ? 'Sent to pricing — Ben or David will get back to you.' : 'Logged for pricing — the team will follow up.')}
          {!result.logged && !result.emailed && <span className="block text-amber">Not delivered: pricing is not configured on this deployment yet.</span>}
        </div>
      ) : (
        <div className="mt-1.5">
          {!open ? (
            <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-cdi px-2.5 py-1 text-[12.5px] font-bold text-cdi hover:bg-cdi-soft">{hasPrice ? 'Email me this price' : 'Request a price'}</button>
          ) : (
            <div className="grid gap-1.5">
              <input className="input px-2 py-1 text-[12.5px]" value={quantity} onChange={e => setQuantity(e.target.value)} placeholder="Quantity (e.g. 4 × 275 gal totes)" />
              <textarea className="input min-h-[52px] px-2 py-1 text-[12.5px]" value={note} onChange={e => setNote(e.target.value)} placeholder="Account, delivery, timing… (optional)" />
              {result?.error && <div className="rounded-md bg-amber-soft px-2 py-1 text-[12px] text-amber">{result.error}</div>}
              <div className="flex gap-1.5">
                <button type="button" onClick={send} disabled={busy} className="rounded-md bg-cdi px-2.5 py-1 text-[12.5px] font-bold text-primary-foreground disabled:opacity-55">{busy ? 'Sending…' : hasPrice ? 'Send price to my email' : 'Send request'}</button>
                <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-2.5 py-1 text-[12.5px] font-semibold">Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProductCard({ p, prices }: { p: Product; prices: ProductPrice[] }) {
  const color = brandColor(p.brand), tw = p.tno_equiv ? byId(p.tno_equiv) : null;
  return (
    <article className="overflow-hidden rounded-xl border border-line bg-panel" style={{ borderTop: `4px solid ${color}` }}>
      <ProductLabel productId={p.id} productName={p.name} />
      <div className="p-3.5">
        <div className="text-[11px] font-extrabold tracking-wider" style={{ color }}>{p.brand}{p.listing === 'tag' && <span className="ml-2 rounded bg-paper px-1.5 py-0.5 text-[10px] font-bold tracking-normal text-ink-3">Fertilizer tag</span>}</div>
        <h3 className="mt-0.5 text-base font-extrabold">{p.name}</h3>
        <div className="mb-2 text-[13px] text-ink-2">{p.grade} · {typeLabel(p.type)}</div>
        <div className="mb-2 flex flex-wrap gap-1">
          {NUT.filter(k => p[k] > 0).map(k => <Chip key={k}>{NUT_LABEL[k]} {fmt(p[k])}%</Chip>)}
          {NPFI.filter(k => p[k] > 1 || (k !== 'seaweed' && p[k] > 0)).map(k => <Chip key={k}>{NPFI_LABEL[k]} {fmt(p[k])}%</Chip>)}
          {p.seaweed === 1 && <Chip>seaweed</Chip>}{p.n_srn > 0 && <Chip>{p.n_srn} SRN</Chip>}{p.chelate !== 'none' && <Chip>{p.chelate}</Chip>}
        </div>
        <p className="my-1 text-[13px] text-ink-2">{p.desc}</p>
        <p className="my-1 text-[13px] text-ink-2"><b>Derived from:</b> {p.derived}</p>
        {p.rates && p.rates !== 'Per label.' && <p className="my-1 text-[13px] text-ink-2"><b>Rates:</b> {p.rates}</p>}
        {tw && <p className="my-1 text-xs text-ink-3">Turf & Ornamental twin: <b>{tw.brand} {tw.name}</b> — quote that label for turf accounts.</p>}
        <div className="text-[11px] text-ink-3">{p.wt ? `${p.wt} lb/gal` : <span className="font-semibold text-amber">lb/gal TBD</span>} · {p.src}</div>
        <PriceBlock p={p} prices={prices} />
      </div>
    </article>
  );
}
const Chip = ({ children }: { children: React.ReactNode }) => <span className="rounded-md border border-line bg-paper px-1.5 py-0.5 text-[11.5px] tabular-nums">{children}</span>;

/* ---------------- Mix calculator ---------------- */
const MIXN = ['N', 'P', 'K', 'Ca', 'Mg', 'S', 'Fe', 'Mn', 'Zn', 'Cu', 'B', 'Si'] as const;
interface Row { id: string; oz: number }

export function MixCalculator() {
  const [rows, setRows] = useState<Row[]>([{ id: '', oz: 6 }, { id: '', oz: 6 }, { id: '', oz: 6 }]);
  const [apps, setApps] = useState(1);
  const [area, setArea] = useState(43560);
  const upd = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const tot = MIXN.map(() => 0); let gal = 0;
  const computed = rows.map(r => {
    const p = byId(r.id);
    const v = MIXN.map((k, i) => { const x = p && p.wt ? (r.oz / 128) * p.wt * (p[k] / 100) : 0; tot[i] = (tot[i] ?? 0) + x; return x; });
    if (p && r.oz) gal += (r.oz / 128) * (area / 1000) * apps;
    return { p, v };
  });
  return (
    <section>
      <p className="mb-4 max-w-[64ch] text-ink-2">Pick products and rates. Nutrient load per 1,000 ft² and per acre.</p>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-ink-2">Applications<input type="number" min={1} value={apps} onChange={e => setApps(+e.target.value || 1)} className="input mt-1 w-28 bg-input" /></label>
        <label className="text-xs font-semibold text-ink-2">Area (ft²)<input type="number" min={1} value={area} onChange={e => setArea(+e.target.value || 43560)} className="input mt-1 w-32 bg-input" /></label>
        <button className="btn-secondary" onClick={() => setRows([...rows, { id: '', oz: 6 }])}>Add product</button>
        <button className="btn-secondary" onClick={() => setRows([])}>Clear</button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-line bg-panel">
        <table className="w-full border-collapse text-[13px] tabular-nums">
          <thead><tr className="bg-paper text-[11.5px] text-ink-2">{['Product', 'oz / 1,000', 'lbs/gal', ...MIXN.map(k => NUT_LABEL[k]), ''].map((h, i) => <th key={i} className={`border-b border-line px-1.5 py-1.5 ${i === 0 ? 'text-left' : 'text-right'}`}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="border-b border-line px-1.5 py-1.5">
                  <select value={r.id} onChange={e => upd(i, { id: e.target.value })} className="input min-w-[190px] px-1.5 py-1">
                    <option value="">— choose —</option>
                    {[...TNO_BRANDS, ...AG_BRANDS].map(b => <optgroup key={b} label={b}>{PRODUCTS.filter(p => p.brand === b).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
                  </select>
                </td>
                <td className="border-b border-line px-1.5 py-1.5 text-right"><input type="number" step="0.5" min={0} value={r.oz} onChange={e => upd(i, { oz: +e.target.value || 0 })} className="input w-[74px] bg-input px-1.5 py-1" /></td>
                <td className="border-b border-line px-1.5 py-1.5 text-right">{computed[i]?.p ? (computed[i]!.p!.wt ?? 'TBD') : '—'}</td>
                {(computed[i]?.v ?? []).map((x, j) => <td key={j} className="border-b border-line px-1.5 py-1.5 text-right">{x ? fmt(x, 3) : '—'}</td>)}
                <td className="border-b border-line px-1.5 py-1.5 text-right"><button className="rounded-full border border-line px-2" onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-paper font-extrabold">
            <FootRow label="Per application · lbs / 1,000 ft²" vals={tot} d={3} />
            <FootRow label="Program total · lbs / 1,000 ft²" vals={tot.map(v => v * apps)} d={3} />
            <FootRow label="Program total · lbs / acre" vals={tot.map(v => v * apps * 43.56)} d={2} />
            <tr><td className="px-1.5 py-1.5" colSpan={3}>Product needed for area · gallons</td><td colSpan={MIXN.length + 1} className="px-1.5 py-1.5 text-left">{gal ? `${fmt(gal, 1)} gal total product for ${area.toLocaleString()} ft² × ${apps} app${apps > 1 ? 's' : ''}` : '—'}</td></tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
const FootRow = ({ label, vals, d }: { label: string; vals: number[]; d: number }) => (
  <tr><td className="border-b border-line px-1.5 py-1.5" colSpan={3}>{label}</td>{vals.map((v, i) => <td key={i} className="border-b border-line px-1.5 py-1.5 text-right">{v ? fmt(v, d) : '—'}</td>)}<td className="border-b border-line" /></tr>
);
