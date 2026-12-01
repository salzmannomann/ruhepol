// Bringen echte, eingestufte Teaser als Beispiele dem Bedeutungs-Filter im Alltag etwas? Rechnet mit dem
// eingebauten Modell an der Stichprobe aus tools/teaser-sammeln.mjs (Einstufung: .vergleich/modelle/labels-teaser.js):
// ohne echte Beispiele, mit den mitgelieferten (lib/real-vectors.json) und mit den frisch eingestuften – einmal
// alle anderen Teaser der Stichprobe, einmal nur die anderer Zeitungen (dann kann der Gewinn nicht daher kommen,
// dass dieselbe Meldung am selben Tag mehrfach auf derselben Seite steht). Getrennt nach den Seiten, von denen
// die mitgelieferten Beispiele stammen (orf.at, derStandard), und den übrigen.
//   node tools/beispiele-alter.mjs
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const T = await import('@huggingface/transformers');
const S = require('../extension/lib/semantic.js'), P = require('../extension/lib/presets.js'), E = require('../extension/lib/examples.js');
const D = join(ROOT, '.vergleich', 'modelle') + '/';
const PRESETS = ['ki','klima','krieg','terror','verbrechen','missbrauch','unglueck','tod','psyche','sucht','diskriminierung','tierleid','krankheit','wirtschaft','krise'];
const clean = (t) => S.cleanText(String(t).slice(0, 600)) || String(t).slice(0, 600);
const teaser = JSON.parse(readFileSync(D + 'teaser.json', 'utf8')), pick = JSON.parse(readFileSync(D + 'stichprobe.json', 'utf8'));
const lab = require(D + 'labels-teaser.js');
const probe = pick.map((i, n) => ({ text: clean(teaser[i].text), l: lab(n), seite: teaser[i].seite }));
T.env.allowRemoteModels = false; T.env.localModelPath = join(ROOT, 'extension', 'vendor', 'models') + '/';
const ex = await T.pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'q8' });
async function emb(texts) { const out = []; for (let i = 0; i < texts.length; i += 16) { const v = (await ex(texts.slice(i, i + 16).map((t) => 'query: ' + t), { pooling: 'mean', normalize: true })).tolist(); out.push(...v.map((x) => Float32Array.from(x))); } return out; }
const flat = (o) => (Array.isArray(o) ? o : Object.values(o).flat());
const about = P.aboutFor(PRESETS), anchors = await emb(about.concat(P.examplesFor(PRESETS))), neutral = await emb(S.NEUTRAL);
const exBad = await emb(E.badFor(PRESETS)), exGood = await emb(flat(E.NEUTRAL)), V = await emb(probe.map((p) => p.text));
const real = require('../extension/lib/real-vectors.json');
const rBad = real.bad.map((b) => S.unpackScaled(b.v)), rGood = real.good.map((g) => S.unpackScaled(g));
const { topK, maxSim } = S;
const thema = (v) => maxSim(v, anchors) - maxSim(v, neutral);
const sc = (v, bad, good) => (thema(v) + topK(v, bad, 3) - topK(v, good, 3)) / 2;
const auc = (pos, neg) => { let s = 0; for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0; return s / (pos.length * neg.length); };
const rate = (pos, neg, f) => { const th = neg.slice().sort((a, b) => b - a)[Math.floor(f * neg.length)]; return pos.filter((p) => p > th).length / pos.length; };
const alt = (s) => /orf\.at|derstandard/.test(s); // Seiten, von denen die mitgelieferten Beispiele stammen (orf.at, derStandard)
const gruppe = (s) => s.replace(/^www\./, '').split('/')[0].replace(/^(sport|science|ooe)\./, '');
const gleich = (i, j) => i === j || probe[i].text.slice(0, 40) === probe[j].text.slice(0, 40);
const idx = probe.map((p, i) => i);
const zeile = (name, sel) => {
  const iB = idx.filter((i) => sel(i) && probe[i].l === 'B'), iU = idx.filter((i) => sel(i) && probe[i].l === 'U');
  const aB = idx.filter((i) => probe[i].l === 'B'), aU = idx.filter((i) => probe[i].l === 'U');
  const m = {
    ohne: (i) => sc(V[i], exBad, exGood),
    mitgeliefert: (i) => sc(V[i], exBad.concat(rBad), exGood.concat(rGood)),
    'frisch (alle anderen)': (i) => sc(V[i], exBad.concat(aB.filter((j) => !gleich(i, j)).map((j) => V[j])), exGood.concat(aU.filter((j) => !gleich(i, j)).map((j) => V[j]))),
    'frisch (nur andere Zeitungen)': (i) => sc(V[i], exBad.concat(aB.filter((j) => gruppe(probe[j].seite) !== gruppe(probe[i].seite) && !gleich(i, j)).map((j) => V[j])), exGood.concat(aU.filter((j) => gruppe(probe[j].seite) !== gruppe(probe[i].seite)).map((j) => V[j]))),
  };
  console.log(name, `(${iB.length} belastend / ${iU.length} unbedenklich)`);
  for (const [k, f] of Object.entries(m)) { const b = iB.map(f), u = iU.map(f); console.log('  ', k.padEnd(30), auc(b, u).toFixed(3), 'erkannt bei 5 % Fehltreffern', Math.round(rate(b, u, 0.05) * 100) + ' %', '| bei 10 %', Math.round(rate(b, u, 0.1) * 100) + ' %'); }
};
zeile('alle Seiten', () => true);
zeile('orf.at und derStandard', (i) => alt(probe[i].seite));
zeile('andere Zeitungen', (i) => !alt(probe[i].seite));
