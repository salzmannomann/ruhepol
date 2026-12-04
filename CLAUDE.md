# Ruhepol – Arbeitsregeln für Claude

Chrome-Erweiterung (MV3), die belastende Nachrichten-Inhalte lokal unscharf stellt: Schlagwortlisten,
Bildtext (OCR), lokales Sprachmodell (Bedeutungs-Filter), Lernfilter, Gemini Nano. Aufbau und alle
Messungen: `README.md`.

## Zusammenarbeit

- Kommunikation, Oberfläche, Kommentare, Commits und README auf **Deutsch**.
- Der Nutzer arbeitet nicht selbst im Code. Antworten klar und ohne Fachjargon, Entscheidungen begründen.
- **Alles lokal:** keine Server, keine Telemetrie, nichts verschicken. Netz nur für Tests und Messungen.
- Ruhepol soll den Nutzer **nicht befragen** (keine Rückfragen-Dialoge beim Surfen).
- Kein iPhone/iOS.

## Nur Gemessenes einbauen

- Jede Verbesserung **vorher/nachher messen** (echte Seiten: orf.at, derstandard.at, kurier.at, krone.at,
  heute.at, nachrichten.at …). Nur einbauen, was messbar besser ist. Gemessenes und Verworfenes mit Zahlen
  im README dokumentieren.
- Nach größeren Änderungen auch den **Gesamtvergleich** gegen einen älteren Stand laufen lassen
  (`tools/vergleich.mjs`). Einzelmessungen übersehen schleichende Verlangsamungen (so passiert mit den
  KI-Threads ab 1.23, entdeckt erst bei 1.30).
- Kosten im Hauptthread der Seite klein halten: keine Lageabfragen (`getBoundingClientRect`) in heißen
  Pfaden; Teures in Leerlaufzeiten (`requestIdleCallback`) oder über `IntersectionObserver`.
  Sichtbare Klassen (`sf-blurred`, `sf-pre` entfernen) nicht mitten in einer Schleife setzen, sondern über
  `classSoon` bündeln (sonst erzwingt die nächste Größenabfrage eine Stilberechnung je Treffer). Neue Knoten nicht
  einzeln durchlaufen, wenn ein Vorfahr schon in `pendingRoots` wartet.

## Ablauf je Änderung

1. Änderung mit **Test** (`test/*.mjs`, Testseiten in `test/site/`). Ein neuer Testfall soll mit dem alten
   Stand fehlschlagen.
2. `npm test` muss grün sein (Unit + alle Playwright-Tests, ca. 20 min).
3. Version in `extension/manifest.json` **und** `package.json` hochzählen.
4. README ergänzen (Abschnitt + Messzahlen).
5. Commit auf dem Arbeitsbranch, pushen. Commit-Nachricht auf Deutsch, mit Versionsnummer in Klammern.
6. ZIP bauen: `tools/zip.sh` → `dist/ruhepol-<Version>.zip`, dem Nutzer schicken, **immer mit diesem
   Terminal-Befehl** dazu:
   ```
   f=$(ls -t ~/Downloads/ruhepol-*.zip | head -1) && rm -rf /tmp/rp && unzip -q "$f" -d /tmp/rp && rsync -a /tmp/rp/ruhepol/ ~/Documents/Chrome/ruhepol/ && echo "Aktualisiert mit $f"
   ```
   Dazu der Befehl für Windows (PowerShell, am Rechner des Nutzers mit PowerShell 5.1 geprüft):
   ```
   $f = Get-ChildItem "$HOME\Downloads\ruhepol-*.zip" | Sort-Object LastWriteTime -Descending | Select-Object -First 1; $ziel = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Chrome\ruhepol'; Remove-Item "$env:TEMP\rp" -Recurse -Force -ErrorAction SilentlyContinue; Expand-Archive $f.FullName "$env:TEMP\rp"; New-Item $ziel -ItemType Directory -Force | Out-Null; Copy-Item "$env:TEMP\rp\ruhepol\*" $ziel -Recurse -Force; "Aktualisiert mit $($f.Name)"
   ```
   danach in `chrome://extensions` bei Ruhepol auf ↻.
7. Pull Request nach `main` **nur, wenn der Nutzer „mach nach main“ sagt**; dann PR anlegen und
   zusammenführen (Merge-Commit), Arbeitsbranch danach auf `main` vorspulen.

## Nie ins Repo

