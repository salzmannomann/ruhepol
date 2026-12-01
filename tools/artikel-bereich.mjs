// Prüft auf echten Seiten, was Ruhepol als „Artikel“ erkennt (Bereich, in dem ein bewusst geöffneter Artikel
// lesbar bleibt): Übersichtsseiten dürfen nie als Artikel gelten, Artikel möglichst immer. Vergleicht die
// Regel bis 1.31.1 (Übersicht ab fünf verlinkten Überschriften im Bereich) mit der aktuellen aus content.js
// (… außer der Bereich hat Fließtext). Ohne Erweiterung, nur die Regel; braucht Internet.
//   node tools/artikel-bereich.mjs https://orf.at https://www.nachrichten.at/oberoesterreich/ …
// Jede angegebene Seite zählt als Übersicht; von jeder werden bis zu ARTIKEL (Vorgabe 4) verlinkte Meldungen
// als Artikel geprüft.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(ROOT, 'extension', 'content.js'), 'utf8');
const pick = (re) => { const m = src.match(re); if (!m) throw new Error('nicht gefunden: ' + re); return m[0]; };
const lib = [pick(/const LINKED_HEADINGS = .*;/), pick(/const OVERVIEW_MIN_TEASERS = \d+;/), pick(/const ARTICLE_MIN_PARAS = \d+;/),
  pick(/const ARTICLE_PARA_CHARS = \d+;/), pick(/function hasBodyText[\s\S]*?\n  }\n/)].join('\n');
const N = +(process.env.ARTIKEL || 4);
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const browser = await chromium.launch({ channel: 'chromium', args: ['--disable-quic', '--ignore-certificate-errors'] });
const ctx = await browser.newContext({ ignoreHTTPSErrors: true, userAgent: UA, locale: 'de-AT', viewport: { width: 1280, height: 1000 } });
async function consent(p) {
  for (const f of p.frames()) for (const l of ['Einverstanden', 'Alle akzeptieren', 'Akzeptieren', 'Zustimmen', 'Alle Cookies akzeptieren', 'Accept all', 'Alle zulassen', 'Ich stimme zu', 'AKZEPTIEREN']) {
    const b = f.getByRole('button', { name: l, exact: true }); if (await b.count().catch(() => 0)) { if (await b.first().click({ timeout: 2000 }).then(() => true, () => false)) return; }
  }
}
// Manche Seiten hängen beim Laden oder Schließen: je Seite höchstens 60 s
const pruefe = (url, links) => Promise.race([pruefeSeite(url, links), new Promise((r) => setTimeout(() => r({ fehler: 'Zeit' }), 60000))]);
async function pruefeSeite(url, links) {
  const p = await ctx.newPage();
  try {
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
    await p.waitForTimeout(2500); await consent(p); await p.waitForTimeout(3500);
    return await p.evaluate(({ lib, links }) => {
      const f = new Function(lib + `
        const h1 = [...document.getElementsByTagName('h1')].find((h) => h.textContent.trim().length > 10);
        if (!h1) return { h1: false };
        let root = h1.closest('article, main, [role="main"]');
        if (!root) for (let cur = h1.parentElement, i = 0; cur && cur !== document.body && i < 6; cur = cur.parentElement, i++) {
          if (cur.getElementsByTagName('p').length >= 3) { root = cur; break; }
        }
        if (!root) return { h1: true, bereich: null };
        const n = root.querySelectorAll(LINKED_HEADINGS).length, text = hasBodyText(root);
        return { h1: true, bereich: root.tagName, verlinkt: n, text, alt: n < OVERVIEW_MIN_TEASERS, neu: n < OVERVIEW_MIN_TEASERS || text };`);
      const r = f();
      if (links) {
        // Meldungen: Links mit Überschrift, deren Pfad keine Startseite oder einfache Rubrik ist
        const seen = new Set();
        r.links = [...document.querySelectorAll('a h1, a h2, a h3, a h4, h1 a, h2 a, h3 a, h4 a')].map((h) => h.closest('a') || h.querySelector('a')).filter(Boolean)
          .map((a) => a.href).filter((u) => { try { const x = new URL(u); return x.hostname === location.hostname && !/^\/[a-zäöüß-]{0,24}\/?$/i.test(x.pathname) && !seen.has(u) && seen.add(u); } catch (_) { return false; } });
      }
      return r;
    }, { lib, links });
  } catch (e) { return { fehler: e.message }; } finally { p.close().catch(() => {}); }
}
const zeile = (art, url, r) => console.log(art.padEnd(9), (r.fehler ? 'Fehler' : !r.h1 ? 'kein h1 → kein Artikel' : !r.bereich ? 'kein Bereich' :
  `${r.bereich} ${String(r.verlinkt).padStart(3)} verlinkte Überschriften, Fließtext ${r.text ? 'ja  ' : 'nein'} → alt ${r.alt ? 'Artikel  ' : 'Übersicht'} neu ${r.neu ? 'Artikel  ' : 'Übersicht'}`).padEnd(86), url.slice(0, 90));
const sum = { uebersicht: { n: 0, alt: 0, neu: 0 }, artikel: { n: 0, alt: 0, neu: 0 } };
const zaehle = (k, r) => { sum[k].n++; if (r.alt) sum[k].alt++; if (r.neu) sum[k].neu++; };
for (const url of process.argv.slice(2)) {
  const r = await pruefe(url, true);
  zeile('Übersicht', url, r); zaehle('uebersicht', r);
  const links = r.links || [];
  // gleichmäßig über die Seite verteilt, nicht nur die ersten
  const wahl = links.filter((_, i) => i % Math.max(1, Math.floor(links.length / N)) === 0).slice(0, N);
  for (const u of wahl) { const a = await pruefe(u, false); zeile('Artikel', u, a); zaehle('artikel', a); }
}
console.log(`\nÜbersichtsseiten: ${sum.uebersicht.n}, als Artikel erkannt (soll 0 sein): alt ${sum.uebersicht.alt}, neu ${sum.uebersicht.neu}`);
console.log(`Artikel: ${sum.artikel.n}, als Artikel erkannt: alt ${sum.artikel.alt}, neu ${sum.artikel.neu}`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
process.exit(0);
