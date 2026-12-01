// Zählt auf echten Seiten, was das Aufdeck-Protokoll als „spät unscharf“ festhält: ein Bild war schon
// scharf zu sehen, bevor sein Teaser unscharf wurde (kurzes Aufblitzen). Jede Seite wird je Stand zuerst
// einmal aufgewärmt und dann wie ein Wiederbesuch geladen (Bildtexte im Cache, so ist es im Alltag meist):
// Dann sind Bilder sofort fertig, Text- und KI-Entscheidung aber nicht immer. Braucht Internet.
//   tools/versionen.sh 1.30.9 aktuell
//   VERS=1.30.9,aktuell ROUNDS=3 node tools/spaet.mjs https://orf.at https://www.derstandard.at …
// Ausgabe je Stand: wirklich sichtbares Aufblitzen (in der Seite gemessen: Bild frei, kein unscharfer Block
// darüber, Teaser danach unscharf) und die Protokoll-Einträge „spät“, je nach Grund (text, ki, …) mit Median in
// ms, dazu KI-Treffer, die nur eine Abbildung in einem Teaser betreffen (Bildbeschreibung allein beurteilt).
import { chromium } from 'playwright';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync } from 'node:fs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich') + '/';
const VERS = (process.env.VERS || 'aktuell').split(',');
const ROUNDS = +(process.env.ROUNDS || 3);
const URLS = process.argv.slice(2);
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
async function consent(p) {
  for (const f of p.frames()) for (const l of ['Einverstanden', 'Alle akzeptieren', 'Akzeptieren', 'Zustimmen', 'Alle Cookies akzeptieren', 'Accept all', 'Alle zulassen', 'Ich stimme zu', 'AKZEPTIEREN']) {
    const b = f.getByRole('button', { name: l, exact: true }); if (await b.count().catch(() => 0)) { if (await b.first().click({ timeout: 2000 }).then(() => true, () => false)) return; }
  }
}
// Unabhängig vom Protokoll in der Seite mitgemessen: Bild wurde freigegeben (data-sf="ok"), ohne dass ein
// unscharfer Block darüber lag, und sein Teaser wurde danach unscharf → wirklich sichtbares Aufblitzen.
const INIT = () => {
  const sharp = new WeakMap(); const res = (window.__blitz = []);
  new MutationObserver((recs) => {
    const now = performance.now();
    for (const r of recs) {
      const el = r.target;
      if (r.attributeName === 'data-sf' && el.tagName === 'IMG') {
        if (el.dataset.sf === 'ok' && !sharp.has(el) && !el.closest('.sf-pre, .sf-blurred, .sf-hidden')) sharp.set(el, now);
      } else if (r.attributeName === 'data-sf-hit' && el.dataset.sfHit) {
        for (const img of el.tagName === 'IMG' ? [] : el.querySelectorAll('img')) {
          const t = sharp.get(img); if (t === undefined) continue;
          const b = img.getBoundingClientRect();
          if (b.width >= 120 && b.height >= 80 && b.bottom > 0 && b.top < innerHeight) res.push({ grund: el.dataset.sfWhy || '', ms: Math.round(now - t) });
          sharp.delete(img);
        }
      }
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-sf', 'data-sf-hit'] });
};
const ctxs = {};
for (const v of VERS) {
  const ext = D + v + '/extension';
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ruhepol-spaet-')), { channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1280, height: 1000 }, locale: 'de-AT', userAgent: UA,
    args: ['--disable-quic', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--ignore-certificate-errors'] });
  let sw = ctx.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')); while (!sw) { const w = await ctx.waitForEvent('serviceworker'); if (w.url().startsWith('chrome-extension://')) sw = w; }
  for (let i = 0; i < 100; i++) { const k = await sw.evaluate(async () => Object.keys(await chrome.storage.sync.get(null))).catch(() => []); if (k.includes('onError')) break; await new Promise((r) => setTimeout(r, 50)); }
  await sw.evaluate(async () => { await chrome.storage.local.remove('semModel'); await chrome.storage.sync.set({ semantic: true, semanticVeto: true, positiveShow: true, nanoCheck: false, display: 'blur', revealLog: true }); });
  await new Promise((r) => setTimeout(r, 500));
  for (const p of ctx.pages()) if (p.url().includes('kennenlernen')) await p.close().catch(() => {});
  // Aufwärmen: Modell laden, Cookie-Abfragen bestätigen, Bildtexte in den Cache
  for (const url of URLS) { const p0 = await ctx.newPage(); await p0.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await p0.waitForTimeout(3000); await consent(p0); await p0.waitForTimeout(12000); await p0.close(); }
  await ctx.addInitScript(INIT);
  ctxs[v] = { ctx, sw };
  console.error('bereit', v);
}
const out = [];
for (let round = 0; round < ROUNDS; round++) for (const url of URLS) {
  const order = VERS.slice(round % VERS.length).concat(VERS.slice(0, round % VERS.length));
  for (const v of order) {
    const { ctx, sw } = ctxs[v];
    await sw.evaluate(() => chrome.storage.local.remove('revlog')).catch(() => {});
    const p = await ctx.newPage();
    let figs = 0, blitz = [];
    try {
      await p.goto(url, { waitUntil: 'load', timeout: 45000 }).catch(() => {});
      await p.waitForTimeout(12000);
      blitz = await p.evaluate(() => window.__blitz || []);
      figs = await p.evaluate(() => [...document.querySelectorAll('figure[data-sf-why="ki"], figure[data-sf-positive]')].filter((f) => f.parentElement && f.parentElement.closest('article, li')).length);
    } catch (e) { console.error('Fehler', url, v, e.message); }
    await p.close(); // schreibt den Rest des Protokolls
    await new Promise((r) => setTimeout(r, 1500));
    const log = await sw.evaluate(async () => ((await chrome.storage.local.get('revlog')).revlog || { entries: [] }).entries.filter((e) => e.kind === 'spaet').map((e) => ({ grund: e.grund, ms: e.scharfSeitMs }))).catch(() => []);
    out.push({ round, url, v, spaet: log, blitz, figs });
    console.error(round, url, v, 'sichtbar aufgeblitzt', blitz.map((e) => e.grund + ':' + e.ms).join(' ') || '–', '| Protokoll „spät“', log.map((e) => e.grund + ':' + e.ms).join(' ') || '–', '| Abbildung allein (KI):', figs);
    writeFileSync(D + (process.env.OUT || 'spaet.json'), JSON.stringify(out));
  }
}
const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : null);
for (const v of VERS) {
  const r = out.filter((x) => x.v === v);
  const fmt = (all) => { const by = {}; for (const e of all) (by[e.grund] = by[e.grund] || []).push(e.ms); return all.length + ' ' + Object.entries(by).map(([g, a]) => `${g}: ${a.length} (Median ${med(a)} ms)`).join(', '); };
  console.log(v.padEnd(8), 'Aufrufe', r.length, '| sichtbar aufgeblitzt:', fmt(r.flatMap((x) => x.blitz)), '| Protokoll „spät“:', fmt(r.flatMap((x) => x.spaet)), '| Abbildung allein von der KI beurteilt:', r.reduce((s, x) => s + x.figs, 0));
}
for (const v of VERS) await ctxs[v].ctx.close();
process.exit(0);