- `test/fixtures/real-headlines.json` (eingestufte echte Teaser, fremde Texte) – liegt nur lokal, ist in
  `.gitignore`. Testfälle aus echten Meldungen neutral umschreiben.
- Echte Schlagzeilen, Namen aus Nutzereinstellungen oder Protokoll-Exporten (z. B. eigene Schlagwörter
  des Nutzers) – weder in Code, Tests, README noch Commit-Nachrichten. Beispiele neutral wählen.
- `extension/vendor/` (wird von `npm run setup` erzeugt).

## Einrichten

```bash
npm install
npm run setup     # vendor/: tesseract, transformers.js, Sprachdaten, Sprachmodell (118 MB)
npm test
```

Playwright ist auf die Version festgelegt, zu der der vorinstallierte Browser passt (1.63.0 ↔
`/opt/pw-browsers/chromium-1243`, Chrome 158). Meldet Playwright „Executable doesn't exist“, die zum
vorhandenen Ordner passende Version einsetzen (`browsers.json` in `playwright-core`), nicht den Browser
nachladen.

Das Modell `multilingual-e5-small` (quantisiert) wird vom Nutzer selbst in den Ordner gelegt; Link und
Prüfsumme stehen in `tools/HIER-MODELL-ABLEGEN.txt` (liegt jeder ZIP bei).

## Werkzeuge (`tools/`)

- `zip.sh` – ZIP zum Verteilen (ohne Testmodelle und ohne die Modelldatei, mit Hinweisdatei).
- `versionen.sh 1.21.0 aktuell` – ältere Stände nach `.vergleich/<Version>/extension` holen.
- `vergleich.mjs` + `auswertung.mjs` – Gesamtvergleich auf echten Seiten (Bilder unscharf, KI-Zeit,
  Blockierzeit, Treffer). Läuft headless mit `--disable-quic`, `--ignore-certificate-errors`, Mac-Kennung;
  Cookie-Abfragen werden beim Aufwärmen bestätigt.
- `profil.mjs` – CPU-Profil: Rechenzeit der Erweiterung im Hauptthread, teuerste Funktionen, auch aufgeteilt
  nach aufrufender Funktion (Feld `von`). `LOG=1` misst mit Aufdeck-Protokoll und Stichprobe.
- `bilder-sammeln.mjs` → `bilder-pruefen.mjs` → `bilder-auswerten.js` – echte Nachrichtenbilder samt
  Texterkennungs-Ergebnis sammeln (nur lokal in `.vergleich/bilder/`) und eine Bild-Vorprüfung daran messen.
- `bilder-vorstufe.mjs [deu+eng|deu]` → `vorstufe-auswerten.js` – am selben Bildbestand Tesseract messen:
  Zeit je Bild (voll, nur Seitenaufteilung, nur Übergabe), gelesene Wörter, Regeln für eine Vorstufe.
- `bilder-nachlesen.mjs` → `nachlesen-auswerten.js` – Deutsch lesen, unsichere Zeilen mit Englisch nachlesen.
- `vergleich.mjs` mit `KI=0`: Bildzeiten ohne Wartezeit auf die KI.
- `protokoll-ton.mjs <Protokoll.json>` – rechnet mit der Erweiterung nach, welche der im Protokoll als „gute
  Nachricht“ gezeigten Texte der aktuelle Stand wieder zeigen würde. Mit eigener Einstufung in
  `.vergleich/protokoll/labels.js` (B/G/N/H, nur lokal) je Klasse. Jede Änderung am Ton daran messen.
- `spaet.mjs` – zählt auf echten Seiten beim Wiederbesuch, wie oft ein Bild sichtbar scharf war, bevor sein
  Teaser unscharf wurde (Aufblitzen), und die Protokoll-Einträge „spät“.
- `aufdeckzeit.mjs` – wie lange ein Treffer unscharf bleibt, bis Gegenprüfung oder „gute Nachricht“ ihn wieder
  zeigen (aus dem Protokoll der Seite). Dieselbe Auswertung am Protokoll des Nutzers: Schritte im `verlauf`.
- `teaser-sammeln.mjs` → `modelle-vergleich.mjs` → `modelle-streuung.mjs`, `modelle-zeit.mjs` – Sprachmodelle
  vergleichen: frische Teaser so mitschneiden, wie Ruhepol sie der KI vorlegt, Stichprobe von Hand einstufen
  (`.vergleich/modelle/labels-teaser.js`, nur lokal), alle Modelle dieselben Aufgaben rechnen lassen
  (Bedeutungs-Filter, Gegenprüfung, Ton; Trennschärfe ohne Schwellen), Unsicherheit der Unterschiede, Rechenzeit
  im Browser. Modelle liegen in `.vergleich/modelle/<Name>/`. `beispiele-alter.mjs` – ob echte Teaser als
  Beispiele über den Tag hinaus helfen (nein).
