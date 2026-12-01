// Vergleicht Sprachmodelle für den Bedeutungs-Filter an denselben Aufgaben wie in der Erweiterung, ohne
// Schwellen (Trennschärfe „AUC“: 1,0 = trennt perfekt, 0,5 = Zufall) und mit Rechenzeit je Text.
//   A  Bedeutungs-Filter: belastende gegen unbedenkliche frische Teaser (tools/teaser-sammeln.mjs,
//      von Hand eingestuft in .vergleich/modelle/labels-teaser.js)
//   B  Gegenprüfung: harmlose gegen echte Schlagwort-Treffer (dieselbe Stichprobe; dazu das Aufdeck-Protokoll)
//   C  Ton: gute gegen belastende Meldungen (Aufdeck-Protokoll, .vergleich/protokoll/gute.json + labels.js)
// Die Modelle liegen lokal (.vergleich/modelle/<Name>/, e5 in extension/vendor/models), nichts wird verschickt.
//   node tools/modelle-vergleich.mjs [e5 granite gemma2 …]   → Tabelle, je Modell .vergleich/modelle/ergebnis-<Name>.json
// TJ=<Pfad zu transformers.node.mjs> nimmt eine andere transformers.js-Fassung (EmbeddingGemma 2 braucht ≥ 4.3.2).
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich', 'modelle') + '/';
const T = await import(process.env.TJ ? pathToFileURL(process.env.TJ).href : '@huggingface/transformers');
const S = require('../extension/lib/semantic.js');
const P = require('../extension/lib/presets.js');
const E = require('../extension/lib/examples.js');
const M = require('../extension/lib/match.js');

const GEMMA = 'task: classification | query: ';
const MODELLE = {
  e5: { id: 'Xenova/multilingual-e5-small', dir: join(ROOT, 'extension', 'vendor', 'models'), dtype: 'q8', pooling: 'mean', prefix: 'query: ', datei: 'onnx/model_quantized.onnx' },
  granite: { id: 'onnx-community/granite-embedding-97m-multilingual-r2-ONNX', dtype: 'q8', pooling: 'cls', prefix: '', datei: 'onnx/model_quantized.onnx' },
  bekko: { id: 'hotchpotch/bekko-embedding-v1-a25m', dtype: 'fp32', pooling: 'mean', prefix: '', datei: 'onnx/model.onnx' },
  // EmbeddingGemma 2 kann auch Bild und Ton; hier nur der Textteil (nurText: die anderen Teile nicht laden)
  gemma2: { id: 'onnx-community/embeddinggemma-2-ONNX', dtype: 'q4', satz: true, nurText: true, prefix: GEMMA, datei: 'onnx/model_q4.onnx_data' },
  'gemma2-q8': { id: 'onnx-community/embeddinggemma-2-ONNX', dtype: 'q8', satz: true, nurText: true, prefix: GEMMA, datei: 'onnx/model_quantized.onnx_data' },
  'gemma2-sts': { id: 'onnx-community/embeddinggemma-2-ONNX', dtype: 'q4', satz: true, nurText: true, prefix: 'task: sentence similarity | query: ', datei: 'onnx/model_q4.onnx_data' },
  gemma300: { id: 'onnx-community/embeddinggemma-300m-ONNX', dtype: 'q4', satz: true, prefix: GEMMA, datei: 'onnx/model_q4.onnx_data' },
  'gemma300-q8': { id: 'onnx-community/embeddinggemma-300m-ONNX', dtype: 'q8', satz: true, prefix: GEMMA, datei: 'onnx/model_quantized.onnx_data' },
};
const wahl = process.argv.slice(2).length ? process.argv.slice(2) : ['e5', 'granite', 'bekko', 'gemma2', 'gemma300'];

