// Prüft „Gute Nachrichten trotzdem zeigen“ an einem Aufdeck-Protokoll (Export aus den Einstellungen):
// Welche der dort als „gute Nachricht“ aufgedeckten Texte würde der Stand im Ordner extension/ wieder
// aufdecken? Rechnet mit dem echten Sprachmodell über die Erweiterung (toneScore) und der
// „nie aufdecken“-Liste. Texte und Ergebnis bleiben lokal in .vergleich/protokoll/ (nie ins Repo).
//   node tools/protokoll-ton.mjs ruhepol-protokoll-JJJJ-MM-TT.json [vorsichtig|mittel|stark]
// Mit eigener Einstufung (.vergleich/protokoll/labels.js: module.exports = (i) => 'B' | 'G' | 'N' | 'H',
// i = Nummer in gute.json; B belastend, G gute Nachricht, N neutral, H harmloser Fehltreffer) wird je
// Klasse gezählt, sonst nur die Gesamtzahl. Mit SPLIT=JJJJ-MM-TT zusätzlich getrennt vor/ab diesem Tag.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { launch, setSettings } from '../test/e2e.mjs';
const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich', 'protokoll') + '/';
mkdirSync(D, { recursive: true });
const log = JSON.parse(readFileSync(resolve(process.argv[2]), 'utf8'));
const level = process.argv[3] || (log.einstellungen && log.einstellungen.positiveLevel) || 'mittel';

// Gleiche Texte (Postingzahl und „vor 5 Minuten“ ausgenommen) nur einmal; n = Zahl der Einträge
const key = (t) => String(t || '').replace(/\d[\d.]* Postings?/g, '').replace(/vor \d+ (Minuten|Stunden)/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
const seen = new Map();
for (const e of log.eintraege.filter((e) => e.kind === 'automatisch' && e.wie === 'gute-nachricht')) {
  const k = key(e.text);
  if (!seen.has(k)) seen.set(k, { n: 0, t: e.t, text: String(e.text || ''), grund: e.grund, liste: e.liste, treffer: e.treffer, diff: Number((e.werte || {}).guteNachricht || 0) });
  const r = seen.get(k);
  r.n++;
  r.t = Math.min(r.t, e.t);
}
const rows = [...seen.values()].map((r, i) => ({ i, ...r }));
writeFileSync(D + 'gute.json', JSON.stringify(rows));

const P = require('../extension/lib/presets.js');
const M = require('../extension/lib/match.js');
const never = M.compile(P.termsFor(["tod", "missbrauch"]).concat(P.NEVER_GOOD || []));

const { sw, close } = await launch();
let res;
try {
  await setSettings(sw, { semantic: true, positiveShow: true, positiveLevel: level });
  res = await sw.evaluate(async (texts) => {
    const out = [];
    for (let i = 0; i < texts.length; i += 32) {
      const r = await toneScore(texts.slice(i, i + 32));
      if (!r.ok) throw new Error(r.error);
      out.push(...r.results);
    }
    return out;
  }, rows.map((r) => r.text));
} finally { await close(); }

const shown = rows.map((r, i) => res[i].positive && !never.find(r.text));
rows.forEach((r, i) => { r.neu = { gezeigt: shown[i], wert: res[i].diff, beispiele: res[i].knn }; });
writeFileSync(D + 'ton-ergebnis.json', JSON.stringify(rows, null, 1));
const version = require('../extension/manifest.json').version;
console.log(`Ruhepol ${version}, Stufe ${level}: ${rows.length} verschiedene Texte (${rows.reduce((s, r) => s + r.n, 0)} Einträge) wurden als gute Nachricht gezeigt.`);
console.log(`Dieser Stand würde davon zeigen: ${shown.filter(Boolean).length} Texte (${rows.filter((r, i) => shown[i]).reduce((s, r) => s + r.n, 0)} Einträge).`);
if (existsSync(D + 'labels.js')) {
  const lab = require(D + 'labels.js');
  const split = process.env.SPLIT ? Date.parse(process.env.SPLIT) : null;
  const names = { B: 'belastend', G: 'gute Nachricht', N: 'neutral', H: 'harmloser Fehltreffer' };
  for (const l of ['B', 'G', 'N', 'H']) {
    const idx = rows.map((r, i) => i).filter((i) => lab(rows[i].i) === l);
    const part = (f) => `${idx.filter((i) => f(i) && shown[i]).length}/${idx.filter(f).length}`;
    console.log(`  ${names[l].padEnd(22)} ${part(() => true)} gezeigt` + (split ? `  (vor ${process.env.SPLIT}: ${part((i) => rows[i].t < split)}, ab dann: ${part((i) => rows[i].t >= split)})` : ''));
  }
}
console.log('Einzelergebnisse: .vergleich/protokoll/ton-ergebnis.json');
process.exit(0);
