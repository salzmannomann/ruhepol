// Playwright-Test für „Wünsche in eigenen Worten“ und Chromes eingebautes Modell (Gemini Nano).
// Gemini Nano gibt es im Test-Chromium nicht: Ein Ersatz-„LanguageModel“ mit festen Antworten
// wird in die Einstellungsseite eingespielt; im Offscreen Document lädt die Erweiterung bei
// gesetztem Test-Schalter nanoFake die Datei vendor/test/nano-fake.js (aus test/fixtures).
import assert from 'node:assert/strict';
import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, setSettings } from './e2e.mjs';
import { startServers } from './server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const modelDir = join(here, '..', 'extension', 'vendor', 'models', 'test');

const results = [];
async function step(name, fn) {
  try { await fn(); results.push(true); console.log(`  ✔ ${name}`); }
  catch (e) { results.push(false); console.log(`  ✘ ${name}\n    ${String(e.message || e).split('\n').join('\n    ')}`); }
}
const blurred = (page, sel) => page.evaluate((sel) => document.querySelector(sel).classList.contains('sf-blurred'), sel);

/** Ersatz für Chromes LanguageModel: Assistent liefert festen Vorschlag, Urteil nach Stichwort. */
function fakeNano() {
  if (!location.protocol.startsWith('chrome-extension')) return;
  const calls = (globalThis.__nanoCalls = []);
  const session = (system) => ({
    async clone() { return session(system); },
    destroy() {},
    async prompt(text) {
      calls.push(text);
      if (system.includes('Einstellungs-Assistent')) {
        return JSON.stringify({
          addAllow: ['Fußball'], addWishNo: ['Gewalt im Stadion'], enablePresets: ['tierleid', 'gibtsnicht'],
          removeKeywords: ['nichtvorhanden'], antwort: 'Fußball bleibt sichtbar, außer bei Gewalt im Stadion.',
        });
      }
      return JSON.stringify({ urteil: /Konzert/.test(text) ? 'harmlos' : 'belastend' });
    },
  });
  globalThis.LanguageModel = {
    async availability() { return 'available'; },
    async create(opts) { return session(opts.initialPrompts[0].content); },
  };
}