/* ---------- Daten ---------- */
const PRESETS = ['ki', 'klima', 'krieg', 'terror', 'verbrechen', 'missbrauch', 'unglueck', 'tod', 'psyche', 'sucht', 'diskriminierung', 'tierleid', 'krankheit', 'wirtschaft', 'krise'];
const clean = (t) => S.cleanText(String(t).slice(0, 600)) || String(t).slice(0, 600);
const flat = (o) => (Array.isArray(o) ? o : Object.values(o).reduce((a, b) => a.concat(b), []));
const teaser = JSON.parse(readFileSync(D + 'teaser.json', 'utf8'));
const pick = JSON.parse(readFileSync(D + 'stichprobe.json', 'utf8'));
const labT = require(D + 'labels-teaser.js');
const kw = M.compile(P.termsFor(PRESETS), { allow: P.ALLOW, allowRe: P.ALLOW_RE });
const probe = pick.map((i, n) => ({ text: clean(teaser[i].text), l: labT(n), gut: labT.gut.has(n), kw: !!kw.find(teaser[i].text), e5: teaser[i].e5 }));
// Übrige Schlagwort-Treffer außerhalb der Stichprobe, eigens eingestuft (mehr Fälle für Gegenprüfung und Ton)
const rest = JSON.parse(readFileSync(D + 'treffer-rest.json', 'utf8')).map((i, n) => ({ text: clean(teaser[i].text), l: labT.rest(n) }));
const PD = join(ROOT, '.vergleich', 'protokoll') + '/';
const prot = existsSync(PD + 'gute.json') && existsSync(PD + 'labels.js')
  ? (() => { const lab = require(PD + 'labels.js'); return JSON.parse(readFileSync(PD + 'gute.json', 'utf8')).map((r) => ({ text: clean(r.text), l: lab(r.i) })); })() : [];
const about = P.aboutFor(PRESETS), anchors = about.concat(P.examplesFor(PRESETS));
const toneKeys = Object.keys(S.TONE);
const SETS = {
  anchors, neutral: S.NEUTRAL, exBad: E.badFor(PRESETS), exGood: flat(E.NEUTRAL), tonGut: flat(E.GOOD_NEWS), tonBad: flat(E.BAD),
  tonePos: toneKeys.map((k) => S.TONE[k][0] || S.TONE[k][1]), toneNeg: toneKeys.map((k) => S.TONE[k][1]),
  probe: probe.map((p) => p.text), rest: rest.map((p) => p.text), prot: prot.map((p) => p.text),
};

/* ---------- Rechnen ---------- */
async function laden(m) {
  T.env.allowRemoteModels = false;
  T.env.localModelPath = (m.dir || D.slice(0, -1)) + '/';
  if (m.satz) {
    const tok = await T.AutoTokenizer.from_pretrained(m.id);
    const opt = { dtype: m.dtype };
    if (m.nurText) { opt.config = await T.AutoConfig.from_pretrained(m.id); opt.config.vision_config = opt.config.audio_config = null; }
    const model = await T.AutoModel.from_pretrained(m.id, opt);
    return async (texts) => {
      const out = await model(await tok(texts, { padding: true, truncation: true, max_length: 512 }));
      return out.sentence_embedding.tolist();
    };
  }
  const ex = await T.pipeline('feature-extraction', m.id, { dtype: m.dtype });
  return async (texts) => (await ex(texts, { pooling: m.pooling, normalize: true })).tolist();
}
// Pakete wie in der Erweiterung: nach Länge sortiert, höchstens 16 Texte und 2400 Zeichen (Paket × längster Text)
function pakete(texts) {
  const idx = texts.map((t, i) => i).sort((a, b) => texts[a].length - texts[b].length);
  const chunks = [];
  for (const i of idx) {
    const c = chunks[chunks.length - 1];
    if (c && c.length < 16 && (c.length + 1) * texts[i].length <= 2400) c.push(i); else chunks.push([i]);
  }
  return chunks;
}
async function embed(run, m, texts) {
  const out = new Array(texts.length);
  for (const c of pakete(texts)) {
    const v = await run(c.map((i) => m.prefix + texts[i]));
    c.forEach((i, j) => { const n = Math.hypot(...v[j]); out[i] = Float32Array.from(v[j], (x) => x / n); });
  }
  return out;
}
const { cosine, topK, maxSim } = S;
// Trennschärfe: Anteil der Paare (eins aus pos, eins aus neg), bei denen der Wert von pos höher ist
function auc(pos, neg) {
  if (!pos.length || !neg.length) return NaN;
  let s = 0;
  for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0;
  return s / (pos.length * neg.length);
}
// Anteil erkannter pos, wenn höchstens der Anteil f der neg fälschlich mit erkannt werden darf
function rate(pos, neg, f) {
  const sorted = neg.slice().sort((a, b) => b - a);
  const th = sorted[Math.floor(f * neg.length)];
  return pos.filter((p) => p > th).length / pos.length;
}
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

