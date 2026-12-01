/*
 * Schlagwort-Abgleich.
 * - Groß-/Kleinschreibung egal, Umlaute normalisiert (ä=ae, ö=oe, ü=ue, ß=ss),
 *   sonstige Akzente entfernt (é=e).
 * - Standard: ganze Wörter (bzw. ganze Wortfolgen bei Begriffen mit Leerzeichen).
 * - Optional Teilwort-Treffer ("ball" findet "Fußballspiel").
 * - Optional unscharfer Abgleich für OCR-Fehler: Levenshtein-Distanz 1 bei Wörtern
 *   ab 6 Zeichen.
 * - Platzhalter je Wort: "Wort*" (Wortanfang), "*wort" (Wortende), "*wort*" (Wortteil).
 * - "Nie ausblenden"-Liste (opts.allow): passende Wörter werden vor dem Abgleich entfernt.
 *   opts.allowRe: dasselbe für Wendungen, die nur ein regulärer Ausdruck fasst (presets.js ALLOW_RE).
 *   "Wohnungskrise" in der Liste schützt also „Wohnungskrise“, aber ein Text mit
 *   „Wohnungskrise und Klimakrise“ trifft weiterhin über „Klimakrise“.
 *
 * Läuft als klassisches Skript (Content-Script, Service Worker, Extension-Seiten)
 * und als CommonJS-Modul (Tests).
 */
