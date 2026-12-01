// Bedeutungs-Filter verschiedener Stände an den eingestuften Teasern (tools/teaser-sammeln.mjs,
// .vergleich/modelle/labels-teaser.js und labels-teaser2.js), gerechnet in der Erweiterung selbst (Service Worker,
// eingebautes Modell – in Node weichen Grenzfälle leicht ab). Je Stand und Stufe: wie viele belastende Teaser die
// KI erkennt, wie viele nur die KI fängt (kein Schlagwort-Treffer nach den Listen des Stands), wie viele
// durchrutschen, und wie viele unbedenkliche sie fälschlich unscharf stellt. Dazu die Gegenprüfung der
// Schlagwort-Treffer und die KI-Treffer aus dem Aufdeck-Protokoll (.vergleich/protokoll/gute.json + labels.js).
//   tools/versionen.sh 1.31.3 aktuell
//   VERS=1.31.3,aktuell node tools/ki-vergleich.mjs
// SCHWELLEN=0.010,0.011 zeigt für den letzten Stand zusätzlich andere Schwellen (zum Abstimmen).
import { chromium } from 'playwright';
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich') + '/', DM = D + 'modelle/', PD = D + 'protokoll/';
const VERS = (process.env.VERS || 'aktuell').split(',');
const items = [];
for (const suf of ['', '2']) {
  if (!existsSync(DM + `labels-teaser${suf}.js`)) continue;
  const teaser = JSON.parse(readFileSync(DM + `teaser${suf}.json`, 'utf8')), pick = JSON.parse(readFileSync(DM + `stichprobe${suf}.json`, 'utf8')), lab = require(DM + `labels-teaser${suf}.js`);
  pick.forEach((i, n) => items.push({ pool: suf || '1', l: lab(n), text: teaser[i].text }));
}
const prot = existsSync(PD + 'gute.json') && existsSync(PD + 'labels.js')
  ? (() => { const lab = require(PD + 'labels.js'); return JSON.parse(readFileSync(PD + 'gute.json', 'utf8')).filter((r) => r.grund === 'ki').map((r) => ({ l: lab(r.i), text: r.text })); })() : [];
