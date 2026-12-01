// Vergleicht die Vorschlagslisten (lib/presets.js) eines früheren Stands mit dem Arbeitsstand an den frisch
// gesammelten Teasern (tools/teaser-sammeln.mjs) und ihrer Einstufung (.vergleich/modelle/labels-teaser.js):
//   – eingestufte Stichprobe: belastende mit Schlagwort-Treffer, durchgerutschte (weder Schlagwort noch KI),
//     unbedenkliche mit Schlagwort-Treffer (Fehltreffer), jeweils vorher/nachher
//   – alle gesammelten Teaser: was neu getroffen wird und was nicht mehr (zum Durchsehen; nur lokal ausgegeben)
// Alle Themen aktiv, Ausnahmen (ALLOW, ALLOW_RE) des jeweiligen Stands. Die KI-Entscheidung ist die beim Sammeln
// mitgeschnittene (eingebautes Modell, Stufe mittel).
//   node tools/listen-vergleich.mjs [git-Stand=HEAD] [--texte]      --texte zeigt die betroffenen Teaser
//   POOL=2 node tools/listen-vergleich.mjs …                         zweite, unabhängige Sammlung
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich', 'modelle') + '/';
const rev = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'HEAD';
const zeigen = process.argv.includes('--texte');
const tmp = join(mkdtempSync(join(tmpdir(), 'ruhepol-listen-')), 'presets.js');
writeFileSync(tmp, execFileSync('git', ['show', `${rev}:extension/lib/presets.js`], { cwd: ROOT, maxBuffer: 1 << 26 }));
const M = require('../extension/lib/match.js'), S = require('../extension/lib/semantic.js');
const matcher = (P) => M.compile(P.termsFor(P.ALL_IDS), { allow: P.ALLOW, allowRe: P.ALLOW_RE });
const alt = matcher(require(tmp)), neu = matcher(require('../extension/lib/presets.js'));
// POOL=2 nimmt die zweite Sammlung (teaser2.json, stichprobe2.json, labels-teaser2.js)
const POOL = process.env.POOL || '';
const teaser = JSON.parse(readFileSync(D + `teaser${POOL}.json`, 'utf8'));
const pick = JSON.parse(readFileSync(D + `stichprobe${POOL}.json`, 'utf8'));
const lab = require(D + `labels-teaser${POOL}.js`);
const kurz = (t) => S.cleanText(t).slice(0, 150);
const wort = (h) => (typeof h === 'string' ? h : JSON.stringify(h));

const z = { alt: { B: 0, durch: 0, U: 0, G: 0 }, neu: { B: 0, durch: 0, U: 0, G: 0 } };
const n = { B: 0, U: 0, G: 0 };
const listen = { 'belastend, neu getroffen': [], 'davon bisher durchgerutscht': [], 'unbedenklich, neu getroffen (Fehltreffer)': [], 'Grenzfall, neu getroffen': [], 'nicht mehr getroffen': [] };
pick.forEach((i, k) => {
  const l = lab(k), t = teaser[i], a = alt.find(t.text), b = neu.find(t.text), ki = !!(t.e5 && t.e5.hide);
  n[l]++;
  if (a) z.alt[l]++; if (b) z.neu[l]++;
  if (l === 'B' && !a && !ki) z.alt.durch++;
  if (l === 'B' && !b && !ki) z.neu.durch++;
  const zeile = `[${wort(b || a)}] ${kurz(t.text)}`;
  if (b && !a) { listen[l === 'B' ? 'belastend, neu getroffen' : l === 'U' ? 'unbedenklich, neu getroffen (Fehltreffer)' : 'Grenzfall, neu getroffen'].push(zeile); if (l === 'B' && !ki) listen['davon bisher durchgerutscht'].push(zeile); }
  if (a && !b) listen['nicht mehr getroffen'].push(`(${l}) ` + zeile);
});
console.log(`Stichprobe: ${n.B} belastend, ${n.U} unbedenklich, ${n.G} Grenzfälle`);
for (const [k, v] of Object.entries(z)) console.log(`  ${k === 'alt' ? rev.padEnd(10) : 'Arbeitsstand'.padEnd(10)} belastende mit Schlagwort ${v.B}/${n.B}, durchgerutscht (weder Schlagwort noch KI) ${v.durch}, unbedenkliche mit Schlagwort ${v.U}/${n.U}, Grenzfälle mit Schlagwort ${v.G}/${n.G}`);
for (const [k, v] of Object.entries(listen)) { console.log(`  ${k}: ${v.length}`); if (zeigen) for (const x of v) console.log('     ', x); }
// Alle gesammelten Teaser außerhalb der Stichprobe (nicht eingestuft): Änderungen zum Durchsehen
const inPick = new Set(pick), seen = new Set(), rest = { neu: [], weg: [] };
teaser.forEach((t, i) => {
  if (inPick.has(i)) return;
  const key = kurz(t.text).slice(0, 40); if (seen.has(key)) return; seen.add(key);
  const a = alt.find(t.text), b = neu.find(t.text);
  if (b && !a) rest.neu.push(`[${wort(b)}] ${kurz(t.text)}`); else if (a && !b) rest.weg.push(`[${wort(a)}] ${kurz(t.text)}`);
});
console.log(`Übrige ${seen.size} Teaser (nicht eingestuft): neu getroffen ${rest.neu.length}, nicht mehr getroffen ${rest.weg.length}`);
if (zeigen) { for (const x of rest.neu) console.log('   +', x); for (const x of rest.weg) console.log('   −', x); }