(function (root) {
  'use strict';

  const FUZZY_MIN_LEN = 8; // kürzere Wörter: "Gruppen" → "Truppen", "leicht" → "Leiche"
  const PARTIAL_MIN_LEN = 4; // "KI" als Wortteil träfe "Mai", "Kaiser", "Skifahren"
  const WILDCARD_MIN_LEN = 3; // kürzere Platzhalter-Kerne ("*e") würden fast alles treffen
  const ARTICLES = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines']);

  /* ---- Text vorbereiten ----
   * Ergebnis wie normalizeSlow/tokenizeJoinsSlow (unten, die frühere Fassung), aber in einem
   * einzigen Durchgang über den Text statt zehn Umformungen hintereinander; das war der größte
   * Teil der Rechenzeit des Abgleichs. Gleiche Texte (Seiten prüfen denselben Text mehrfach, z. B.
   * erst vorsorglich, dann genau, dann für mehrere Listen) kommen aus einem kleinen Speicher.
   */

  /** Frühere Fassung: Rückfall für Texte mit kombinierenden Zeichen, und Vergleich in den Tests. */
  function normalizeSlow(str) {
    if (!str) return '';
    return String(str)
      .normalize('NFC') // zerlegte Umlaute ("o" + Trema) erst zusammensetzen
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function tokenizeSlow(str) {
    const n = normalizeSlow(str);
    return n ? n.split(' ') : [];
  }

  function tokenizeJoinsSlow(str) {
    const toks = [];
    const joins = new Set();
    const chunks = String(str || '').split(/[-­‐‑]/);
    chunks.forEach((chunk, ci) => {
      const t = tokenizeSlow(chunk);
      if (ci > 0 && t.length && toks.length && /[\p{L}\p{N}]$/u.test(chunks[ci - 1])) joins.add(toks.length - 1);
      for (const x of t) toks.push(x);
    });
    return { toks, joins };
  }

  const MARK = 1; // kombinierendes Zeichen: ganzer Text über die frühere Fassung
  const LN = 2; // Buchstabe oder Ziffer (für Bindestrich-Verbindungen)
  const HYPHEN = 4;
  const charInfo = new Map(); // Zeichen ab 128 → { flags, map: Ersatz aus a–z, 0–9, Leerzeichen }
  function infoOf(cp) {
    let inf = charInfo.get(cp);
    if (inf) return inf;
    const ch = String.fromCodePoint(cp);
    let flags = 0;
    if (/\p{M}/u.test(ch)) flags |= MARK;
    if (/[\p{L}\p{N}]/u.test(ch)) flags |= LN;
    if (cp === 0xad || cp === 0x2010 || cp === 0x2011) flags |= HYPHEN;
    const map = ch.normalize('NFC').toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, ' ');
    inf = { flags, map };
    charInfo.set(cp, inf);
    return inf;
  }

  /** Wörter und Bindestrich-Verbindungen in einem Durchgang; null = Rückfall nötig. */
  function scanText(s) {
    const toks = [];
    const joins = new Set();
    let cur = '';
    let pending = -1; // Bindestrich nach Buchstabe: Wort davor darf mit dem nächsten verbunden werden
    let pendingLen = 0;
    let prevLN = false; // war das Zeichen vor einem Bindestrich Buchstabe oder Ziffer?
    const flush = () => { if (cur) { toks.push(cur); cur = ''; } };
    const hyphen = () => {
      flush();
      if (pending !== -1 && toks.length > pendingLen) joins.add(pending);
      pending = prevLN && toks.length ? toks.length - 1 : -1;
      pendingLen = toks.length;
      prevLN = false;
    };
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 128) {
        if (c >= 65 && c <= 90) c += 32;
        if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) { cur += String.fromCharCode(c); prevLN = true; }
        else if (c === 45) hyphen();
        else { flush(); prevLN = false; }
        continue;
      }
      const cp = s.codePointAt(i);
      if (cp > 0xffff) i++;
      const inf = infoOf(cp);
      if (inf.flags & MARK) return null;
      if (inf.flags & HYPHEN) { hyphen(); continue; }
      const m = inf.map;
      for (let j = 0; j < m.length; j++) {
        if (m.charCodeAt(j) === 32) flush(); else cur += m[j];
      }
      prevLN = (inf.flags & LN) !== 0;
    }
    flush();
    if (pending !== -1 && toks.length > pendingLen) joins.add(pending);
    return { toks, joins };
  }

  // Zuletzt vorbereitete Texte. Ergebnisse werden nur gelesen, nie verändert.
  // Höchstens rund 1 Mio. Zeichen (wenige MB); ist er voll, beginnt er von vorn.
  const TEXT_CACHE_CHARS = 1000000;
  const TEXT_CACHE_MAX_LEN = 4000; // lange Artikeltexte wiederholen sich selten
  let textCache = new Map();
  let textCacheChars = 0;
  function tokenizeJoins(str) {
    const s = String(str || '');
    const cacheable = s.length <= TEXT_CACHE_MAX_LEN;
    if (cacheable) {
      const hit = textCache.get(s);
      if (hit) return hit;
    }
    const r = scanText(s) || tokenizeJoinsSlow(s);
    if (cacheable) {
      if (textCacheChars + s.length > TEXT_CACHE_CHARS) { textCache = new Map(); textCacheChars = 0; }
      textCache.set(s, r);
      textCacheChars += s.length;
    }
    return r;
  }

  function tokenize(str) {
    if (!str) return [];
    const r = scanText(String(str));
    return r ? r.toks : tokenizeSlow(str);
  }

  function normalize(str) {
    return tokenize(str).join(' ');
  }

  /**
   * Zerlegt einen Suchbegriff in Wort-Muster: {t: normalisiertes Wort, pre: Wortanfang genügt,
   * suf: Wortende genügt}. Platzhalter "*" am Anfang/Ende eines Wortes.
   */
  function parseTerm(label) {
    const out = [];
    for (const part of String(label).trim().split(/\s+/)) {
      if (!part) continue;
      const lead = part.startsWith('*');
      const trail = part.length > 1 && part.endsWith('*');
      const toks = tokenize(part);
      if (!toks.length) continue;
      const pats = toks.map((t) => ({ t, pre: false, suf: false }));
      if (lead && pats[0].t.length >= WILDCARD_MIN_LEN) pats[0].suf = true;
      const last = pats[pats.length - 1];
      if (trail && last.t.length >= WILDCARD_MIN_LEN) last.pre = true;
      out.push(...pats);
    }
    return out;
  }

  /** Levenshtein-Distanz mit frühem Abbruch, sobald sie > max ist. */
  function withinDistance(a, b, max) {
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > max) return false;
    if (a === b) return true;
    let prev = new Array(lb + 1);
    let cur = new Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
      cur[0] = i;
      let rowMin = cur[0];
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= lb; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return false;
      const t = prev; prev = cur; cur = t;
    }
    return prev[lb] <= max;
  }

  /** Enthält `hay` einen Teilstring mit Distanz <= 1 zu `needle`? */
  function fuzzyContains(hay, needle) {
    if (hay.includes(needle)) return true;
    const n = needle.length;
    for (let len = n - 1; len <= n + 1; len++) {
      if (len <= 0 || len > hay.length) continue;
      for (let i = 0; i + len <= hay.length; i++) {
        if (withinDistance(hay.substr(i, len), needle, 1)) return true;
      }
    }
    return false;
  }

  /**
   * Erstellt einen Matcher.
   * @param {string[]} keywords
   * @param {{partial?: boolean, fuzzy?: boolean, allow?: string[]}} opts
   * @returns {{find(text: string): (string|null), empty: boolean}}
   */
  function compile(keywords, opts) {
    opts = opts || {};
    const partial = !!opts.partial;
    const fuzzy = !!opts.fuzzy;
    const allowRe = opts.allowRe || [];
    const allowList = [];
    for (const raw of opts.allow || []) {
      const pats = parseTerm(raw);
      if (pats.length) allowList.push(pats);
    }
    const entries = [];
    const seen = new Set();
    for (const raw of keywords || []) {
      const label = String(raw).trim().replace(/\*/g, '');
      const pats = parseTerm(raw);
      if (!pats.length) continue;
      const key = pats.map((p) => (p.suf ? '*' : '') + p.t + (p.pre ? '*' : '')).join(' ');
      if (seen.has(key)) continue;
      seen.add(key);
      const tokens = pats.map((p) => p.t);
      const plain = pats.every((p) => !p.pre && !p.suf);
      entries.push({ label, pats, tokens, plain, joined: tokens.join(' '), compact: tokens.join('') });
    }

    // Index nach dem ersten Wort-Muster, damit auch lange Listen (Vorschlagslisten mit
    // Hunderten Begriffen) pro Textknoten nur wenige Kandidaten prüfen müssen.
    const byExact = new Map(); // erstes Wort exakt
    const byPrefix = new Map(); // erstes Wort mit "Wort*": Schlüssel = erste 3 Zeichen
    const loose = []; // erstes Wort mit "*wort" oder "*wort*"
    for (const e of entries) {
      const p = e.pats[0];
      if (p.suf) loose.push(e);
      else if (p.pre) push(byPrefix, p.t.slice(0, WILDCARD_MIN_LEN), e);
      else push(byExact, p.t, e);
    }
    function push(map, key, e) {
      const list = map.get(key);
      if (list) list.push(e); else map.set(key, [e]);
    }
    function candidates(tok) {
      const a = byExact.get(tok);
      const b = byPrefix.get(tok.slice(0, WILDCARD_MIN_LEN));
      if (!a && !b) return loose;
      return [].concat(a || [], b || [], loose);
    }

    function tokenEq(textTok, p) {
      const k = p.t;
      if (p.pre && p.suf) return textTok.includes(k);
      if (p.pre) return textTok.startsWith(k);
      if (p.suf) return textTok.endsWith(k);
      if (textTok === k) return true;
      return fuzzy && k.length >= FUZZY_MIN_LEN && textTok[0] === k[0] && withinDistance(textTok, k, 1);
    }

    function tokenContains(textTok, p) {
      if (textTok.includes(p.t)) return true;
      return fuzzy && p.t.length >= FUZZY_MIN_LEN && fuzzyContains(textTok, p.t);
    }

    /** Wortfolge ab i; zwischen zwei Wörtern des Begriffs darf ein Artikel stehen („Angriff auf
     *  Flughafen“ trifft „Angriff auf den Flughafen“). */
    function seqEnd(toks, i, k) {
      if (i + k.length > toks.length) return -1;
      let p = i;
      for (let j = 0; j < k.length; j++, p++) {
        if (j > 0 && p < toks.length && ARTICLES.has(toks[p]) && !tokenEq(toks[p], k[j])) p++;
        if (p >= toks.length || !tokenEq(toks[p], k[j])) return -1;
      }
      return p;
    }

    function seqAt(toks, i, k) {
      return seqEnd(toks, i, k) !== -1;
    }

    function matchSequence(toks, k) {
      for (let i = 0; i + k.length <= toks.length; i++) if (seqAt(toks, i, k)) return true;
      return false;
    }

    /** Anzeigename: bei Platzhaltern das tatsächlich gefundene Wort ("Klimakrise" statt "krise"). */
    function shown(e, words) {
      if (e.plain) return e.label;
      const w = words.join(' ');
      return w.charAt(0).toUpperCase() + w.slice(1);
    }

    /** Sammelt Treffer (verschiedene Wörter) bis `limit`; false = genug gefunden. */
    function collector(limit) {
      const seen = new Set();
      const out = [];
      return {
        out,
        add(e, label) {
          // Nach Wort zählen: "Krise" passt auf "Krise*" und "*krise", ist aber ein Treffer.
          const key = normalize(label);
          if (!seen.has(key)) { seen.add(key); out.push(label); }
          return out.length < limit;
        },
      };
    }

    function scanIndexed(toks, joins, c) {
      for (let i = 0; i < toks.length; i++) {
        for (const e of candidates(toks[i])) {
          const end = seqEnd(toks, i, e.pats);
          if (end !== -1 && !c.add(e, shown(e, toks.slice(i, end)))) return;
        }
      }
      // Zwei per Bindestrich getrennte Wörter ergeben zusammen den Begriff ("Fuß-ball", OCR-Trennung).
      for (const i of joins) {
        const w = toks[i] + toks[i + 1];
        for (const e of candidates(w)) {
          if (e.pats.length === 1 && tokenEq(w, e.pats[0]) && !c.add(e, shown(e, [w]))) return;
        }
      }
    }

    function allowEq(textTok, p) {
      if (p.pre && p.suf) return textTok.includes(p.t);
      if (p.pre) return textTok.startsWith(p.t);
      if (p.suf) return textTok.endsWith(p.t);
      return textTok === p.t;
    }

    /** Entfernt Wörter/Wortfolgen der "Nie ausblenden"-Liste. */
    function stripAllowed(toks, joins) {
      const drop = new Uint8Array(toks.length);
      let any = false;
      for (const pats of allowList) {
        for (let i = 0; i + pats.length <= toks.length; i++) {
          let ok = true;
          for (let j = 0; j < pats.length; j++) if (!allowEq(toks[i + j], pats[j])) { ok = false; break; }
          if (ok) { for (let j = 0; j < pats.length; j++) drop[i + j] = 1; any = true; }
        }
      }
      if (!any) return { toks, joins };
      const out = [];
      const outJoins = new Set();
      toks.forEach((t, i) => {
        if (drop[i]) return;
        if (joins.has(i) && !drop[i + 1]) outJoins.add(out.length);
        out.push(t);
      });
      return { toks: out, joins: outJoins };
    }

    function entryHits(e, toks, joins, joined, compact) {
      const k = e.pats;
      if (partial && e.compact.length < PARTIAL_MIN_LEN) return matchSequence(toks, k); // kurze Begriffe nur als Wort
      if (partial) {
        if (joined.includes(e.joined)) return true;
        // Silbentrennung/Zeilenumbruch aus OCR ("Fuß- ball") abfangen.
        if (compact.includes(e.compact)) return true;
        if (k.length === 1) return toks.some((t) => tokenContains(t, k[0]));
        return matchSequence(toks, k);
      }
      if (matchSequence(toks, k)) return true;
      if (k.length === 1) for (const i of joins) if (tokenEq(toks[i] + toks[i + 1], k[0])) return true;
      return false;
    }

    function scan(text, limit) {
      const c = collector(limit);
      if (!entries.length || !text) return c.out;
      let { toks, joins } = tokenizeJoins(text);
      if (!toks.length) return c.out;
      // Ausnahmen (ALLOW, ALLOW_RE) nehmen nur Treffer weg. Trifft der Text auch ohne sie nichts – das gilt für
      // fast jeden Text einer Seite –, müssen sie gar nicht erst gesucht werden (gemessen 45 ms je Seitenaufruf).
      const exceptions = allowList.length > 0 || allowRe.length > 0;
      if (exceptions && !partial && !fuzzy) {
        const probe = collector(1);
        scanIndexed(toks, joins, probe);
        if (!probe.out.length) return c.out;
      }
      if (allowRe.length) {
        for (const re of allowRe) text = String(text).replace(re, ' ');
        ({ toks, joins } = tokenizeJoins(text));
      }
      if (allowList.length) ({ toks, joins } = stripAllowed(toks, joins));
      if (!toks.length) return c.out;
      if (!partial && !fuzzy) {
        scanIndexed(toks, joins, c);
        return c.out;
      }
      const joined = toks.join(' ');
      const compact = joined.replace(/ /g, '');
      for (const e of entries) {
        if (entryHits(e, toks, joins, joined, compact) && !c.add(e, e.label)) break;
      }
      return c.out;
    }

    /** Erster Treffer (Anzeigename) oder null. */
    function find(text) {
      return scan(text, 1)[0] || null;
    }

    /** Alle verschiedenen getroffenen Begriffe (höchstens `limit`). */
    function findAll(text, limit) {
      return scan(text, limit || 50);
    }

    return { find, findAll, empty: entries.length === 0 };
  }

  const api = { normalize, tokenize, tokenizeJoins, parseTerm, withinDistance, compile, FUZZY_MIN_LEN,
    _slow: { normalize: normalizeSlow, tokenize: tokenizeSlow, tokenizeJoins: tokenizeJoinsSlow } };
  root.SFMatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