const erg = {};
for (const v of VERS) {
  const ext = D + v + '/extension';
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ruhepol-ki-')), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  let sw = ctx.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')); while (!sw) { const w = await ctx.waitForEvent('serviceworker'); if (w.url().startsWith('chrome-extension://')) sw = w; }
  for (let i = 0; i < 100; i++) { const k = await sw.evaluate(async () => Object.keys(await chrome.storage.sync.get(null))).catch(() => []); if (k.includes('onError')) break; await new Promise((r) => setTimeout(r, 50)); }
  await sw.evaluate(async () => { await chrome.storage.local.remove('semModel'); await chrome.storage.sync.set({ presets: SFPresets.ALL_IDS.slice(), keywords: [], semantic: true, semanticVeto: true, semanticLevel: 'mittel' }); });
  await new Promise((r) => setTimeout(r, 500));
  // Derselbe Wert, den SFSemantic.decide mit der Schwelle vergleicht, dazu Gegenprüfung und Schlagwort-Treffer
  const rechne = (texts) => sw.evaluate(async (texts) => {
    const settings = await SFSettings.load(), model = await semModelId();
    const cfg = SFSemantic.modelConfig(model);
    const kw = SFMatch.compile(SFPresets.termsFor(SFPresets.ALL_IDS), { allow: SFPresets.ALLOW, allowRe: SFPresets.ALLOW_RE });
    const never = SFMatch.compile(SFPresets.termsFor(['tod', 'missbrauch']).concat(SFPresets.NEVER_GOOD || []));
    const out = [];
    for (let i = 0; i < texts.length; i += 32) {
      const part = texts.slice(i, i + 32);
      const r = await serialSem(async () => {
        const ref = await semReference(settings, model);
        const vecs = await embedTexts(model, part.map((t) => SFSemantic.cleanText(String(t).slice(0, 600)) || String(t).slice(0, 600)));
        return vecs.map((vec, j) => {
          const d = SFSemantic.decide(vec, ref, model, 'mittel');
          const bad = Math.max(SFSemantic.topK(vec, ref.b, 3), SFSemantic.maxSim(vec, ref.anchors)), good = Math.max(SFSemantic.topK(vec, ref.o, 3), SFSemantic.maxSim(vec, ref.neutral));
          const wert = ((bad - good) + SFSemantic.topK(vec, ref.exBad, 3) - SFSemantic.topK(vec, ref.exGood, 3)) / 2;
          return { wert, hide: d.hide, veto: d.veto && !never.find(part[j]), kw: !!kw.find(part[j]) };
        });
      });
      out.push(...r);
    }
    return { r: out, th: cfg.comboReal, version: chrome.runtime.getManifest().version, neutral: SFSemantic.NEUTRAL.length };
  }, texts);
  const a = await rechne(items.map((x) => x.text)), p = prot.length ? await rechne(prot.map((x) => x.text)) : null;
  erg[v] = { ...a, p: p && p.r };
  await ctx.close();
  console.error('gerechnet', v);
}
const zaehle = (v, th, pool) => {
  const { r } = erg[v];
  const idx = items.map((x, i) => i).filter((i) => pool === 'beide' || items[i].pool === pool);
  const B = idx.filter((i) => items[i].l === 'B'), U = idx.filter((i) => items[i].l === 'U');
  return `KI erkennt ${B.filter((i) => r[i].wert >= th).length}, nur KI fängt ${B.filter((i) => !r[i].kw && r[i].wert >= th).length}, durchgerutscht ${B.filter((i) => !r[i].kw && r[i].wert < th).length} von ${B.length} | Fehltreffer KI ${U.filter((i) => r[i].wert >= th).length}, KI oder Schlagwort ${U.filter((i) => r[i].kw || r[i].wert >= th).length} von ${U.length}`;
};
for (const v of VERS) {
  const e = erg[v];
  console.log(`\n${v} (Ruhepol ${e.version}, ${e.neutral} neutrale Vergleichstexte; Entscheidung mittel = Wert ≥ Schwelle bei ${e.r.filter((x) => (x.wert >= e.th.mittel) === x.hide).length}/${e.r.length})`);
  for (const lv of ['vorsichtig', 'mittel', 'stark']) console.log(`  ${lv.padEnd(10)} (${e.th[lv]})`.padEnd(22), ['1', '2', 'beide'].map((pl) => `${pl === 'beide' ? 'beide' : 'Sammlung ' + pl}: ${zaehle(v, e.th[lv], pl)}`).join('  ·  '));
  const kwB = items.map((x, i) => i).filter((i) => e.r[i].kw && items[i].l === 'B'), kwU = items.map((x, i) => i).filter((i) => e.r[i].kw && items[i].l === 'U');
  console.log(`  Schlagwort-Treffer: belastend ${kwB.length}, unbedenklich ${kwU.length}; Gegenprüfung zeigt wieder: belastende ${kwB.filter((i) => e.r[i].veto).length}, unbedenkliche ${kwU.filter((i) => e.r[i].veto).length}`);
  if (e.p) {
    const namen = { B: 'belastend', G: 'gute Nachricht', N: 'neutral (Fehltreffer)', H: 'harmlos (Fehltreffer)' };
    for (const lv of ['vorsichtig', 'mittel', 'stark']) console.log(`  Protokoll ${lv.padEnd(10)}`, Object.keys(namen).map((c) => { const q = prot.map((x, i) => i).filter((i) => prot[i].l === c); return `${namen[c]} ${q.filter((i) => e.p[i].wert >= e.th[lv]).length} von ${q.length}`; }).join(' | '));
  }
}
if (process.env.SCHWELLEN) {
  const v = VERS[VERS.length - 1];
  console.log(`\n${v}, andere Schwellen:`);
  for (const th of process.env.SCHWELLEN.split(',').map(Number)) console.log(`  ${String(th).padEnd(8)}`, 'beide:', zaehle(v, th, 'beide'), erg[v].p ? '| Protokoll: belastend ' + prot.filter((x, i) => x.l === 'B' && erg[v].p[i].wert >= th).length + ', Fehltreffer ' + prot.filter((x, i) => (x.l === 'N' || x.l === 'H') && erg[v].p[i].wert >= th).length : '');
}
process.exit(0);
