// „Bewusst geöffnete Artikel“ auf echten Seiten: Jede angegebene Meldung wird je Stand erst direkt geöffnet
// (so viel wäre unscharf) und dann wie über einen sichtbaren Teaser (Freigabe direkt im Service Worker gesetzt).
// Gezählt wird, was im Artikelbereich automatisch unscharf ist – getrennt nach Artikeltext (freigegeben soll
// das 0 sein) und Teasern im Artikel („Mehr zum Thema“, sollen gefiltert bleiben). Braucht Internet.
//   tools/versionen.sh 1.31.1 aktuell
//   VERS=1.31.1,aktuell node tools/freigabe.mjs https://orf.at/stories/…/ https://www.nachrichten.at/…
import { chromium } from 'playwright';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync } from 'node:fs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich') + '/';
const VERS = (process.env.VERS || 'aktuell').split(',');
const URLS = process.argv.slice(2);
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
async function consent(p) {
  for (const f of p.frames()) for (const l of ['Einverstanden', 'Alle akzeptieren', 'Akzeptieren', 'Zustimmen', 'Alle Cookies akzeptieren', 'Accept all', 'Alle zulassen', 'Ich stimme zu', 'AKZEPTIEREN']) {
    const b = f.getByRole('button', { name: l, exact: true }); if (await b.count().catch(() => 0)) { if (await b.first().click({ timeout: 2000 }).then(() => true, () => false)) return; }
  }
}
const sum = {};
for (const v of VERS) {
  const ext = D + v + '/extension';
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ruhepol-frei-')), { channel: 'chromium', headless: true, ignoreHTTPSErrors: true, viewport: { width: 1280, height: 1000 }, locale: 'de-AT', userAgent: UA,
    args: ['--disable-quic', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--ignore-certificate-errors'] });
  let sw = ctx.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')); while (!sw) { const w = await ctx.waitForEvent('serviceworker'); if (w.url().startsWith('chrome-extension://')) sw = w; }
  for (let i = 0; i < 100; i++) { const k = await sw.evaluate(async () => Object.keys(await chrome.storage.sync.get(null))).catch(() => []); if (k.includes('onError')) break; await new Promise((r) => setTimeout(r, 50)); }
  const ALLE = ['ki', 'klima', 'krieg', 'terror', 'verbrechen', 'missbrauch', 'unglueck', 'tod', 'psyche', 'sucht', 'diskriminierung', 'tierleid', 'krankheit', 'wirtschaft', 'krise'];
  await sw.evaluate(async (presets) => { await chrome.storage.sync.set({ presets, semantic: true, semanticVeto: true, positiveShow: true, nanoCheck: false, display: 'blur', trustOpened: true, ocr: false }); }, ALLE);
  await new Promise((r) => setTimeout(r, 500));
  for (const p of ctx.pages()) if (p.url().includes('kennenlernen')) await p.close().catch(() => {});
  sum[v] = { seiten: 0, direkt: 0, text: 0, teaser: 0, mitText: 0 };
  const zaehle = async (url) => {
    const p = await ctx.newPage();
    let r = null;
    try {
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await p.waitForTimeout(2500); await consent(p);
      for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, 1500); await p.waitForTimeout(700); }
      await p.waitForTimeout(4000);
      r = await p.evaluate(() => {
        const h1 = [...document.getElementsByTagName('h1')].find((h) => h.textContent.trim().length > 10);
        const root = h1 && h1.closest('article, main, [role="main"]');
        if (!root) return null;
        const AUTO = ['text', 'bildtext', 'ocr', 'ki', 'gelernt'];
        const LH = 'a h1, a h2, a h3, a h4, h1 a, h2 a, h3 a, h4 a';
        const hits = [...root.querySelectorAll('[data-sf-hit]')].filter((e) => AUTO.includes(e.dataset.sfWhy) && e.classList.contains('sf-blurred') && !e.closest('aside, nav, footer'));
        const card = (e) => e.parentElement && e.parentElement.closest('article, li');
        const teaser = (e) => !!(e.querySelector(LH) || e.matches(LH) || (e.closest('a') && (e.closest('a').querySelector('h1,h2,h3,h4') || e.matches('h1,h2,h3,h4')))
          || (card(e) && card(e) !== root && card(e).querySelector(LH)));
        return { url: location.href, teaser: hits.filter(teaser).length, text: hits.filter((e) => !teaser(e)).map((e) => e.tagName + ':' + e.dataset.sfWhy) };
      });
    } catch (e) { console.error('Fehler', url, e.message); }
    await p.close();
    return r;
  };
  for (const url of URLS) {
    // 1. direkt geöffnet (ohne Freigabe): so viel wäre im Artikel unscharf; lädt die Seite zugleich in den Cache
    await sw.evaluate(() => chrome.storage.session.remove('trust')).catch(() => {});
    const d = await zaehle(url);
    if (!d) { console.log(v.padEnd(8), 'kein Artikelbereich', url.slice(0, 80)); continue; }
    // 2. wie über einen sichtbaren Teaser geöffnet (Adresse nach Umleitungen)
    await sw.evaluate((u) => trustLink(u), d.url).catch(() => {});
    const r = await zaehle(d.url);
    if (!r) continue;
    sum[v].seiten++; sum[v].direkt += d.text.length; sum[v].text += r.text.length; sum[v].teaser += r.teaser; if (r.text.length) sum[v].mitText++;
    console.log(v.padEnd(8), `Artikeltext unscharf: direkt ${String(d.text.length).padStart(2)}, freigegeben ${String(r.text.length).padStart(2)}${r.text.length ? ' (' + r.text.join(' ') + ')' : ''}; Teaser im Artikel ${r.teaser}`.padEnd(78), url.slice(0, 70));
  }
  await ctx.close();
}
for (const v of VERS) console.log(`${v}: ${sum[v].seiten} Artikel; unscharfe Stellen im Artikeltext direkt geöffnet ${sum[v].direkt}, freigegeben ${sum[v].text} (in ${sum[v].mitText} Artikeln); Teaser im Artikel weiter unscharf: ${sum[v].teaser}`);
process.exit(0);