async function main() {
  mkdirSync(modelDir, { recursive: true });
  cpSync(join(here, 'fixtures', 'tiny-model'), join(modelDir, 'tiny'), { recursive: true });
  const testDir = join(here, '..', 'extension', 'vendor', 'test');
  mkdirSync(testDir, { recursive: true });
  cpSync(join(here, 'fixtures', 'nano-fake.js'), join(testDir, 'nano-fake.js'));
  const srv = await startServers();
  const { ctx, sw, extId, close } = await launch();
  await ctx.addInitScript(fakeNano);
  try {
    await sw.evaluate(() => chrome.storage.local.set({ semModel: 'test/tiny', nanoFake: true }));
    await setSettings(sw, {
      // „Krieg“ kommt aus der Liste (eigene Schlagwörter deckt nur ein Wunsch auf, siehe unten).
      keywords: [], presets: ['krieg'], display: 'blur', learn: false, revealHold: false,
      semantic: true, semanticVeto: true, nanoCheck: true, wishNo: [], wishYes: [],
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('Seitenfehler:', e));

    await step('Grenzfall: Chrome-Modell hält „Krieg und Konzert“ für harmlos → wieder scharf', async () => {
      await page.goto(srv.base + '/nano.html');
      await page.waitForFunction(() => document.querySelector('#n-konzert').dataset.sfNano === 'harmlos', null, { timeout: 20000 });
      assert.equal(await blurred(page, '#n-konzert'), false);
      // Foto im freigegebenen Artikel: wird neu geprüft und danach scharf, nicht dauerhaft „in Prüfung“
      const state = await page.waitForFunction(() => {
        const img = document.querySelector('#n-bild');
        return ['ok', 'small'].includes(img.dataset.sf) && !img.closest('[data-sf-hit]') && img.dataset.sf;
      }, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(async () => page.evaluate(() => {
        const img = document.querySelector('#n-bild');
        return 'hängt: data-sf=' + img.dataset.sf + ' hit=' + (img.closest('[data-sf-hit]') ? img.closest('[data-sf-hit]').tagName : '-');
      }));
      assert.ok(state === 'ok' || state === 'small', String(state));
    });

    await step('Grenzfall, den das Modell belastend findet, und eindeutiger Treffer bleiben unscharf', async () => {
      await page.waitForTimeout(1500);
      assert.equal(await blurred(page, '#n-theater'), true);
      assert.equal(await blurred(page, '#n-klar'), true);
    });

    await step('Bild mit Schrift-Treffer, das die zweite Meinung freigibt, wird auch selbst wieder scharf', async () => {
      const p = await ctx.newPage();
      await p.goto(srv.base + '/nano-bild.html');
      // Schrift im Bild trifft „Krieg“ (Liste) → unscharf; Grenzfall → Ersatzmodell urteilt „harmlos“ (Konzert).
      await p.waitForFunction(() => !!document.querySelector('[data-sf-nano="harmlos"]'), null, { timeout: 30000 });
      await p.waitForTimeout(300);
      // Bis 1.31.7 blieb das Bild danach im Zustand „Treffer“ per CSS unscharf – ohne Block, an dem das
      // Aufdecken hängt: Man konnte es nicht mehr sichtbar machen (Logo-Leiste auf einer Vereinsseite).
      const z = await p.evaluate(() => { const i = document.querySelector('#nb-bild'); return { sf: i.dataset.sf, filter: getComputedStyle(i).filter, treffer: !!i.closest('[data-sf-hit]') }; });
      assert.deepEqual(z, { sf: 'ok', filter: 'none', treffer: false });
      await p.close();
    });

    await step('Chrome-Modell: Urteile werden gemerkt, die Sitzung wird wiederverwendet', async () => {
      const r = await sw.evaluate(async () => {
        const t = () => performance.now();
        const texts = ['Krieg und Konzert am See', 'Krieg und Theater am See'];
        const a = await nanoJudge(texts);
        let t0 = t();
        const b = await nanoJudge(['Krieg und Oper statt Konzert']); // neuer Text: Modell rechnet, Sitzung besteht schon
        const neu = t() - t0;
        t0 = t();
        const c = await nanoJudge(texts); // schon beurteilt
        const wieder = t() - t0;
        const d = await nanoJudge(['12 Postings Krieg und Konzert am See']); // nur der Postingzähler ist anders
        return { a, b, c, d, neu, wieder };
      });
      assert.deepEqual(r.a.harmless, [true, false]);
      assert.deepEqual(r.c.harmless, [true, false]);
      assert.equal(r.c.cached, 2, 'zweite Anfrage wurde neu berechnet');
      // Fürs Aufdeck-Protokoll: je Text, ob das Urteil aus dem Speicher kam (seit 1.31.6)
      assert.deepEqual(r.a.fromCache, [false, false]);
      assert.deepEqual(r.c.fromCache, [true, true]);
      assert.equal(r.d.cached, 1, 'Postingzähler führt zu neuer Berechnung');
      assert.ok(r.wieder < 80, `gemerktes Urteil nach ${Math.round(r.wieder)} ms`);
      // Ersatzmodell: Sitzung anlegen 400 ms, Urteil 100 ms. Bis 1.31.0 wurde für jede Anfrage eine angelegt.
      assert.ok(r.neu < 350, `neues Urteil nach ${Math.round(r.neu)} ms`);
    });

    await step('Chrome-Modell: Urteile wirken einzeln, nicht erst mit dem ganzen Paket', async () => {
      await sw.evaluate(async () => { await chrome.storage.local.remove('nanoCache'); nanoCache = null; });
      const p = await ctx.newPage();
      await p.addInitScript(() => {
        window.__nanoAt = {};
        new MutationObserver((recs) => {
          for (const r of recs) if (r.target.dataset.sfNano && !window.__nanoAt[r.target.id]) window.__nanoAt[r.target.id] = performance.now();
        }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-sf-nano'] });
      });
      await p.goto(srv.base + '/nano.html');
      await p.waitForFunction(() => window.__nanoAt['n-konzert2'] && window.__nanoAt['n-konzert3'], null, { timeout: 20000 });
      const at = await p.evaluate(() => window.__nanoAt);
      // Zwischen zwei Urteilen liegt mindestens eines (100 ms). Bis 1.31.0 kamen alle nach dem ersten
      // gemeinsam in ein Paket und wurden gleichzeitig sichtbar.
      assert.ok(Math.abs(at['n-konzert3'] - at['n-konzert2']) >= 60, JSON.stringify(at));
      await p.close();
    });

    await step('Zweite Meinung abgeschaltet → Grenzfall bleibt unscharf', async () => {
      await setSettings(sw, { nanoCheck: false });
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#n-konzert').classList.contains('sf-blurred'));
      await page.waitForTimeout(2500);
      assert.equal(await blurred(page, '#n-konzert'), true);
      await setSettings(sw, { nanoCheck: true });
    });

    await step('Wunsch „will ich nicht sehen“ in eigenen Worten → Artikel ohne Schlagwort unscharf', async () => {
      assert.equal(await blurred(page, '#n-wohnen'), false);
      await setSettings(sw, { wishNo: ['Wohnungen und Mieten'] });
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#n-wohnen').classList.contains('sf-blurred'), null, { timeout: 15000 });
    });

    await step('Wunsch „will ich trotzdem sehen“ → passender Treffer wird wieder scharf', async () => {
      await setSettings(sw, { wishNo: [], wishYes: ['Krieg und Theater'] });
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#n-theater').dataset.sfVeto !== undefined, null, { timeout: 15000 });
      assert.equal(await blurred(page, '#n-theater'), false);
      assert.equal(await blurred(page, '#n-klar'), true);
      await setSettings(sw, { wishYes: [] });
    });

    await step('Eigenes Schlagwort: Gemini Nano deckt nicht auf, ein Wunsch „will ich trotzdem sehen“ schon', async () => {
      await setSettings(sw, { keywords: ['Krieg'], wishNo: [], wishYes: [] });
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#n-konzert').classList.contains('sf-blurred'), null, { timeout: 15000 });
      await page.waitForTimeout(2500);
      assert.equal(await blurred(page, '#n-konzert'), true, 'Gemini Nano hat ein eigenes Schlagwort aufgedeckt');
      await setSettings(sw, { wishYes: ['Krieg und Theater'] });
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#n-theater').dataset.sfVeto !== undefined, null, { timeout: 15000 });
      assert.equal(await blurred(page, '#n-theater'), false);
      await setSettings(sw, { keywords: [], wishYes: [] });
    });

    await step('Einstellungsseite: Wünsche speichern, Status des Chrome-Modells', async () => {
      const opt = await ctx.newPage();
      await opt.goto(`chrome-extension://${extId}/options.html#themen`);
      await opt.waitForFunction(() => /bereit/.test(document.getElementById('nanoStatus').textContent));
      await opt.fill('#wishNo', 'Streit im Wahlkampf');
      await opt.locator('#wishNo').blur();
      await opt.waitForFunction(() => /Gespeichert/.test(document.getElementById('status').textContent));
      const s = await sw.evaluate(() => SFSettings.load());
      assert.deepEqual(s.wishNo, ['Streit im Wahlkampf']);
      await opt.close();
    });

    await step('Assistent: Vorschlag anzeigen (nur gültige Änderungen), Übernehmen setzt sie', async () => {
      const opt = await ctx.newPage();
      await opt.goto(`chrome-extension://${extId}/options.html#themen`);
      await opt.waitForSelector('#assistBox:not([hidden])');
      await opt.fill('#assistInput', 'Fußball soll nie unscharf sein, außer bei Gewalt im Stadion. Und keine Tierquälerei.');
      await opt.click('#assistGo');
      await opt.waitForSelector('#assistPreview:not([hidden])');
      const items = await opt.$$eval('#assistChanges li', (l) => l.map((x) => x.textContent));
      assert.ok(items.some((t) => /Nie ausblenden: „Fußball“/.test(t)), items.join(' | '));
      assert.ok(items.some((t) => /Will ich nicht sehen: „Gewalt im Stadion“/.test(t)));
      assert.ok(items.some((t) => /Listen einschalten: Tierleid/.test(t)), items.join(' | '));
      assert.ok(!items.some((t) => /gibtsnicht|nichtvorhanden/.test(t)), 'ungültige Felder gefiltert');
      await opt.click('#assistApply');
      await opt.waitForFunction(() => /Übernommen/.test(document.getElementById('status').textContent));
      const s = await sw.evaluate(() => SFSettings.load());
      assert.ok(s.allow.includes('Fußball'));
      assert.ok(s.wishNo.includes('Gewalt im Stadion') && s.wishNo.includes('Streit im Wahlkampf'));
      assert.ok(s.presets.includes('tierleid') && s.presets.includes('krieg'));
      assert.equal(await opt.inputValue('#allow'), 'Fußball');
      await opt.close();
    });

    await step('Ohne Chrome-Modell: Assistent verborgen, Hinweis statt Fehler', async () => {
      const opt = await ctx.newPage();
      await opt.addInitScript(() => { delete globalThis.LanguageModel; Object.defineProperty(globalThis, 'LanguageModel', { value: undefined }); });
      await opt.goto(`chrome-extension://${extId}/options.html#themen`);
      await opt.waitForFunction(() => /kein eingebautes Modell/.test(document.getElementById('nanoStatus').textContent));
      assert.equal(await opt.isHidden('#assistBox'), true);
      await opt.close();
    });
    await step('Chrome-Modell anhalten/entfernen: Knopf öffnet die passende Chrome-Einstellung', async () => {
      const opt = await ctx.newPage();
      await opt.goto(`chrome-extension://${extId}/options.html#themen`);
      await opt.click('#nanoManage summary');
      const tab = ctx.waitForEvent('page', { timeout: 5000 });
      await opt.click('#nanoFlags');
      const flags = await tab;
      await flags.waitForLoadState().catch(() => {});
      assert.match(flags.url(), /^chrome:\/\/flags\/#optimization-guide-on-device-model/);
      await flags.close();
      await opt.close();
    });
  } finally {
    await close();
    srv.close();
  }
  const ok = results.filter(Boolean).length;
  console.log(`\n${ok}/${results.length} Tests zu Wünschen und Chrome-Modell bestanden.`);
  process.exit(ok === results.length ? 0 : 1);
}

main();