const ergebnis = {};
for (const name of wahl) {
  const m = MODELLE[name];
  if (!m) { console.error('unbekannt:', name); continue; }
  const t0 = performance.now();
  const run = await laden(m);
  await run([m.prefix + 'Aufwärmen']);
  const ladeMs = performance.now() - t0;
  const V = {};
  for (const k of Object.keys(SETS)) V[k] = await embed(run, m, SETS[k]);
  // Zeit: die 600 Stichproben-Texte noch einmal, in Paketen wie in der Erweiterung; dazu einzeln (Vorrang-Fall)
  let t = performance.now();
  await embed(run, m, SETS.probe);
  const msText = (performance.now() - t) / SETS.probe.length;
  const einzel = [];
  for (const x of SETS.probe.slice(0, 60)) { t = performance.now(); await run([m.prefix + x]); einzel.push(performance.now() - t); }
  const topics = V.anchors.slice(0, about.length);

  /* A Bedeutungs-Filter */
  const thema = (v) => maxSim(v, V.anchors) - maxSim(v, V.neutral);
  const knn = (v, bad, good) => topK(v, bad, 3) - topK(v, good, 3);
  const iB = [], iU = [];
  probe.forEach((p, i) => { if (p.l === 'B') iB.push(i); else if (p.l === 'U') iU.push(i); });
  const sc = (f) => [iB.map(f), iU.map(f)];
  const A = {};
  const W = {}; // Einzelwerte je Text: [Werte der einen Klasse, Werte der anderen], für tools/modelle-streuung.mjs
  const add = (key, f) => { const [b, u] = sc(f); W['A ' + key] = [b, u]; A[key] = { auc: auc(b, u), r5: rate(b, u, 0.05), r10: rate(b, u, 0.1) }; };
  add('thema', (i) => thema(V.probe[i]));
  add('beispiele', (i) => knn(V.probe[i], V.exBad, V.exGood));
  add('zusammen', (i) => (thema(V.probe[i]) + knn(V.probe[i], V.exBad, V.exGood)) / 2);
  // Mit echten eingestuften Teasern als Beispielen: jeder Text sieht alle anderen der Stichprobe, nicht sich
  // selbst (und keinen mit gleichem Anfang – dieselbe Meldung steht oft auf mehreren Seiten).
  const gleich = (i, j) => i === j || probe[i].text.slice(0, 40) === probe[j].text.slice(0, 40);
  add('zusammen+echte', (i) => {
    const bad = V.exBad.concat(iB.filter((j) => !gleich(i, j)).map((j) => V.probe[j]));
    const good = V.exGood.concat(iU.filter((j) => !gleich(i, j)).map((j) => V.probe[j]));
    return (thema(V.probe[i]) + knn(V.probe[i], bad, good)) / 2;
  });
  if (name === 'e5') {
    // Stand in der Erweiterung: mit den mitgelieferten Vektoren echter Teaser (Datensatz A)
    const real = require('../extension/lib/real-vectors.json');
    const bad = V.exBad.concat(real.bad.map((b) => S.unpackScaled(b.v))), good = V.exGood.concat(real.good.map((g) => S.unpackScaled(g)));
    add('zusammen+mitgeliefert', (i) => (thema(V.probe[i]) + knn(V.probe[i], bad, good)) / 2);
    const hide = (i) => (probe[i].e5 && probe[i].e5.hide ? 1 : 0);
    A.eingebaut = { erkannt: iB.filter(hide).length / iB.length, fehl: iU.filter(hide).length / iU.length };
  }

  /* B Gegenprüfung: harmlos = Neutrales näher als die Themen */
  const veto = (v) => maxSim(v, V.neutral) - maxSim(v, topics);
  const Bt = {};
  const rv = (l) => rest.map((p, i) => (p.l === l ? veto(V.rest[i]) : null)).filter((x) => x !== null);
  const kwB = iB.filter((i) => probe[i].kw).map((i) => veto(V.probe[i])).concat(rv('B')), kwU = iU.filter((i) => probe[i].kw).map((i) => veto(V.probe[i])).concat(rv('H'));
  W['B frisch'] = [kwU, kwB];
  Bt.frisch = { auc: auc(kwU, kwB), r10: rate(kwU, kwB, 0.1), harmlos: kwU.length, echt: kwB.length };
  const pv = (l) => prot.map((p, i) => (p.l === l ? veto(V.prot[i]) : null)).filter((x) => x !== null);
  if (prot.length) W['B protokoll'] = [pv('H'), pv('B')];
  if (prot.length) Bt.protokoll = { auc: auc(pv('H'), pv('B')), r10: rate(pv('H'), pv('B'), 0.1), harmlos: pv('H').length, echt: pv('B').length };

  /* C Ton */
  const C = {};
  {
    const paar = (v) => {
      let best = -1, bs = -Infinity;
      toneKeys.forEach((k, i) => { const s = Math.max(S.TONE[k][0] ? cosine(v, V.tonePos[i]) : -1, cosine(v, V.toneNeg[i])); if (s > bs) { bs = s; best = i; } });
      return S.TONE[toneKeys[best]][0] ? cosine(v, V.tonePos[best]) - cosine(v, V.toneNeg[best]) : -1;
    };
    const bsp = (v) => topK(v, V.tonGut, 2) - topK(v, V.tonBad, 2);
    const cls = (l, f) => prot.map((p, i) => (p.l === l ? f(V.prot[i]) : null)).filter((x) => x !== null);
    // frisch: gute Nachrichten zu belastenden Themen gegen belastende Teaser (Stichprobe + übrige Schlagwort-Treffer)
    const fr = (f) => [
      probe.map((p, i) => (p.gut ? f(V.probe[i]) : null)).concat(rest.map((p, i) => (p.l === 'P' ? f(V.rest[i]) : null))).filter((x) => x !== null),
      iB.map((i) => f(V.probe[i])).concat(rest.map((p, i) => (p.l === 'B' ? f(V.rest[i]) : null)).filter((x) => x !== null)),
    ];
    for (const [key, f] of [['paar', paar], ['beispiele', bsp], ['beides', (v) => paar(v) + bsp(v)]]) {
      const sets = { ['frisch ' + key]: fr(f) };
      if (prot.length) sets['protokoll ' + key] = [cls('G', f), cls('B', f)];
      for (const [k, [g, b]] of Object.entries(sets)) {
        W['C ' + k] = [g, b];
        C[k] = { auc: auc(g, b), ohneB: g.filter((x) => x > Math.max(...b)).length / g.length, gut: g.length, belastend: b.length };
      }
    }
  }
  const mb = statSync(join(m.dir || D, m.id, m.datei)).size / 1e6;
  ergebnis[name] = { modell: m.id, dtype: m.dtype, mb: Math.round(mb), dim: V.probe[0].length, ladeMs: Math.round(ladeMs), msText: +msText.toFixed(1), msEinzeln: +med(einzel).toFixed(1), A, B: Bt, C };
  console.error(name, 'fertig');
  // je Modell eine Datei, damit Läufe einzelner Modelle einander nicht überschreiben
  writeFileSync(D + `ergebnis-${name}.json`, JSON.stringify({ ...ergebnis[name], werte: W }));
}

