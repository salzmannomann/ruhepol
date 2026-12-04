/*
 * Content-Script: Text- und Bildfilter.
 * Läuft ab document_start, damit neue Bilder sofort unscharf gestellt werden können.
 */
(function () {
  'use strict';

  if (window.__schlagwortfilter) return;
  window.__schlagwortfilter = true;

  const { compile } = globalThis.SFMatch;
  const S = globalThis.SFSettings;
  const L = globalThis.SFLearn;

  const ATTRS = ['alt', 'title', 'aria-label'];
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'TEMPLATE', 'SVG', 'CODE', 'PRE', 'HEAD', 'TITLE', 'META', 'LINK']);
  const PRIMARY_BLOCKS = 'article, li, figure';
  const IDLE_BUDGET_MS = 8;
  const OBSERVER_THROTTLE_MS = 100;
  const OCR_MARGIN = '1200px'; // vorausschauend prüfen, damit Bilder beim Hinscrollen schon fertig sind
  // Schlagwort-Treffer zeigen, wenn das Modell sehr sicher "will ich sehen" sagt. Früher 20 % bei
  // 2 bekannten Wörtern – in Simulationen ließ das mit vielen Bewertungen belastende Meldungen
  // durch (Standard-Nutzer nach 100 Bewertungen: 36 statt 52 von 56 erkannt).
  const LEARN_KEEP = 0.05;
  const LEARN_KEEP_KNOWN = 4;
  const LEARN_CANDIDATES = 'article, li, figure, h1, h2, h3, h4';
  const OWN_CLASSES = ['sf-placeholder', 'sf-feedback', 'sf-toast'];
  const HOLD_MS = 2000;
  // Elemente, die typischerweise Hintergrundbilder tragen; Textauszeichnung (b, i, em …) nicht.
  const BG_TAGS = new Set(['DIV', 'A', 'SPAN', 'FIGURE', 'SECTION', 'HEADER', 'ARTICLE', 'LI', 'PICTURE', 'ASIDE', 'VIDEO']);
  const OBSERVE_OPTS = {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['src', 'srcset', 'alt', 'title', 'aria-label', 'style', 'poster'],
  };
  // Regeln für offene Shadow-Roots (content.css wirkt dort nicht). Nur positive Selektoren,
  // damit nach dem Abschalten nichts unscharf bleibt.
  const SHADOW_CSS = `
    .sf-hidden, .sf-hidden-ph { display: none !important; }
    .sf-blurred { cursor: pointer !important; user-select: none !important; }
    .sf-blurred:not(:is(.sf-blurred, .sf-pre) *), .sf-pre:not(:is(.sf-blurred, .sf-pre) *) { filter: blur(14px) !important; }
    :is(img[data-sf="wait"], img[data-sf="pending"], img[data-sf="err"],
    [data-sf-bg="pending"], [data-sf-bg="err"]):not(:is(.sf-blurred, .sf-pre) *) { filter: blur(14px) !important; }
    .sf-placeholder { display: block !important; margin: 6px 0 !important; padding: 8px 12px !important;
      border: 1px dashed #9a9a9a !important; border-radius: 6px !important; background: #f3f3f3 !important;
      color: #444 !important; font: 14px/1.4 system-ui, sans-serif !important; cursor: pointer !important; }
    .sf-pick { outline: 3px dashed #3d5afe !important; outline-offset: 2px !important; }`;

  // Auf Nicht-Nachrichtenseiten nur fertige Treffer und Fehler unscharf (siehe content.css).
  const SHADOW_CSS_CALM = SHADOW_CSS.replace(
    ':is(img[data-sf="wait"], img[data-sf="pending"], img[data-sf="err"],\n    [data-sf-bg="pending"], [data-sf-bg="err"])',
    ':is(img[data-sf="hit"], img[data-sf="err"], [data-sf-bg="err"])');

  let settings = null;
  let calmSite = false; // Nicht-Nachrichtenseite: Bilder sofort zeigen (lib/sitekind.js)
  let calmAuto = false; // … und zwar nur durch die automatische Einstufung (siehe unten)
  let autoKinds = {}; // automatische Einstufung unbekannter Seiten: {host: 'calm' | 'news'}
  let matcher = null;
  let mildMatcher = null;
  let ownMatcher = null; // nur die eigenen Schlagwörter (nur Wünsche dürfen sie aufdecken) // nur die milden Vorschlagslisten (Wirtschaft, Krise & Skandal)
  let strongMatcher = null; // alles andere inkl. eigener Schlagwörter
  let active = false;
  let generation = 0; // erhöht sich bei jedem Neustart; alte OCR-Antworten werden verworfen

  const hitBlocks = new Set();
  const pendingRoots = new Set();
  const pendingAttrs = new Set(); // Elemente, bei denen sich nur alt/title/aria-label geändert hat
  let idleHandle = null;
  let activeWalker = null;
  let observer = null;
  let io = null;
  let mutationTimer = null;
  const mutationBuffer = [];

  let model = null; // Lernmodell (aus chrome.storage.local)
  let clearedBlocks = new WeakSet(); // vom Lernfilter freigegeben
  let weakChecked = new WeakSet(); // Artikel-Absätze mit nur einem milden Treffer, schon geprüft
  let scoredBlocks = new WeakSet(); // vom Lernfilter schon bewertet
  const learnCandidates = new Set();
  let learnHandle = null;
  let lastCtxTarget = null;
  const shadowRoots = new Set(); // beobachtete offene Shadow-Roots
  const bgQueue = new Set(); // Elemente, deren Hintergrundbild noch geprüft wird
  let bgHandle = null;
  let shadowSheet = null;
  let zoneRules = []; // Bereichsregeln für diese Seite

  /* ---------------- Feste Bedienoberfläche ---------------- */

  // Knöpfe, Menüs und Navigation sind keine Meldungen („KI-Modus“ bei Google, Menüpunkt „Klima“).
  const UI_MENUS = 'nav, [role="navigation"], [role="menubar"], [role="menu"], [role="tablist"], [role="toolbar"]';
  const UI_CONTROLS = 'button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], ' +
    '[role="menuitemcheckbox"], [role="option"], [role="switch"], [role="search"], label, ' + UI_MENUS;
  // Kopf- und Fußbereich der Seite. Ein <header> innerhalb eines Artikels gehört zum Inhalt
  // (derStandard: Überschrift und Vorspann jedes Teasers stehen in einem <header>).
  const PAGE_BARS = 'header, footer, [role="banner"], [role="contentinfo"]';
  const UI_MAX_WORDS = 6;

  /**
   * Liegt der Treffer in fester Bedienoberfläche statt in einem Inhalt? Nur bei kurzen Texten:
   * Teaser in Aufklapp-Menüs oder ein Eilmeldungs-Band im Seitenkopf bleiben gefiltert.
   */
  function isPageChrome(el, block) {
    const node = el && el.nodeType === 1 ? el : block;
    if (!node || !node.closest) return false;
    // Nur sichtbare Wörter: Unsichtbare Hinweise für Bildschirmleser und Bildbeschreibungen machten
    // aus Knöpfen wie Amazons „Rufus“ (dahinter „… KI-Shopping-Assistent …“) sonst einen Inhalt.
    const words = visibleWords(block, TOPIC_BAR_MAX_WORDS + 1);
    // Leiste aus kurzen Links auf Themen- und Rubrikseiten („Aktuelle Themen: SPÖ, Teuerung“,
    // „Erderwärmung“, Menü „Club Shop Trauerportal“) – Navigation, keine Meldung.
    if (node.tagName !== 'IMG' && isTopicLinkBar(block, words)) return true;
    // Navigation der Seite (nicht im Artikel): Inhalt nur, wenn ein Link auf eine einzelne Meldung
    // dabei ist (Teaser im Menü). Sonst Bedienoberfläche, auch bei viel Text – amazon.de hält dort
    // ein eingeklapptes Chatfenster („Rufus AI …“) bereit, das die ganze Leiste unscharf machte.
    const menu = node.closest(UI_MENUS);
    if (menu && !menu.closest('article, [role="article"], main, [role="main"]') && node.tagName !== 'IMG') {
      const own = node.closest('a[href]');
      const links = own ? [own] : [...block.querySelectorAll('a[href]')];
      return !links.some(looksLikeArticleLink);
    }
    if (words > UI_MAX_WORDS) return false;
    // Überschriften sind Inhalt, auch als „Knopf“ (orf.at: Video-Titel sind <a role="button"> in <h3>).
    if (node.closest('h1, h2, h3, h4, h5, h6') || block.matches('h1, h2, h3, h4') || block.querySelector('h1, h2, h3, h4')) return false;
    if (node.closest(UI_CONTROLS)) return true;
    // Bilder nur in Knöpfen und Menüs (Symbole); ein Aufmacherbild im Seitenkopf ist Inhalt.
    if (node.tagName === 'IMG') return false;
    const bar = node.closest(PAGE_BARS);
    if (!bar || bar.closest('article, [role="article"]')) return false;
    const a = node.closest('a[href]') || block.querySelector('a[href]');
    return !(a && looksLikeArticleLink(a));
  }

  /** Zahl der sichtbaren Wörter im Block (höchstens max): Text, dessen Element mehr als 1×1 px groß ist. */
  function visibleWords(block, max) {
    let n = 0;
    const sizes = new Map();
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode: (t) => (t.parentElement && SKIP_TAGS.has(t.parentElement.tagName.toUpperCase())
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let t; (t = walker.nextNode());) {
      const w = t.nodeValue.split(/\s+/).filter(Boolean).length;
      if (!w) continue;
      const el = t.parentElement;
      let shown = sizes.get(el);
      if (shown === undefined) {
        const r = el.getBoundingClientRect();
        // Unscharf gestellte Blöcke bleiben messbar; nur display:none und 1×1-„sr-only“ fallen weg.
        shown = r.width > 1 && r.height > 1;
        sizes.set(el, shown);
      }
      if (shown) n += w;
      if (n >= max) return n;
    }
    return n;
  }

  const TOPIC_BAR_MAX_WORDS = 15;
  const TOPIC_LINK_MAX_WORDS = 4;

  /** Block besteht (fast) nur aus kurzen Links, und keiner davon führt zu einer einzelnen Meldung. */
  function isTopicLinkBar(block, words) {
    if (!words || words > TOPIC_BAR_MAX_WORDS) return false;
    if (block.matches('h1, h2, h3, h4, h5, h6') || block.querySelector('h1, h2, h3, h4, h5, h6') || block.closest('h1, h2, h3, h4, h5, h6')) return false;
    const links = [...block.querySelectorAll('a[href]')];
    const own = block.closest('a[href]');
    if (own) links.push(own);
    if (!links.length) return false;
    let linkWords = 0;
    for (const a of links) {
      const n = (a.textContent || '').trim().split(/\s+/).filter(Boolean).length;
      if (n > TOPIC_LINK_MAX_WORDS || looksLikeArticleLink(a)) return false;
      linkWords += n;
    }
    // Höchstens eine kurze Überschrift wie „Aktuelle Themen“ außerhalb der Links.
    return own ? true : words - linkWords <= 3;
  }

  /** Link auf eine einzelne Meldung (Artikelnummer, langer Titel in der Adresse), nicht auf eine Rubrik. */
  function looksLikeArticleLink(a) {
    try {
      const u = new URL(a.href, location.href);
      const segs = u.pathname.split('/').filter(Boolean);
      const last = segs[segs.length - 1] || '';
      return /\d{5,}/.test(u.pathname) ||
        segs.some((seg) => seg.length > 30) ||
        /-\d+(\.s?html?)?$/.test(last) || // tagesschau.de: /panama-erdbeben-102.html
        (/\.s?html?$/.test(last) && (last.match(/-/g) || []).length >= 2) ||
        /^[a-z]-[0-9a-f]{6,}/.test(last) || // spiegel.de: …-a-1a2b3c4d
        segs.some((seg) => seg.length >= 10 && !seg.includes('-') && /[a-z]/i.test(seg) && /\d{3,}|(?:\d\D*){6,}/.test(seg)); // krone.at: /das-freie-wort/6ac9870a3e8ab3777f01bc32
    } catch (_) {
      return false;
    }
  }

  /* ---------------- Bewusst geöffnete Artikel ---------------- */

  // Automatische Gründe; was die Person selbst gesperrt hat (👎, Bereiche), gilt weiter.
  const AUTO_WHY = new Set(['text', 'bildtext', 'ocr', 'ki', 'gelernt']);
  let trustedPage = false;
  let articleRoot = null;

  /** Klick (auch Mittelklick, Strg-Klick, „In neuem Tab öffnen“) auf einen sichtbaren Link merken. */
  function onLinkIntent(ev) {
    if (!active || !settings || !settings.trustOpened) return;
    if (ev.type === 'click' && ev.button !== 0) return;
    if (ev.type === 'auxclick' && ev.button !== 1) return;
    const path = ev.composedPath ? ev.composedPath() : [ev.target];
    let a = path.find((n) => n && n.tagName === 'A' && n.href);
    if (!a) {
      // Teaser-Karten, bei denen die Überschrift nicht im Link steht (z. B. derStandard: ein Link
      // liegt über der ganzen Karte bzw. die Karte navigiert per Skript): Hauptlink der Karte.
      const t = path.find((n) => n && n.nodeType === 1);
      const card = t && t.closest && t.closest('article, li');
      a = card && card.querySelector('a[href]');
    }
    if (!a || !/^https?:/i.test(a.href)) return;
    if (closestDeep(a, '[data-sf-hit], .sf-placeholder')) return; // unscharf/ausgeblendet: nicht bewusst gewählt
    // Links auf Startseite oder Rubrik (Logo, „News“, „/wirtschaft/“) öffnen keinen Artikel; die
    // orf.at-Startseite galt sonst als „bewusst geöffneter Artikel“ und war danach aufgedeckt.
    if (isOverviewLink(a)) return;
    try { chrome.runtime.sendMessage({ type: 'trustLink', url: a.href }).catch(() => {}); } catch (_) { /* neu geladen */ }
  }

  /** Startseite oder einfache Rubrik („/“, „/news“, „/wirtschaft/“), keine einzelne Meldung. */
  function isOverviewLink(a) {
    try {
      const path = new URL(a.href, location.href).pathname;
      return path === '/' || /^\/[a-zäöüß-]{1,24}\/?$/i.test(path);
    } catch (_) {
      return false;
    }
  }

  const LINKED_HEADINGS = 'a h1, a h2, a h3, a h4, h1 a, h2 a, h3 a, h4 a';
  const OVERVIEW_MIN_TEASERS = 5;
  const ARTICLE_MIN_PARAS = 3;    // so viele lange Absätze nebeneinander sind Fließtext eines Artikels
  const ARTICLE_PARA_CHARS = 120;
  const TRUST_AREA_RECHECK_MS = 500;
  let articleRootAt = -1e9;       // wann der Artikelbereich zuletzt bestimmt wurde
  let articleRootFinal = false;   // an der fertig geladenen Seite bestimmt
  let articleHead = null;         // Hauptüberschrift des Artikels
  let articleWhy = {};            // fürs Protokoll: woran die Erkennung des Artikelbereichs hing

  /**
   * Fließtext: mehrere lange Absätze im selben Elternelement. Auf Übersichtsseiten hat jeder Teaser höchstens
   * einen Anreißer-Absatz in seiner eigenen Karte; Absätze in Teaser-Karten, Links und Randspalten zählen nicht.
   */
  function hasBodyText(root) {
    const perParent = new Map();
    for (const p of root.getElementsByTagName('p')) {
      if (p.textContent.trim().length < ARTICLE_PARA_CHARS) continue;
      if (p.closest('a, aside, nav, footer, [role="complementary"]')) continue;
      const card = p.closest('article, li');
      if (card && card !== root && root.contains(card) && card.querySelector(LINKED_HEADINGS)) continue;
      const n = (perParent.get(p.parentElement) || 0) + 1;
      if (n >= ARTICLE_MIN_PARAS) return true;
      perParent.set(p.parentElement, n);
    }
    return false;
  }

  /** Artikelbereich: Container der Hauptüberschrift (article/main) bzw. Vorfahr mit Fließtext. */
  function trustArea() {
    // Ergebnis behalten; solange die Seite noch lädt (oder kein Artikel gefunden ist), aber höchstens
    // alle 500 ms neu bestimmen: Vorher entschied der Zufall, ob die Teaser am Artikelende schon geladen waren.
    const fresh = performance.now() - articleRootAt < TRUST_AREA_RECHECK_MS;
    if (articleRoot ? articleRoot.isConnected && (articleRootFinal || fresh) : fresh) return articleRoot;
    articleRootAt = performance.now();
    articleRootFinal = document.readyState === 'complete';
    articleRoot = articleHead = null;
    articleWhy = { h1: false, bereich: null, verlinkteUeberschriften: 0, fliesstext: false };
    const h1 = [...document.getElementsByTagName('h1')].find((h) => h.textContent.trim().length > 10);
    if (!h1) return null;
    articleHead = h1;
    articleWhy.h1 = true;
    let root = h1.closest('article, main, [role="main"]');
    if (!root) {
      for (let cur = h1.parentElement, i = 0; cur && cur !== document.body && i < 6; cur = cur.parentElement, i++) {
        if (cur.getElementsByTagName('p').length >= 3) { root = cur; break; }
      }
    }
    // Übersichtsseite (viele verlinkte Überschriften, z. B. orf.at mit <h1> im Aufmacher): kein Artikel.
    // Ein Artikel mit Fließtext bleibt einer, auch wenn in ihm Teaser stehen („Lesen Sie auch“, „Mehr aus
    // dem Ressort“): nachrichten.at hat davon fünf im <article>, dort galt bis 1.31.1 kein Artikel als geöffnet.
    if (root) {
      const linked = root.querySelectorAll(LINKED_HEADINGS).length;
      const body = linked >= OVERVIEW_MIN_TEASERS ? hasBodyText(root) : null; // null: nicht gebraucht
      articleWhy = { h1: true, bereich: root.tagName.toLowerCase(), verlinkteUeberschriften: linked, fliesstext: body };
      if (linked >= OVERVIEW_MIN_TEASERS && !body) root = null;
    }
    articleRoot = root;
    return root;
  }

  const LIGHTBOX = 'dialog, [role="dialog"], [aria-modal="true"], [class*="lightbox" i], .pswp, .fancybox__container';

  /** Liegt der Block im Artikel selbst (nicht in Teaser-Leisten, Navigation, Fußzeile)? */
  function inTrustedArea(block) {
    if (!trustedPage || !settings.trustOpened || !block) return false;
    const root = trustArea();
    if (!root) return false;
    // Großansicht eines Artikelbilds: Bildergalerien legen sie direkt unter <body> ab (derStandard:
    // im Aufdeck-Protokoll wurde dort die Bildunterschrift eines bewusst geöffneten Artikels unscharf).
    if (!root.contains(block)) return !!block.closest(LIGHTBOX);
    if (block.closest('aside, nav, footer, [role="complementary"]')) return false;
    return !inArticleTeaser(block, root);
  }

  /** Teaser im Artikel („Mehr zum Thema“, „Lesen Sie auch“): Karte oder Link mit verlinkter Überschrift. */
  function inArticleTeaser(block, root) {
    if (block === root) return false;
    if (block.matches('article, li, section, div, a') && block.querySelector(LINKED_HEADINGS)) return true;
    // Überschrift oder Text in einem verlinkten Teaser (<a><h3>…</h3></a>) …
    // (nicht die Hauptüberschrift selbst, die manche Seiten auf den eigenen Artikel verlinken)
    const a = block.closest('a');
    if (a && root.contains(a) && !(articleHead && a.contains(articleHead)) &&
        (block.matches('h1, h2, h3, h4') || a.querySelector('h1, h2, h3, h4'))) return true;
    // … oder in einer in den Artikel eingebetteten Teaser-Karte
    const card = block.parentElement && block.parentElement.closest('article, li');
    return !!(card && card !== root && root.contains(card) && card.querySelector(LINKED_HEADINGS));
  }

  /* ---------------- Start / Einstellungen ---------------- */

  async function init() {
    // Nur HTML-Dokumente (keine XML-Ansichten wie RSS/Sitemaps: dort fehlen style und dataset).
    if (!(document.documentElement instanceof HTMLElement)) return;
    // Winzige eingebettete Rahmen (Werbe- und Zählrahmen) erst einrichten, wenn sie sichtbar groß
    // werden: Dort ist nichts zu sehen, das Einrichten kostete auf derStandard (rund 45 Rahmen)
    // aber 0,6–0,8 s Rechenzeit je Seitenaufruf. Die Größe meldet ein ResizeObserver nach dem
    // ohnehin fälligen Vermessen und vor dem Zeichnen. Sie gleich beim Start abzufragen (1.30.6),
    // zwang die halb geladene Seite zum Neuvermessen (52 ms je Seitenaufruf).
    if (window !== window.top) {
      document.documentElement.classList.add('sf-boot'); // Bilder bis dahin vorsorglich unscharf
      await new Promise((resolve) => {
        const ro = new ResizeObserver(() => { if (!tinyFrame()) { ro.disconnect(); resolve(); } });
        ro.observe(document.documentElement);
      });
    }
    // Bis die Einstellungen geladen sind, Bilder schon unscharf (sonst blitzen sie kurz auf).
    // apply() hebt das gleich wieder auf; Sicherheitsnetz, falls etwas hängt.
    document.documentElement.classList.add('sf-boot');
    bootTimer = setTimeout(endBoot, BOOT_MAX_MS);
    const [s, local] = await Promise.all([S.load(), chrome.storage.local.get(['model', 'autoKinds', 'sampleAll'])]);
    settings = s;
    model = local.model || null;
    autoKinds = local.autoKinds || {};
    // Stichprobe nur auf etwa jeder fünften Seite (sampleAll: jede, nur für Tests und Messungen)
    samplePage = !!local.sampleAll || Math.random() < SAMPLE_PAGE_SHARE;
    for (const type of ['click', 'auxclick', 'contextmenu']) document.addEventListener(type, onLinkIntent, true);
    // Sofort filtern – nicht erst auf den Hintergrund warten (der muss oft erst aufwachen, und so
    // lange blitzten Teaser kurz auf). Über einen sichtbaren Teaser geöffnet? Dann werden
    // automatische Treffer im Artikel danach wieder aufgedeckt (nur Hauptseite).
    apply();
    if (settings.trustOpened && window === window.top) {
      withTimeout(chrome.runtime.sendMessage({ type: 'isTrusted', url: location.href }), 3000).then((r) => {
        if (!(r && r.trusted) || !active) return;
        trustedPage = true;
        const freeArticle = () => {
          for (const b of [...hitBlocks]) if (AUTO_WHY.has(b.dataset.sfWhy) && inTrustedArea(b)) { logAuto(b, 'geoeffneter-artikel'); unhide(b); }
          reportCount();
        };
        freeArticle();
        // Der Artikelbereich steht manchmal erst fest, wenn der Text geladen ist: dann noch einmal nachsehen.
        if (document.readyState !== 'complete') window.addEventListener('load', () => setTimeout(freeArticle, TRUST_AREA_RECHECK_MS + 50), { once: true });
        // Fürs Protokoll festhalten, ob auf der fertig geladenen Seite ein Artikelbereich erkannt wurde.
        const note = () => setTimeout(logTrustArea, TRUST_AREA_RECHECK_MS + 1000);
        if (document.readyState === 'complete') note(); else window.addEventListener('load', note, { once: true });
      }).catch(() => { /* dann normal filtern */ });
    }
    // Sprachmodell und Bezugstexte schon laden, während die Seite noch aufbaut.
    if (active && semanticOn()) chrome.runtime.sendMessage({ type: 'semWarm' }).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.autoKinds) {
        // Andere Seite (oder anderer Tab) hat eine Seite automatisch eingestuft.
        const h = S.normalizeHost(location.hostname);
        const before = autoKinds[h];
        autoKinds = changes.autoKinds.newValue || {};
        if (autoKinds[h] !== before && settings) apply();
      }
      if (!changes.model) return;
      const wasHiding = learningHides();
      model = changes.model.newValue || null;
      // Modell ist erstmals einsatzbereit (oder nicht mehr): neu starten, sonst nur weiterverwenden.
      if (learningHides() !== wasHiding) apply();
    });
    document.addEventListener('contextmenu', (e) => { lastCtxTarget = e.target; }, true);
    // Protokoll nicht verlieren, wenn der Tab geschlossen oder gewechselt wird.
    const logPending_ = () => logTimer || logPending.length || logReasons.length || samplePending();
    document.addEventListener('visibilitychange', () => { if (document.hidden && logPending_()) flushLog(true); });
    window.addEventListener('pagehide', () => { if (logPending_()) flushLog(true); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (!S.KEYS.some((k) => k in changes)) return;
      S.load().then((s) => {
        settings = s;
        apply();
      });
    });
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === 'getFrameCount') sendResponse({ n: hitBlocks.size });
      if (msg && msg.type === 'ctx') onContextAction(msg.action);
      if (msg && msg.type === 'toast' && msg.text) toast(String(msg.text));
      return false;
    });
  }

  const TINY_FRAME_PX = 50;
  function tinyFrame() {
    return innerWidth < TINY_FRAME_PX || innerHeight < TINY_FRAME_PX;
  }

  function endBoot() {
    clearTimeout(bootTimer);
    document.documentElement.classList.remove('sf-boot');
  }

  function apply() {
    try { applyNow(); } finally { endBoot(); }
  }

  function applyNow() {
    teardown();
    const host = location.hostname || (window.top !== window ? safeTopHost() : '');
    const keywords = S.allKeywords(settings);
    zoneRules = settings.zones.filter((z) => S.hostInList(location.hostname, [z.host]));
    const shouldRun = S.isActiveOn(settings, host) &&
      (keywords.length > 0 || learningHides() || settings.semantic || zoneRules.length > 0);
    if (!shouldRun) {
      reportCount();
      return;
    }
    // Eingebaute Ausnahmen gelten nur, wenn Vorschlagslisten aktiv sind (eigene Wörter bleiben unberührt).
    const allow = settings.presets.length ? settings.allow.concat(globalThis.SFPresets.ALLOW) : settings.allow;
    const allowRe = settings.presets.length ? globalThis.SFPresets.ALLOW_RE : [];
    const opts = { partial: settings.partial, fuzzy: settings.fuzzy, allow, allowRe };
    matcher = compile(keywords, opts);
    // Für Artikel-Absätze: Treffer aus milden Listen getrennt zählen (siehe checkText).
    const P = globalThis.SFPresets;
    const mildIds = settings.presets.filter((id) => P.MILD_IDS.includes(id));
    mildMatcher = compile(P.termsFor(mildIds), opts);
    strongMatcher = compile(S.ownKeywordForms(settings.keywords).concat(P.termsFor(settings.presets.filter((id) => !mildIds.includes(id)))), opts);
    // Eigene Schlagwörter: nur ein ausdrücklicher Wunsch darf sie wieder aufdecken.
    ownMatcher = compile(S.ownKeywordForms(settings.keywords), opts);
    clearedBlocks = new WeakSet();
    weakChecked = new WeakSet();
    scoredBlocks = new WeakSet();
    active = true;
    generation++;
    document.documentElement.classList.add('sf-active');
    document.documentElement.style.setProperty('--sf-min-w', settings.minWidth + 'px');
    // In eingebetteten Frames zählt die Hauptseite (Werbe-Frames fremder Seiten: deren Host).
    const topHost = window.top !== window ? (safeTopHost() || host) : host;
    const K = globalThis.SFSiteKind;
    const listed = K.hostKind(topHost, settings.siteKinds); // Liste oder eigene Einstufung
    const auto = autoKinds[S.normalizeHost(topHost)];
    calmSite = settings.calmImages && (listed ? listed === 'calm' : auto === 'calm');
    calmAuto = calmSite && !listed;
    document.documentElement.classList.toggle('sf-calm', calmSite);
    if (shadowSheet) shadowSheet.replaceSync(calmSite ? SHADOW_CSS_CALM : SHADOW_CSS);
    scheduleSiteStats();

    io = new IntersectionObserver(onIntersect, { rootMargin: OCR_MARGIN });
    observer = new MutationObserver(onMutations);
    observer.observe(document, OBSERVE_OPTS);
    document.addEventListener('load', onLoadCapture, true);
    document.addEventListener('error', onErrorCapture, true);
    document.addEventListener('pointerdown', onPendingDown, true);
    document.addEventListener('click', onPendingClick, true);
    document.addEventListener(SHADOW_EVENT, onShadowAttached, true);
    window.addEventListener('load', sweepShadowsSoon, { once: true });

    // Bilder sofort markieren, vorhandenen Text gleich prüfen (Rest im Leerlauf).
    startEager();
    enqueue(document.documentElement);
    eagerScan([document.documentElement], EAGER_START_BUDGET_MS);
    scheduleFastLane();
    applyZones();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => { if (active) { enqueue(document.documentElement); applyZones(); } }, { once: true });
    }
    reportCount();
  }

  function learningActive() {
    return !!settings && settings.learn && L.ready(model);
  }

  function learningHides() {
    return learningActive() && settings.learnHide;
  }

  function safeTopHost() {
    try { return window.top.location.hostname; } catch (_) { return ''; }
  }

  function contextGone() {
    try { return !chrome.runtime || !chrome.runtime.id; } catch (_) { return true; }
  }

  function teardown() {
    active = false;
    eagerOpen = false;
    clearTimeout(fastTimer);
    fastTimer = null;
    clearTimeout(statsTimer);
    statsTimer = null;
    clearTimeout(preTimer);
    clearStalePre();
    if (observer) observer.disconnect();
    if (io) io.disconnect();
    if (viewIo) viewIo.disconnect();
    viewIo = null;
    fastOpen = false;
    nearView = new WeakSet();
    viewKnown = new WeakSet();
    viewWatched = new WeakSet();
    observer = io = null;
    clearTimeout(mutationTimer);
    mutationTimer = null;
    mutationBuffer.length = 0;
    pendingRoots.clear();
    pendingAttrs.clear();
    activeWalker = null;
    ocrWaiting.clear();
    learnCandidates.clear();
    semQueue.clear();
    kiHold.clear();
    semInflight.clear();
    semUnavailable = false;
    toneQueue.clear();
    toneUnavailable = false;
    vetoQueue.clear();
    nanoQueue.clear();
    nanoUnavailable = false;
    clearTimeout(vetoTimer);
    vetoTimer = null;
    clearTimeout(toneTimer);
    toneTimer = null;
    bgQueue.clear();
    if (bgHandle) cancelIdle(bgHandle);
    bgHandle = null;
    if (idleHandle) cancelIdle(idleHandle);
    if (learnHandle) cancelIdle(learnHandle);
    idleHandle = learnHandle = null;
    document.removeEventListener('load', onLoadCapture, true);
    document.removeEventListener('error', onErrorCapture, true);
    document.removeEventListener('pointerdown', onPendingDown, true);
    document.removeEventListener('click', onPendingClick, true);
    document.removeEventListener(SHADOW_EVENT, onShadowAttached, true);
    document.documentElement.classList.remove('sf-active', 'sf-calm');
    for (const el of document.querySelectorAll('.sf-placeholder, .sf-feedback')) el.remove();
    cancelHold();
    for (const el of document.querySelectorAll('[data-sf-hit]')) {
      el.classList.remove('sf-hidden', 'sf-blurred', 'sf-hidden-ph');
      el.removeEventListener('click', onBlurClick, true);
      el.removeEventListener('pointerdown', onBlurDown, true);
      delete el.dataset.sfHit;
    }
    hitBlocks.clear();
    for (const el of document.querySelectorAll('img[data-sf], [data-sf-bg]')) {
      delete el.dataset.sf;
      delete el.dataset.sfBg;
      delete el.dataset.sfSrc;
    }
    for (const root of shadowRoots) {
      for (const el of root.querySelectorAll('.sf-placeholder')) el.remove();
      for (const el of root.querySelectorAll('[data-sf-hit]')) {
        el.classList.remove('sf-hidden', 'sf-blurred', 'sf-hidden-ph');
        el.removeEventListener('click', onBlurClick, true);
        el.removeEventListener('pointerdown', onBlurDown, true);
        delete el.dataset.sfHit;
      }
      for (const el of root.querySelectorAll('img[data-sf], [data-sf-bg]')) {
        delete el.dataset.sf;
        delete el.dataset.sfBg;
        delete el.dataset.sfSrc;
      }
      root.removeEventListener('load', onLoadCapture, true);
      root.removeEventListener('error', onErrorCapture, true);
      if (shadowSheet) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((x) => x !== shadowSheet);
    }
    shadowRoots.clear();
    hitBlocks.clear();
  }

  /* ---------------- Shadow-DOM (offene Shadow-Roots) ---------------- */

  /**
   * Wie el.closest(sel), aber über Shadow-Grenzen hinweg: Bei MSN liegt der Text einer Karte in
   * einem Shadow-Bereich innerhalb der (schon unscharfen) Karte.
   */
  function closestDeep(el, sel) {
    for (let n = el; n;) {
      const c = n.closest ? n.closest(sel) : null;
      if (c) return c;
      const root = n.getRootNode ? n.getRootNode() : null;
      n = root && root.host ? root.host : null;
    }
    return null;
  }

  /** Liegt node in block – auch innerhalb von Shadow-Bereichen darin? */
  function containsDeep(block, node) {
    for (let n = node; n;) {
      if (block.contains(n)) return true;
      const root = n.getRootNode ? n.getRootNode() : null;
      n = root && root.host ? root.host : null;
    }
    return false;
  }

  /** Alle Bilder im Block, auch in (beobachteten) Shadow-Bereichen darin. */
  function imagesDeep(block) {
    const out = [...block.querySelectorAll('img')];
    for (const root of shadowRoots) if (containsDeep(block, root.host)) out.push(...root.querySelectorAll('img'));
    return out;
  }

  // Meldung von shadow-hook.js (läuft in der Seite): ein Element hat nachträglich einen
  // offenen Shadow-Bereich bekommen.
  const SHADOW_EVENT = '__ruhepol_shadow';
  function onShadowAttached(ev) {
    const host = ev.composedPath()[0];
    if (host && host.shadowRoot) watchShadow(host.shadowRoot);
  }

  /** Ersatz-Durchgang nach dem Laden: Shadow-Bereiche, die ohne Meldung entstanden sind. */
  function sweepShadowsSoon() {
    for (const ms of [500, 3000]) setTimeout(() => { if (active) sweepShadows(document); }, ms);
  }
  function sweepShadows(root) {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) {
        if (!shadowRoots.has(el.shadowRoot)) watchShadow(el.shadowRoot);
        sweepShadows(el.shadowRoot);
      }
    }
  }

  function watchShadow(root) {
    if (!active || shadowRoots.has(root)) return;
    shadowRoots.add(root);
    try {
      if (!shadowSheet) {
        shadowSheet = new CSSStyleSheet();
        shadowSheet.replaceSync(calmSite ? SHADOW_CSS_CALM : SHADOW_CSS);
      }
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, shadowSheet];
    } catch (_) { /* ältere Browser */ }
    observer.observe(root, OBSERVE_OPTS);
    // load/error steigen nicht aus dem Shadow-DOM auf: dort eigene Listener.
    root.addEventListener('load', onLoadCapture, true);
    root.addEventListener('error', onErrorCapture, true);
    enqueue(root);
  }

  /* ---------------- Planung (requestIdleCallback, gedrosselter Observer) ---------------- */

  const requestIdle = window.requestIdleCallback
    ? (cb) => window.requestIdleCallback(cb, { timeout: 500 })
    : (cb) => setTimeout(() => cb({ timeRemaining: () => IDLE_BUDGET_MS, didTimeout: true }), 16);
  const cancelIdle = window.cancelIdleCallback || clearTimeout;

  /*
   * Neue Inhalte sofort prüfen (gegen kurzes Aufblitzen von Texten): Mutation-Callbacks laufen,
   * bevor der Browser zeichnet. Solange die Seite lädt, mit großzügigem Zeitbudget, danach mit
   * kleinem (nachgeladene Teaser, z. B. der Videobereich auf orf.at); der Rest läuft im Leerlauf.
   */
  const BOOT_MAX_MS = 3000;
  const EAGER_START_BUDGET_MS = 20;
  const EAGER_LOADING_BUDGET_MS = 20;
  const EAGER_BUDGET_MS = 8;
  let bootTimer = null;
  let eagerOpen = false;

  function startEager() { eagerOpen = true; }
  function eagerBudget() { return document.readyState === 'loading' ? EAGER_LOADING_BUDGET_MS : EAGER_BUDGET_MS; }

  /**
   * Knoten sofort prüfen – nur den Text, ohne Layout-Abfragen (die sind beim Laden teuer, weil
   * der Browser dafür die halbfertige Seite neu setzen muss). Bei einem Treffer wird der
   * umgebende Teaser vorsorglich unscharf (sf-pre); die genaue Entscheidung (welcher Block,
   * Ausnahmen, Gegenprüfung) folgt im Leerlauf und hebt die Vorsorge wieder auf.
   */
  const PRE_BLOCKS = 'h1, h2, h3, h4, h5, h6, p, a';
  const PRE_MAX_MS = 3000;
  const preBlurred = new Set();
  let preTimer = null;

  function eagerScan(nodes, budgetMs) {
    if (!active || !matcher) return;
    const start = performance.now();
    for (const node of nodes) {
      if (!node.isConnected) continue;
      if (node.nodeType === 3) { preCheck(node); continue; }
      if (node.nodeType !== 1 && node.nodeType !== 9) continue;
      const walker = scanNode(node);
      if (!walker) continue;
      let n, i = 0;
      while ((n = walker.nextNode())) {
        if (n.nodeType === 3) preCheck(n);
        if (++i % 64 === 0 && performance.now() - start > budgetMs) return;
      }
      if (performance.now() - start > budgetMs) return;
    }
  }

  function preCheck(textNode) {
    const el = textNode.parentElement;
    if (!el || SKIP_TAGS.has(el.tagName.toUpperCase()) || !matcher.find(textNode.nodeValue)) return;
    if (closestDeep(el, '[data-sf-hit], [data-sf-revealed], .sf-pre')) return;
    const para = el.closest('p');
    const pre = (para && para.parentElement && para.parentElement.querySelectorAll(':scope > p').length >= 3 && !inTeaserCard(para) ? para : null) ||
      el.closest('article, li, figure') || linkWithImage(el) || el.closest(PRE_BLOCKS) || el;
    if (pre === document.body || pre === document.documentElement) return;
    pre.classList.add('sf-pre');
    preBlurred.add(pre);
    // Sicherheitsnetz: Vorsorge nie dauerhaft stehen lassen.
    if (!preTimer) preTimer = setTimeout(clearStalePre, PRE_MAX_MS);
  }

  /**
   * Teaser ohne <article>/<li> (orf.at: <a><div><img></div><div><h1>…</h1></div></a>): Die Vorsorge
   * galt bis 1.30.9 nur der Überschrift; das Bild daneben wurde frei, bevor der ganze Teaser unscharf
   * wurde (Aufdeck-Protokoll: „spät“ bei Schlagwort-Treffern auf orf.at). Jetzt der Link samt Bild.
   */
  function linkWithImage(el) {
    const a = el.closest('a[href]');
    return a && a.getElementsByTagName('img').length ? a : null;
  }

  /*
   * Sichtbare Änderungen gebündelt: Unscharf-Klassen wirken über „:not(:is(.sf-blurred, .sf-pre) *)“ auf den
   * ganzen Teilbaum. Setzt man sie sofort, muss der Browser bei der nächsten Größenabfrage (blockOk für den
   * nächsten Treffer) die Stile neu berechnen – gemessen 25–40 Mal je Seitenaufruf, 30–100 ms. Stattdessen
   * werden sie gesammelt und am Ende des Arbeitsschritts gesetzt, spätestens gleich nach der laufenden Aufgabe
   * (Mikrotask) und damit immer, bevor der Browser das nächste Bild zeichnet.
   */
  const visualQueue = []; // abwechselnd: Element, Klasse, true = setzen / false = Vorsorge aufheben
  function classSoon(el, cls, add) {
    visualQueue.push(el, cls, add);
    if (visualQueue.length === 3) queueMicrotask(flushVisual);
  }

  function flushVisual() {
    if (blockOkCache.size) blockOkCache.clear();
    if (!visualQueue.length) return;
    const q = visualQueue.splice(0);
    for (let i = 0; i < q.length; i += 3) {
      const el = q[i];
      if (q[i + 2]) {
        if (el.dataset.sfHit) el.classList.add(q[i + 1]); // inzwischen wieder aufgedeckt: nichts setzen
      } else if (!preBlurred.has(el)) { // nicht inzwischen neu vorsorglich unscharf gestellt
        el.classList.remove(q[i + 1]);
        showAfterPre(el);
      }
    }
  }

  /** Genaue Entscheidung für diesen Text ist gefallen: Vorsorge des umgebenden Blocks aufheben. */
  function endPre(el) {
    const pre = el && el.closest('.sf-pre');
    if (!pre || !preBlurred.has(pre)) return; // schon aufgehoben, die Klasse fällt gleich
    preBlurred.delete(pre);
    classSoon(pre, 'sf-pre', false);
  }

  function clearStalePre() {
    preTimer = null;
    flushVisual();
    for (const p of preBlurred) { p.classList.remove('sf-pre'); showAfterPre(p); }
    preBlurred.clear();
  }

  /**
   * Nur fürs Protokoll: Bilder, die unter der Vorsorge fertig geprüft wurden, sind erst jetzt scharf
   * zu sehen – und nur, wenn der Teaser nicht gerade endgültig unscharf wurde. Bis 1.30.9 galt ein
   * solches Bild als „schon scharf“ und der Treffer als „spät“ (nachgemessen 4–5 von 11–12 Einträgen).
   */
  function showAfterPre(pre) {
    if (!logOn()) return;
    const now = performance.now();
    for (const img of pre.getElementsByTagName('img')) {
      if (img.dataset.sf === 'ok' && !img.__sfOkAt && !img.closest('[data-sf-hit]')) img.__sfOkAt = now;
    }
  }

  function enqueue(node, covered) {
    if (!active || !node) return;
    // Bilder sofort unscharf stellen (nicht erst im Leerlauf).
    if (node.nodeType === 1 || node.nodeType === 11) markImagesNow(node);
    // covered: Ein Vorfahr wartet schon auf die Prüfung, sein Durchlauf kommt hier ohnehin vorbei.
    if (!covered) pendingRoots.add(node);
    if (!idleHandle) idleHandle = requestIdle(work);
  }

  /*
   * Liegt ein Knoten (oder sein Elternknoten p) unter einem Knoten der Menge set? Beim Laden meldet der Browser
   * jedes neue Element einzeln. Bis 1.31.4 wurde jedes davon samt allem darunter durchlaufen, verschachtelte
   * Inhalte also einmal je Vorfahr: gemessen 70.000–150.000 besuchte Knoten auf Seiten mit 10.000–15.000.
   * memo merkt das Ergebnis je Elternknoten für einen Schub von Meldungen (viele Geschwister, ein Elternteil).
   * Endet an der Grenze eines Shadow-Bereichs: Die werden getrennt durchlaufen.
   */
  function underAny(p, set, memo) {
    if (!p) return false;
    let r = memo.get(p);
    if (r === undefined) {
      r = set.has(p) || underAny(p.parentNode, set, memo);
      memo.set(p, r);
    }
    return r;
  }

  function work(deadline) {
    idleHandle = null;
    if (!active) return;
    const start = performance.now();
    const budget = () => (deadline.didTimeout ? IDLE_BUDGET_MS - (performance.now() - start) : deadline.timeRemaining());
    if (pendingAttrs.size) {
      let k = 0;
      for (const el of pendingAttrs) {
        pendingAttrs.delete(el);
        if (el.isConnected && !skipElement(el)) checkElementAttrs(el);
        if (++k % 64 === 0 && budget() <= 1) break;
      }
    }
    // Große Teilbäume werden über einen fortsetzbaren TreeWalker in Häppchen abgearbeitet.
    outer: while (true) {
      if (!activeWalker) {
        const next = pendingRoots.values().next();
        if (next.done) break;
        pendingRoots.delete(next.value);
        if (next.value.isConnected) activeWalker = scanNode(next.value);
        if (!activeWalker) { if (budget() <= 1) break; continue; }
      }
      let n, i = 0;
      while ((n = activeWalker.nextNode())) {
        if (n.nodeType === 3) checkText(n.parentElement, n.nodeValue);
        else checkElementAttrs(n);
        if (++i % 64 === 0 && budget() <= 1) break outer;
      }
      activeWalker = null;
      if (budget() <= 1) break;
    }
    flushVisual();
    if (pendingRoots.size || activeWalker || pendingAttrs.size) idleHandle = requestIdle(work);
    else flushOcr();
    // Lernfilter/Sprachmodell nicht erst nach dem ganzen Textscan: auf Seiten mit Tickern wird der
    // nie fertig. Ein Block, der danach noch ein Schlagwort trifft, wird einfach übersprungen.
    scheduleLearn();
    reportCount();
  }

  function onMutations(records) {
    if (eagerOpen) {
      // Neue Texte prüfen, bevor der Browser sie zeichnet; was nicht ins Zeitbudget passt, läuft
      // normal weiter.
      // Was unter einem Element liegt, das in diesem Schub selbst neu ist, sieht dessen Durchlauf mit.
      const nodes = [], batch = new Set(), memo = new Map();
      for (const r of records) {
        if (r.type === 'childList') {
          if (!r.addedNodes.length) continue;
          const covered = underAny(r.target, batch, memo);
          for (const n of r.addedNodes) {
            if (!((n.nodeType === 1 && !isOwn(n)) || n.nodeType === 3)) continue;
            if (!covered) nodes.push(n);
            if (n.nodeType === 1) batch.add(n);
          }
        } else if (r.type === 'characterData') nodes.push(r.target);
      }
      if (nodes.length) eagerScan(nodes, eagerBudget());
    }
    for (const r of records) mutationBuffer.push(r);
    // Bilder dürfen nicht kurz scharf aufblitzen: neue <img> sofort markieren.
    for (const r of records) {
      if (r.type === 'childList') {
        for (const n of r.addedNodes) if (n.nodeType === 1 && !isOwn(n)) markImagesNow(n);
      } else if (r.type === 'attributes' && (r.attributeName === 'src' || r.attributeName === 'srcset')) {
        const img = r.target.tagName === 'IMG' ? r.target : r.target.parentElement && r.target.parentElement.querySelector('img');
        if (img) markImagesNow(img);
      }
    }
    if (!mutationTimer) mutationTimer = setTimeout(flushMutations, OBSERVER_THROTTLE_MS);
  }

  function flushMutations() {
    mutationTimer = null;
    const recs = mutationBuffer.splice(0);
    const memo = new Map();
    for (const r of recs) {
      if (r.type === 'childList') {
        if (!r.addedNodes.length) continue;
        const covered = underAny(r.target, pendingRoots, memo);
        for (const n of r.addedNodes) {
          if (n.nodeType === 1 && !isOwn(n)) enqueue(n, covered);
          else if (n.nodeType === 3) enqueue(n, covered);
        }
      } else if (r.type === 'characterData') {
        enqueue(r.target, underAny(r.target.parentNode, pendingRoots, memo));
      } else if (r.type === 'attributes') {
        const el = r.target;
        if (r.attributeName === 'style' || r.attributeName === 'poster') {
          if (!isOwn(el)) queueBackground(el); // gebündelt im Leerlauf, nicht bei jeder Animation sofort
          continue;
        }
        if (el.tagName === 'IMG' || el.tagName === 'SOURCE') {
          const img = el.tagName === 'IMG' ? el : el.parentElement && el.parentElement.querySelector('img');
          if (img) processImage(img);
        } else {
          // alt/title/aria-label geändert: nur dieses Element ansehen, nicht alles darunter neu durchlaufen
          // (krone.at ändert beim Laden rund 1200 solche Attribute).
          pendingAttrs.add(el);
          if (!idleHandle && active) idleHandle = requestIdle(work);
        }
      }
    }
    if (zoneRules.length) applyZones();
    if (!pendingRoots.size) flushOcr();
    scheduleLearn();
  }

  function isOwn(n) {
    // Fast alle Elemente der Seite haben keine „sf-…“-Klasse: das Attribut ansehen, ohne erst die Klassenliste
    // anzulegen (wird für jedes Element der Seite gefragt; gemessen 50 ms je Seitenaufruf).
    const c = n.getAttribute ? n.getAttribute('class') : null;
    if (!c || c.indexOf('sf-') === -1) return false;
    return OWN_CLASSES.some((k) => n.classList.contains(k));
  }

  /* ---------------- Text ---------------- */

  /** Prüft den Knoten selbst und liefert einen TreeWalker für seine Nachfahren (oder null). */
  function scanNode(root) {
    if (root.nodeType === 3) {
      checkText(root.parentElement, root.nodeValue);
      return null;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return null;
    const start = root.nodeType === 9 ? root.documentElement : root;
    if (!start) return null;
    if (start.nodeType === 1) {
      if (skipElement(start)) return null;
      checkElementAttrs(start);
    }
    // Bearbeitbare Bereiche: Die Eigenschaft isContentEditable sucht bei jedem Element die Vorfahren ab. Ein
    // bearbeitbarer Bereich beginnt aber immer an einem Element mit dem Attribut (dort wird der ganze Teilbaum
    // übersprungen); nur im seltenen „designMode“ ist alles ohne Attribut bearbeitbar.
    const design = document.designMode === 'on';
    return document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.nodeType === 1) {
          if (SKIP_TAGS.has(n.tagName.toUpperCase()) || ((design || n.hasAttribute('contenteditable')) && n.isContentEditable) ||
              n.getAttribute('data-sf-hit') || n.getAttribute('data-sf-revealed') || isOwn(n)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
        return n.nodeValue.length > 2 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
  }

  function skipElement(el) {
    if (SKIP_TAGS.has(el.tagName.toUpperCase()) || isOwn(el)) return true;
    return !!closestDeep(el, '[data-sf-hit], [data-sf-revealed], .sf-placeholder, .sf-feedback, .sf-toast, [contenteditable=""], [contenteditable="true"]');
  }

  function checkText(el, text) {
    if (!el || !text || !matcher) return;
    // Erst das Schlagwort, dann die Vorfahren: Die allermeisten Texte treffen nichts, und für jeden davon
    // wurden bis 1.31.4 alle Vorfahren nach einem schon unscharfen Block abgesucht (gemessen 48 ms je
    // Seitenaufruf). Eine Vorsorge-Unschärfe gibt es nur um Texte mit Treffer; die heben sie hier selbst auf.
    const kw = SKIP_TAGS.has(el.tagName.toUpperCase()) ? null : matcher.find(text);
    if (!kw) return;
    if (closestDeep(el, '[data-sf-hit], [data-sf-revealed]')) { endPre(el); return; }
    try { decideText(el, kw); } finally { endPre(el); }
  }

  function decideText(el, kw) {
    const block = findBlock(el);
    if (isArticleParagraph(block) && onlyOneMildHit(block)) {
      // Einzelner Treffer aus einer milden Liste mitten im Fließtext (z. B. „Massenentlassungen“
      // in einem historischen Rückblick): nur unscharf, wenn das Sprachmodell zustimmt.
      if (!weakChecked.has(block)) {
        weakChecked.add(block);
        if (semanticOn()) { semQueue.add(block); watchView(block); flushSem(); }
      }
      return;
    }
    hit(el, kw, { why: 'text', block });
  }

  /** Absatz eines längeren Fließtexts (Artikelseite), keine Schlagzeile und kein Teaser. */
  function isArticleParagraph(block) {
    return block && block.tagName === 'P' && block.textContent.length > 200 && !!block.parentElement &&
      block.parentElement.querySelectorAll(':scope > p').length >= 3;
  }

  function onlyOneMildHit(block) {
    const text = blockText(block);
    if (strongMatcher.find(text)) return false;
    return mildMatcher.findAll(text, 2).length < 2;
  }

  function checkElementAttrs(el) {
    if (el.shadowRoot) watchShadow(el.shadowRoot);
    if (el.tagName === 'IMG') {
      processImage(el);
      return;
    }
    if (BG_TAGS.has(el.tagName)) queueBackground(el);
    if (learnHandleable() && el.matches(LEARN_CANDIDATES)) learnCandidates.add(el);
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && !isTagList(v)) {
        const kw = matcher.find(v);
        if (kw) { hit(el, kw, { why: 'text' }); return; }
      }
    }
  }

  /* ---------------- Bilder ---------------- */

  function markImagesNow(root) {
    if (!active) return;
    if (root.tagName === 'IMG') { processImage(root); return; }
    if (root.getElementsByTagName) {
      const imgs = root.getElementsByTagName('img');
      for (let i = 0; i < imgs.length; i++) processImage(imgs[i]);
    } else if (root.querySelectorAll) {
      for (const img of root.querySelectorAll('img')) processImage(img);
    }
  }

  /**
   * Zustände (data-sf): wait (noch nicht geladen, per CSS unscharf), small, pending (unscharf,
   * Prüfung läuft), ok, hit, err.
   */
  function processImage(img) {
    if (!active || img.dataset.sfRevealed) return;
    // Im aufgedeckten Block nachgeladen: gleich mit aufdecken (sonst bliebe es per CSS unscharf).
    // (eine Suche für beides; liegt ein unscharfer Block näher, zählt ein aufgedeckter weiter außen trotzdem)
    const up = closestDeep(img, '[data-sf-revealed], [data-sf-hit]');
    if (up) {
      if (up.dataset.sfRevealed || closestDeep(up, '[data-sf-revealed]')) img.dataset.sfRevealed = '1';
      return;
    }
    // Bewusst geöffneter Artikel: Fotos im Artikel gar nicht erst prüfen.
    if (trustedPage && inTrustedArea(findBlock(img))) { img.dataset.sf = 'ok'; return; }
    // Vorauswahl: Bildhinweise (alt, title, aria-label, figcaption) sofort prüfen, noch bevor
    // das Bild geladen ist. Bei Treffer wird der Block gleich ausgeblendet; OCR entfällt dann,
    // und ausgeblendete Lazy-Bilder werden oft gar nicht erst geladen.
    const kw = matcher.find(imageContextText(img));
    if (kw) { hitImage(img, kw, 'bildtext'); return; }

    const src = img.currentSrc || img.src || '';
    if (!src) { img.dataset.sf = 'wait'; return; }
    if (img.dataset.sfSrc === src && img.dataset.sf && img.dataset.sf !== 'wait') return;

    if (!img.complete || !img.naturalWidth) {
      // Noch nicht geladen: unscharf lassen und beim load-Event (Capture) erneut prüfen.
      img.dataset.sf = 'wait';
      return;
    }

    img.dataset.sfSrc = src;
    // Lazy-Loading-Platzhalter (z. B. 1×1-GIF, groß dargestellt): auf das echte Bild warten.
    if (img.naturalWidth <= 4 && img.naturalHeight <= 4) {
      img.dataset.sf = 'wait';
      delete img.dataset.sfSrc;
      return;
    }
    img.dataset.sf = 'pending';
    if (!settings.ocr) { img.dataset.sf = 'ok'; return; }
    // Ob es nur ein Symbol ist (angezeigte Größe unter der Mindestgröße), entscheidet onIntersect:
    // Die Lage liefert der Browser dort ohne Neuvermessung mit. Bis 1.30.7 wurde sie hier für
    // jedes Bild abgefragt, mitten im Laden (rund 100 ms je Seitenaufruf).
    // Schon herunterladen lassen (nur, was nicht schon von Haus aus ein Symbol ist); die
    // Texterkennung startet, sobald das Bild sichtbar ist.
    if (/^https?:/i.test(src) && img.naturalWidth >= settings.minWidth && img.naturalHeight >= settings.minHeight) {
      try { chrome.runtime.sendMessage({ type: 'ocrPrefetch', url: src }).catch(() => {}); } catch (_) { /* neu geladen */ }
    }
    if (io) io.observe(img);
  }

  /* ---------------- Hintergrundbilder und Video-Vorschaubilder ---------------- */

  /** Zustand eines geprüften Elements: <img> in data-sf, alles andere in data-sf-bg. */
  function getState(el) { return el.tagName === 'IMG' ? el.dataset.sf : el.dataset.sfBg; }
  function setState(el, v) {
    // Für das Protokoll („spät unscharf“): ab wann das Bild scharf zu sehen ist. Liegt es in einem
    // vorsorglich unscharfen Teaser, erst ab dessen Freigabe (siehe showAfterPre).
    if (v === 'ok' && !el.__sfOkAt && !(el.tagName === 'IMG' && el.closest('.sf-pre'))) el.__sfOkAt = performance.now();
    if (el.tagName === 'IMG') el.dataset.sf = v; else el.dataset.sfBg = v;
  }

  function bgUrl(el) {
    if (el.tagName === 'VIDEO') {
      const p = el.getAttribute('poster');
      return p ? absUrl(p) : null;
    }
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg || bg === 'none' || bg.indexOf('url(') === -1) return null;
    const m = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(bg);
    if (!m || !m[2] || m[2].startsWith('data:image/svg')) return null;
    return absUrl(m[2]);
  }

  function absUrl(u) {
    try { return new URL(u, document.baseURI).href; } catch (_) { return null; }
  }

  /**
   * Hintergrundbilder werden in einer eigenen Warteschlange nur mit echter Leerlaufzeit geprüft:
   * getComputedStyle kann eine Stilberechnung erzwingen, die soll nicht mitten im Laden passieren.
   */
  function queueBackground(el) {
    bgQueue.add(el);
    if (!bgHandle && active) bgHandle = window.requestIdleCallback ? requestIdleCallback(bgWork, { timeout: 2000 }) : setTimeout(() => bgWork({ timeRemaining: () => 8, didTimeout: true }), 50);
  }

  function bgWork(deadline) {
    bgHandle = null;
    if (!active) { bgQueue.clear(); return; }
    const start = performance.now();
    const budget = () => (deadline.didTimeout ? IDLE_BUDGET_MS - (performance.now() - start) : deadline.timeRemaining());
    let i = 0;
    for (const el of bgQueue) {
      bgQueue.delete(el);
      if (el.isConnected) checkBackground(el);
      if (++i % 32 === 0 && budget() <= 1) break;
    }
    if (bgQueue.size) queueBackground(bgQueue.values().next().value);
  }

  /** Prüft CSS-Hintergrundbild bzw. Video-Poster eines Elements (nicht <img>). */
  function checkBackground(el) {
    if (!active || el.nodeType !== 1 || el === document.body || el === document.documentElement) return;
    if (SKIP_TAGS.has(el.tagName.toUpperCase()) || el.dataset.sfRevealed) return;
    const url = bgUrl(el);
    if (!url) return;
    if (el.dataset.sfSrc === url && el.dataset.sfBg) return;
    if (closestDeep(el, '[data-sf-hit], [data-sf-revealed]')) return;
    const r = el.getBoundingClientRect();
    const w = r.width || Number(el.getAttribute('width')) || 0;
    const h = r.height || Number(el.getAttribute('height')) || 0;
    if (w < settings.minWidth || h < settings.minHeight) return;
    // Seitenhintergründe und riesige Flächen nicht anfassen.
    if (w > window.innerWidth * 0.95 && h > window.innerHeight * 0.8) return;
    el.dataset.sfSrc = url;
    const kw = matcher.find([el.getAttribute('aria-label'), el.getAttribute('title')].filter(Boolean).join(' '));
    if (kw) { hitImage(el, kw, 'bildtext'); return; }
    el.dataset.sfBg = 'pending';
    if (!settings.ocr) { el.dataset.sfBg = 'ok'; return; }
    if (io) io.observe(el);
  }

  /**
   * Agenturfotos tragen oft eine Schlagwortliste als alt-Text („Geld, Münzen, Eurokrise,
   * Finanzkrise, …“). Die beschreibt das Symbolbild, nicht die Meldung – daher ignorieren.
   */
  function isTagList(text) {
    const items = String(text || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    return items.length >= 6 && items.every((x) => x.split(/\s+/).length <= 3);
  }

  /**
   * Bildquelle („© Foto: Stadt Innsbruck, Amt Klimaneutrale Stadt“) ist keine Meldung: ab ©,
   * „(c)“ oder „Copyright“ bis zum Ende weglassen. Bewusst nicht bei „Foto:“ allein – das leitet
   * manchmal auch eine Bildbeschreibung ein („Foto: Zerstörte Häuser nach Luftangriff“).
   */
  const CREDIT = /(?:^|\s|\()(?:©|\(c\)|copyright\b)/i;
  function withoutCredit(text) {
    const t = String(text || '');
    const m = CREDIT.exec(t);
    return m ? t.slice(0, m.index) : t;
  }

  function imageContextText(img) {
    const parts = [img.getAttribute('alt'), img.getAttribute('title'), img.getAttribute('aria-label')]
      .filter((t) => !isTagList(t)).map(withoutCredit);
    const fig = img.closest('figure');
    if (fig) {
      const cap = fig.querySelector('figcaption');
      if (cap) parts.push(withoutCredit(cap.textContent));
    }
    return parts.filter(Boolean).join(' \n ');
  }

  const ocrWaiting = new Map(); // Bild -> Zeitpunkt, seit dem es auf OCR wartet

  function onIntersect(entries) {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const img = e.target;
      if (img.tagName === 'IMG' && img.dataset.sf === 'pending') {
        const r = e.boundingClientRect;
        const w = r.width || img.naturalWidth || Number(img.getAttribute('width')) || 0;
        const h = r.height || img.naturalHeight || Number(img.getAttribute('height')) || 0;
        if (w < settings.minWidth || h < settings.minHeight) { img.dataset.sf = 'small'; continue; }
      }
      if (!ocrWaiting.has(e.target)) ocrWaiting.set(e.target, performance.now());
    }
    flushOcr();
  }

  /**
   * OCR erst starten, wenn der Textscan durch ist: Steht das Schlagwort schon im Teaser-Text,
   * ist der Block bereits ausgeblendet und das Bild muss nicht gelesen werden.
   */
  const OCR_MAX_WAIT_MS = 400;
  let ocrWaitTimer = null;

  function flushOcr() {
    // Sofort losschicken: Der Teaser-Text wurde beim Einfügen schon auf Schlagwörter geprüft
    // (vorsorglich unscharf = sf-pre). Nur bei solchen Teasern auf die genaue Entscheidung warten –
    // wird der Block ausgeblendet, entfällt die Texterkennung –, höchstens OCR_MAX_WAIT_MS.
    // (Bis 1.20 wurde auf den ganzen Textscan gewartet: im Mittel 0,7 s je Bild.)
    const now = performance.now();
    for (const [img, since] of ocrWaiting) {
      if (img.closest('.sf-pre') && now - since < OCR_MAX_WAIT_MS) continue;
      ocrWaiting.delete(img);
      if (!img.isConnected || closestDeep(img, '[data-sf-hit], [data-sf-revealed]')) continue;
      runOcr(img);
    }
    clearTimeout(ocrWaitTimer);
    ocrWaitTimer = ocrWaiting.size ? setTimeout(flushOcr, OCR_MAX_WAIT_MS) : null;
  }

  async function runOcr(img) {
    const src = img.dataset.sfSrc;
    if (!src || getState(img) !== 'pending') return;
    const gen = generation;
    let res;
    try {
      const msg = { type: 'ocr', url: src };
      if (src.startsWith('blob:')) msg.dataUrl = await blobUrlToDataUrl(src);
      res = await withTimeout(chrome.runtime.sendMessage(msg), 60000);
    } catch (e) {
      // Erweiterung aktualisiert/entfernt: dieses alte Skript abschalten statt Bilder zu verstecken.
      if (contextGone()) { teardown(); return; }
      res = { ok: false, error: String(e) };
    }
    if (gen !== generation || !active) return;
    if (img.dataset.sfSrc !== src || getState(img) !== 'pending') return; // Bild hat inzwischen gewechselt
    if (res && res.ok) {
      img.__sfOcr = res.text;
      const kw = matcher.find(res.text);
      if (kw) hitImage(img, kw, 'ocr');
      else {
        pageImgOk++;
        // Der Bildtext kann für den Lernfilter den Ausschlag geben.
        if (learnHandleable()) {
          const block = teaserBlock(img);
          scoredBlocks.delete(block);
          learnCandidates.add(block);
          scheduleLearn();
        }
        releaseOrHold(img);
      }
    } else {
      onOcrError(img);
    }
    reportCount();
  }

  /*
   * Bild ohne Treffer erst freigeben, wenn auch die KI über seinen Teaser entschieden hat. Sonst
   * wurde etwa auf nachrichten.at ein Unfallfoto nach der Texterkennung (~1 s) scharf und erst
   * danach mit dem Teaser unscharf, wenn nur die KI die Schlagzeile erkennt. Längstens KI_HOLD_MS.
   */
  const KI_HOLD_MS = 8000;
  const kiHold = new Map(); // Teaser-Block -> Bilder, die auf die KI warten
  const semInflight = new Set(); // Blöcke in einer laufenden KI-Anfrage

  /**
   * Abbildung in einer Teaser-Karte (<article>/<li> mit eigener Überschrift außerhalb der Abbildung):
   * Das Bild gehört zur Meldung, über die die KI als Ganzes entscheidet. Bis 1.30.9 galt die
   * Abbildung als eigener Block. Folgen laut Aufdeck-Protokoll und nachgemessen (derStandard,
   * nachrichten.at): Das Bild wartete nicht auf die KI-Entscheidung über die Karte und blitzte kurz
   * scharf auf; und die KI beurteilte zusätzlich die Bildbeschreibung allein („Das Bild zeigt …“).
   */
  function teaserOfFigure(fig) {
    if (!fig || fig.tagName !== 'FIGURE' || !fig.parentElement) return null;
    const card = fig.parentElement.closest('article, li');
    if (!card) return null;
    const head = card.querySelector('h1, h2, h3, h4, h5, h6');
    if (!head || fig.contains(head)) return null;
    return blockOk(card) ? card : null;
  }

  /** Block eines Bildes für KI und Lernfilter: die Teaser-Karte, sonst wie findBlock. */
  function teaserBlock(img) {
    const block = findBlock(img);
    return teaserOfFigure(block) || block;
  }

  function releaseOrHold(img) {
    if (!calmSite && semanticOn()) {
      const block = teaserBlock(img);
      if (block && block.isConnected && !block.dataset.sfHit && !clearedBlocks.has(block)) {
        if (!scoredBlocks.has(block)) { learnOne(block, false); flushSem(); }
        if (semQueue.has(block) || semInflight.has(block)) {
          let set = kiHold.get(block);
          if (!set) {
            set = new Set();
            kiHold.set(block, set);
            setTimeout(() => releaseHeld(block), KI_HOLD_MS);
          }
          set.add(img);
          if (semQueue.has(block)) semSoon(); // mit Vorrang losschicken, nicht hinter anderen warten
          return; // bleibt „pending“ und damit unscharf
        }
      }
    }
    setState(img, 'ok');
  }

  // Mehrere Bilder werden oft kurz nacheinander fertig: gesammelt in einer Anfrage losschicken.
  let semSoonTimer = null;
  function semSoon() {
    if (!semSoonTimer) semSoonTimer = setTimeout(() => { semSoonTimer = null; flushSem(); }, 30);
  }

  function releaseHeld(block) {
    const set = kiHold.get(block);
    if (!set) return;
    kiHold.delete(block);
    for (const img of set) if (img.isConnected && getState(img) === 'pending') setState(img, 'ok');
  }

  function onOcrError(img) {
    if (settings.onError === 'hide') hitImage(img, 'Bild nicht prüfbar', 'fehler');
    else if (settings.onError === 'blur') setState(img, 'err');
    else setState(img, 'ok');
  }

  async function blobUrlToDataUrl(url) {
    const blob = await (await fetch(url)).blob();
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  }

  function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung')), ms))]);
  }

  function onLoadCapture(e) {
    const t = e.target;
    if (t && t.tagName === 'IMG') processImage(t);
  }

  function onErrorCapture(e) {
    const t = e.target;
    if (t && t.tagName === 'IMG' && !t.naturalWidth) t.dataset.sf = 'small'; // kaputtes Bild: nichts zu prüfen
  }

  function hitImage(img, kw, why) {
    setState(img, 'hit');
    // Block bleibt sichtbar (bestätigt harmlos, gelernt, schon aufgedeckt): Bild nicht unscharf lassen.
    if (!hit(img, kw, { why })) setState(img, 'ok');
  }


  /* ---------------- Inhaltsblock finden und ausblenden ---------------- */

  // Ergebnis je Element, gültig bis zum Ende der laufenden Aufgabe (flushVisual leert es): Dieselben Vorfahren
  // werden für jeden Treffer und jedes Bild erneut gefragt (gemessen: 50–70 % der Aufrufe sind Wiederholungen
  // innerhalb von 0,3 s, immer mit demselben Ergebnis).
  const blockOkCache = new Map();
  function blockOk(el) {
    let ok = blockOkCache.get(el);
    if (ok === undefined) {
      if (!blockOkCache.size && !visualQueue.length) queueMicrotask(flushVisual);
      ok = blockOkNow(el);
      blockOkCache.set(el, ok);
    }
    return ok;
  }

  function blockOkNow(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    const tag = el.tagName;
    if (tag === 'MAIN' || tag === 'BODY' || tag === 'HTML') return false;
    const role = el.getAttribute('role');
    if (role === 'main' || role === 'feed') return false;
    // Enthält der Block selbst viele Beiträge, ist es eine Liste/Spalte und kein einzelner Inhalt.
    if (el.querySelectorAll('article, li').length >= 4) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return true; // nicht gerendert: Größe unbekannt
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    if (r.height > vh * 1.5) return false;
    if (r.width > vw * 0.9 && r.height > vh * 0.6) return false;
    return true;
  }

  function findBlock(el) {
    // Artikelseiten: Steht der Treffer in einem Absatz eines längeren Fließtexts, nur diesen
    // Absatz nehmen – nicht den ganzen Textbereich samt Fotos.
    const para = el.closest && el.closest('p');
    if (para && para.parentElement && para.textContent.length > 40 &&
        para.parentElement.querySelectorAll(':scope > p').length >= 3 && !inTeaserCard(para)) {
      return para;
    }
    let primary = null, section = null, link = null;
    let depth = 0;
    for (let cur = el; cur && cur !== document.body && depth < 15; cur = cur.parentElement, depth++) {
      if (cur.matches(PRIMARY_BLOCKS)) {
        if (blockOk(cur)) { primary = cur; break; }
      } else if (!section && cur.tagName === 'SECTION') {
        if (blockOk(cur)) section = cur;
      } else if (!link && cur.tagName === 'A') {
        if (blockOk(cur)) link = cur;
      }
    }
    if (primary) return primary;
    // Kein article/li/figure (z. B. orf.at: div-Teaser mit Überschrift + Text):
    // vom Link bzw. vom Element aus bis zum Teaser-Container erweitern.
    let base = link || el;
    if (base === el && el.tagName !== 'IMG') {
      for (let cur = el, d = 0; cur && cur !== document.body && d < 4; cur = cur.parentElement, d++) {
        const disp = getComputedStyle(cur).display;
        if ((disp === 'block' || disp === 'flex' || disp === 'grid' || disp === 'list-item') && blockOk(cur)) { base = cur; break; }
      }
    }
    const teaser = expandTeaser(base);
    if (teaser !== base) return teaser;
    if (section && !link && section.contains(base)) return section;
    return base;
  }

  /**
   * Absatz im Text einer Teaser-Karte (orf.at: ausklappbarer Text unter jeder Ticker-Meldung):
   * Die Karte hat eine verlinkte Überschrift. Dann gehört der Treffer zur ganzen Meldung, nicht
   * nur zum (oft eingeklappten, unsichtbaren) Absatz.
   */
  function inTeaserCard(para) {
    const card = para.closest('article, li');
    // Maßgeblich ist die erste Überschrift: Artikelseiten haben eine unverlinkte <h1>, auch wenn
    // weiter unten verlinkte „Mehr zum Thema“-Teaser im selben <article> stehen.
    const head = card && card.querySelector('h1, h2, h3, h4');
    return !!head && !!(head.closest('a[href]') || head.querySelector('a[href]'));
  }

  /** Größter Vorfahre (max. 6 Ebenen), der höchstens eine Überschrift und wenige Links enthält. */
  function expandTeaser(el) {
    let best = el;
    for (let cur = el.parentElement, d = 0; cur && d < 6; cur = cur.parentElement, d++) {
      if (cur === document.body || cur === document.documentElement || cur.tagName === 'MAIN') break;
      if (cur.querySelectorAll('h1, h2, h3, h4, h5, h6').length > 1) break;
      if (cur.querySelectorAll('a[href]').length > 6) break;
      if (cur.querySelectorAll('img').length > 3) break;
      // Nicht über ein Menü hinweg erweitern (Eilmeldung im Seitenkopf ≠ ganzer Kopf samt Navigation).
      if ([...cur.querySelectorAll(UI_MENUS)].some((m) => !m.contains(el))) break;
      if (!blockOk(cur)) break;
      best = cur;
    }
    return best;
  }

  /* ---------------- Lernfilter ---------------- */

  /** Sollen Teaser für Lernfilter bzw. Bedeutungs-Filter gesammelt werden? */
  function learnHandleable() {
    return active && (learningHides() || semanticOn());
  }

  function semanticOn() {
    return !!settings && settings.semantic && !semUnavailable;
  }

  function scheduleLearn() {
    if (learnCandidates.size && !learnHandle && active) learnHandle = requestIdle(learnWork);
  }

  /** Text eines Blocks inkl. alt-Texten und OCR-Text der Bilder (für Lernfilter und Bewertungen). */
  function blockText(block) {
    // Textknoten einzeln mit Leerzeichen verbinden (textContent klebt "Überschrift" und
    // "Absatz" sonst zu einem Wort zusammen).
    const parts = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && SKIP_TAGS.has(n.parentElement.tagName.toUpperCase())
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let total = 0;
    for (let n; (n = walker.nextNode()) && total < 3000;) {
      parts.push(n.nodeValue);
      total += n.nodeValue.length;
    }
    const imgs = [...(block.matches('img, [data-sf-bg]') ? [block] : []), ...block.querySelectorAll('img, [data-sf-bg]')];
    for (const img of imgs) {
      for (const a of ['alt', 'title']) {
        const v = img.getAttribute(a);
        if (v && !isTagList(v)) parts.push(v);
      }
      parts.push(img.__sfOcr || '');
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 3000);
  }

  /** Inhalte ohne Schlagwort, die das Modell mit hoher Sicherheit als unerwünscht einstuft. */
  function learnWork(deadline) {
    learnHandle = null;
    if (!learnHandleable()) { learnCandidates.clear(); return; }
    const start = performance.now();
    const budget = () => (deadline.didTimeout ? IDLE_BUDGET_MS - (performance.now() - start) : deadline.timeRemaining());
    for (const el of learnCandidates) {
      learnCandidates.delete(el);
      learnOne(el, false);
      if (budget() <= 1) break;
    }
    if (learnCandidates.size) learnHandle = requestIdle(learnWork);
    flushSem();
    reportCount();
  }

  /**
   * Einen Kandidaten an Lernfilter bzw. Sprachmodell geben. fast: Überholspur beim Laden – der
   * Textscan war noch nicht da. Dann nur fertige Teaser ohne Schlagwort (die übernimmt gleich der
   * Textscan) und nichts als erledigt merken, was noch unvollständig sein könnte.
   */
  function learnOne(el, fast) {
    if (!el.isConnected || closestDeep(el, fast ? '[data-sf-hit], [data-sf-revealed], .sf-placeholder, .sf-pre' : '[data-sf-hit], [data-sf-revealed], .sf-placeholder')) return;
    const heading = /^H[1-6]$/.test(el.tagName);
    const block = heading ? findBlock(el) : el;
    if (scoredBlocks.has(block) || clearedBlocks.has(block)) return;
    if (!heading && !blockOk(block)) return;
    // Abbildung in einer Teaser-Karte: Die Karte wird als Ganzes beurteilt (samt Bildbeschreibung).
    if (!heading && teaserOfFigure(block)) { scoredBlocks.add(block); return; }
    if (trustedPage && inTrustedArea(block)) return; // bewusst geöffneter Artikel
    const text = blockText(block);
    if (fast && (text.length < 25 || wordCount(text) < SEM_MIN_WORDS || matcher.find(text))) return;
    scoredBlocks.add(block);
    if (text.length >= 25) {
      const s = learningHides() ? L.score(model, text) : null;
      if (s && s.known >= 3 && s.p >= settings.learnThreshold) {
        hit(block, `gelernt, ${Math.round(s.p * 100)} %`, { block, force: true, why: 'gelernt' });
      } else if (semanticOn() && wordCount(text) >= SEM_MIN_WORDS) {
        // Sehr kurze Texte (Bildnachweise, Rubriknamen) liegen beim Modell zufällig nah an allem.
        semQueue.add(block);
        watchView(block);
      }
    }
  }

  /*
   * Überholspur beim Laden: Der Textscan läuft nur im Leerlauf, und den hat eine große
   * Nachrichtenseite beim Aufbau oft erst nach Sekunden (gemessen kurier.at: erster Teaser nach
   * 4 s geprüft, das Modell selbst brauchte dann 0,8 s). Darum alle 300 ms die sichtbaren Teaser
   * direkt nehmen, je höchstens 6 ms, bis die Seite geladen ist (längstens 15 s).
   */
  const FAST_EVERY_MS = 300;
  const FAST_BUDGET_MS = 6;
  const FAST_MAX_MS = 15000;
  let fastTimer = null;

  function scheduleFastLane() {
    if (fastTimer || !active || window !== window.top) return;
    fastTimer = setTimeout(fastLane, FAST_EVERY_MS);
  }

  function fastLane() {
    fastTimer = null;
    fastOpen = false;
    if (!active || !semanticOn() || semUnavailable || !learnHandleable() || !matcher) return;
    fastOpen = performance.now() < FAST_MAX_MS && document.readyState !== 'complete';
    // Neue Kandidaten nur anmelden; welche sichtbar sind, meldet der Browser (onViewChange) –
    // ohne Lageabfragen, die beim Laden jedes Mal das Layout neu berechnen ließen.
    const start = performance.now();
    let n = 0;
    for (const el of document.querySelectorAll(LEARN_CANDIDATES)) {
      if (++n % 32 === 0 && performance.now() - start > FAST_BUDGET_MS) break;
      if (!scoredBlocks.has(el)) watchView(el);
    }
    if (fastOpen) scheduleFastLane();
  }

  /*
   * Sichtbarkeit (Bildschirm und eine halbe Höhe darunter) meldet ein IntersectionObserver.
   * Früher fragte Ruhepol bei jedem KI-Paket und alle 300 ms die Lage aller Kandidaten ab
   * (getBoundingClientRect); während eine Seite lädt, erzwang das jedes Mal ein neues Layout.
   */
  let viewIo = null;
  let fastOpen = false;
  let nearView = new WeakSet();
  let viewKnown = new WeakSet(); // Browser hat die Sichtbarkeit schon gemeldet
  let viewWatched = new WeakSet();
  let semViewWait = 0;

  function watchView(el) {
    if (viewWatched.has(el)) return;
    if (!viewIo) viewIo = new IntersectionObserver(onViewChange, { rootMargin: '0px 0px 50% 0px' });
    viewWatched.add(el);
    viewIo.observe(el);
  }

  function unwatchView(el) {
    if (!viewIo || !viewWatched.has(el)) return;
    viewWatched.delete(el);
    nearView.delete(el);
    viewIo.unobserve(el);
  }

  function onViewChange(entries) {
    if (!active) return;
    let flush = false;
    for (const e of entries) {
      const el = e.target;
      const r = e.boundingClientRect;
      viewKnown.add(el);
      if (e.isIntersecting && r.width > 0 && r.height > 0) nearView.add(el);
      else nearView.delete(el);
      if (!nearView.has(el)) continue;
      if (fastOpen && !scoredBlocks.has(el)) { learnOne(el, true); flush = true; }
      if (semQueue.has(el)) flush = true;
      else if (!fastOpen) unwatchView(el); // erledigt: nicht weiter beobachten
    }
    if (flush) flushSem();
  }

  /* ---------------- KI-Gegenprüfung von Schlagwort-Treffern ---------------- */

  const vetoQueue = new Set();
  let vetoBusy = false;
  let vetoTimer = null;

  /** Antwort des Hintergrunds: Funktion abgeschaltet oder Modell fehlt (nicht: vorübergehender Fehler). */
  function isOffError(error) {
    return error === 'aus' || error === 'Modell nicht installiert';
  }

  function isKeywordReason(kw) {
    return !NO_TONE_REASONS.has(kw) && kw !== 'Bedeutung' && !String(kw).startsWith('gelernt');
  }

  /**
   * Nächstes Paket für Gegenprüfung bzw. Ton: sichtbare Treffer zuerst, in kleinem Paket und mit
   * Vorrang im Hintergrund. Sie sind schon unscharf; bis 1.31.0 warteten sie hinter der KI-Bewertung
   * aller übrigen Teaser (Aufdeck-Protokoll: Fehltreffer im Median 0,6 s, jeder vierte über 2 s unscharf).
   */
  function takeVisibleFirst(queue) {
    const live = [];
    for (const b of queue) {
      if (b.isConnected && b.dataset.sfHit && !b.dataset.sfRevealed) live.push(b);
      else queue.delete(b);
    }
    const visible = live.filter(inView);
    const prio = visible.length > 0;
    const blocks = (prio ? visible : live).slice(0, prio ? SEM_PRIO_BATCH : SEM_BATCH);
    for (const b of blocks) queue.delete(b);
    return { blocks, prio };
  }

  function scheduleVeto() {
    if (!vetoTimer) vetoTimer = setTimeout(() => { vetoTimer = null; flushVeto(); }, 150);
  }

  /** Doppeldeutige Treffer (z. B. „Schüsse“ beim Fußball) wieder aufdecken, wenn klar harmlos. */
  async function flushVeto() {
    if (vetoBusy || !vetoQueue.size || !active || semUnavailable) return;
    const { blocks, prio } = takeVisibleFirst(vetoQueue);
    if (!blocks.length) return;
    vetoBusy = true;
    const gen = generation;
    let res = null;
    try {
      res = await withTimeout(chrome.runtime.sendMessage({ type: 'semScore', prio, texts: blocks.map((b) => blockText(b).slice(0, 600)) }), 120000);
    } catch (_) { /* bleibt unscharf */ }
    vetoBusy = false;
    // Veraltete Antwort (Einstellungen geändert): Warteschlange trotzdem weiter abarbeiten.
    if (gen !== generation || !active) { if (active) flushVeto(); return; }
    if (res && res.ok) {
      res.results.forEach((r, i) => {
        const b = blocks[i];
        if (!b.isConnected || !b.dataset.sfHit) return;
        // Wert, mit dem entschieden wurde (Neutrales − Themen; bis 1.31.5 stand hier Neutrales − alle Anker)
        const vetoWert = typeof r.vetoWert === 'number' ? r.vetoWert : Math.round((r.good - r.bad) * 1000) / 1000;
        trail(b, { schritt: 'gegenpruefung', wert: vetoWert, schwelle: r.vetoSchwelle, harmlos: !!r.veto, unsicher: !!r.unsure, wunsch: !!r.wishVeto });
        if (neverToneMatcher().find(blockText(b))) return;
        if (b.__sfOwn && !r.wishVeto) return; // eigenes Schlagwort: weder Gegenprüfung noch Gemini Nano
        if (!r.veto && !(b.__sfOwn && r.wishVeto)) {
          // Knapp nicht harmlos genug: Chromes eingebautes Modell darf noch einmal urteilen.
          if (r.unsure && settings.nanoCheck && !nanoUnavailable) { nanoQueue.add(b); flushNano(); }
          return;
        }
        b.dataset.sfVeto = String(vetoWert);
        logAuto(b, 'gegenpruefung');
        unhide(b);
        clearedBlocks.add(b);
      });
      reportCount();
    } else if (res && isOffError(res.error)) {
      semUnavailable = true;
      vetoQueue.clear();
      return;
    }
    if (vetoQueue.size) flushVeto();
  }

  /* ---------------- Zweite Meinung: Chromes eingebautes Modell (Gemini Nano) ---------------- */

  const nanoQueue = new Set();
  let nanoBusy = false;
  let nanoUnavailable = false; // Modell fehlt: auf dieser Seite nicht weiter fragen

  async function flushNano() {
    if (nanoBusy || !nanoQueue.size || !active || nanoUnavailable) return;
    // Sichtbare zuerst und einzeln: Jedes Urteil wirkt sofort. Bis 1.31.0 kamen bis zu vier Texte in
    // ein Paket, und der erste wurde erst mit dem letzten wieder sichtbar.
    const live = [];
    for (const b of nanoQueue) {
      if (b.isConnected && b.dataset.sfHit && !b.dataset.sfRevealed) live.push(b);
      else nanoQueue.delete(b);
    }
    const blocks = [live.find(inView) || live[0]].filter(Boolean);
    for (const b of blocks) nanoQueue.delete(b);
    if (!blocks.length) return;
    nanoBusy = true;
    const gen = generation;
    let res = null;
    try {
      res = await withTimeout(chrome.runtime.sendMessage({ type: 'nanoJudge', texts: blocks.map((b) => blockText(b).slice(0, 1200)) }), 90000);
    } catch (_) { /* bleibt unscharf */ }
    nanoBusy = false;
    if (gen !== generation || !active) { if (active) flushNano(); return; }
    if (res && res.ok) {
      res.harmless.forEach((harmless, i) => {
        const b = blocks[i];
        if (b.isConnected) trail(b, { schritt: 'nano', harmlos: !!harmless, ausSpeicher: !!(res.fromCache && res.fromCache[i]) });
        if (!harmless || !b.isConnected || !b.dataset.sfHit) return;
        b.dataset.sfNano = 'harmlos';
        logAuto(b, 'nano');
        unhide(b);
        clearedBlocks.add(b);
      });
      reportCount();
    } else {
      nanoUnavailable = true; // nicht verfügbar oder abgeschaltet
      nanoQueue.clear();
      return;
    }
    if (nanoQueue.size) flushNano();
  }

  /* ---------------- Gute Nachrichten trotz gesperrtem Thema ---------------- */

  // Treffer, die nie wegen guten Tons aufgedeckt werden: selbst gesperrt, Bereich, Bildfehler.
  const NO_TONE_REASONS = new Set(['von dir ausgeblendet', 'Bereich', 'Bild nicht prüfbar']);
  const toneQueue = new Set();
  let toneBusy = false;
  let toneTimer = null;
  let toneUnavailable = false;

  /**
   * Nie automatisch aufdecken (weder als gute Nachricht noch durch Gegenprüfung oder Gemini Nano):
   * Tod/Suizid und Missbrauch, seit 1.31 auch alles, was Tod, Tötung oder Folter nennt
   * (SFPresets.NEVER_GOOD). Im Aufdeck-Protokoll deckte die Gegenprüfung z. B. einen „Unfalltod“ auf.
   */
  let neverTone = null;
  function neverToneMatcher() {
    if (!neverTone) {
      const P = globalThis.SFPresets;
      neverTone = compile(P.termsFor(['tod', 'missbrauch']).concat(P.NEVER_GOOD));
    }
    return neverTone;
  }

  /** Darf dieser Block wegen guten Tons gezeigt werden? r = Ergebnis der Ton-Prüfung. */
  function goodNews(block, r) {
    if (!r || !r.positive) return false;
    // Tod/Suizid, Tötung und Missbrauch: nie aufdecken, auch wenn die Meldung positiv ist.
    if (neverToneMatcher().find(blockText(block))) return false;
    // Wer so etwas laut Lernfilter klar nicht sehen will, bekommt es auch positiv nicht.
    const s = learningActive() ? L.score(model, blockText(block)) : null;
    return !(s && s.known >= 2 && s.p >= 0.9);
  }

  /** Ton-Prüfung für diesen Treffer überhaupt vorgesehen (nicht selbst gesperrt, kein eigenes Schlagwort)? */
  function toneWanted(block, kw, opts) {
    return settings.positiveShow && !opts.noTone && !NO_TONE_REASONS.has(kw) &&
      !(ownMatcher && !ownMatcher.empty && ownMatcher.find(blockText(block)));
  }

  function scheduleTone() {
    if (!toneTimer) toneTimer = setTimeout(() => { toneTimer = null; flushTone(); }, 150);
  }

  async function flushTone() {
    if (toneBusy || !toneQueue.size || !active) return;
    const { blocks, prio } = takeVisibleFirst(toneQueue);
    if (!blocks.length) return;
    toneBusy = true;
    const gen = generation;
    let res = null;
    try {
      res = await withTimeout(chrome.runtime.sendMessage({ type: 'toneScore', prio, texts: blocks.map((b) => blockText(b).slice(0, 600)) }), 120000);
    } catch (_) { /* bleibt unscharf */ }
    toneBusy = false;
    // Veraltete Antwort (Einstellungen geändert): Warteschlange trotzdem weiter abarbeiten.
    if (gen !== generation || !active) { if (active) flushTone(); return; }
    if (res && res.ok) {
      res.results.forEach((r, i) => {
        const b = blocks[i];
        if (b.isConnected) trail(b, { schritt: 'ton', wert: r.diff, beispiele: r.knn, positiv: !!r.positive });
        if (!b.isConnected || !b.dataset.sfHit || !goodNews(b, r)) return;
        b.dataset.sfPositive = String(r.diff);
        logAuto(b, 'gute-nachricht');
        unhide(b);
        clearedBlocks.add(b);
      });
      reportCount();
    } else if (res && isOffError(res.error)) {
      toneUnavailable = true;
      toneQueue.clear();
      return;
    }
    if (toneQueue.size) flushTone();
  }

  /* ---------------- Bedeutungs-Filter (Stufe 2) ---------------- */

  const SEM_BATCH = 24;
  const SEM_PRIO_BATCH = 12;
  const SEM_MIN_WORDS = 4;

  /** Im sichtbaren Bereich oder knapp darunter (eine halbe Bildschirmhöhe), laut onViewChange. */
  function inView(el) {
    return nearView.has(el);
  }

  function wordCount(text) {
    return text.split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w)).length;
  }
  const semQueue = new Set();
  // Höchstens eine Anfrage ohne und eine mit Vorrang gleichzeitig. Gemessen (1.30.4, 6 Seiten): Bilder,
  // die auf die KI warten, warteten im Median 0,3 s nur darauf, dass eine andere Anfrage dieser Seite
  // fertig wird; ihr eigener Teaser brauchte dann 0,1 s. Jetzt überholen sie (im Hintergrund vorrangig).
  let semReqs = 0;
  let semPrioReqs = 0;
  let semUnavailable = false; // Modell fehlt: auf dieser Seite nicht weiter nachfragen

  /** Teaser gesammelt an das lokale Sprachmodell geben (eine Anfrage, dazu höchstens eine mit Vorrang). */
  async function flushSem() {
    if (semPrioReqs || !semQueue.size || !semanticOn() || !active) return;
    // Sichtbare Teaser zuerst, in kleinerem Paket und mit Vorrang (überholen im Hintergrund die
    // Gegenprüfungen); der Rest danach in großen Paketen.
    const live = [];
    for (const b of semQueue) {
      if (!b.isConnected || b.dataset.sfHit || b.dataset.sfRevealed || closestDeep(b, '[data-sf-hit]') || clearedBlocks.has(b)) semQueue.delete(b);
      else live.push(b);
    }
    if (!live.length) return;
    // Vorrang: sichtbar oder ein fertig geprüftes Bild wartet auf diesen Teaser
    const visible = live.filter((b) => inView(b) || kiHold.has(b)).sort((x, y) => kiHold.has(y) - kiHold.has(x));
    if (semReqs && !visible.length) return; // läuft schon eine, der Rest wartet
    // Neue Teaser, deren Sichtbarkeit der Browser noch nicht gemeldet hat (meist im nächsten Bild):
    // kurz warten, damit sichtbare nicht in einem großen Paket ohne Vorrang landen.
    if (!visible.length && live.some((b) => !viewKnown.has(b))) {
      const now = performance.now();
      if (!semViewWait) semViewWait = now;
      if (now - semViewWait < 150) { setTimeout(flushSem, 40); return; }
    }
    semViewWait = 0;
    const prio = visible.length > 0;
    const blocks = (prio ? visible : live).slice(0, prio ? SEM_PRIO_BATCH : SEM_BATCH);
    for (const b of blocks) { semQueue.delete(b); semInflight.add(b); }
    semReqs++;
    if (prio) semPrioReqs++;
    const gen = generation;
    let res = null;
    try {
      res = await withTimeout(chrome.runtime.sendMessage({ type: 'semScore', prio, texts: blocks.map((b) => blockText(b).slice(0, 600)) }), 120000);
    } catch (_) { /* Zeitüberschreitung o. Ä.: diese Teaser bleiben sichtbar */ }
    semReqs--;
    if (prio) semPrioReqs--;
    for (const b of blocks) { semInflight.delete(b); unwatchView(b); }
    // Veraltete Antwort (Einstellungen geändert): Warteschlange trotzdem weiter abarbeiten.
    if (gen !== generation || !active) { for (const b of blocks) releaseHeld(b); if (active) flushSem(); return; }
    if (res && res.ok) {
      res.results.forEach((r, i) => {
        const b = blocks[i];
        if (!b.isConnected) return;
        if (logOn()) b.__sfKi = { wert: r.wert, schwelle: r.schwelle }; // fürs Protokoll: wie knapp war es?
        if (r.hide) {
          hit(b, 'Bedeutung', { block: b, why: 'ki', tone: r.tone });
          if (b.dataset.sfHit) sampleOffer('ki', b);
        } else sampleOffer('sichtbar', b);
      });
      reportCount();
    } else if (res && isOffError(res.error)) {
      semUnavailable = true;
      semQueue.clear();
      for (const b of [...kiHold.keys()]) releaseHeld(b);
      return;
    }
    for (const b of blocks) releaseHeld(b); // Treffer: Block ist ohnehin unscharf
    if (semQueue.size) flushSem();
  }

  function train(block, label) {
    const text = blockText(block);
    if (!text) return;
    try {
      chrome.runtime.sendMessage({ type: 'train', label, text }).catch(() => {});
    } catch (_) { /* Erweiterung neu geladen */ }
  }

  function toast(text, ms) {
    for (const old of document.querySelectorAll('.sf-toast')) old.remove();
    const t = document.createElement('div');
    t.className = 'sf-toast';
    t.textContent = text;
    (document.body || document.documentElement).appendChild(t);
    setTimeout(() => t.remove(), ms || 2600);
  }

  /* ---------------- Automatische Einstufung unbekannter Seiten ----------------
   * Nicht gelistete Seiten gelten als Nachrichtenseite (Bilder bis zur Prüfung unscharf). Zeigt
   * eine solche Seite über mehrere Aufrufe viele geprüfte, harmlose Bilder und keinen einzigen
   * Treffer (Text, Bild, KI), gilt sie still als Nicht-Nachrichtenseite. Gemessen: Echte
   * Nachrichtenseiten hatten schon beim ersten Aufruf 9 bis 41 Treffer. Kommt auf einer so
   * eingestuften Seite doch ein Treffer, gilt sie sofort und dauerhaft wieder als Nachrichtenseite.
   */
  const AUTO_PAGES = 3; // Seitenaufrufe
  const AUTO_IMAGES = 30; // geprüfte, harmlose Bilder insgesamt
  const AUTO_AFTER_MS = 12000; // je Seitenaufruf erst danach zählen
  const STATS_MAX_HOSTS = 300;
  let pageImgOk = 0;
  let pageHits = 0;
  let statsTimer = null;

  /** Host, der automatisch eingestuft werden darf (nicht gelistet, nicht selbst eingestuft), sonst ''. */
  function autoHost() {
    if (window !== window.top || !settings.calmImages || !settings.ocr) return '';
    const h = S.normalizeHost(location.hostname);
    if (!h || globalThis.SFSiteKind.hostKind(h, settings.siteKinds) !== null) return '';
    if (autoKinds[h] === 'news') return ''; // schon einmal zurückgenommen: bleibt Nachrichtenseite
    return h;
  }

  function scheduleSiteStats() {
    pageImgOk = 0;
    pageHits = 0;
    if (autoHost() && !calmAuto) statsTimer = setTimeout(() => { statsTimer = null; recordSiteStats().catch(() => {}); }, AUTO_AFTER_MS);
  }

  async function recordSiteStats() {
    const h = autoHost();
    if (!h || !active || calmAuto) return;
    const all = (await chrome.storage.local.get('siteStats')).siteStats || {};
    const st = all[h] || { pages: 0, imgOk: 0, hits: 0 };
    st.pages++;
    st.imgOk += pageImgOk;
    st.hits += pageHits;
    st.t = Date.now();
    all[h] = st;
    const hosts = Object.keys(all);
    if (hosts.length > STATS_MAX_HOSTS) {
      hosts.sort((a, b) => (all[a].t || 0) - (all[b].t || 0));
      for (const old of hosts.slice(0, hosts.length - STATS_MAX_HOSTS)) delete all[old];
    }
    await chrome.storage.local.set({ siteStats: all });
    if (st.hits === 0 && st.pages >= AUTO_PAGES && st.imgOk >= AUTO_IMAGES) await setAutoKind(h, 'calm');
  }

  async function setAutoKind(h, kind) {
    const cur = (await chrome.storage.local.get('autoKinds')).autoKinds || {};
    cur[h] = kind;
    const hosts = Object.keys(cur);
    if (hosts.length > STATS_MAX_HOSTS) for (const old of hosts.slice(0, hosts.length - STATS_MAX_HOSTS)) delete cur[old];
    await chrome.storage.local.set({ autoKinds: cur }); // storage.onChanged wendet die Einstufung an
  }

  /** Treffer auf einer automatisch als harmlos eingestuften Seite: sofort wieder Nachrichtenseite. */
  function revertAutoCalm() {
    calmAuto = false;
    calmSite = false;
    document.documentElement.classList.remove('sf-calm');
    if (shadowSheet) shadowSheet.replaceSync(SHADOW_CSS);
    const h = S.normalizeHost(window.top !== window ? (safeTopHost() || location.hostname) : location.hostname);
    if (h) setAutoKind(h, 'news').catch(() => {});
  }

  /** Rechtsklickmenü: "Will ich nicht sehen" / "Will ich sehen". */
  function onContextAction(action) {
    const target = lastCtxTarget;
    if (!target || !target.isConnected) return;
    const el = target.nodeType === 1 ? target : target.parentElement;
    if (!el) return;
    if (action === 'zone') { startZonePicker(el); return; }
    if (action === 'why') { whyAt(el); return; }
    const ph = el.closest('.sf-placeholder');
    const hidden = ph ? ph.__sfBlock : closestDeep(el, '[data-sf-hit]');
    if (action === 'block') {
      if (hidden) {
        train(hidden, 'b');
        logEvent('bewertet', hidden, { bewertung: 'ausblenden' });
        suggestBar(hidden);
        return;
      }
      const fb = el.closest('.sf-feedback');
      const block = findBlock((fb && fb.__sfBlock) || el); // Auswahlleiste hat keinen Block
      if (!block || block === document.body || block === document.documentElement) {
        toast('Hier wurde kein einzelner Inhaltsblock erkannt.');
        return;
      }
      train(block, 'b');
      logCount('selbst');
      logEvent('selbst-ausgeblendet', block);
      if (active) {
        delete block.dataset.sfRevealed;
        clearedBlocks.delete(block);
        hit(block, 'von dir ausgeblendet', { block, force: true, why: 'du' });
      }
      suggestBar(block);
    } else if (action === 'ok') {
      if (hidden) {
        train(hidden, 'o');
        reveal(hidden, ph, { feedback: false, how: 'rechtsklick', rating: 'zeigen' });
      } else {
        const block = findBlock(el);
        train(block, 'o');
        if (block) logEvent('bewertet', block, { bewertung: 'zeigen' });
        clearedBlocks.add(block);
      }
      toast('Gemerkt: will ich sehen');
    }
  }

  /**
   * Markante Begriffe eines Blocks als Schlagwort-Vorschläge: längere Wörter, bevorzugt
   * großgeschrieben (Hauptwörter), häufig, und solche, die das Lernmodell schon mit
   * "ausblenden" verbindet. Füllwörter und bereits bekannte Schlagwörter fallen weg.
   */
  function suggestTerms(block, max) {
    const text = blockText(block);
    const words = text.match(/[\p{L}][\p{L}\p{N}]{4,}/gu) || [];
    const stats = new Map();
    for (const w of words) {
      const n = globalThis.SFMatch.normalize(w);
      if (!n || L.STOPWORDS.has(n) || n.length < 5) continue;
      const cur = stats.get(n) || { word: w, count: 0, cap: false };
      cur.count++;
      if (/^\p{Lu}/u.test(w) && !cur.cap) { cur.cap = true; cur.word = w; }
      stats.set(n, cur);
    }
    const out = [];
    for (const [n, st] of stats) {
      if (matcher && matcher.find(st.word)) continue; // schon abgedeckt
      const f = model && model.f && model.f[n];
      const learned = f && model.docs.b && model.docs.o
        ? Math.log((f[0] + 1) / (model.docs.b + 2)) - Math.log((f[1] + 1) / (model.docs.o + 2)) : 0;
      const score = st.count * 1.5 + (st.cap ? 2 : 0) + Math.min(st.word.length, 14) / 7 + Math.max(0, learned);
      out.push({ word: st.word, score });
    }
    out.sort((a, b) => b.score - a.score);
    // Hauptwörter (großgeschrieben) bevorzugen; kleingeschriebene nur, wenn sonst zu wenig da ist.
    const caps = out.filter((x) => /^\p{Lu}/u.test(x.word));
    const list = caps.length >= 3 ? caps : out;
    return list.slice(0, max).map((x) => x.word);
  }

  /** Nach "Will ich nicht sehen": Begriffe aus dem Artikel als Schlagwörter anbieten. */
  function suggestBar(block) {
    const terms = suggestTerms(block, 8);
    if (!terms.length) { toast('Gemerkt: will ich nicht sehen'); return; }
    const bar = overlayBar(block);
    bar.classList.add('sf-suggest');
    const label = document.createElement('span');
    label.textContent = 'Gemerkt. Auch als Schlagwort künftig unscharf stellen:';
    const chips = document.createElement('span');
    chips.className = 'sf-chips';
    const chosen = new Set();
    for (const t of terms) {
      const chip = button(t, () => {
        if (chosen.has(t)) { chosen.delete(t); chip.classList.remove('sf-on'); }
        else { chosen.add(t); chip.classList.add('sf-on'); }
        chip.setAttribute('aria-pressed', String(chosen.has(t)));
        add.disabled = !chosen.size;
      });
      chip.classList.add('sf-chip');
      chip.setAttribute('aria-pressed', 'false');
      chips.append(chip);
    }
    const add = button('Hinzufügen', async () => {
      const list = [...chosen];
      if (!list.length) return;
      closeBar(block);
      const s = await S.load();
      const have = new Set(s.keywords.map((k) => k.toLowerCase()));
      const fresh = list.filter((t) => !have.has(t.toLowerCase()));
      await S.save({ keywords: s.keywords.concat(fresh) });
      toast(fresh.length === 1 ? `„${fresh[0]}“ ist jetzt ein Schlagwort` : `${fresh.length} Schlagwörter hinzugefügt`);
    });
    add.classList.add('sf-primary');
    add.disabled = true;
    const close = iconButton('close', 'Schließen', () => closeBar(block));
    bar.append(label, chips, add, close);
    setTimeout(() => { if (block.__sfBar === bar && !chosen.size) closeBar(block); }, 30000);
  }

  /** Nach dem Aufdecken kurz nachfragen, ob das Ausblenden richtig war. */
  function showFeedback(block, kw) {
    if (!block.parentNode) return;
    const bar = document.createElement('div');
    bar.className = 'sf-feedback';
    bar.__sfBlock = block;
    const label = document.createElement('span');
    label.textContent = 'War das Ausblenden richtig?';
    const yes = button('Ja, ausblenden', () => {
      train(block, 'b');
      bar.remove();
      delete block.dataset.sfRevealed;
      for (const img of block.querySelectorAll('img')) delete img.dataset.sfRevealed;
      hit(block, kw, { block, force: true, noTone: true });
    });
    const no = button('Nein, will ich sehen', () => {
      train(block, 'o');
      clearedBlocks.add(block);
      bar.textContent = 'Gemerkt.';
      setTimeout(() => bar.remove(), 1200);
    });
    bar.append(label, yes, no);
    block.parentNode.insertBefore(bar, block);
    setTimeout(() => bar.remove(), 20000);
  }

  /**
   * Knopf zum Aufdecken. Mit der Option „Aufdecken nur durch Gedrückthalten“ muss er
   * HOLD_MS lang gedrückt werden (Maus, Touch oder Enter/Leertaste); ein kurzer Klick zeigt
   * nur einen Hinweis.
   */
  function revealButton(text, onReveal) {
    if (!settings.revealHold) return button(text, onReveal);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sf-btn sf-hold';
    b.title = 'Gedrückt halten zum Anzeigen';
    // Ladekreis: grauer Ring, der sich beim Gedrückthalten blau füllt.
    const ring = ringSvg();
    const label = document.createElement('span');
    label.textContent = text;
    b.append(ring, label);
    let timer = null;
    let done = false;
    const start = (ev) => {
      if (ev.button !== undefined && ev.button !== 0) return; // Rechtsklick: Menü, nicht aufdecken
      ev.preventDefault();
      ev.stopPropagation();
      if (timer || done) return;
      b.classList.add('sf-holding');
      timer = setTimeout(() => {
        timer = null;
        done = true;
        b.classList.remove('sf-holding');
        onReveal();
      }, HOLD_MS);
    };
    const cancel = (ev) => {
      if (ev) ev.stopPropagation();
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      b.classList.remove('sf-holding');
    };
    b.addEventListener('pointerdown', start);
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(t, cancel);
    b.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) start(e); });
    b.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') cancel(e); });
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!done) toast('Zum Anzeigen gedrückt halten');
    });
    return b;
  }

  function button(text, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sf-btn';
    b.textContent = text;
    b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); onClick(); });
    return b;
  }

  // Eigene, gezeichnete Symbole (24er-Raster, nur Linien) – Emoji sehen je System anders aus und sind klein schlecht
  // lesbar. Daumen runter ist der gespiegelte Daumen rauf (content.css).
  const ICONS = {
    up: ['M7 10.4v9.4H4.3A1.3 1.3 0 0 1 3 18.5v-6.8a1.3 1.3 0 0 1 1.3-1.3H7l3.7-7.2c1.7 0 2.9 1.6 2.5 3.2l-.8 3.3h5.4c1.5 0 2.5 1.4 2.2 2.8l-1.4 5.6a2.3 2.3 0 0 1-2.2 1.7H7'],
    info: ['M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6z', 'M12 11.2v5.4', 'M12 7.7v.01'],
    close: ['M6.8 6.8l10.4 10.4', 'M17.2 6.8 6.8 17.2'],
    check: ['M5 12.6l4.4 4.4L19 7.6'],
  };
  ICONS.down = ICONS.up;

  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', `sf-ico sf-ico-${name}`);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of ICONS[name]) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      // „all: initial“ der Leiste (content.css) setzt auch die Form zurück – deshalb zusätzlich als Stil
      path.style.setProperty('d', `path("${d}")`, 'important');
      svg.append(path);
    }
    return svg;
  }

  /** Runder Knopf nur mit Symbol; der Text steht als Tooltip und für Vorleseprogramme dabei. */
  function iconButton(name, title, onClick) {
    const b = button('', onClick);
    b.classList.add('sf-ibtn', `sf-i-${name}`);
    b.append(icon(name));
    b.title = title;
    b.setAttribute('aria-label', title);
    return b;
  }

  /** Leiste zeigt nur noch eine Bestätigung (Haken + Text). */
  function barDone(bar, text) {
    const t = document.createElement('span');
    t.textContent = text;
    bar.classList.add('sf-done');
    bar.replaceChildren(icon('check'), t);
  }

  function barSep() {
    const s = document.createElement('span');
    s.className = 'sf-sep';
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  /* ---------------- „Warum unscharf?“ ---------------- */

  let presetMatchers = null;

  /** Aus welcher Liste stammt ein Schlagwort? (Name der Vorschlagsliste oder „deine Liste“) */
  function listOf(kw) {
    const P = globalThis.SFPresets;
    if (compile(settings.keywords).find(kw)) return 'deiner eigenen Schlagwortliste';
    if (!presetMatchers) presetMatchers = P.PRESETS.map((p) => [p, compile(p.terms)]);
    const hitP = presetMatchers.find(([p, m]) => settings.presets.includes(p.id) && m.find(kw));
    return hitP ? `der Liste „${hitP[0].name}“` : 'einer Liste';
  }

  function explain(block) {
    // Nach dem Aufdecken sind die Markierungen weg; dann den gemerkten Grund nehmen.
    const last = block.__sfLast || {};
    const kw = block.dataset.sfHit || last.kw || '';
    switch (block.dataset.sfWhy || last.why) {
      case 'text': return `Schlagwort „${kw}“ aus ${listOf(kw)} im Text.`;
      case 'bildtext': return `Schlagwort „${kw}“ aus ${listOf(kw)} in der Bildbeschreibung.`;
      case 'ocr': return `Schlagwort „${kw}“ aus ${listOf(kw)} als Schrift im Bild.`;
      case 'ki': return 'Die KI hält den Inhalt für inhaltlich nah an einem gesperrten Thema oder an Inhalten, die du ausgeblendet hast.';
      case 'gelernt': return `Gelernt aus deinen Bewertungen (${kw.replace('gelernt, ', '')} sicher).`;
      case 'du': return 'Von dir mit 👎 ausgeblendet.';
      case 'bereich': return 'Gesperrter Bereich dieser Seite.';
      case 'fehler': return 'Das Bild konnte nicht geprüft werden (Einstellung: bei Fehlern ausblenden).';
      default: return kw ? `Treffer: „${kw}“.` : 'Unbekannter Grund.';
    }
  }

  /** ⓘ klappt die Begründung als zweite Zeile auf und wieder zu. */
  function whyButton(block, bar) {
    const b = iconButton('info', 'Warum war das unscharf?', () => {
      const open = bar.querySelector('.sf-why');
      if (open) open.remove();
      else {
        const info = document.createElement('div');
        info.className = 'sf-why';
        info.textContent = explain(block);
        bar.append(info);
      }
      b.setAttribute('aria-expanded', String(!open));
    });
    b.setAttribute('aria-expanded', 'false');
    return b;
  }

  /** Rechtsklick → „Warum unscharf?“ */
  function whyAt(el) {
    const ph = el.closest('.sf-placeholder');
    const block = ph ? ph.__sfBlock : closestDeep(el, '[data-sf-hit]');
    if (block) { toast(explain(block), 6000); return; }
    const img = el.tagName === 'IMG' ? el : el.querySelector && el.querySelector('img[data-sf]');
    const st = img && img.dataset.sf;
    if (st === 'pending' || st === 'wait') toast('Dieses Bild wird noch auf Schrift geprüft. Gedrückt halten zeigt es sofort.', 6000);
    else if (st === 'err') toast('Dieses Bild konnte nicht geprüft werden und bleibt laut Einstellung unscharf.', 6000);
    else if (el.closest('[data-sf-veto]')) toast('Ein Schlagwort traf, aber die KI hält den Inhalt für harmlos – daher sichtbar.', 6000);
    else if (el.closest('[data-sf-positive]')) toast('Gesperrtes Thema, aber eine gute Nachricht – daher sichtbar.', 6000);
    else toast('Hier ist nichts unscharf.', 3000);
  }

  /* ---------------- Gesperrte Bereiche (Rubriken) ---------------- */

  function firstHeading(el) {
    const h = el.querySelector('h1, h2, h3, h4, h5, h6');
    return h ? h.textContent.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  }

  /** Wendet die Bereichsregeln dieser Seite an (auch auf nachgeladene Inhalte). */
  function applyZones() {
    if (!active) return;
    for (const z of zoneRules) {
      let els;
      try { els = document.querySelectorAll(z.sel); } catch (_) { continue; }
      for (const el of els) {
        if (el.dataset.sfHit || el.dataset.sfRevealed || closestDeep(el, '[data-sf-hit]')) continue;
        if (z.head && firstHeading(el) !== z.head) continue;
        el.__sfZone = z;
        hit(el, 'Bereich', { block: el, force: true, why: 'bereich' });
      }
    }
  }

  async function removeZone(z) {
    const s = await S.load();
    await S.save({ zones: s.zones.filter((x) => !(x.host === z.host && x.sel === z.sel && x.head === z.head)) });
    toast('Bereich wird nicht mehr gesperrt');
  }



  function countTeasers(el) {
    return Math.max(el.querySelectorAll('h1, h2, h3, h4, h5, h6').length, el.querySelectorAll('article, li').length);
  }

  /** Vorschlag für den Bereich: nächster Vorfahre des Beitrags, der mehrere Beiträge enthält. */
  function zoneCandidate(el) {
    const start = findBlock(el);
    for (let cur = start.parentElement; cur && cur !== document.body && cur !== document.documentElement; cur = cur.parentElement) {
      if (cur.tagName === 'MAIN') break;
      if (countTeasers(cur) >= 2) return cur;
    }
    return start;
  }

  function descriptor(e) {
    if (e.id && /^[A-Za-z][\w-]{1,60}$/.test(e.id) && !/\d{3,}/.test(e.id)) return '#' + CSS.escape(e.id);
    const cls = [...e.classList]
      .filter((c) => !c.startsWith('sf-') && c.length < 40 && !/\d{2,}/.test(c) && !/^(is|has|js)-/.test(c))
      .slice(0, 3);
    return e.tagName.toLowerCase() + cls.map((c) => '.' + CSS.escape(c)).join('');
  }

  /** Möglichst stabiler CSS-Selektor: id oder Tag+Klassen, bei Bedarf mit Eltern-Elementen. */
  function selectorFor(el) {
    const parts = [descriptor(el)];
    let cur = el;
    for (let i = 0; i < 4 && !/[#.]/.test(parts[0]); i++) {
      cur = cur.parentElement;
      if (!cur || cur === document.body || cur === document.documentElement) break;
      parts.unshift(descriptor(cur));
    }
    return parts.join(' > ');
  }

  function makeZoneRule(el) {
    const sel = selectorFor(el);
    let count = 0;
    try { count = document.querySelectorAll(sel).length; } catch (_) { /* ungültig */ }
    // Überschrift nur speichern, wenn der Selektor mehrere Bereiche trifft (z. B. alle Rubriken).
    const title = firstHeading(el);
    const head = count > 1 ? title : '';
    // label dient nur der Anzeige in den Einstellungen.
    return { host: S.normalizeHost(location.hostname), sel, head, label: title };
  }

  /** Auswahl wie bei Adblock: Bereich markieren, mit Größer/Kleiner anpassen, speichern. */
  function startZonePicker(target) {
    document.querySelectorAll('.sf-picker').forEach((b) => b.remove());
    document.querySelectorAll('.sf-pick').forEach((e) => e.classList.remove('sf-pick'));
    let el = zoneCandidate(target);
    const smaller = [];
    const bar = document.createElement('div');
    bar.className = 'sf-feedback sf-picker';
    const label = document.createElement('span');
    const update = () => {
      document.querySelectorAll('.sf-pick').forEach((e) => e.classList.remove('sf-pick'));
      el.classList.add('sf-pick');
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const head = firstHeading(el);
      label.textContent = `Diesen Bereich auf ${location.hostname} immer sperren?` + (head ? ` – „${head}“` : '');
    };
    const cleanup = () => {
      el.classList.remove('sf-pick');
      bar.remove();
      document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(); };
    const bigger = button('Größer', () => {
      const p = el.parentElement;
      if (!p || p === document.body || p === document.documentElement) { toast('Größer geht nicht'); return; }
      smaller.push(el);
      el = p;
      update();
    });
    const less = button('Kleiner', () => {
      if (smaller.length) el = smaller.pop();
      else {
        const child = [...el.children].find((c) => c.contains(target));
        if (!child) { toast('Kleiner geht nicht'); return; }
        el = child;
      }
      update();
    });
    const save = button('Sperren', async () => {
      const rule = makeZoneRule(el);
      cleanup();
      const s = await S.load();
      if (!s.zones.some((z) => z.host === rule.host && z.sel === rule.sel && z.head === rule.head)) {
        await S.save({ zones: s.zones.concat(rule) });
      }
      toast('Bereich wird ab jetzt unscharf gestellt');
    });
    save.classList.add('sf-primary');
    const cancel = button('Abbrechen', cleanup);
    bar.append(label, bigger, less, save, cancel);
    (document.body || document.documentElement).appendChild(bar);
    document.addEventListener('keydown', onKey, true);
    update();
  }

  /* ---------------- Ausblenden ---------------- */

  /** Liefert true, wenn der Block jetzt ausgeblendet ist. */
  function hit(el, kw, opts) {
    opts = opts || {};
    const block = opts.block || findBlock(el);
    if (!block || !block.dataset) return false;
    // Nie die ganze Seite: Text direkt unter <body> o. Ä.
    if (block === document.body || block === document.documentElement || block.tagName === 'MAIN') return false;
    if (!opts.force && clearedBlocks.has(block)) return false;
    if (block.dataset.sfHit || block.dataset.sfRevealed || closestDeep(block, '[data-sf-hit]')) return false;
    // Bewusst geöffneter Artikel: automatische Treffer im Artikeltext nicht ausblenden.
    if (AUTO_WHY.has(opts.why) && inTrustedArea(block)) return false;
    // Knöpfe, Menüs, Kopf- und Fußleiste der Seite: keine Inhalte.
    if (AUTO_WHY.has(opts.why) && isPageChrome(el, block)) return false;
    // Lernfilter: Schlagwort trifft, aber laut Bewertungen will der Nutzer das sehen.
    if (!opts.force && learningActive()) {
      const s = L.score(model, blockText(block));
      if (s && s.known >= LEARN_KEEP_KNOWN && s.p < LEARN_KEEP) {
        clearedBlocks.add(block);
        block.dataset.sfLearnOk = String(Math.round(s.p * 100));
        if (logOn()) {
          logCount('automatisch', 'lernfilter');
          logEvent('automatisch', block, { wie: 'lernfilter', treffer: kw, grund: opts.why || '' });
        }
        return false;
      }
    }
    // Ton schon bekannt (KI-Treffer: Bedeutung und Ton kommen in einer Antwort): Eine gute Nachricht wird
    // gar nicht erst unscharf. Bis 1.31.2 wurde sie unscharf und kurz darauf wieder scharf.
    if (opts.tone && toneWanted(block, kw, opts) && goodNews(block, opts.tone)) {
      clearedBlocks.add(block);
      block.dataset.sfPositive = String(opts.tone.diff);
      if (logOn()) {
        trail(block, Object.assign({ schritt: 'ton', treffer: kw, grund: opts.why || '', wert: opts.tone.diff, beispiele: opts.tone.knn, positiv: true, ohneUnscharf: true },
          block.__sfKi ? { ki: block.__sfKi.wert, kiSchwelle: block.__sfKi.schwelle } : {}));
        logCountReason('treffer', kw, opts.why);
        logCount('automatisch', 'gute-nachricht');
        logEvent('automatisch', block, { wie: 'gute-nachricht', treffer: kw, grund: opts.why || '', ohneUnscharf: true });
      }
      return false;
    }
    block.dataset.sfHit = kw;
    if (opts.why) block.dataset.sfWhy = opts.why;
    if (logOn()) {
      trail(block, Object.assign({ schritt: 'unscharf', treffer: kw, grund: opts.why || '' },
        opts.why === 'ki' && block.__sfKi ? { wert: block.__sfKi.wert, schwelle: block.__sfKi.schwelle } : {}));
      if (opts.tone) trail(block, { schritt: 'ton', wert: opts.tone.diff, beispiele: opts.tone.knn, positiv: !!opts.tone.positive });
      logCountReason('treffer', kw, opts.why);
      logLate(block);
    }
    // Schlagwort-Treffer mit dem Sprachmodell gegenprüfen (bleibt bis dahin unscharf).
    if (settings.semantic && settings.semanticVeto && !semUnavailable && !opts.noTone && isKeywordReason(kw)) {
      // Eigene Schlagwörter: nur ein „Will ich trotzdem sehen“-Wunsch darf sie aufdecken.
      if (ownMatcher && !ownMatcher.empty && ownMatcher.find(blockText(block))) block.__sfOwn = true;
      vetoQueue.add(block);
      watchView(block);
      scheduleVeto();
    }
    // Gute Nachrichten trotz Thema: Ton nachträglich prüfen (bleibt bis dahin unscharf).
    // Eigene Schlagwörter nie: wer einen Namen einträgt, will auch freundliche Meldungen dazu nicht sehen.
    // Ist der Ton schon bekannt (opts.tone, hier also nicht gut genug), entfällt die zweite Anfrage.
    if (!opts.tone && !toneUnavailable && toneWanted(block, kw, opts)) {
      toneQueue.add(block);
      watchView(block);
      scheduleTone();
    }
    // Bereits markierte Treffer im Inneren zählen nicht doppelt.
    for (const inner of hitBlocks) if (inner !== block && containsDeep(block, inner)) unhide(inner);
    hitBlocks.add(block);
    pageHits++;
    if (calmAuto) revertAutoCalm();

    if (settings.display === 'hide') {
      classSoon(block, 'sf-hidden', true);
    } else if (settings.display === 'blur') {
      // Nur unscharf, ohne Hinweis auf das Schlagwort und ohne Knöpfe.
      // Gedrückt halten (Ladekreis) zeigt den Inhalt, danach 👍/👎.
      classSoon(block, 'sf-blurred', true);
      block.addEventListener('pointerdown', onBlurDown, true);
      block.addEventListener('click', onBlurClick, true);
    } else {
      const ph = document.createElement(block.tagName === 'LI' ? 'li' : 'div');
      ph.className = 'sf-placeholder';
      ph.__sfBlock = block;
      const label = document.createElement('span');
      label.className = 'sf-ph-text';
      label.setAttribute('role', 'button');
      label.tabIndex = 0;
      label.title = 'Klicken zum Anzeigen';
      label.textContent = block.__sfZone ? 'Gesperrter Bereich' : 'Ausgeblendet';
      const actions = document.createElement('span');
      actions.className = 'sf-ph-actions';
      const keep = button('Passt so', () => {
        train(block, 'b');
        logEvent('bewertet', block, { bewertung: 'ausblenden' });
        actions.textContent = '✓ gemerkt';
      });
      keep.title = 'Richtig ausgeblendet – merken';
      const want = revealButton('Will ich sehen', () => {
        train(block, 'o');
        reveal(block, ph, { feedback: false, how: 'will-sehen', rating: 'zeigen' });
        toast('Gemerkt: will ich sehen');
      });
      want.title = 'Falsch ausgeblendet – anzeigen und merken';
      const show = revealButton('Anzeigen', () => reveal(block, ph, { feedback: !block.__sfZone }));
      if (block.__sfZone) {
        actions.append(show, button('Bereich nicht mehr sperren', () => removeZone(block.__sfZone)));
      } else {
        actions.append(show, keep, want);
      }
      ph.append(label, actions);
      const phReveal = () => {
        if (settings.revealHold) { toast('Zum Anzeigen „Anzeigen“ gedrückt halten'); return; }
        reveal(block, ph, { feedback: !block.__sfZone });
      };
      ph.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); phReveal(); });
      label.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); phReveal(); } });
      block.classList.add('sf-hidden-ph');
      block.parentNode && block.parentNode.insertBefore(ph, block);
      block.__sfPlaceholder = ph;
    }
    if (isKeywordReason(kw) && (opts.why === 'text' || opts.why === 'bildtext' || opts.why === 'ocr')) sampleOffer('schlagwort', block);
    scheduleReport();
    return true;
  }

  function unhide(block) {
    if (block.__sfBar && !block.__sfBar.contains(document.activeElement)) closeBar(block);
    block.classList.remove('sf-hidden', 'sf-blurred', 'sf-hidden-ph');
    block.removeEventListener('click', onBlurClick, true);
    block.removeEventListener('pointerdown', onBlurDown, true);
    cancelHold();
    if (block.__sfPlaceholder) { block.__sfPlaceholder.remove(); block.__sfPlaceholder = null; }
    delete block.dataset.sfHit;
    delete block.dataset.sfWhy;
    hitBlocks.delete(block);
    // Bilder im Block wurden übersprungen, solange er ausgeblendet war: jetzt prüfen
    // (nach dem Aufrufer, der den Block meist noch als geprüft markiert).
    queueMicrotask(() => {
      if (!active || !block.isConnected || block.dataset.sfHit) return;
      const imgs = block.tagName === 'IMG' ? [block] : imagesDeep(block);
      for (const img of imgs) {
        if (img.dataset.sf === 'ok' || img.dataset.sf === 'small') continue;
        // Treffer in der Schrift des Bildes: Er hat diesen Block unscharf gemacht, und der Block ist jetzt
        // freigegeben (Gegenprüfung, zweite Meinung, gute Nachricht). Bis 1.31.7 blieb das Bild im Zustand
        // „Treffer“ per CSS unscharf – ohne Block, an dem das Aufdecken hängt.
        if (img.dataset.sf === 'hit') { if (!closestDeep(img, '[data-sf-hit]')) setState(img, 'ok'); continue; }
        // Prüfung wurde abgebrochen, als der Block ausgeblendet wurde („pending“ ohne OCR-Auftrag):
        // neu starten, sonst bliebe das Bild für immer unscharf.
        if (['pending', 'wait', 'err'].includes(img.dataset.sf)) delete img.dataset.sfSrc;
        processImage(img);
      }
    });
  }

  /**
   * Unscharfer Block: Drücken startet sofort den Ladekreis in der Blockmitte; wer gedrückt hält,
   * bis er voll ist, sieht den Inhalt. Loslassen, Wegziehen oder Scrollen bricht ab. Ohne die
   * Option „Gedrückthalten“ genügt ein Klick. Klicks auf Links im unscharfen Block werden
   * abgefangen.
   */
  let hold = null; // { block, ring, timer, x, y }

  function onBlurDown(ev) {
    if (ev.button !== 0) return; // Rechtsklick bleibt fürs Menü
    const block = ev.currentTarget;
    ev.preventDefault();
    ev.stopPropagation();
    beginHold(ev, () => revealBlurred(block), block);
  }

  /** Bilder, die noch geprüft werden, lassen sich ebenso per Gedrückthalten aufdecken. */
  function pendingImageAt(target) {
    const img = target && target.tagName === 'IMG' ? target : null;
    // „hit“ ohne unscharfen Block darum sollte es nicht geben; falls doch, bleibt das Bild so aufdeckbar.
    return img && ['wait', 'pending', 'err', 'hit'].includes(img.dataset.sf) && !img.dataset.sfRevealed &&
      !closestDeep(img, '[data-sf-hit]') ? img : null;
  }

  function onPendingDown(ev) {
    if (!active || ev.button !== 0) return;
    const img = pendingImageAt(ev.target);
    if (!img) return;
    ev.preventDefault();
    ev.stopPropagation();
    beginHold(ev, () => {
      swallowNextClick();
      if (logOn()) {
        logCount('aufgedeckt', 'bild-in-pruefung');
        logEvent('aufgedeckt', img, { wie: 'bild-in-pruefung', bildStatus: img.dataset.sf });
      }
      img.dataset.sfRevealed = '1';
    }, img);
  }

  function onPendingClick(ev) {
    // Kurzer Klick auf ein noch unscharfes Bild öffnet keinen Link dahinter.
    if (active && pendingImageAt(ev.target)) { ev.preventDefault(); ev.stopPropagation(); }
  }

  /** Mitte des sichtbaren Teils eines Elements (lange Artikel ragen oft aus dem Fenster). */
  function visibleCenter(el) {
    const r = el.getBoundingClientRect();
    const left = Math.max(r.left, 0), right = Math.min(r.right, window.innerWidth);
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, window.innerHeight);
    if (right <= left || bottom <= top) return null;
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  }

  function beginHold(ev, onDone, el) {
    if (!settings.revealHold) { onDone(); return; }
    cancelHold();
    // Ladekreis in der Mitte des Bildes bzw. Textblocks, nicht unter dem Mauszeiger.
    const c = (el && visibleCenter(el)) || { x: ev.clientX, y: ev.clientY };
    const ring = holdRing(c.x, c.y);
    hold = { ring, x: ev.clientX, y: ev.clientY, timer: setTimeout(() => {
      cancelHold();
      onDone();
    }, HOLD_MS) };
    window.addEventListener('pointerup', onHoldEnd, true);
    window.addEventListener('pointercancel', onHoldCancel, true);
    window.addEventListener('pointermove', onHoldMove, true);
    window.addEventListener('blur', onHoldCancel, true);
  }

  function onHoldCancel(ev) {
    // Scrollen per Touch oder Fensterwechsel: ohne Hinweis abbrechen. Fokuswechsel innerhalb
    // der Seite (blur einzelner Elemente, im Capture-Modus ebenfalls hier) zählen nicht.
    if (ev && ev.type === 'blur' && ev.target !== window) return;
    onHoldEnd(null, true);
  }

  function onHoldMove(ev) {
    if (hold && Math.hypot(ev.clientX - hold.x, ev.clientY - hold.y) > 24) onHoldEnd(ev, true);
  }

  function onHoldEnd(_ev, moved) {
    if (!hold) return;
    cancelHold();
    if (!moved) toast('Zum Anzeigen gedrückt halten, bis der Kreis voll ist');
  }

  function cancelHold() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold.ring.remove();
    hold = null;
    window.removeEventListener('pointerup', onHoldEnd, true);
    window.removeEventListener('pointercancel', onHoldCancel, true);
    window.removeEventListener('pointermove', onHoldMove, true);
    window.removeEventListener('blur', onHoldCancel, true);
  }

  /** Ladekreis an der angegebenen Stelle (fixiert, fängt keine Mausereignisse ab). */
  function holdRing(x, y) {
    const wrap = document.createElement('div');
    wrap.className = 'sf-holdring sf-holding';
    wrap.style.setProperty('left', `${x}px`, 'important');
    wrap.style.setProperty('top', `${y}px`, 'important');
    wrap.append(ringSvg());
    (document.body || document.documentElement).appendChild(wrap);
    return wrap;
  }

  function ringSvg() {
    const NS = 'http://www.w3.org/2000/svg';
    const ring = document.createElementNS(NS, 'svg');
    ring.setAttribute('viewBox', '0 0 20 20');
    ring.setAttribute('class', 'sf-ring');
    ring.setAttribute('aria-hidden', 'true');
    for (const cls of ['sf-ring-bg', 'sf-ring-fg']) {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', '10');
      c.setAttribute('cy', '10');
      c.setAttribute('r', '8');
      c.setAttribute('class', cls);
      ring.append(c);
    }
    ring.lastChild.style.animationDuration = HOLD_MS + 'ms';
    return ring;
  }

  function onBlurClick(ev) {
    // Klicks (z. B. auf Links) im unscharfen Block nicht durchlassen; Aufdecken läuft über pointerdown.
    ev.preventDefault();
    ev.stopPropagation();
  }

  /**
   * Nach dem Aufdecken kommt beim Loslassen noch ein Klick – der darf keinen Link hinter dem
   * Bild/Text öffnen. Deshalb wird genau dieser eine Klick abgefangen (bis zur nächsten
   * neuen Berührung bzw. höchstens 5 s lang).
   */
  function swallowNextClick() {
    const stop = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      done();
    };
    const fresh = () => setTimeout(done, 0); // neue Berührung: deren Klick normal durchlassen
    const done = () => {
      window.removeEventListener('click', stop, true);
      window.removeEventListener('auxclick', stop, true);
      window.removeEventListener('pointerdown', fresh, true);
      clearTimeout(timer);
    };
    const timer = setTimeout(done, 5000);
    window.addEventListener('click', stop, true);
    window.addEventListener('auxclick', stop, true);
    // Erst nach dem aktuellen Ereignis lauschen, sonst zählt die laufende Berührung als „neu“.
    setTimeout(() => window.addEventListener('pointerdown', fresh, true), 0);
  }

  function revealBlurred(block) {
    swallowNextClick();
    const kw = block.dataset.sfHit;
    const zone = block.__sfZone;
    reveal(block, null, { feedback: false, how: settings.revealHold ? 'gedrueckt' : 'geklickt' });
    if (zone) askZoneAfterReveal(block, zone);
    else askAfterReveal(block, kw);
  }

  const BAR_MIN_WIDTH = 360;

  function closeBar(block) {
    if (block.__sfBar) {
      if (block.__sfBar.__sfRo) block.__sfBar.__sfRo.disconnect();
      block.__sfBar.remove();
    }
    block.__sfBar = null;
  }

  /**
   * Leiste über den Block setzen, sodass er frei bleibt; ohne Platz oben darunter. Maßgeblich ist die Höhe der
   * gefüllten Leiste: Bis 1.31.6 wurde sie gemessen, bevor die Knöpfe darin waren. Die Leiste wuchs danach nach
   * unten über den Block – bei einer kurzen Textzeile war der aufgedeckte Text ganz verdeckt, bei einem kleinen
   * Bild mehr als die Hälfte.
   */
  function placeBar(bar, block) {
    if (!bar.isConnected) return;
    let r = block.getBoundingClientRect();
    if (!r.width && !r.height && block.__sfPlaceholder) r = block.__sfPlaceholder.getBoundingClientRect();
    const h = bar.offsetHeight || 36, w = bar.offsetWidth || 220;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    // nicht über den rechten Rand hinaus (kleine Blöcke am Rand)
    const left = Math.max(0, Math.min(r.left, vw - w - 4));
    const top = r.top >= h + 6 ? r.top - h - 4 : r.bottom + 4;
    bar.style.setProperty('left', `${left + window.scrollX}px`, 'important');
    bar.style.setProperty('top', `${Math.max(0, top + window.scrollY)}px`, 'important');
  }

  /** Schwebende Leiste oben auf dem Block, damit das Seitenlayout (Grids usw.) unverändert bleibt. */
  function overlayBar(block) {
    closeBar(block);
    const bar = document.createElement('div');
    bar.className = 'sf-feedback sf-overlay';
    bar.__sfBlock = block;
    block.__sfBar = bar;
    let r = block.getBoundingClientRect();
    if (!r.width && !r.height && block.__sfPlaceholder) r = block.__sfPlaceholder.getBoundingClientRect();
    // Mindestens so breit, dass Frage und Knöpfe in eine Zeile passen (bei schmalen Blöcken brach die Leiste
    // sonst in zwei Zeilen um und wurde doppelt so hoch), aber nie breiter als das Fenster.
    const vw = document.documentElement.clientWidth || window.innerWidth;
    bar.style.setProperty('max-width', `${Math.max(220, Math.min(Math.max(BAR_MIN_WIDTH, r.width), vw - 8))}px`, 'important');
    bar.style.setProperty('left', `${Math.max(0, r.left + window.scrollX)}px`, 'important');
    bar.style.setProperty('top', '0px', 'important');
    bar.style.setProperty('visibility', 'hidden', 'important'); // bis sie gefüllt und platziert ist
    (document.body || document.documentElement).appendChild(bar);
    // Die Aufrufer hängen Frage und Knöpfe erst nach der Rückkehr an: gleich danach platzieren (noch vor dem
    // nächsten gezeichneten Bild) und erneut, wenn die Leiste ihre Größe ändert („ⓘ“ klappt die Begründung auf).
    const place = () => { placeBar(bar, block); bar.style.removeProperty('visibility'); };
    queueMicrotask(place);
    if (window.ResizeObserver) {
      bar.__sfRo = new ResizeObserver(place);
      bar.__sfRo.observe(bar);
    }
    // Klick außerhalb schließt die Leiste – aber erst ein Klick, der nach dem Erscheinen begonnen
    // hat (sonst schlösse das Loslassen nach dem Gedrückthalten die Leiste sofort wieder).
    let armed = false;
    const arm = () => { armed = true; };
    const outside = (e) => {
      if (!bar.isConnected) {
        document.removeEventListener('click', outside, true);
        document.removeEventListener('pointerdown', arm, true);
        return;
      }
      if (!armed || bar.contains(e.target) || block.contains(e.target)) return;
      document.removeEventListener('click', outside, true);
      document.removeEventListener('pointerdown', arm, true);
      closeBar(block);
    };
    setTimeout(() => {
      document.addEventListener('pointerdown', arm, true);
      document.addEventListener('click', outside, true);
    }, 0);
    return bar;
  }

  /** Nach dem Anzeigen: Daumen rauf = künftig zeigen, Daumen runter = künftig ausblenden (ohne Antwort: nichts lernen). */
  function askAfterReveal(block, kw) {
    const bar = overlayBar(block);
    bar.classList.add('sf-thumbs');
    const label = document.createElement('span');
    label.className = 'sf-q';
    label.textContent = 'Künftig anzeigen?';
    const up = iconButton('up', 'Ja – so etwas künftig anzeigen', () => {
      train(block, 'o');
      logRating(block, 'zeigen');
      clearedBlocks.add(block);
      barDone(bar, 'Gemerkt: wird künftig gezeigt.');
      setTimeout(() => closeBar(block), 1300);
    });
    const down = iconButton('down', 'Nein – so etwas künftig ausblenden', () => {
      train(block, 'b');
      logRating(block, 'ausblenden');
      closeBar(block);
      delete block.dataset.sfRevealed;
      for (const img of block.querySelectorAll('img')) delete img.dataset.sfRevealed;
      hit(block, kw, { block, force: true, noTone: true });
      toast('Gemerkt: wird künftig ausgeblendet');
    });
    const close = iconButton('close', 'Schließen, ohne zu bewerten', () => closeBar(block));
    bar.append(label, up, down, barSep(), whyButton(block, bar), close);
    setTimeout(() => { if (block.__sfBar === bar) closeBar(block); }, 30000);
  }

  /** Gesperrter Bereich angezeigt: Sperre behalten oder aufheben. */
  function askZoneAfterReveal(block, zone) {
    const bar = overlayBar(block);
    bar.classList.add('sf-thumbs');
    const label = document.createElement('span');
    label.className = 'sf-q';
    label.textContent = 'Bereich künftig anzeigen?';
    const up = iconButton('up', 'Ja – Bereich nicht mehr sperren', () => { logRating(block, 'zeigen'); closeBar(block); removeZone(zone); });
    const down = iconButton('down', 'Nein – Bereich weiter sperren', () => {
      logRating(block, 'ausblenden');
      closeBar(block);
      delete block.dataset.sfRevealed;
      block.__sfZone = zone;
      hit(block, 'Bereich', { block, force: true });
    });
    const close = iconButton('close', 'Schließen', () => closeBar(block));
    bar.append(label, up, down, barSep(), close);
    setTimeout(() => { if (block.__sfBar === bar) closeBar(block); }, 30000);
  }

  function reveal(block, ph, opts) {
    const kw = block.dataset.sfHit;
    block.__sfLast = { kw, why: block.dataset.sfWhy };
    if (logOn()) {
      logCountReason('aufgedeckt', kw, block.dataset.sfWhy);
      block.__sfLogId = logEvent('aufgedeckt', block, { wie: (opts && opts.how) || 'anzeigen', bewertung: (opts && opts.rating) || undefined });
    }
    unhide(block);
    if (ph) ph.remove();
    block.dataset.sfRevealed = '1';
    for (const img of imagesDeep(block)) img.dataset.sfRevealed = '1';
    if (block.tagName === 'IMG') block.dataset.sfRevealed = '1';
    if (kw && !(opts && opts.feedback === false)) showFeedback(block, kw);
    scheduleReport();
  }

  /* ---------------- Aufdeck-Protokoll (nur wenn eingeschaltet) ---------------- */

  // Was aufgedeckt, automatisch wieder gezeigt, zu spät unscharf oder selbst ausgeblendet wurde –
  // mit Grund, Entscheidungsverlauf und einem gekürzten Ausschnitt des Seitenaufbaus. Bleibt lokal
  // (lib/revlog.js im Hintergrund); weitergegeben wird es nur über „Protokoll exportieren“.
  // Beim Unscharfstellen wird nur das Nötigste festgehalten; Seitenausschnitt, Text, Liste und
  // Sichtbarkeit werden erst in Leerlaufzeiten ergänzt, damit das Filtern nicht langsamer wird.
  const LOG_MAX_AUTO = 40; // automatische Einträge je Seite (Endlos-Feeds)
  const LOG_HTML_CHARS = 2500;
  const logQueue = []; // fertige Einträge
  const logPending = []; // {entry, block}: noch zu ergänzen
  const logReasons = []; // [Zähler, Treffer, Grund]: Liste noch zu bestimmen
  const logLateQueue = []; // {block, at, kw, why}: war ein Bild darin schon scharf zu sehen?
  const reasonCache = new Map();
  let logStats = {};
  let logTimer = null;
  let logIdle = null;
  let logAutoCount = 0;
  let logPageCounted = false;

  function logOn() {
    return !!(settings && settings.revealLog && active);
  }

  /** Entscheidungsschritt am Block merken (Zeit in ms seit Seitenaufruf). */
  function trail(block, step) {
    if (!logOn() || !block) return;
    const t = block.__sfTrail || (block.__sfTrail = []);
    if (t.length < 16) t.push(Object.assign({ ms: Math.round(performance.now()) }, step));
  }

  function logCount(key, name) {
    if (!logOn()) return;
    if (name) {
      const sub = logStats[key] || (logStats[key] = {});
      sub[name] = (sub[name] || 0) + 1;
    } else logStats[key] = (logStats[key] || 0) + 1;
    scheduleLogFlush();
  }

  /** Zähler nach Liste des Treffers; die Liste wird erst im Leerlauf bestimmt. */
  function logCountReason(key, kw, why) {
    if (!logOn()) return;
    logReasons.push([key, kw, why]);
    scheduleLogWork();
  }

  /** Woher ein Treffer kam: eigene Liste, Vorschlagsliste (ID), KI, Lernfilter … */
  function reasonKey(kw, why) {
    if (why === 'ki') return 'ki';
    if (why === 'gelernt' || String(kw).startsWith('gelernt')) return 'gelernt';
    if (why === 'du') return 'du';
    if (why === 'bereich') return 'bereich';
    if (why === 'fehler') return 'bild-fehler';
    if (!kw) return '';
    if (reasonCache.has(kw)) return reasonCache.get(kw);
    let key = 'liste';
    if (ownMatcher && !ownMatcher.empty && ownMatcher.find(kw)) key = 'eigene';
    else {
      const P = globalThis.SFPresets;
      if (!presetMatchers) presetMatchers = P.PRESETS.map((p) => [p, compile(p.terms)]);
      const hitP = presetMatchers.find(([p, m]) => settings.presets.includes(p.id) && m.find(kw));
      if (hitP) key = hitP[0].id;
    }
    reasonCache.set(kw, key);
    return key;
  }
  function mediaOf(block) {
    if (block.tagName === 'IMG' || block.dataset.sfBg) return 'bild';
    if (block.tagName === 'VIDEO' || block.querySelector('video')) return 'video';
    return imagesDeep(block).length ? 'text+bild' : 'text';
  }

  function roleOf(block) {
    if (block.tagName === 'IMG') return 'bild';
    if (isArticleParagraph(block)) return 'artikel-absatz';
    if (closestDeep(block, UI_MENUS + ', ' + PAGE_BARS)) return 'navigation/kopf/fuss';
    return block.querySelector('a[href]') || closestDeep(block, 'a[href]') ? 'teaser' : 'block';
  }

  function describeEl(e) {
    let d = e.tagName.toLowerCase();
    if (e.id) d += '#' + e.id.slice(0, 40);
    const cls = [...e.classList].filter((c) => !c.startsWith('sf-')).slice(0, 4).map((c) => c.slice(0, 40));
    if (cls.length) d += '.' + cls.join('.');
    const role = e.getAttribute('role');
    if (role) d += `[role=${role.slice(0, 20)}]`;
    if (e.hidden || e.getAttribute('aria-hidden') === 'true') d += '[versteckt]';
    return d;
  }

  const KEEP_ATTRS = new Set(['id', 'class', 'role', 'aria-label', 'aria-hidden', 'hidden', 'href', 'alt', 'title', 'datetime']);

  const SNIP_SKIP = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'link', 'meta']);
  const escHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /** HTML eines Elements, ohne es zu kopieren; hört nach `budget` Zeichen auf (große Blöcke). */
  function shortHtml(root, budget) {
    let out = '';
    const walk = (n) => {
      if (out.length > budget) return;
      if (n.nodeType === 3) {
        const t = n.nodeValue.replace(/\s+/g, ' ');
        if (t.trim()) out += escHtml(t.length > 100 ? t.slice(0, 100) + '…' : t);
        return;
      }
      if (n.nodeType !== 1) return;
      const tag = n.tagName.toLowerCase();
      if (SNIP_SKIP.has(tag) || OWN_CLASSES.some((c) => n.classList.contains(c)) || n.classList.contains('sf-holdring')) return;
      let attrs = '';
      for (const a of n.attributes) {
        const name = a.name;
        if (!KEEP_ATTRS.has(name) && !name.startsWith('data-sf')) continue;
        let v = a.value;
        if (name === 'class') {
          v = v.split(/\s+/).filter((x) => x && !x.startsWith('sf-')).slice(0, 4).join(' ');
          if (!v) continue;
        } else if (name === 'href') {
          try { const u = new URL(v, location.href); v = u.host === location.host ? u.pathname : u.host + u.pathname; } catch (_) { v = ''; }
          v = v.slice(0, 100);
        } else if (v.length > 80) v = v.slice(0, 80) + '…';
        attrs += ` ${name}="${escHtml(v)}"`;
      }
      out += `<${tag}${attrs}>`;
      if (tag !== 'svg') for (const c of n.childNodes) { walk(c); if (out.length > budget) break; }
      out += `</${tag}>`;
    };
    walk(root);
    return out.length > budget ? out.slice(0, budget) + '…' : out;
  }

  /**
   * Gekürzter Seitenaufbau um den Block: Elternkette und HTML ohne Skripte, Stile und Grafiken,
   * nur aussagekräftige Attribute, Links ohne Parameter, lange Texte gekürzt.
   */
  function domSnippet(block) {
    const path = [];
    for (let e = block, i = 0; e && e.nodeType === 1 && i < 10; i++) {
      path.unshift(describeEl(e));
      e = e.parentElement || (e.getRootNode && e.getRootNode().host) || null;
    }
    let html = '';
    try {
      const base = block.tagName === 'IMG' && block.parentElement && block.parentElement !== document.body ? block.parentElement : block;
      html = shortHtml(base, LOG_HTML_CHARS);
    } catch (_) { /* dann nur die Elternkette */ }
    const r = block.getBoundingClientRect();
    return { path: path.join(' > '), html, size: `${Math.round(r.width)}x${Math.round(r.height)}` };
  }

  /** Eintrag anlegen (vor dem Aufdecken aufrufen, solange Grund und Markierungen noch da sind). */
  function logEvent(kind, block, extra) {
    if (!logOn() || !block) return null;
    if (kind === 'automatisch' || kind === 'spaet') {
      if (logAutoCount >= LOG_MAX_AUTO) return null;
      logAutoCount++;
    }
    const last = block.__sfLast || {};
    const d = block.dataset;
    const scores = {};
    if (d.sfVeto) scores.gegenpruefung = d.sfVeto;
    if (d.sfPositive) scores.guteNachricht = d.sfPositive;
    if (d.sfNano) scores.nano = d.sfNano;
    if (d.sfLearnOk) scores.lernfilterProzent = d.sfLearnOk;
    if (block.__sfKi) { scores.ki = block.__sfKi.wert; scores.kiSchwelle = block.__sfKi.schwelle; }
    const entry = Object.assign({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      t: Date.now(),
      kind,
      url: location.origin + location.pathname,
      frame: window === window.top ? 'haupt' : 'iframe',
      treffer: d.sfHit || last.kw || '',
      grund: d.sfWhy || last.why || '',
      werte: scores,
      verlauf: (block.__sfTrail || []).slice(),
      seite: { ms: Math.round(performance.now()), geoeffneterArtikel: trustedPage, ruhigeSeite: calmSite },
    }, extra || {});
    logPending.push({ entry, block });
    scheduleLogWork();
    return entry.id;
  }

  /** Teure Angaben (Text, Seitenausschnitt, Liste, Rolle) nachtragen. */
  function completeEntry({ entry, block }) {
    try {
      if (entry.liste === undefined) entry.liste = reasonKey(entry.treffer, entry.grund);
      entry.medium = mediaOf(block);
      entry.rolle = roleOf(block);
      const text = blockText(block);
      entry.text = text.slice(0, 300);
      // Hat das Sprachmodell geurteilt: den Text dazu, wie es ihn bekam (der Hintergrund bereinigt ihn → kiText)
      if (entry.grund === 'ki' || entry.wie === 'gegenpruefung' || entry.wie === 'gute-nachricht' || entry.wie === 'nano') entry.kiRoh = text.slice(0, 600);
      entry.seite.imArtikelBereich = inTrustedArea(block);
      entry.dom = domSnippet(block);
    } catch (_) { /* Block inzwischen entfernt o. Ä.: Eintrag ohne diese Angaben */ }
    logQueue.push(entry);
  }

  /** War ein Bild im Block schon scharf zu sehen, bevor er unscharf wurde (z. B. KI kam zu spät)? */
  function checkLate({ block, at, kw, why }) {
    if (!block.isConnected) return;
    const imgs = block.tagName === 'IMG' ? [] : imagesDeep(block);
    const onScreen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; };
    const shown = imgs.filter((img) => img.__sfOkAt && img.__sfOkAt < at && onScreen(img));
    if (!shown.length) return;
    const okAt = Math.min(...shown.map((img) => img.__sfOkAt));
    logCount('spaet');
    logEvent('spaet', block, { treffer: kw, grund: why, scharfSeitMs: Math.round(at - okAt) });
  }

  function logLate(block) {
    if (!logOn() || block.tagName === 'IMG') return;
    logLateQueue.push({ block, at: performance.now(), kw: block.dataset.sfHit, why: block.dataset.sfWhy || '' });
    scheduleLogWork();
  }

  /*
   * Stichprobe (eigener Schalter „revealSample“, nur Hauptseite): Das Protokoll hält sonst nur fest, was wieder
   * gezeigt wurde. Was unscharf blieb, obwohl es harmlos war, und was sichtbar blieb, obwohl es belastend war,
   * sieht man darin nicht. Je Seitenaufruf wird deshalb aus drei Schichten je ein zufälliger Teaser festgehalten:
   * „sichtbar“ (der Bedeutungs-Filter hat ihn gelassen), „ki“ (er hat ihn unscharf gestellt) und „schlagwort“.
   * Auswahl ohne Vorwissen über die Zahl: Der n-te Kandidat ersetzt den bisherigen mit Wahrscheinlichkeit 1/n.
   * Festgehalten wird nach 60 s oder beim Verlassen der Seite, mit dem Stand, den der Teaser dann hat.
   * Obergrenzen (12 am Tag, 300 insgesamt) setzt der Hintergrund (lib/revlog.js). Damit die 12 nicht schon
   * mit den ersten Seiten des Tages verbraucht sind (immer dieselben am Morgen), zieht nur etwa jede fünfte
   * Seite eine Stichprobe.
   */
  const SAMPLE_WINDOW_MS = 60000;
  const SAMPLE_PAGE_SHARE = 0.2;
  let samplePage = false;
  const sampleHeld = { sichtbar: null, ki: null, schlagwort: null };
  const sampleSeen = { sichtbar: 0, ki: 0, schlagwort: 0 };
  let sampleDone = false;
  let sampleTimer = null;

  function sampleOffer(layer, block) {
    if (sampleDone || !samplePage || !logOn() || !settings.revealSample || window !== window.top) return;
    const n = ++sampleSeen[layer];
    if (n > 1 && Math.random() >= 1 / n) return;
    sampleHeld[layer] = { block, ms: Math.round(performance.now()) };
    if (!sampleTimer) sampleTimer = setTimeout(() => { sampleFlush(); scheduleLogFlush(); }, SAMPLE_WINDOW_MS);
  }

  function samplePending() {
    return !sampleDone && !!(sampleHeld.sichtbar || sampleHeld.ki || sampleHeld.schlagwort);
  }

  function sampleFlush() {
    if (sampleDone) return;
    sampleDone = true;
    clearTimeout(sampleTimer);
    if (!logOn() || !settings.revealSample) return;
    for (const layer of Object.keys(sampleHeld)) {
      const s = sampleHeld[layer];
      sampleHeld[layer] = null;
      if (!s || !s.block.isConnected) continue;
      try {
        const b = s.block, d = b.dataset, text = blockText(b);
        const stand = d.sfHit ? 'unscharf' : d.sfRevealed ? 'von-dir-aufgedeckt' : d.sfPositive !== undefined ? 'gute-nachricht'
          : d.sfVeto ? 'gegenpruefung' : d.sfNano ? 'nano' : 'sichtbar';
        const last = b.__sfLast || {};
        const treffer = d.sfHit || last.kw || '', grund = d.sfWhy || last.why || '';
        logQueue.push({
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
          t: Date.now(),
          kind: 'stichprobe',
          schicht: layer,
          stand,
          kandidaten: sampleSeen[layer], // so viele Teaser dieser Schicht gab es bis dahin auf der Seite
          url: location.origin + location.pathname,
          treffer,
          grund,
          liste: treffer ? reasonKey(treffer, grund) : '',
          werte: b.__sfKi ? { ki: b.__sfKi.wert, kiSchwelle: b.__sfKi.schwelle } : {},
          verlauf: (b.__sfTrail || []).slice(),
          text: text.slice(0, 300),
          kiRoh: text.slice(0, 600),
          rolle: roleOf(b),
          medium: mediaOf(b),
          seite: { ms: s.ms, geoeffneterArtikel: trustedPage, ruhigeSeite: calmSite },
        });
      } catch (_) { /* Block inzwischen entfernt o. Ä. */ }
    }
  }

  /**
   * Bewusst geöffnete Seite: Wurde ein Artikelbereich erkannt? Wenn nicht, bleibt im Artikel alles gefiltert –
   * so fiel der Fehler mit den Teasern im Artikel (bis 1.31.1) erst durch eine Meldung des Nutzers auf.
   */
  function logTrustArea() {
    if (!logOn() || !trustedPage) return;
    const root = trustArea();
    logCount('freigabe', root ? 'artikel' : 'kein-artikelbereich');
    if (root) return;
    logQueue.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      t: Date.now(),
      kind: 'hinweis',
      was: 'freigabe-ohne-artikelbereich',
      url: location.origin + location.pathname,
      details: Object.assign({}, articleWhy),
    });
    scheduleLogFlush();
  }

  function scheduleLogWork() {
    if (logIdle) return;
    const ric = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 8, didTimeout: true }), 50));
    logIdle = ric(logWork, { timeout: 3000 });
  }

  function logWork(deadline) {
    logIdle = null;
    // Nach Zeitüberschreitung (Seite nie im Leerlauf) nur wenige Schritte auf einmal.
    let forced = deadline.didTimeout ? 4 : 0;
    const more = () => deadline.timeRemaining() > 2 || forced-- > 0;
    while (logReasons.length && more()) {
      const [key, kw, why] = logReasons.shift();
      logCount(key, reasonKey(kw, why) || 'unbekannt');
    }
    while (logLateQueue.length && more()) checkLate(logLateQueue.shift());
    while (logPending.length && more()) completeEntry(logPending.shift());
    if (logReasons.length || logLateQueue.length || logPending.length) scheduleLogWork();
    else if (logQueue.length) scheduleLogFlush();
  }

  /** 👍/👎 nach dem Aufdecken an den Eintrag hängen. */
  function logRating(block, rating) {
    const id = block && block.__sfLogId;
    if (!id || !settings || !settings.revealLog) return;
    const queued = logQueue.find((e) => e.id === id) || (logPending.find((p) => p.entry.id === id) || {}).entry;
    if (queued) { queued.bewertung = rating; return; }
    try { chrome.runtime.sendMessage({ type: 'logPatch', id, rating }).catch(() => {}); } catch (_) { /* neu geladen */ }
  }

  function scheduleLogFlush() {
    if (!logTimer) logTimer = setTimeout(flushLog, 2000);
  }

  /** Fertige Einträge und Zähler an den Hintergrund; beim Verlassen der Seite auch den Rest. */
  function flushLog(final) {
    clearTimeout(logTimer);
    logTimer = null;
    if (!settings || !settings.revealLog) {
      logQueue.length = logPending.length = logReasons.length = logLateQueue.length = 0;
      logStats = {};
      return;
    }
    if (final === true) {
      sampleFlush();
      for (const [key, kw, why] of logReasons.splice(0)) logCount(key, reasonKey(kw, why) || 'unbekannt');
      for (const p of logPending.splice(0)) completeEntry(p);
      logLateQueue.length = 0;
      clearTimeout(logTimer);
      logTimer = null;
    }
    if (!logPageCounted && Object.keys(logStats).length) { logPageCounted = true; logStats.seiten = 1; }
    if (!logQueue.length && !Object.keys(logStats).length) return;
    const msg = { type: 'logEvents', entries: logQueue.splice(0), stats: logStats };
    logStats = {};
    try { chrome.runtime.sendMessage(msg).catch(() => {}); } catch (_) { /* Erweiterung neu geladen */ }
  }

  /** Automatisch wieder gezeigt (Gegenprüfung, Gemini Nano, gute Nachricht, geöffneter Artikel). */
  function logAuto(block, how) {
    if (!logOn()) return;
    logCount('automatisch', how);
    block.__sfLast = { kw: block.dataset.sfHit, why: block.dataset.sfWhy };
    logEvent('automatisch', block, { wie: how });
  }

  /* ---------------- Zähler ---------------- */

  let reportTimer = null;
  let lastReported = -1;

  function scheduleReport() {
    if (!reportTimer) reportTimer = setTimeout(reportCount, 300);
  }

  function reportCount() {
    clearTimeout(reportTimer);
    reportTimer = null;
    // Von der Seite entfernte Blöcke (Endlos-Feeds) nicht mehr zählen und nicht festhalten.
    for (const b of hitBlocks) if (!b.isConnected) hitBlocks.delete(b);
    const n = hitBlocks.size;
    if (n === lastReported) return;
    lastReported = n;
    try {
      chrome.runtime.sendMessage({ type: 'count', n }).catch(() => {});
    } catch (_) { /* Erweiterung neu geladen */ }
  }

  init();
})();
