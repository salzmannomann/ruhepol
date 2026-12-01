// Bedeutungs-Filter abstimmen: rechnet mit dem eingebauten Modell (in Node) für die eingestuften Teaser beider
// Sammlungen (tools/teaser-sammeln.mjs; .vergleich/modelle/labels-teaser.js und labels-teaser2.js) den Wert, den
// die Erweiterung mit der Schwelle vergleicht, und zählt je Schwelle: belastende Teaser, die NUR die KI fängt
// (kein Schlagwort-Treffer), und unbedenkliche, die die KI fälschlich unscharf stellt. Alle Themen aktiv,
// mitgelieferte Beispiele wie in der Erweiterung. Mit NEUTRAL=datei.json (Liste zusätzlicher neutraler
// Vergleichstexte) lässt sich eine Ergänzung von SFSemantic.NEUTRAL vorab messen.
//   node tools/ki-abstimmung.mjs [--texte]
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich', 'modelle') + '/';
const T = await import('@huggingface/transformers');
const S = require('../extension/lib/semantic.js'), P = require('../extension/lib/presets.js'), E = require('../extension/lib/examples.js'), M = require('../extension/lib/match.js');
const zeigen = process.argv.includes('--texte');
const clean = (t) => S.cleanText(String(t).slice(0, 600)) || String(t).slice(0, 600);
const kw = M.compile(P.termsFor(P.ALL_IDS), { allow: P.ALLOW, allowRe: P.ALLOW_RE });
const items = [];
for (const suf of ['', '2']) {
  if (!existsSync(D + `labels-teaser${suf}.js`)) continue;
  const teaser = JSON.parse(readFileSync(D + `teaser${suf}.json`, 'utf8')), pick = JSON.parse(readFileSync(D + `stichprobe${suf}.json`, 'utf8')), lab = require(D + `labels-teaser${suf}.js`);
  pick.forEach((i, n) => items.push({ pool: suf || '1', n, l: lab(n), text: clean(teaser[i].text), kw: !!kw.find(teaser[i].text), aufgezeichnet: !!(teaser[i].e5 && teaser[i].e5.hide) }));
}
T.env.allowRemoteModels = false; T.env.localModelPath = join(ROOT, 'extension', 'vendor', 'models') + '/';
const ex = await T.pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'q8' });
async function emb(texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += 16) out.push(...(await ex(texts.slice(i, i + 16).map((t) => 'query: ' + t), { pooling: 'mean', normalize: true })).tolist().map((x) => Float32Array.from(x)));
  return out;
}
const flat = (o) => (Array.isArray(o) ? o : Object.values(o).flat());
const extra = process.env.NEUTRAL ? JSON.parse(readFileSync(resolve(process.env.NEUTRAL), 'utf8')) : [];
const anchors = await emb(P.aboutFor(P.ALL_IDS).concat(P.examplesFor(P.ALL_IDS)));
const neutralAlt = await emb(S.NEUTRAL), neutralNeu = neutralAlt.concat(extra.length ? await emb(extra) : []);
const real = require('../extension/lib/real-vectors.json');
// REAL=0: ohne die mitgelieferten echten Beispiele (Rückfall-Schwellen „combo“ statt „comboReal“)
const MIT_REAL = process.env.REAL !== '0';
const exBad = (await emb(E.badFor(P.ALL_IDS))).concat(MIT_REAL ? real.bad.map((b) => S.unpackScaled(b.v)) : []);
const exGood = (await emb(flat(E.NEUTRAL))).concat(MIT_REAL ? real.good.map((g) => S.unpackScaled(g)) : []);
const V = await emb(items.map((x) => x.text));
const { topK, maxSim } = S;
const wert = (v, neutral) => ((maxSim(v, anchors) - maxSim(v, neutral)) + topK(v, exBad, 3) - topK(v, exGood, 3)) / 2;
items.forEach((x, i) => { x.alt = wert(V[i], neutralAlt); x.neu = wert(V[i], neutralNeu); });
const CFG = S.MODELS['Xenova/multilingual-e5-small'];
const TH = MIT_REAL ? CFG.comboReal : CFG.combo;
// Gegenprüfung von Schlagwort-Treffern: harmlos, wenn Neutrales um CFG.veto näher liegt als die Themen
const topics = anchors.slice(0, P.aboutFor(P.ALL_IDS).length);
const never = M.compile(P.termsFor(['tod', 'missbrauch']).concat(P.NEVER_GOOD));
items.forEach((x, i) => { const nie = !!never.find(x.text); x.vetoAlt = !nie && maxSim(V[i], neutralAlt) - maxSim(V[i], topics) >= CFG.veto; x.vetoNeu = !nie && maxSim(V[i], neutralNeu) - maxSim(V[i], topics) >= CFG.veto; });
const gleich = items.filter((x) => (x.alt >= TH.mittel) === x.aufgezeichnet).length;
console.log(`${items.length} eingestufte Teaser; nachgerechnete Entscheidung (mittel) stimmt mit der in der Erweiterung aufgezeichneten überein: ${gleich}/${items.length}`);
const zeile = (name, key, th) => {
  const out = [];
  for (const pool of ['1', '2', 'beide']) {
    const q = items.filter((x) => pool === 'beide' || x.pool === pool);
    const B = q.filter((x) => x.l === 'B'), U = q.filter((x) => x.l === 'U');
    out.push(`${pool === 'beide' ? 'beide' : 'Sammlung ' + pool}: KI erkennt ${B.filter((x) => x[key] >= th).length}, nur KI fängt ${B.filter((x) => !x.kw && x[key] >= th).length}, durchgerutscht ${B.filter((x) => !x.kw && x[key] < th).length} von ${B.length} | Fehltreffer ${U.filter((x) => x[key] >= th).length} von ${U.length}`);
  }
  console.log(name.padEnd(34), out.join('  ·  '));
};
console.log('Schwellen der Erweiterung: vorsichtig', TH.vorsichtig, 'mittel', TH.mittel, 'stark', TH.stark);
for (const [lv, th] of Object.entries(TH)) zeile(`Stufe ${lv} (${th})`, 'alt', th);
for (const th of [0.016, 0.0175, 0.019, 0.021, 0.023]) zeile(`Schwelle ${th}`, 'alt', th);
if (extra.length) {
  console.log(`\nmit ${extra.length} zusätzlichen neutralen Vergleichstexten:`);
  for (const [lv, th] of Object.entries(TH)) zeile(`Stufe ${lv} (${th})`, 'neu', th);
  for (const th of (process.env.SCHWELLEN || '0.008,0.009,0.010,0.011,0.012,0.013,0.016,0.019').split(',').map(Number)) zeile(`Schwelle ${th}`, 'neu', th);
  if (zeigen) {
    const th = TH.mittel;
    for (const x of items) {
      if (x.l === 'B' && !x.kw && x.alt >= th && x.neu < th) console.log('  verloren (belastend, nur KI):', x.text.slice(0, 120));
      if (x.l === 'U' && x.alt >= th && x.neu < th) console.log('  Fehltreffer weg:', x.text.slice(0, 120));
      if (x.l === 'U' && x.alt < th && x.neu >= th) console.log('  Fehltreffer neu:', x.text.slice(0, 120));
    }
  }
}
// Gegenprüfung: Schlagwort-Treffer, die als harmlos wieder gezeigt würden
const gp = (key) => `belastende wieder gezeigt ${items.filter((x) => x.kw && x.l === 'B' && x[key]).length} von ${items.filter((x) => x.kw && x.l === 'B').length}, unbedenkliche wieder gezeigt ${items.filter((x) => x.kw && x.l === 'U' && x[key]).length} von ${items.filter((x) => x.kw && x.l === 'U').length}, Grenzfälle ${items.filter((x) => x.kw && x.l === 'G' && x[key]).length} von ${items.filter((x) => x.kw && x.l === 'G').length}`;
console.log('\nGegenprüfung der Schlagwort-Treffer (beide Sammlungen):', gp('vetoAlt'));
if (extra.length) {
  console.log('  mit den zusätzlichen neutralen Texten:           ', gp('vetoNeu'));
  if (zeigen) for (const x of items) if (x.kw && x.vetoNeu && !x.vetoAlt) console.log(`    neu wieder gezeigt (${x.l}):`, x.text.slice(0, 130));
}
// Vorschlag neuer Schwellen (NEU_SCHWELLEN=vorsichtig,mittel,stark) für die ergänzten neutralen Texte: je Stufe
// alt gegen neu, je Sammlung; dazu die KI-Treffer aus dem Aufdeck-Protokoll (als „gute Nachricht“ gezeigt und von
// Hand eingestuft: .vergleich/protokoll/gute.json + labels.js) – andere Tage, also eine zeitlich unabhängige Probe.
if (extra.length && process.env.NEU_SCHWELLEN) {
  const neu = process.env.NEU_SCHWELLEN.split(',').map(Number), lv = ['vorsichtig', 'mittel', 'stark'];
  console.log('\nVorschlag je Stufe (alt → neu):');
  lv.forEach((l, k) => { zeile(`${l} alt (${TH[l]})`, 'alt', TH[l]); zeile(`${l} neu (${neu[k]})`, 'neu', neu[k]); });
  const PD = join(ROOT, '.vergleich', 'protokoll') + '/';
  if (existsSync(PD + 'gute.json') && existsSync(PD + 'labels.js')) {
    const lab = require(PD + 'labels.js');
    const rows = JSON.parse(readFileSync(PD + 'gute.json', 'utf8')).filter((r) => r.grund === 'ki').map((r) => ({ l: lab(r.i), text: clean(r.text) }));
    const PV = await emb(rows.map((r) => r.text));
    rows.forEach((r, i) => { r.alt = wert(PV[i], neutralAlt); r.neu = wert(PV[i], neutralNeu); });
    const namen = { B: 'belastend', G: 'gute Nachricht', N: 'neutral (Fehltreffer)', H: 'harmlos (Fehltreffer)' };
    console.log(`\nAufdeck-Protokoll: ${rows.length} KI-Treffer, die als gute Nachricht gezeigt wurden – weiterhin KI-Treffer:`);
    lv.forEach((l, k) => console.log(`  ${l.padEnd(10)}`, Object.keys(namen).map((c) => { const q = rows.filter((r) => r.l === c); return `${namen[c]} ${q.filter((r) => r.alt >= TH[l]).length} → ${q.filter((r) => r.neu >= neu[k]).length} von ${q.length}`; }).join(' | ')));
  }
}