- `listen-vergleich.mjs [git-Stand] [--texte]` – Vorschlagslisten eines früheren Stands gegen den Arbeitsstand an
  den eingestuften Teasern (`POOL=2` für die zweite Sammlung): belastende mit Schlagwort, durchgerutschte,
  Fehltreffer, neu getroffene Teaser zum Durchsehen. Neue Listenwörter immer daran messen.
- `ki-vergleich.mjs` – Bedeutungs-Filter je Stand in der Erweiterung selbst gerechnet (maßgeblich): erkannt, nur
  KI, durchgerutscht, Fehltreffer je Stufe, Gegenprüfung, KI-Treffer aus dem Protokoll. `ki-abstimmung.mjs` –
  dasselbe in Node zum schnellen Vorsortieren (`NEUTRAL=datei.json` für neue neutrale Texte, Schwellen-Reihen);
  Grenzfälle weichen dort ab.
- `wechsel.mjs` – zählt den sichtbaren Wechsel „unscharf → als gute Nachricht wieder scharf“ je Grund (KI,
  Schlagwort), dazu gezeigte gute Nachrichten und unscharfe Treffer je Aufruf.
- `artikel-bereich.mjs` – was auf echten Seiten als „Artikel“ gilt (bewusst geöffnete Artikel): Übersichtsseiten
  dürfen nie Artikel sein. `freigabe.mjs` – was in freigegebenen Artikeln trotzdem unscharf ist (Artikeltext
  soll 0 sein, Teaser im Artikel bleiben gefiltert), Stände im Vergleich.

Messungen schwanken (Seiten ändern sich, wenige Treffer je Seite): Stände abwechselnd laden, mehrere
Durchgänge, Mediane vergleichen, Rauschen im README benennen.

## Aufdeck-Protokoll

Vorgehen wie bei 1.31.0 (README, „Auswertung des Aufdeck-Protokolls“): Einträge nach Art und Grund zählen,
„automatisch“ gezeigte Texte von Hand einstufen (zeigt die KI Belastendes?), „spät“ auf echten Seiten
nachstellen (`tools/spaet.mjs`), von Hand Aufgedecktes auf Fehltreffer der Listen durchsehen.

Der Nutzer kann unter Einstellungen → Erweitert ein Protokoll exportieren (`ruhepol-protokoll-*.json`) und
im Chat anhängen. Es enthält Einträge (aufgedeckt, automatisch, spät unscharf, selbst ausgeblendet,
bewertet) mit Grund, Liste, Text, Entscheidungsverlauf, Seitenausschnitt, Version, Einstellungen, dazu
Zähler je Seite und Tag. Daraus Fehlfälle ableiten, als neutrale Testfälle nachbauen, messen.
Inhalte daraus nie ins Repo.

Seit 1.31.6 (Export `version: 2`), wenn der Nutzer zusätzlich die **Stichprobe** eingeschaltet hat: Einträge
`stichprobe` mit `schicht` (sichtbar / ki / schlagwort), `stand`, `kandidaten`, `werte.ki` + `kiSchwelle`,
`text` und `kiText` (so bekam es das Modell). Das ist die Grundlage, um Durchgerutschtes und Fehltreffer im
Alltag des Nutzers zu messen: von Hand einstufen wie die Teaser-Sammlungen (`ki-vergleich.mjs`,
`listen-vergleich.mjs`), je Schicht mit `kandidaten` hochrechnen. Einträge `hinweis`
(`freigabe-ohne-artikelbereich`, mit `details`) und der Zähler `freigabe` zeigen bewusst geöffnete Seiten, auf
denen kein Artikel erkannt wurde – mit `tools/artikel-bereich.mjs` nachstellen. Für Tests und Messungen zieht
`chrome.storage.local.sampleAll = true` auf jeder Seite eine Stichprobe (sonst etwa jede fünfte).

## Offene Ideen (Stand 1.31.8)

