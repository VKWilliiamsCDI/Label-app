import { Competitor, emptyCompetitor } from './matcher';
import { readLabel } from './read-label.functions';

type Pat = [keyof Competitor, RegExp];
const PAT: Pat[] = [
  ['N', /(?:total\s+)?nitrogen\s*\(?\s*n\s*\)?/i],
  ['P', /(?:available\s+)?phosph(?:ate|oric\s+acid|orus)\s*\(?\s*p\s*[₂2]?\s*o?\s*[₅5]?\s*\)?/i],
  ['K', /(?:soluble\s+)?pot(?:ash|assium)\s*\(?\s*k\s*[₂2]?\s*o?\s*\)?/i],
  ['Ca', /calcium\s*\(?\s*ca\s*\)?/i], ['Mg', /magnesium\s*\(?\s*mg\s*\)?/i], ['S', /sulfur\s*\(?\s*s\s*\)?/i],
  ['Fe', /iron\s*\(?\s*fe\s*\)?/i], ['Mn', /manganese\s*\(?\s*mn\s*\)?/i], ['Zn', /zinc\s*\(?\s*zn\s*\)?/i],
  ['Cu', /copper\s*\(?\s*cu\s*\)?/i], ['B', /boron\s*\(?\s*b\s*\)?/i], ['Si', /silic(?:a|on)\s*\(?\s*si\s*\)?/i], ['Mo', /molybdenum\s*\(?\s*mo\s*\)?/i],
  ['humic', /humic\s+acid/i], ['fulvic', /fulvic\s+acid/i], ['molasses', /molasses/i], ['seaweed', /seaweed|kelp|ascophyllum/i], ['polyol', /polyol|surfactant|wetting|nonionic|alkoxylat/i],
];

/** Deterministic parser for pasted label text. No AI required. */
export function parseLabelText(t: string): Competitor {
  const c = emptyCompetitor();
  const seen: Partial<Record<string, number>> = {};
  const lines = t.split(/\n+/).map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (/derived\s+from/i.test(line)) break;
    const pct = line.match(/(\d+(?:\.\d+)?)\s*%/g); if (!pct) continue;
    const startsWithPct = /^\s*\d+(?:\.\d+)?\s*%/.test(line);
    const qualifier = /(chelated|water\s*soluble|urea|ammoniacal|nitrate|combined|slow|other)/i.test(line);
    for (const [k, re] of PAT) {
      if (re.test(line)) {
        const v = parseFloat(pct[pct.length - 1] ?? '0');
        if (seen[k] == null || (!startsWithPct && !qualifier)) { if (seen[k] == null || v > (seen[k] as number)) seen[k] = v; }
        break;
      }
    }
  }
  Object.assign(c, seen);
  const low = t.toLowerCase();
  c.srn = /slow[-\s]*release|triazone|methylene\s*urea|srn|controlled[-\s]*release/.test(low);
  c.thio = /thiosulfate/.test(low); c.acetate = /potassium\s+acetate/.test(low); c.wet = /wetting|surfactant|polyol|penetrant/.test(low);
  c.chelate = /glucoheptonate/.test(low) ? 'glucoheptonate' : /edta|hedta|dtpa/.test(low) ? 'EDTA' : /citrate/.test(low) ? 'citrate' : /amino|organic\s+acid|complex/.test(low) ? 'amino / organic acid' : /sulfate/.test(low) ? 'sulfate (non-chelated)' : '';
  const g = t.match(/\b(\d{1,2})-(\d{1,2})-(\d{1,2})\b/); if (g) { if (!c.N) c.N = +(g[1] ?? 0); if (!c.P) c.P = +(g[2] ?? 0); if (!c.K) c.K = +(g[3] ?? 0); }
  const w = t.match(/(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\s*(?:per|\/)\s*gal/i) || t.match(/(?:weight|wt\.?)\s*(?:per|\/)\s*gal(?:lon)?[:\s]*(\d+(?:\.\d+)?)/i); if (w) c.wt = +(w[1] ?? 0);
  const nm = lines.find(l => !/%/.test(l) && l.length < 40 && !/analysis|derived|ingredient/i.test(l)); c.name = nm || '';
  if (c.wet && !c.polyol) c.polyol = 10;
  return c;
}


/** Sends the label photo to the app's own server, which reads it with Lovable AI. */
export async function readLabelPhoto(file: File): Promise<Competitor> {
  const b64 = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res((r.result as string).split(',')[1] ?? '');
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  const out = await readLabel({ data: { image: b64, mediaType: file.type || 'image/jpeg' } });
  if (!out.ok || !out.data) throw new Error(out.error || 'unreadable');
  const j = out.data as unknown as Partial<Competitor> & { wt?: number | null };
  return { ...emptyCompetitor(), ...j, wt: j.wt ?? null };
}
