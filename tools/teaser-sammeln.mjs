// Sammelt frische Teaser-Texte von echten Seiten, genau so, wie Ruhepol sie dem Sprachmodell vorlegt
// (mitgeschnitten an semScore im Service Worker), samt der Entscheidung des eingebauten Modells.
// Grundlage für den Modellvergleich (tools/modelle-vergleich.mjs). Die Texte bleiben lokal in
// .vergleich/modelle/ (fremde Texte, nie ins Repo). Braucht Internet.
//   node tools/teaser-sammeln.mjs https://orf.at https://www.derstandard.at …   → .vergleich/modelle/teaser.json
import { chromium } from 'playwright';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich', 'modelle') + '/';
mkdirSync(D, { recursive: true });
const URLS = process.argv.slice(2);
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const ext = join(ROOT, 'extension');
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ruhepol-teaser-')), { channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1280, height: 1000 }, locale: 'de-AT', userAgent: UA,
  args: ['--disable-quic', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--ignore-certificate-errors'] });
let sw = ctx.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')); while (!sw) { const w = await ctx.waitForEvent('serviceworker'); if (w.url().startsWith('chrome-extension://')) sw = w; }
for (let i = 0; i < 100; i++) { const k = await sw.evaluate(async () => Object.keys(await chrome.storage.sync.get(null))).catch(() => []); if (k.includes('onError')) break; await new Promise((r) => setTimeout(r, 50)); }
// Nur der Bedeutungs-Filter soll entscheiden: keine Gegenprüfung, keine guten Nachrichten, kein Lernfilter.
await sw.evaluate(async () => { await chrome.storage.local.remove('semModel'); await chrome.storage.sync.set({ semantic: true, semanticVeto: true, positiveShow: false, nanoCheck: false, learn: false, ocr: false, display: 'blur' }); });
await new Promise((r) => setTimeout(r, 500));
for (const p of ctx.pages()) if (p.url().includes('kennenlernen')) await p.close().catch(() => {});
// Mitschneiden; der Service Worker kann zwischendurch neu starten, deshalb vor jeder Seite prüfen.
const patch = () => sw.evaluate(() => {
  if (globalThis.__rec) return;
  globalThis.__rec = [];
  const orig = globalThis.semScore;
  globalThis.semScore = async (texts, prio) => {
    const r = await orig(texts, prio);
    if (r && r.ok) texts.forEach((t, i) => globalThis.__rec.push({ text: String(t).slice(0, 600), e5: r.results[i] }));
    return r;
  };
});
async function consent(p) {
  for (const f of p.frames()) for (const l of ['Einverstanden', 'Alle akzeptieren', 'Akzeptieren', 'Zustimmen', 'Alle Cookies akzeptieren', 'Accept all', 'Alle zulassen', 'Ich stimme zu', 'AKZEPTIEREN']) {
    const b = f.getByRole('button', { name: l, exact: true }); if (await b.count().catch(() => 0)) { if (await b.first().click({ timeout: 2000 }).then(() => true, () => false)) return; }
  }
}
const file = D + (process.env.OUT || 'teaser.json');
const out = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
const seen = new Set(out.map((x) => x.text.slice(0, 120)));
for (const url of URLS) {
  await patch();
  const p = await ctx.newPage();
  // Manche Seiten hängen beim Laden oder Schließen: je Seite höchstens 90 s
  await Promise.race([(async () => {
    try {
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await p.waitForTimeout(3000); await consent(p); await p.waitForTimeout(4000);
      for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, 2500); await p.waitForTimeout(1200); }
      await p.waitForTimeout(6000);
    } catch (e) { console.error('Fehler', url, e.message); }
  })(), new Promise((r) => setTimeout(r, 90000))]);
  p.close().catch(() => {});
  const rec = await sw.evaluate(() => { const r = globalThis.__rec || []; globalThis.__rec = []; return r; }).catch(() => []);
  let n = 0;
  for (const r of rec) {
    const k = r.text.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (k.length < 25 || seen.has(k)) continue;
    seen.add(k); out.push({ i: out.length, seite: new URL(url).hostname + new URL(url).pathname, text: r.text, e5: r.e5 }); n++;
  }
  console.error(url, 'Texte', rec.length, 'neu', n, 'gesamt', out.length);
  writeFileSync(file, JSON.stringify(out));
}
await ctx.close();
process.exit(0);
