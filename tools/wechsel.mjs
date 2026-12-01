// Zählt auf echten Seiten den sichtbaren Wechsel „unscharf → gleich wieder scharf“: Teaser, die Ruhepol unscharf
// stellt und kurz darauf als gute Nachricht wieder zeigt. In der Seite mitgemessen (Klasse sf-blurred kommt und
// geht, data-sf-positive gesetzt), getrennt nach Grund des Treffers (ki, text …) und danach, ob der Teaser dabei
// im sichtbaren Bereich lag. Dazu je Aufruf: als gute Nachricht gezeigte Teaser insgesamt und unscharfe Treffer am
// Ende (beides soll zwischen den Ständen gleich bleiben). Jede Seite wird je Stand zuerst aufgewärmt. Braucht Internet.
//   tools/versionen.sh 1.31.2 aktuell
//   VERS=1.31.2,aktuell ROUNDS=3 node tools/wechsel.mjs https://orf.at https://www.derstandard.at …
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
const ALLE = ['ki', 'klima', 'krieg', 'terror', 'verbrechen', 'missbrauch', 'unglueck', 'tod', 'psyche', 'sucht', 'diskriminierung', 'tierleid', 'krankheit', 'wirtschaft', 'krise'];
async function consent(p) {
  for (const f of p.frames()) for (const l of ['Einverstanden', 'Alle akzeptieren', 'Akzeptieren', 'Zustimmen', 'Alle Cookies akzeptieren', 'Accept all', 'Alle zulassen', 'Ich stimme zu', 'AKZEPTIEREN']) {
    const b = f.getByRole('button', { name: l, exact: true }); if (await b.count().catch(() => 0)) { if (await b.first().click({ timeout: 2000 }).then(() => true, () => false)) return; }
  }
}
const INIT = () => {
  const since = new WeakMap(); const res = (window.__wechsel = []);
  new MutationObserver((recs) => {
    const now = performance.now();
    for (const r of recs) {
      const el = r.target;
      const blurred = el.classList.contains('sf-blurred');
      if (blurred && !since.has(el)) {
        const b = el.getBoundingClientRect();
        since.set(el, { t: now, grund: el.dataset.sfWhy || '', sichtbar: b.width > 0 && b.bottom > 0 && b.top < innerHeight });
      } else if (!blurred && since.has(el)) {
        const s = since.get(el); since.delete(el);
        if (el.dataset.sfPositive !== undefined) res.push({ grund: s.grund, ms: Math.round(now - s.t), sichtbar: s.sichtbar });
      }
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
};
const ctxs = {};
for (const v of VERS) {
  const ext = D + v + '/extension';
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ruhepol-wechsel-')), { channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1280, height: 1000 }, locale: 'de-AT', userAgent: UA,
    args: ['--disable-quic', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--ignore-certificate-errors'] });
  let sw = ctx.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')); while (!sw) { const w = await ctx.waitForEvent('serviceworker'); if (w.url().startsWith('chrome-extension://')) sw = w; }
  for (let i = 0; i < 100; i++) { const k = await sw.evaluate(async () => Object.keys(await chrome.storage.sync.get(null))).catch(() => []); if (k.includes('onError')) break; await new Promise((r) => setTimeout(r, 50)); }
  await sw.evaluate(async (presets) => { await chrome.storage.local.remove('semModel'); await chrome.storage.sync.set({ presets, semantic: true, semanticVeto: true, positiveShow: true, nanoCheck: false, display: 'blur', learn: false }); }, ALLE);
  await new Promise((r) => setTimeout(r, 500));
  for (const p of ctx.pages()) if (p.url().includes('kennenlernen')) await p.close().catch(() => {});
  // Aufwärmen: Modell und Bezugstexte laden, Cookie-Abfragen bestätigen, Bildtexte in den Cache
  for (const url of URLS) { const p0 = await ctx.newPage(); await p0.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await p0.waitForTimeout(3000); await consent(p0); await p0.waitForTimeout(12000); await p0.close(); }
  await ctx.addInitScript(INIT);
  ctxs[v] = ctx;
  console.error('bereit', v);
}
const out = [];
for (let round = 0; round < ROUNDS; round++) for (const url of URLS) {
  const order = VERS.slice(round % VERS.length).concat(VERS.slice(0, round % VERS.length));
  for (const v of order) {
    const p = await ctxs[v].newPage();
    let r = { wechsel: [], gut: 0, treffer: 0 };
    try {
      await p.goto(url, { waitUntil: 'load', timeout: 45000 }).catch(() => {});
      await p.waitForTimeout(4000);
      for (let i = 0; i < 5; i++) { await p.mouse.wheel(0, 1600); await p.waitForTimeout(1200); }
      await p.waitForTimeout(3000);
      r = await p.evaluate(() => ({ wechsel: window.__wechsel || [], gut: document.querySelectorAll('[data-sf-positive]').length, treffer: document.querySelectorAll('.sf-blurred[data-sf-hit]').length }));
    } catch (e) { console.error('Fehler', url, v, e.message); }
    await p.close();
    out.push({ round, url, v, ...r });
    console.error(round, url, v, 'Wechsel', r.wechsel.map((e) => `${e.grund}:${e.ms}${e.sichtbar ? '' : '(unten)'}`).join(' ') || '–', '| gute Nachrichten', r.gut, '| unscharf', r.treffer);
    writeFileSync(D + (process.env.OUT || 'wechsel.json'), JSON.stringify(out));
  }
}
const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : null);
for (const v of VERS) {
  const r = out.filter((x) => x.v === v), w = r.flatMap((x) => x.wechsel);
  const teil = (g, s) => { const a = w.filter((e) => (g === 'ki' ? e.grund === 'ki' : e.grund !== 'ki') && (!s || e.sichtbar)); return `${a.length}${a.length ? ` (Median ${med(a.map((e) => e.ms))} ms)` : ''}`; };
  console.log(v.padEnd(8), 'Aufrufe', r.length, '| Wechsel unscharf → scharf bei KI-Treffern:', teil('ki'), 'davon im sichtbaren Bereich', teil('ki', true),
    '| bei Schlagwort-Treffern:', teil('text'), 'davon sichtbar', teil('text', true), '| gute Nachrichten gezeigt:', r.reduce((s, x) => s + x.gut, 0), '| unscharf am Ende:', r.reduce((s, x) => s + x.treffer, 0));
}
for (const v of VERS) await ctxs[v].close();
process.exit(0);
