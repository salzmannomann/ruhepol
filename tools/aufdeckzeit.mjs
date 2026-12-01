// Misst auf echten Seiten, wie lange ein Treffer unscharf bleibt, bevor Ruhepol ihn automatisch wieder zeigt
// (Gegenprüfung: Fehltreffer eines Schlagworts; gute Nachricht). Quelle ist das Aufdeck-Protokoll der Seite
// (Schritte „unscharf“ → „gegenpruefung“/„ton“ mit Zeit ab Seitenstart). Jeder Aufruf wie ein erster Besuch
// (Seitentexte vergessen, Modell bleibt geladen); mit WARM=1 wie ein Wiederbesuch. Braucht Internet.
//   tools/versionen.sh 1.31.0 aktuell
//   VERS=1.31.0,aktuell ROUNDS=3 node tools/aufdeckzeit.mjs https://orf.at https://www.derstandard.at …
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
const ctxs = {};
for (const v of VERS) {
  const ext = D + v + '/extension';
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ruhepol-zeit-')), { channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1280, height: 1000 }, locale: 'de-AT', userAgent: UA,
    args: ['--disable-quic', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--ignore-certificate-errors'] });
  let sw = ctx.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')); while (!sw) { const w = await ctx.waitForEvent('serviceworker'); if (w.url().startsWith('chrome-extension://')) sw = w; }
  for (let i = 0; i < 100; i++) { const k = await sw.evaluate(async () => Object.keys(await chrome.storage.sync.get(null))).catch(() => []); if (k.includes('onError')) break; await new Promise((r) => setTimeout(r, 50)); }
  await sw.evaluate(async () => { await chrome.storage.local.remove('semModel'); await chrome.storage.sync.set({ semantic: true, semanticVeto: true, positiveShow: true, nanoCheck: false, display: 'blur', revealLog: true }); });
  await new Promise((r) => setTimeout(r, 500));
  for (const p of ctx.pages()) if (p.url().includes('kennenlernen')) await p.close().catch(() => {});
  // Aufwärmen: Modell und Bezugstexte laden (neutrale Seite), Cookie-Abfragen bestätigen
  { const pw = await ctx.newPage(); await pw.goto('https://de.wikipedia.org/wiki/Graz', { waitUntil: 'domcontentloaded' }).catch(() => {}); await pw.waitForTimeout(12000); await pw.close(); }
  for (const url of URLS) { const p0 = await ctx.newPage(); await p0.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await p0.waitForTimeout(3000); await consent(p0); await p0.waitForTimeout(12000); await p0.close(); }
  const baseKeys = await sw.evaluate(async () => (await chrome.storage.local.getKeys()).filter((k) => k.startsWith('sv1:')));
  ctxs[v] = { ctx, sw, baseKeys };
  console.error('bereit', v);
}
const WARM = process.env.WARM === '1';
const out = [];
for (let round = 0; round < ROUNDS; round++) for (const url of URLS) {
  const order = VERS.slice(round % VERS.length).concat(VERS.slice(0, round % VERS.length));
  for (const v of order) {
    const { ctx, sw, baseKeys } = ctxs[v];
    await sw.evaluate(async ({ baseKeys, warm }) => {
      await chrome.storage.local.remove('revlog');
      if (warm) return;
      const keep = new Set(baseKeys); const keys = await chrome.storage.local.getKeys();
      await chrome.storage.local.remove(keys.filter((k) => (k.startsWith('sv1:') && !keep.has(k)) || k.startsWith('ocr')));
      try { semCache.clear(); } catch (_) {} try { cacheIndex = null; cacheIndexPromise = null; } catch (_) {}
    }, { baseKeys, warm: WARM }).catch(() => {});
    const p = await ctx.newPage();
    try {
      await p.goto(url, { waitUntil: 'load', timeout: 45000 }).catch(() => {});
      await p.waitForTimeout(15000);
    } catch (e) { console.error('Fehler', url, v, e.message); }
    await p.close(); // schreibt den Rest des Protokolls
    await new Promise((r) => setTimeout(r, 1500));
    const rows = await sw.evaluate(async () => ((await chrome.storage.local.get('revlog')).revlog || { entries: [] }).entries.filter((e) => e.kind === 'automatisch').map((e) => {
      const v = e.verlauf || []; const u = v.find((s) => s.schritt === 'unscharf');
      const step = v.filter((s) => s.schritt === (e.wie === 'gute-nachricht' ? 'ton' : e.wie)).pop();
      return u && step ? { wie: e.wie, ms: step.ms - u.ms, seit: u.ms } : null;
    }).filter(Boolean)).catch(() => []);
    out.push({ round, url, v, rows });
    console.error(round, url, v, rows.map((r) => r.wie.slice(0, 5) + ':' + r.ms).join(' ') || '–');
    writeFileSync(D + (process.env.OUT || 'aufdeckzeit.json'), JSON.stringify(out));
  }
}
const q = (a, p) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(p * (a.length - 1))] : null);
for (const v of VERS) {
  const all = out.filter((x) => x.v === v).flatMap((x) => x.rows);
  const part = (w) => { const a = all.filter((r) => r.wie === w).map((r) => r.ms); return `${w}: ${a.length} (Median ${q(a, 0.5)} ms, 90 % ${q(a, 0.9)} ms)`; };
  console.log(v.padEnd(8), 'unscharf → wieder gezeigt |', part('gegenpruefung'), '|', part('gute-nachricht'));
}
for (const v of VERS) await ctxs[v].ctx.close();
process.exit(0);
