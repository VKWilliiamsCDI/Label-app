import { Competitor, KEYS, Scored, reasons, rateEquivalence, fmt, keyLabel, typeLabel } from '@/lib/matcher';
import { PRODUCTS, brandColor } from '@/data/products';
import { ProductLabel } from './ProductLabel';

export function MatchCard({ c, r, rank }: { c: Competitor; r: Scored; rank: number }) {
  const p = r.p, { plus, minus } = reasons(c, p), re = rateEquivalence(c, p);
  const twins = PRODUCTS.filter(x => x.tno_equiv === p.id);
  const keys = KEYS.filter(k => c[k] > 0 || p[k] > 0);
  const mx = Math.max(...keys.map(k => Math.sqrt(Math.max(c[k] || 0, p[k] || 0))), 0.0001);
  const color = brandColor(p.brand);
  return (
    <article className="mb-4 overflow-hidden rounded-2xl border border-line bg-panel shadow-card">
      <div className="flex items-center gap-3 px-4 py-3" style={{ borderLeft: `6px solid ${color}` }}>
        <span className="min-w-[34px] text-xs font-extrabold text-ink-3">#{rank}</span>
        <div>
          <div className="text-xs font-extrabold tracking-wider" style={{ color }}>{p.brand}{p.segment === 'ag' && <span className="ml-2 rounded bg-cdi-soft px-1.5 py-0.5 text-[11px] font-bold text-cdi">Ag line</span>}</div>
          <h3 className="text-lg font-extrabold tracking-tight">{p.name}</h3>
          <div className="text-[13px] text-ink-2">{p.grade} · {typeLabel(p.type)}</div>
        </div>
        <div className="ml-auto text-right"><b className="text-xl tabular-nums">{Math.round(r.s * 100)}</b><span className="block text-[11px] text-ink-3">fit score</span></div>
      </div>
      <ProductLabel productId={p.id} productName={p.name} compact />
      <div className="grid gap-4 px-4 pb-3.5 md:grid-cols-[1.2fr_1fr]">
        <div>
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-1.5 text-xs tabular-nums">
            {keys.map(k => (
              <Bar key={k} label={keyLabel(k) ?? k} a={Math.sqrt(c[k] || 0) / mx} b={Math.sqrt(p[k] || 0) / mx} va={fmt(c[k] || 0)} vb={fmt(p[k] || 0)} color={color} />
            ))}
          </div>
          <div className="mt-1.5 flex gap-3 text-[11px] text-ink-3"><span><i className="mr-1 inline-block h-1.5 w-3.5 rounded bg-ink-3 align-middle" />Competitor</span><span><i className="mr-1 inline-block h-1.5 w-3.5 rounded align-middle" style={{ background: color }} />{p.name}</span></div>
        </div>
        <div>
          <h4 className="mb-1.5 mt-1.5 text-xs font-semibold text-ink-3">Why</h4>
          <ul className="list-disc pl-4 text-[13.5px]">
            {plus.map((t, i) => <li key={'p' + i} className="my-0.5 marker:text-cdi">{t}</li>)}
            {minus.map((t, i) => <li key={'m' + i} className="my-0.5 marker:text-amber">{t}</li>)}
          </ul>
          {re && <div className="mt-2.5 rounded-lg bg-paper px-2.5 py-2 text-[13px]">{re.text}</div>}
          {twins.length > 0 && <div className="mt-2 text-xs text-ink-3">Same formulation sold to ag accounts as {twins.map(x => `${x.brand} ${x.name}`).join(', ')} — quote the {p.brand} label for turf.</div>}
        </div>
      </div>
      <details className="border-t border-line px-4 pb-3 pt-2 text-[13px] text-ink-2">
        <summary className="cursor-pointer font-semibold text-ink">Label details</summary>
        <p className="my-1.5"><b>Derived from:</b> {p.derived}</p>
        <p className="my-1.5"><b>Rates:</b> {p.rates}</p>
        <p className="my-1.5"><b>Weight:</b> {p.wt ? `${p.wt} lb/gal` : <span className="text-amber">TBD</span>} · <b>Source:</b> {p.src}</p>
      </details>
    </article>
  );
}

function Bar({ label, a, b, va, vb, color }: { label: string; a: number; b: number; va: string; vb: string; color: string }) {
  return (
    <>
      <span className="min-w-[34px] text-ink-2">{label}</span>
      <span className="grid gap-[3px]">
        <i className="block h-1.5 overflow-hidden rounded bg-line"><i className="block h-full rounded bg-ink-3" style={{ width: `${(a * 100).toFixed(1)}%` }} /></i>
        <i className="block h-1.5 overflow-hidden rounded bg-line"><i className="block h-full rounded" style={{ width: `${(b * 100).toFixed(1)}%`, background: color }} /></i>
      </span>
      <span className="min-w-[88px] text-right text-ink-2">{va}% · {vb}%</span>
    </>
  );
}
