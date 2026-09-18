import { useRef, useState } from 'react';
import { Competitor, emptyCompetitor, KEYS, NUT, NPFI, NUT_LABEL, NPFI_LABEL, pickMatches, typeLabel, fmt, Scored } from '@/lib/matcher';
import { parseLabelText, readLabelPhoto } from '@/lib/parseLabel';
import { CompetitorEntry, recognizeCompetitor, toCompetitor } from '@/data/competitors';
import { byId } from '@/data/products';
import { MatchCard } from './MatchCard';
import { RequestPanel } from './RequestPanel';
import { track } from '@/lib/track';

type Mode = 'photo' | 'paste' | 'manual';
const MODES: [Mode, string][] = [['photo', 'Photo'], ['paste', 'Paste text'], ['manual', 'Type it in']];

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-cdi" dangerouslySetInnerHTML={{ __html: d }} />
);
const ICONS = {
  photo: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  paste: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6"/>',
  manual: '<path d="M4 20h4l11-11-4-4L4 16z"/><path d="M13 7l4 4"/>',
};

export function MatchPage() {
  const [mode, setMode] = useState<Mode | null>(null);
  const [c, setC] = useState<Competitor>(emptyCompetitor());
  const [paste, setPaste] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [warn, setWarn] = useState('');
  const [result, setResult] = useState<{ list: Scored[]; ct: string; weak: boolean } | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [known, setKnown] = useState<CompetitorEntry | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoEnabled = true;

  const set = <K extends keyof Competitor>(k: K, v: Competitor[K]) => setC(prev => ({ ...prev, [k]: v }));
  const start = (m: Mode) => { setMode(m); setFormOpen(m === 'manual'); if (m === 'photo') fileRef.current?.click(); };
  const reset = () => { setMode(null); setC(emptyCompetitor()); setPaste(''); setPhoto(null); setResult(null); setWarn(''); setKnown(null); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  /** Rank matches; if the label is one we already know, lead with the curated CDI picks. */
  const rank = (comp: Competitor, entry: CompetitorEntry | null) => {
    const res = pickMatches(comp);
    const picks = (entry?.recommend ?? []).map(byId).filter((p): p is NonNullable<typeof p> => !!p);
    if (!picks.length) return res;
    const pinned = picks.map(p => res.list.find(r => r.p.id === p.id) ?? { p, s: 1, shape: 1, mag: 1, ct: res.ct });
    return { ...res, list: [...pinned, ...res.list.filter(r => !picks.some(p => p.id === r.p.id))].slice(0, 4), weak: false };
  };
  const run = (comp: Competitor = c, entry: CompetitorEntry | null = known) => {
    if (!KEYS.some(k => comp[k] > 0)) { setWarn('Enter at least one analysis value (or tick Wetting agent).'); return; }
    const res = rank(comp, entry);
    setWarn(''); setFormOpen(false); setResult(res);
    track('match', {
      competitor: comp.name || null, recognized: entry?.id ?? null, mode,
      weak: res.weak, top: res.list.map(r => r.p.id), scores: res.list.map(r => Math.round(r.s * 100)),
      analysis: KEYS.filter(k => comp[k] > 0).map(k => `${k} ${fmt(comp[k])}%`).join(', ') || null,
    });
  };
  /**
   * A label we already have on file: fill any analysis values the rep didn't
   * supply from the library and remember the entry so its CDI picks lead.
   */
  const recognise = (parsed: Competitor): [Competitor, CompetitorEntry | null] => {
    const entry = recognizeCompetitor(parsed.name);
    if (!entry) return [parsed, null];
    const lib = toCompetitor(entry);
    const merged: Competitor = { ...lib, ...parsed, wt: parsed.wt ?? lib.wt };
    for (const k of KEYS) if (!(parsed[k] > 0) && lib[k] > 0) merged[k] = lib[k];
    if (!KEYS.some(k => parsed[k] > 0)) Object.assign(merged, { srn: lib.srn, thio: lib.thio, acetate: lib.acetate, wet: lib.wet, chelate: lib.chelate || parsed.chelate });
    return [merged, entry];
  };
  const runParsed = (parsed: Competitor) => { const [comp, entry] = recognise(parsed); setKnown(entry); setC(comp); run(comp, entry); };
  const runPaste = () => runParsed(parseLabelText(paste));
  const runPhoto = async () => {
    if (!photo) return; setBusy(true); setWarn('');
    try { runParsed(await readLabelPhoto(photo)); }
    catch (e) { setWarn(e instanceof Error && e.message !== 'unreadable' ? e.message : 'Could not read the label. Retake closer and in focus, or paste the text.'); }
    finally { setBusy(false); }
  };

  const summary = KEYS.filter(k => c[k] > 0).slice(0, 6).map(k => `${(NUT_LABEL as Record<string, string>)[k] ?? (NPFI_LABEL as Record<string, string>)[k]} ${fmt(c[k])}%`).join(' · ');

  return (
    <section>
      {mode === null && (
        <div className="mx-auto max-w-2xl py-14 text-center md:py-16">
          <h1 className="text-4xl font-extrabold tracking-tight md:text-5xl">What liquid product replaces this?</h1>
          <p className="mx-auto mt-3 max-w-xl text-lg text-ink-2">Show us a competitor's liquid label. Get the Chemical Dynamics liquid products that do the same job.</p>
          <div className="mt-7 grid gap-3 sm:grid-cols-2">
            <BigButton onClick={() => start('photo')} icon={ICONS.photo} label="Photo of label" note={'Reads the label for you'} />
            <BigButton onClick={() => start('paste')} icon={ICONS.paste} label="Paste label text" />
            <BigButton onClick={() => start('manual')} icon={ICONS.manual} label="Type it in" />
          </div>
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { const f = e.target.files?.[0]; if (f) { setPhoto(f); setMode('photo'); } }} />

      {mode !== null && (
        <div>
          <div className="py-4"><button onClick={reset} className="btn-secondary">← Start over</button></div>
          <div className="grid items-start gap-6 md:grid-cols-[minmax(300px,380px)_1fr]">
            <div className="panel">
              <div className="mx-4 mt-4 flex gap-1.5">
                {MODES.map(([m, label]) => (
                  <button key={m} onClick={() => { setMode(m); setFormOpen(m === 'manual'); }} className={`flex-1 rounded-lg border px-1 py-1.5 text-[13px] font-semibold ${mode === m ? 'border-cdi bg-cdi-soft text-ink' : 'border-line text-ink-2'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="p-4">
                {mode === 'photo' && (
                  <div>
                    <button onClick={() => fileRef.current?.click()} className="w-full rounded-xl border-[1.5px] border-dashed border-line p-4 text-center text-[13.5px] text-ink-2">
                      {photo ? <img src={URL.createObjectURL(photo)} alt="label" className="mx-auto mb-2 max-h-56 rounded-lg" /> : null}
                      {photo ? photo.name : <>Tap to take a photo or choose an image<br /><span className="text-xs text-ink-3">Get the analysis panel in focus</span></>}
                    </button>
                    <button className="btn-primary mt-3" disabled={!photo || !photoEnabled || busy} onClick={runPhoto}>{busy ? 'Reading…' : 'Read the label'}</button>
                  </div>
                )}
                {mode === 'paste' && (
                  <div>
                    <textarea value={paste} onChange={e => setPaste(e.target.value)} className="input min-h-[150px] text-[13px]" placeholder="Paste the guaranteed analysis and derived-from here" />
                    <button className="btn-primary mt-3" onClick={runPaste}>Find matches</button>
                  </div>
                )}
                {warn && <div className="mt-2 rounded-lg bg-amber-soft px-2.5 py-2 text-[13px] text-amber">{warn}</div>}

                <details open={formOpen} onToggle={e => setFormOpen((e.target as HTMLDetailsElement).open)} className="mt-3 border-t border-line pt-2.5">
                  <summary className="cursor-pointer text-[13.5px] font-bold">Label details <span className="ml-2 text-xs font-normal text-ink-3">{summary}</span></summary>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field label="Product"><input className="input" value={c.name} onChange={e => set('name', e.target.value)} placeholder="Brand 12-3-6" /></Field>
                    <Field label="lb / gal"><input className="input" type="number" step="0.01" value={c.wt ?? ''} onChange={e => set('wt', e.target.value ? +e.target.value : null)} placeholder="10" /></Field>
                  </div>
                  <p className="mt-2.5 text-xs font-semibold text-ink-2">Guaranteed analysis (%)</p>
                  <div className="mt-1.5 grid grid-cols-4 gap-x-2 gap-y-1.5">
                    {NUT.map(k => <Num key={k} label={NUT_LABEL[k]} value={c[k]} onChange={v => set(k, v)} />)}
                  </div>
                  <p className="mt-2.5 text-xs font-semibold text-ink-2">Non-plant food (%)</p>
                  <div className="mt-1.5 grid grid-cols-4 gap-x-2 gap-y-1.5">
                    {NPFI.map(k => <Num key={k} label={NPFI_LABEL[k]} value={c[k]} onChange={v => set(k, v)} />)}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-2 text-[13px]">
                    <Check label="Slow-release N" checked={c.srn} onChange={v => set('srn', v)} />
                    <Check label="Thiosulfate" checked={c.thio} onChange={v => set('thio', v)} />
                    <Check label="K acetate" checked={c.acetate} onChange={v => set('acetate', v)} />
                    <Check label="Wetting agent" checked={c.wet} onChange={v => set('wet', v)} />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field label="Chelation">
                      <select className="input" value={c.chelate} onChange={e => set('chelate', e.target.value)}>
                        <option value="">Not stated</option><option>glucoheptonate</option><option>EDTA</option><option>citrate</option><option>amino / organic acid</option><option>sulfate (non-chelated)</option>
                      </select>
                    </Field>
                    <Field label="Their rate (oz/1,000)"><input className="input" type="number" step="0.5" value={c.rate} onChange={e => set('rate', +e.target.value || 6)} /></Field>
                  </div>
                  <div className="mt-2.5 text-[13px]"><Check label="Turf & Ornamental only" checked={c.tnoOnly} onChange={v => { set('tnoOnly', v); if (result) run({ ...c, tnoOnly: v }); }} /></div>
                  <button className="btn-primary mt-3" onClick={() => runParsed(c)}>Find matches</button>
                </details>
              </div>
            </div>

            <div>
              {result && (
                <>
                  <h2 className="text-[22px] font-extrabold tracking-tight">{c.name || 'This product'} → {result.list.length} {result.list.length === 1 ? 'match' : 'matches'}</h2>
                  <p className="mb-2 text-sm text-ink-2">{typeLabel(result.ct as never)}{result.weak ? ' · no close analog — nearest fits shown' : ''}</p>
                  {known && (
                    <p className="mb-2 rounded-lg bg-cdi-soft px-2.5 py-2 text-[13px]">
                      Known label: <b>{known.brand} {known.name}</b>{known.grade ? ` (${known.grade})` : ''}.{known.recommend?.length ? ' Leading with the Chemical Dynamics products we recommend against it.' : ''}
                    </p>
                  )}
                  <div className="mb-4 flex flex-wrap gap-1.5">
                    {KEYS.filter(k => c[k] > 0).map(k => <span key={k} className="chip">{(NUT_LABEL as Record<string, string>)[k] ?? (NPFI_LABEL as Record<string, string>)[k]} {fmt(c[k])}%</span>)}
                    {c.srn && <span className="chip chip-k">slow-release N</span>}{c.thio && <span className="chip chip-k">thiosulfate</span>}{c.acetate && <span className="chip chip-k">K acetate</span>}{c.chelate && <span className="chip chip-k">{c.chelate}</span>}
                  </div>
                  {result.list.map((r, i) => <MatchCard key={r.p.id} c={c} r={r} rank={i + 1} />)}
                  <RequestPanel
                    kind="product"
                    title={result.weak ? 'No close match — want us to build one?' : 'Need something these don\'t cover?'}
                    hint="Goes straight to the product team with this label's analysis attached."
                    defaultSubject={c.name ? `Product to replace ${c.name}` : 'Product to replace a competitor label'}
                    context={{ competitor: c.name || null, analysis: KEYS.filter(k => c[k] > 0).map(k => `${k} ${fmt(c[k])}%`).join(', ') || null, slow_release: c.srn, wetting_agent: c.wet, chelate: c.chelate || null, closest_matches: result.list.map(r => `${r.p.brand} ${r.p.name} (${Math.round(r.s * 100)})`).join('; ') }}
                  />
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function BigButton({ onClick, icon, label, note }: { onClick: () => void; icon: string; label: string; note?: string }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-2 rounded-2xl border-[1.5px] border-line bg-panel px-3.5 pb-4 pt-5 text-[15px] font-extrabold shadow-card hover:border-cdi focus-visible:border-cdi focus-visible:outline-none">
      <Icon d={icon} />{label}{note && <small className="text-[11.5px] font-medium text-ink-3">{note}</small>}
    </button>
  );
}
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (<div><label className="mb-1 mt-2.5 block text-xs font-semibold text-ink-2">{label}</label>{children}</div>);
const Num = ({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) => (
  <label className="block text-[11.5px] text-ink-2">{label}<input type="number" step="0.01" min="0" value={value || ''} onChange={e => onChange(parseFloat(e.target.value) || 0)} placeholder="0" className="input mt-0.5 px-1.5 py-1.5 text-[13px] tabular-nums" /></label>
);
const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /> {label}</label>
);
