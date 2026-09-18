import { useMemo, useState } from 'react';
import { PRODUCTS, TNO_BRANDS, AG_BRANDS, brandColor, byId, Product } from '@/data/products';
import { NUT, NPFI, NUT_LABEL, NPFI_LABEL, fmt, typeLabel } from '@/lib/matcher';
import { ProductLabel } from './ProductLabel';

export function Catalog() {
  const [seg, setSeg] = useState<'tno' | 'ag'>('tno');
  const [q, setQ] = useState('');
  const [off, setOff] = useState<Record<string, boolean>>({});
  const brands = seg === 'tno' ? TNO_BRANDS : AG_BRANDS;
  const list = useMemo(() => PRODUCTS.filter(p => p.segment === seg && !off[p.brand] && (!q || [p.brand, p.name, p.grade, p.derived, p.desc, p.type, p.chelate].join(' ').toLowerCase().includes(q.toLowerCase()))), [seg, q, off]);
  return (
    <section>
      <div className="my-1.5 mb-3.5 flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5">
          {(['tno', 'ag'] as const).map(s => <button key={s} onClick={() => setSeg(s)} className={`rounded-lg border px-3 py-1.5 text-[13px] font-bold ${seg === s ? 'border-cdi bg-cdi text-primary-foreground' : 'border-line bg-panel'}`}>{s === 'tno' ? 'Turf & Ornamental' : 'Agriculture'}</button>)}
        </div>
        <input value={q} onChange={e => setQ(e.target.value)} className="input w-auto min-w-[180px]" placeholder="Search product, nutrient, ingredient…" />
        {brands.map(b => { const on = !off[b]; const col = brandColor(b); return <button key={b} onClick={() => setOff({ ...off, [b]: on })} className="rounded-full border px-3 py-1.5 text-[13px] font-semibold" style={on ? { background: col, color: '#fff', borderColor: col } : { borderColor: 'var(--line)' }}>{b}</button>; })}
        <span className="text-xs text-ink-3">{list.length} of {PRODUCTS.filter(p => p.segment === seg).length}</span>
      </div>
      <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">{list.map(p => <ProductCard key={p.id} p={p} />)}</div>
    </section>
  );
}

function ProductCard({ p }: { p: Product }) {
  const color = brandColor(p.brand), tw = p.tno_equiv ? byId(p.tno_equiv) : null;
  return (
    <article className="overflow-hidden rounded-xl border border-line bg-panel" style={{ borderTop: `4px solid ${color}` }}>
      <ProductLabel productId={p.id} productName={p.name} />
      <div className="p-3.5">
        <div className="text-[11px] font-extrabold tracking-wider" style={{ color }}>{p.brand}</div>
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