Erledigt bis 1.30.9 (README): Texterkennung doppelt so schnell (PPM), Schlagwortprüfung, KI-Vorrang für
wartende Bilder, weniger Neuvermessen; ein Bild braucht ~0,5 s bis scharf. Verworfen: Tesseract-Vorstufe,
„nur Deutsch“, kleinere Bilder, 3 OCR-Helfer. 1.31.0: Auswertung des ersten Aufdeck-Protokolls („gute
Nachrichten“ mit Beispielvergleich, Abbildung gehört zur Teaser-Karte, Ausnahmen, Großansicht). 1.31.2:
neuere Sprachmodelle geprüft und verworfen (Granite R2, Bekko, EmbeddingGemma 300m/2; README), ebenso das
Auffrischen der Beispiel-Teaser; Artikel mit Teasern im Artikel gelten als Artikel. 1.31.3: KI-Treffer mit
gutem Ton werden gar nicht erst unscharf. 1.31.4: Wortlisten und Bedeutungs-Filter an 900 frisch eingestuften
Teasern nachgeschärft. 1.31.5: Rechenzeit im Hauptthread halbiert (jeder Bereich nur einmal durchlaufen,
Unscharfstellen gebündelt). 1.31.6: Protokoll mit Stichprobe, KI-Wert, kiText, Hinweisen. 1.31.7: Daumen-Leiste verdeckt den aufgedeckten
Inhalt nicht mehr und ist neu gestaltet (gezeichnete Symbole; Tests wählen die Knöpfe über `aria-label`). 1.31.8: Bild mit
Schrift-Treffer wird mit seinem Block freigegeben (blieb sonst unscharf und nicht aufdeckbar).

1. **Bedeutungs-Filter und Listen:** 1.31.4 hat Wortformen ergänzt und zehn neutrale Vergleichstexte samt
   Schwellen eingestellt (README): durchgerutscht 15 → 3 von 147, unbedenkliche unscharf 53 → 46 von 636. Offen:
   am nächsten Protokoll prüfen; die häufigsten KI-Fehltreffer dort sind Polizei- und Gerichtsmeldungen ohne
   Gewalt (neutrale Texte dafür verworfen, sie machten echte Verbrechen harmlos). Echte Teaser als Beispiele
   aufzufrischen ist verworfen (`tools/beispiele-alter.mjs`). In `.vergleich/modelle/` liegen 900 eingestufte
   Teaser vom 1.12.2026 (nur lokal; geht der Container verloren, neu sammeln und einstufen).
2. **Gute Nachrichten besser erkennen:** Nur etwa ein Drittel der wirklich guten Meldungen wird gezeigt. Das
   kleine Modell trennt Ton schlecht (0,81 an frischen Teasern); EmbeddingGemma 2 deutlich besser (0,91, mit
   Vorsatz „task: sentence similarity | query: “), läuft im Browser aber nur mit WebGPU (4 Bit, 174 MB) –
   als Zweitmeinung nur für Treffer denkbar, nur auf dem Mac des Nutzers messbar (zusammen mit Punkt 4).
   Immer an `tools/protokoll-ton.mjs` messen: belastende gezeigt muss 0 bleiben.
   Dort auch prüfen, ob die Nano-Änderungen aus 1.31.1 wirken (Urteile merken, Sitzung wiederverwenden):
   Zeit „gegenpruefung“ → „nano“ im Verlauf, vorher Median 7,8 s.
3. **Gegenprüfung und Ton in einer Anfrage (klein):** Seit 1.31.3 kommt der Ton bei KI-Treffern mit der
   Bedeutung zurück (kein Hin und Her mehr). Bei Schlagwort-Treffern laufen Gegenprüfung (`semScore`) und Ton
   (`toneScore`) noch getrennt; die Antwort der Gegenprüfung könnte den Ton gleich mitbringen (spart die
   restlichen Ton-Anfragen, sichtbarer Gewinn gering).
4. **KI auf der Grafikkarte (WebGPU)** und **KI-Threads bei 8+ Kernen:** nur auf dem Mac des Nutzers messbar
   (Messseite in der Erweiterung).
5. **Restliche Rechenzeit im Hauptthread** (seit 1.31.5 ~430 ms je Seitenaufruf, vorher ~890): größter Posten
   ist die Blockprüfung `blockOkNow` (~60 ms, erzwungene Neuberechnungen der Seite bei `getBoundingClientRect`),
   dann `onMutations` (~35 ms). Ein handgeschriebener Durchlauf statt `TreeWalker` wäre 3–5-mal schneller,
   bringt nach 1.31.5 aber nur noch ~10–20 ms. Mit `tools/profil.mjs` (zeigt auch „Funktion ← Aufrufer“).
