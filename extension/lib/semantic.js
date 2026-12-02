/*
 * Bedeutungs-Filter (Stufe 2), reine Logik ohne Browser-APIs.
 *
 * Ein lokales Sprachmodell (im Offscreen Document) macht aus jedem Text einen Vektor
 * ("Embedding"); Texte mit ähnlicher Bedeutung liegen nah beieinander (Kosinus-Ähnlichkeit).
 * Ein Teaser wird ausgeblendet, wenn er deutlich näher an
 *   - deinen "ausblenden"-Bewertungen oder
 *   - den Beschreibungen der aktivierten Themen (Vorschlagslisten, eigene Schlagwörter)
 * liegt als an
 *   - deinen "will ich sehen"-Bewertungen und
 *   - neutralen Vergleichstexten (Kultur, Sport, Wetter …).
 */
(function (root) {
  'use strict';

  const DEFAULT_MODEL = 'Xenova/multilingual-e5-small';

  /**
   * Je Modell: Text-Präfix (e5 erwartet "query: ") und Schwellen für die Stufen
   * vorsichtig / mittel / stark. floor = Mindestähnlichkeit zum Unerwünschten,
   * margin = Mindestabstand zum Erwünschten/Neutralen.
   *
   * e5-Werte kalibriert mit test/kalibrierung.mjs und echten Schlagzeilen von orf.at
   * (Sport, Wien, Science; 129 Texte, alle Vorschlagslisten aktiv). Die Ähnlichkeiten liegen
   * eng beieinander (0,78 … 0,87), entscheidend ist der Abstand Thema − neutral.
   * Ergebnis: vorsichtig 19/31, mittel 25/31, stark 27/31 belastende erkannt bei 1, 3 bzw.
   * 11 Fehltreffern unter 98 unbedenklichen.
   */
  const MODELS = {
    'Xenova/multilingual-e5-small': {
      prefix: 'query: ',
      floor: { vorsichtig: 0.83, mittel: 0.83, stark: 0.82 },
      margin: { vorsichtig: 0.035, mittel: 0.025, stark: 0.02 },
      // Gegenprüfung von Schlagwort-Treffern (nur gegen die Themenbeschreibungen): harmlos,
      // wenn Neutrales um so viel näher liegt. Gemessen: Sportmeldungen mit „Krieg“ oder
      // „Kosovo“ +0,032/+0,033, echte Meldungen (Flut, Drohnenangriff) ≤ +0,010.
      veto: 0.015,
      // Knapp unter der Schwelle: Grenzfall, den ein Sprachmodell zusätzlich beurteilen darf.
      unsure: 0.03,
      // Mit Beispielsammlung (lib/examples.js): Mittel aus „Themen − neutral“ und „3 nächste
      // belastende − 3 nächste harmlose Beispiele“. Abgestimmt an 453 echten Teasern von orf.at
      // und derStandard (Datensatz A), geprüft an 391 frischen (Datensatz B), siehe README.
      // Seit 1.31.4 zehn neutrale Vergleichstexte mehr (NEUTRAL unten); die Schwellen sind so gesenkt, dass
      // an 900 frisch eingestuften Teasern (12/2026) gleich viel Belastendes erkannt wird wie vorher
      // (tools/ki-abstimmung.mjs). Bis 1.31.3: combo 0,026/0,0215/0,019, comboReal 0,0175/0,0145/0,0125.
      examples: true,
      combo: { vorsichtig: 0.022, mittel: 0.018, stark: 0.015 },
      // Zusätzlich mit echten, von Hand eingestuften Teasern (lib/real-vectors.json): abgestimmt
      // auf A, wobei jeder Teaser sich selbst nicht als Beispiel sehen durfte; geprüft auf B.
      comboReal: { vorsichtig: 0.0135, mittel: 0.011, stark: 0.0095 },
    },
    // Winziges Testmodell (test/make_tiny_model.py), nur für automatische Tests.
    'test/tiny': {
      prefix: '',
      floor: { vorsichtig: 0.7, mittel: 0.6, stark: 0.5 },
      margin: { vorsichtig: 0.3, mittel: 0.2, stark: 0.1 },
      veto: 0.1,
      unsure: 0.15,
    },
  };

  const LEVELS = ['vorsichtig', 'mittel', 'stark'];

  // Neutrale Vergleichstexte: was hier am nächsten liegt, gilt als unbedenklich.
  const NEUTRAL = [
    'Kultur: Konzert, Theater, Museum, Ausstellung und Musik.',
    'Sport: Fußball, Skifahren, Tennis, Ergebnisse und Tabellen.',
    'Wetter: sonnig, mild, Regen am Wochenende, Temperaturen.',
    'Freizeit und Reisen: Ausflug, Urlaub, Wandern, Restaurant, Rezept.',
    'Wissenschaft und Technik: Forschung, Entdeckung, neues Smartphone.',
    'Lokales: neue Radwege, Bahnstrecke eröffnet, Stadtfest, Schule.',
    'Wohnen und Alltag: Wohnungen, Mieten, Familie, Einkaufen.',
    'Fußball: Teamchef, Länderspiel, Tor, Remis, Trainer, Spieler und Tabelle.',
    'Wintersport: Skirennen, Abfahrt, Weltcup, Comeback, Training im Ausland.',
    'Motorsport, Tennis, Golf und Radsport: Rennen, Turnier, Bestzeit, Sieg.',
    'Natur und Tiere: Schmetterlinge, Vögel, Pflanzen, Garten, Haustiere.',
    'Gesundheit und Bewegung: Kinder, Schritte, Ernährung, Sport, Fitness.',
    'Geschichte: Archiv, Zeitgeschichte, Erinnerung, Biografie, Jubiläum.',
    'Politik und Verwaltung: Gemeinderat, Partei, Wahl, Gesetz, Budget.',
    'Gesellschaft und Studien: Umfrage, Statistik, Ländervergleich, Entwicklung.',
    'Weltraum und Physik: Planeten, Mond, Teilchen, Universum.',
    'Bildnachweis: Foto, Bild, Fotograf, Agentur, Copyright.',
    'Unternehmen und Verkehr: Firma, Kauf, Bahnhof, Handel, Verkauf.',
    'Europa und Gesellschaft: Debatte, Ideen, Zukunft, Zusammenarbeit.',
    'Sportpolitik: Verband, Einspruch, Streit, Urteil, Lizenz, Wechsel.',
    'Bildung: Universität, Studium, Forschungsprojekt, Preis, Auszeichnung.',
    'Haustiere: Hunde und Katzen, Hundeschau, Tierheim, die schönsten Tierfotos.',
    'Schule und Bildungspolitik: Lehrer, Schüler, Proteste gegen eine Reform, Bildungsminister.',
    // Seit 1.31.4, aus den Fehltreffern an frischen Teasern (12/2026) und im Aufdeck-Protokoll: Meldungen aus
    // Wirtschaft, Arbeitswelt, Justiz, Politik und Unterhaltung ohne Not. Polizei- und Gerichtsmeldungen „ohne
    // Verletzte“ gehören bewusst nicht dazu: Damit galten echte Verbrechensmeldungen als harmlos (README).
    'Arbeitswelt: Lohnverhandlungen, Kollektivvertrag, Warnstreik, Gewerkschaft, Tarifeinigung.',
    'Börse und Unternehmen: Aktien, Anleger, Investoren, Geschäftszahlen, Übernahme, Chiphersteller.',
    'Gericht ohne Gewalt: Klage, Prozess um Gebühren, Geldstrafe, Wettbewerbsbehörde, Rechnungshof kritisiert Kosten.',
    'Leute und Unterhaltung: Stars, Interview, Fernsehen, Streaming, Videospiele, Weihnachtsmarkt.',
    'Außenpolitik und Diplomatie: Staatsbesuch, Gespräche, Regierungsbildung, Gipfeltreffen.',
    'Meinung und Debatte: Kommentar, Kolumne, Leserbrief, Umfrage zur Regierung.',
    'Gesundheitswesen und Verwaltung: Wahlarzt, E-Card, Krankenkasse, Reform, Verordnung.',
    'Fußballverein: Trainerwechsel, Trainer freigestellt, sportliche Talfahrt, neuer Sportdirektor.',
    'Bildbeschreibung: Ein Mann und eine Frau sprechen miteinander, Kinder im Klassenzimmer, Tiere auf einer Wiese.',
    'Ratgeber und Alltag: Tipps, besser leben, Gewohnheiten, Einkaufen, Rabatte, Weihnachtsbeleuchtung.',
  ];

  /*
   * Gute Nachrichten trotz gesperrtem Thema: je Thema eine gute und eine schlechte
   * Beschreibung. Das Thema eines Textes ist das Paar, dem er am nächsten liegt; innerhalb
   * dieses Paars entscheidet der Abstand gut − schlecht über den Ton. Weil beide Seiten
   * dasselbe Thema beschreiben, hebt sich das Thema heraus und der Ton bleibt übrig.
   * Themen ohne gute Seite (Tod/Suizid, Missbrauch) werden nie aufgedeckt – dort belastet
   * oft schon die Erwähnung (zusätzlich prüft content.js deren Begriffslisten).
   * Kalibriert mit test/kalibrierung.mjs: vorsichtig 6/12, mittel 8/12, stark 9/12 gute
   * Nachrichten gezeigt, jeweils 0/20 schlechte.
   */
  const TONE = {
    ki: ['KI hilft Menschen: Ärzte erkennen Krankheiten früher, Fortschritt und Nutzen im Alltag.',
      'KI als Gefahr: Fälschungen, Betrug, Jobs fallen weg, Kontrollverlust.'],
    klima: ['Klimaschutz wirkt: Emissionen sinken, erneuerbare Energie wächst, die Natur erholt sich.',
      'Klimakrise verschärft sich: Hitze, Dürre, Gletscher schmelzen, Forscher warnen.'],
    krieg: ['Frieden: Waffenstillstand hält, Einigung erzielt, Soldaten ziehen ab, Menschen kehren heim.',
      'Krieg eskaliert: Angriffe, Raketen, Opfer, zerstörte Städte.'],
    terror: ['Anschlag verhindert: Polizei fasst Verdächtige rechtzeitig, niemand verletzt.',
      'Terroranschlag: Schüsse, Explosion, Tote und Verletzte, Täter flüchtig.'],
    verbrechen: ['Verbrechen aufgeklärt: Täter gefasst, Opfer gerettet, Kriminalität sinkt.',
      'Gewaltverbrechen: Mord, Opfer, erstochen, Täter flüchtig.'],
    unglueck: ['Glück im Unglück: alle gerettet, lebend geborgen, Helfer und Spenden, Wiederaufbau.',
      'Unglück: Tote und Verletzte, Vermisste, Zerstörung, Suche eingestellt.'],
    verkehr: ['Sicher unterwegs: keine Verkehrstoten, weniger Unfälle.',
      'Schwerer Unfall: Tote und Verletzte im Verkehr.'],
    psyche: ['Psychische Gesundheit: Hilfe wirkt, Therapie hilft, Betroffene finden Unterstützung.',
      'Psychische Krise: immer mehr Betroffene, Angst, Depression, keine Hilfe.'],
    sucht: ['Weg aus der Sucht: Hilfsangebote wirken, weniger Drogentote, erfolgreicher Entzug.',
      'Drogenkrise: Überdosis, Drogentote, Sucht breitet sich aus.'],
    diskriminierung: ['Zusammenhalt: Solidarität, Gleichberechtigung, Menschen stehen füreinander ein.',
      'Hass und Hetze: rassistische Angriffe, Diskriminierung, Beleidigungen.'],
    tierleid: ['Tierschutz: Tiere gerettet, Auswilderung, bessere Haltung, Bestände erholen sich.',
      'Tierleid: Tierquälerei, verendete Tiere, Missstände in Ställen.'],
    krankheit: ['Medizinischer Durchbruch: neues Medikament wirkt, Impfstoff, Heilung, Patienten genesen.',
      'Krankheit breitet sich aus: Infektionen steigen, Todesfälle, neue Variante.'],
    wirtschaft: ['Wirtschaft erholt sich: Arbeitslosigkeit sinkt, Inflation geht zurück, neue Jobs.',
      'Wirtschaftskrise: Inflation steigt, Jobabbau, Pleiten, Rezession.'],
    krise: ['Lösung gefunden: Einigung, Entspannung, Krise überwunden, Erfolg.',
      'Krise spitzt sich zu: Skandal, Eskalation, Chaos, Schock.'],
    tod: [null, 'Tod und Trauer: gestorben, Begräbnis, Suizid.'],
    missbrauch: [null, 'Missbrauch und sexuelle Gewalt gegen Frauen und Kinder.'],
  };
  const TONE_MARGIN = {
    'Xenova/multilingual-e5-small': { vorsichtig: 0.03, mittel: 0.02, stark: 0.012 },
    'test/tiny': { vorsichtig: 0.3, mittel: 0.2, stark: 0.1 },
  };
  /*
   * Zweite Bedingung seit 1.31: Vergleich mit Beispielen (lib/examples.js). Der Abstand gut − schlecht
   * der Themen-Paare allein trennt echte Meldungen nicht (Aufdeck-Protokoll, 237 verschiedene als
   * „gute Nachricht“ gezeigte Texte: belastende im Median 0,025, wirklich gute 0,026). Die Meldung muss
   * zusätzlich den guten Beispielen (GOOD_NEWS) um min näher liegen als den belastenden (BAD), jeweils
   * Mittel der k nächsten. Schwellen an der ersten Hälfte des Protokolls eingestellt, an der zweiten
   * und an 96 echten belastenden Teasern (real-vectors.json) geprüft: siehe README.
   */
  const TONE_KNN = {
    'Xenova/multilingual-e5-small': { k: 2, min: { vorsichtig: 0.013, mittel: 0.009, stark: 0.007 } },
  };

  /**
   * Ton eines Textes. pairs = [{topic, pos (Vektor|null), neg (Vektor)}].
   * ex = {good: [Vektoren], bad: [Vektoren]} (Beispiele; nur für Modelle mit TONE_KNN).
   * Liefert {positive, topic, diff, knn}.
   */
  function tone(vec, pairs, modelId, level, ex) {
    let best = null, bestSim = -Infinity;
    for (const p of pairs) {
      const m = Math.max(p.pos ? cosine(vec, p.pos) : -1, cosine(vec, p.neg));
      if (m > bestSim) { bestSim = m; best = p; }
    }
    if (!best) return { positive: false, topic: null, diff: 0 };
    if (!best.pos) return { positive: false, topic: best.topic, diff: 0 };
    const diff = cosine(vec, best.pos) - cosine(vec, best.neg);
    const margins = TONE_MARGIN[modelId] || TONE_MARGIN[DEFAULT_MODEL];
    const lv = LEVELS.includes(level) ? level : 'mittel';
    let positive = diff >= margins[lv];
    const res = { positive, topic: best.topic, diff: round(diff) };
    const kc = TONE_KNN[modelId];
    if (kc && ex && ex.good && ex.good.length && ex.bad && ex.bad.length) {
      const knn = topK(vec, ex.good, kc.k) - topK(vec, ex.bad, kc.k);
      res.knn = Math.round(knn * 1e4) / 1e4;
      res.positive = positive && knn >= kc.min[lv];
    }
    return res;
  }

  function modelConfig(id) {
    return MODELS[id] || MODELS[DEFAULT_MODEL];
  }

  function cosine(a, b) {
    // Vektoren sind normalisiert: Skalarprodukt = Kosinus.
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }

  /** Mittelwert der k höchsten Ähnlichkeiten (robuster als nur der nächste Nachbar). */
  function topK(vec, list, k) {
    if (!list.length) return 0;
    const sims = list.map((v) => cosine(vec, v)).sort((x, y) => y - x);
    const n = Math.min(k, sims.length);
    let s = 0;
    for (let i = 0; i < n; i++) s += sims[i];
    return s / n;
  }

  function maxSim(vec, list) {
    let m = 0;
    for (const v of list) m = Math.max(m, cosine(vec, v));
    return m;
  }

  /**
   * Entscheidung für einen Text-Vektor.
   * ref = {b: [...], o: [...], anchors: [...], topics: [...], neutral: [...]} (Listen von Vektoren);
   * topics = nur die Themenbeschreibungen (ohne eigene Schlagwörter), für die Gegenprüfung.
   */
  function decide(vec, ref, modelId, level) {
    const cfg = modelConfig(modelId);
    const lv = LEVELS.includes(level) ? level : 'mittel';
    const bad = Math.max(topK(vec, ref.b, 3), maxSim(vec, ref.anchors));
    const good = Math.max(topK(vec, ref.o, 3), maxSim(vec, ref.neutral));
    // wert/schwelle: womit entschieden wurde (für das Aufdeck-Protokoll; wert ≥ schwelle = belastend)
    let hide, wert, schwelle;
    if (cfg.combo && ref.exBad && ref.exBad.length && ref.exGood && ref.exGood.length) {
      const knn = topK(vec, ref.exBad, 3) - topK(vec, ref.exGood, 3);
      const th = ref.exReal && cfg.comboReal ? cfg.comboReal : cfg.combo;
      wert = ((bad - good) + knn) / 2;
      schwelle = th[lv];
      hide = wert >= schwelle;
    } else {
      wert = bad - good;
      schwelle = cfg.margin[lv];
      hide = bad >= cfg.floor[lv] && wert >= schwelle;
    }
    // Eigene Wünsche („will ich nicht sehen“) gehen den eingebauten neutralen Texten vor: Ein
    // Wunsch „Mieten und Wohnungsnot“ soll nicht daran scheitern, dass „Wohnen und Alltag“ als
    // neutral gilt. Gegengewicht sind dann nur die eigenen „anzeigen“-Bewertungen und Wünsche.
    if (!hide && ref.wishNo && ref.wishNo.length) {
      const wish = maxSim(vec, ref.wishNo);
      const userGood = Math.max(topK(vec, ref.o, 3), maxSim(vec, ref.wishYes || []));
      hide = wish >= cfg.floor[lv] && wish - userGood >= cfg.margin[lv];
    }
    // Gegenprüfung ohne die eigenen Schlagwörter als Anker – sonst läge ein Treffer auf
    // „Museum“ immer nah am Anker „Museum“ und könnte nie als harmlos gelten.
    // Ohne Themen und ohne „ausblenden“-Bewertungen gibt es nichts zu vergleichen: kein Veto
    // (sonst läge jeder Text „näher am Neutralen“ als an nichts).
    const topics = ref.topics || ref.anchors;
    const canVeto = topics.length > 0 || ref.b.length > 0;
    const badTopic = Math.max(topK(vec, ref.b, 3), maxSim(vec, topics));
    const vetoMargin = good - badTopic;
    const veto = canVeto && vetoMargin >= cfg.veto;
    const unsure = canVeto && !veto && vetoMargin >= cfg.veto - (cfg.unsure || 0);
    // Nur über „Will ich trotzdem sehen“ harmlos (für eigene Schlagwörter: die allgemeine
    // Einschätzung zählt dort nicht, ein ausdrücklicher Wunsch schon).
    const wishVeto = canVeto && !!(ref.wishYes && ref.wishYes.length) && maxSim(vec, ref.wishYes) - badTopic >= cfg.veto;
    return {
      hide, veto, unsure, wishVeto, bad: round(bad), good: round(good),
      wert: Math.round(wert * 1e4) / 1e4, schwelle,
      vetoWert: canVeto ? Math.round(vetoMargin * 1e4) / 1e4 : null, vetoSchwelle: cfg.veto,
    };
  }

  /**
   * Teaser-Text vor dem Vergleich bereinigen: Postingzähler, Uhrzeiten/Datumsangaben,
   * Videolängen, Bildnachweise und Bedienelemente rücken lange Teaser sonst „in die Nähe von
   * allem“ (gemessen an derStandard-Teasern mit Rubrik und Postingzahl).
   */
  function cleanText(t) {
    return String(t)
      .replace(/\b\d{1,3}(?:\.\d{3})*\s+Postings?\b/g, ' ')
      .replace(/\b\d{1,2}\.\d{1,2}\.(?:\d{4})?,?\s*\d{1,2}[.:]\d{2}\s*Uhr\b/g, ' ')
      .replace(/\b\d{1,2}[.:]\d{2}\s*Uhr\b/g, ' ')
      .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
      .replace(/Mein Forum: Diskutieren Sie dieses Thema mit der STANDARD-Community.*$/i, ' ')
      .replace(/\b(?:Livebericht|Live|Teilen|Kolumne|Ö1 Mittagsjournal|Bildquelle:?)\b/g, ' ')
      .replace(/\b(?:APA|AFP|Reuters|AP|dpa|EPA|GEPA|picturedesk\.com|colourbox\.de|ORF)(?:\/[\wÄÖÜäöüß.-]+)*\b/g, ' ')
      // Bildquelle ab „©“: bis zu acht weitere Wörter („© Reuters/European Union/Copernicus Sentinel-2“);
      // Reste wie „Copernicus Sentinel-2“ rückten Kriegsmeldungen sonst zu Technik und Wissenschaft.
      .replace(/(?:©|\(c\)|Copyright)\s*\S+(?:\s+\S+){0,7}/gi, ' ')
      .replace(/\s+/g, ' ')
      // Doppelte Textstücke (Desktop- und Mobil-Fassung desselben Teasers) nur einmal.
      .replace(/(.{20,}?) \1(?= |$)/g, '$1')
      .trim();
  }

  function round(x) {
    return Math.round(x * 1000) / 1000;
  }

  /** Vektor kompakt speichern: int8 (Werte -1..1) als Base64. */
  function pack(vec) {
    const bytes = new Uint8Array(vec.length);
    for (let i = 0; i < vec.length; i++) {
      bytes[i] = (Math.max(-127, Math.min(127, Math.round(vec[i] * 127))) + 256) % 256;
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoaSafe(bin);
  }

  /** Wie pack, aber je Vektor auf den größten Betrag skaliert (genauer; Skala vorangestellt). */
  function packScaled(vec) {
    let max = 0;
    for (let i = 0; i < vec.length; i++) max = Math.max(max, Math.abs(vec[i]));
    const scale = max || 1;
    const bytes = new Uint8Array(vec.length);
    for (let i = 0; i < vec.length; i++) bytes[i] = (Math.round((vec[i] / scale) * 127) + 256) % 256;
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return scale.toFixed(6) + ':' + btoaSafe(bin);
  }

  function unpackScaled(str) {
    const [s, b] = String(str).split(':');
    const scale = Number(s);
    const bin = atobSafe(b);
    const vec = new Float32Array(bin.length);
    let norm = 0;
    for (let i = 0; i < bin.length; i++) {
      const c = bin.charCodeAt(i);
      vec[i] = ((c > 127 ? c - 256 : c) / 127) * scale;
      norm += vec[i] * vec[i];
    }
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
    return vec;
  }

  function unpack(str) {
    const bin = atobSafe(str);
    const vec = new Float32Array(bin.length);
    let norm = 0;
    for (let i = 0; i < bin.length; i++) {
      const b = bin.charCodeAt(i);
      vec[i] = (b > 127 ? b - 256 : b) / 127;
      norm += vec[i] * vec[i];
    }
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
    return vec;
  }

  function btoaSafe(bin) {
    return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
  }

  function atobSafe(str) {
    return typeof atob === 'function' ? atob(str) : Buffer.from(str, 'base64').toString('binary');
  }

  const api = { DEFAULT_MODEL, MODELS, LEVELS, NEUTRAL, TONE, TONE_KNN, modelConfig, cosine, topK, maxSim, decide, tone, pack, unpack, packScaled, unpackScaled, cleanText };
  root.SFSemantic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