const f = (x) => (x === undefined || Number.isNaN(x) ? '  –  ' : x.toFixed(3));
const pz = (x) => (x === undefined ? ' – ' : Math.round(x * 100) + ' %');
console.log(`Stichprobe: ${probe.filter((p) => p.l === 'B').length} belastend, ${probe.filter((p) => p.l === 'U').length} unbedenklich, ${probe.filter((p) => p.l === 'G').length} Grenzfälle (nicht gewertet); Protokoll: ${prot.length} Texte`);
console.log('\nA Bedeutungs-Filter – Trennschärfe (erkannt bei 5 % / 10 % Fehltreffern)');
for (const [n, r] of Object.entries(ergebnis)) console.log(n.padEnd(12), Object.entries(r.A).filter(([k]) => k !== 'eingebaut').map(([k, v]) => `${k} ${f(v.auc)} (${pz(v.r5)} / ${pz(v.r10)})`).join(' | '), r.A.eingebaut ? `| eingebaut (mittel): erkannt ${pz(r.A.eingebaut.erkannt)}, Fehltreffer ${pz(r.A.eingebaut.fehl)}` : '');
console.log('\nB Gegenprüfung – Trennschärfe harmlos/echt (harmlose erkannt, wenn 10 % der echten durchrutschen dürfen)');
for (const [n, r] of Object.entries(ergebnis)) console.log(n.padEnd(12), Object.entries(r.B).map(([k, v]) => `${k} ${f(v.auc)} (${pz(v.r10)}; ${v.harmlos} harmlos, ${v.echt} echt)`).join(' | '));
console.log('\nC Ton – Trennschärfe gut/belastend (gute gezeigt, ohne eine belastende zu zeigen)');
for (const [n, r] of Object.entries(ergebnis)) console.log(n.padEnd(12), Object.entries(r.C).map(([k, v]) => `${k} ${f(v.auc)} (${pz(v.ohneB)})`).join(' | '));
console.log('\nGröße und Rechenzeit (Node, alle Kerne)');
for (const [n, r] of Object.entries(ergebnis)) console.log(n.padEnd(12), `${r.mb} MB, ${r.dim} Werte je Text, Laden ${r.ladeMs} ms, ${r.msText} ms je Text im Paket, ${r.msEinzeln} ms einzeln`);
