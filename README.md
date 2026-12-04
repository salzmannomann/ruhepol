# Ruhepol

<img src="extension/icons/icon128.png" alt="" width="96" align="right">

Chrome-Erweiterung (Manifest V3), die belastende Inhalte sanft unscharf stellt – nach
Schlagwörtern, Themen und dem, was du ihr beibringst, auch wenn das Wort nur als Schrift
**im Bild** steht. (Früherer Arbeitstitel: „Schlagwortfilter“.) Die Texterkennung (OCR) läuft mit
[tesseract.js](https://github.com/naptha/tesseract.js) komplett lokal in der Erweiterung:
keine externen Server, keine CDNs. Einstellungen und Bewertungen werden höchstens über die
Chrome-Synchronisierung des eigenen Google-Kontos abgeglichen.

## Installation

Voraussetzung zum Bauen: [Node.js](https://nodejs.org/) ab Version 18.

1. Abhängigkeiten holen und das Paket fertigstellen:

   ```bash
   npm install
   npm run setup
   ```

   `npm run setup` erledigt drei Dinge:
   - kopiert tesseract.js und transformers.js (mit der WASM-Laufzeit von onnxruntime-web,
     ca. 27 MB) aus `node_modules` nach `extension/vendor/`;
   - lädt die Sprachdaten Deutsch und Englisch (`tessdata_fast`, ca. 6 MB) nach
     `extension/vendor/lang/`;
   - lädt das Sprachmodell für den Bedeutungs-Filter (`Xenova/multilingual-e5-small`,
     int8, ca. 135 MB mit Tokenizer) von Hugging Face nach `extension/vendor/models/`.

   Die Datei `.npmrc` schaltet Installationsskripte von Paketen ab. transformers.js zieht
   sonst onnxruntime-node mit, das beim Installieren Binärdateien nachlädt, die die
   Erweiterung nicht braucht.

   Wer den Bedeutungs-Filter nicht braucht, lässt den letzten Schritt weg:
   `npm run build && npm run fetch-lang`. Das Paket ist dann etwa 45 MB groß statt etwa
   180 MB.

2. In Chrome `chrome://extensions` öffnen.
3. Rechts oben den **Entwicklermodus** einschalten.
4. **Entpackte Erweiterung laden** anklicken und den Ordner **`extension`** in diesem
   Projekt auswählen (nicht den Projektordner selbst).
5. Optional: Das Puzzle-Symbol in der Symbolleiste anklicken und den Ruhepol
   anheften.

Nach Änderungen am Code auf `chrome://extensions` beim Ruhepol auf den
Neu-laden-Pfeil klicken und offene Tabs neu laden.

> **Update von 1.0.0 auf 1.1.0:** Ab 1.1.0 hat die Erweiterung eine feste Kennung (`key` im
> Manifest), damit die Synchronisierung zwischen Rechnern funktioniert. Chrome behandelt sie
> deshalb wie eine neue Erweiterung. Vorher in den Einstellungen unter „Sichern“ exportieren,
> dann die alte Version entfernen, die neue laden und die Datei wieder importieren.
> Die feste Kennung ist `ebmkpjpbmmjemfepkgbchdbafmmkaknp`.

## Bedienung

### Kennenlernen (beim ersten Start)

Nach der Installation öffnet sich eine kurze Seite mit 20 erfundenen, sachlichen
Schlagzeilen ohne Bilder: eine je Themenliste und fünf Grenzfälle ohne Schlagwort. Zu jeder
sagt man „Möchte ich nicht sehen“, „Ist okay für mich“ oder „Weiß nicht“. Daraus schlägt
Ruhepol die Themenauswahl vor:

- Themen, deren Schlagzeile als okay eingestuft wurde, werden abgeschaltet. Übersprungene
  Themen bleiben an.
- Wer die meisten Grenzfälle nicht sehen will, bekommt das Angebot, den Bedeutungs-Filter
  auf „stark“ zu stellen.

Vor dem Speichern lässt sich alles anpassen. Später erreicht man die Seite über
*Einstellungen → Themen → Mit Beispielen wählen …*. Sind über die Chrome-Synchronisierung
schon Einstellungen da (zweiter Rechner), öffnet sie sich nicht von selbst.

**Warum:** Die Themenauswahl ist der größte Hebel für wenige Fehler. Gemessen wurde das in
der Persona-Simulation an unabhängigen echten Teasern (Fehler = Fehltreffer + übersehene):

| Profil | alle Themen (Standard) | nach dem Kennenlernen | passende Auswahl |
|---|---|---|---|
| alle Themen belasten | 22 | 22 | 22 |
| nur Gewalt (Krieg, Terror, Verbrechen …) | 36 | 9 | 6 |
| nur Krieg und Terror | 62 | 21 | 10 |
| nur KI und Klima | 52 | 26 | 8 |
| alles außer KI | 34 | 16 | 16 |

Ebenfalls gemessen und **nicht** eingebaut: Eine Empfindlichkeit je Thema, die sich aus
Aufdecken+👍 und Rechtsklick-Sperren selbst nachstellt, war nicht besser als eine feste
Schwelle. Sie half einem Profil leicht und machte zwei andere deutlich schlechter.

### Popup (Klick auf das Symbol)

- **Filter aktiv**: schaltet die Erweiterung überall ein oder aus.
- **Auf dieser Seite**: schaltet den Filter nur für die aktuelle Domain ein oder aus
  (inklusive Subdomains).
- **Zähler**: Anzahl der ausgeblendeten Elemente auf der aktuellen Seite. Die Zahl steht
  auch als Plakette auf dem Symbol.
- **Einstellungen**: öffnet die Einstellungsseite.

### Einstellungen

Die Einstellungsseite ist in fünf Bereiche gegliedert und speichert jede Änderung sofort
(Textfelder kurz nach dem letzten Tastendruck):

| Bereich | Inhalt |
|---|---|
| **Themen** | Vorschlagslisten als Kacheln mit Schalter, eigene Schlagwörter, „Nie ausblenden“ |
| **Erkennung** | Lernfilter (Status, stärkste Wörter, letzte Bewertungen), Bedeutungs-Filter (KI), Schrift in Bildern |
| **Darstellung** | unscharf / Platzhalter / ausblenden, Aufdecken durch Gedrückthalten |
| **Seiten** | alle außer … / nur auf …, gesperrte Bereiche |
| **Erweitert** | Teilwort- und unscharfer Abgleich, Mindestbildgröße, Verhalten bei Bildfehlern, Cache, Export/Import, Gelerntes zurücksetzen |

Die einzelnen Optionen:

- **Schlagwörter**: ein Begriff pro Zeile. Groß-/Kleinschreibung ist egal, Umlaute werden
  gleich behandelt (`ä` = `ae`, `ö` = `oe`, `ü` = `ue`, `ß` = `ss`). Mehrere Wörter in
  einer Zeile müssen als Wortfolge vorkommen.
- **Platzhalter** für deutsche Wortformen und Zusammensetzungen:

  | Schreibweise | Bedeutung | Beispiel |
  |---|---|---|
  | `Wort` | ganzes Wort | `KI` findet „KI-Modell“, aber nicht „Kino“ |
  | `Wort*` | Wortanfang | `Klimawandel*` findet „Klimawandels“ |
  | `*wort` | Wortende | `*krieg` findet „Ukrainekrieg“, „Bürgerkrieg“ |
  | `*wort*` | Wortteil | `*skandal*` findet „Impfskandale“ |

  Bindestriche trennen Wörter: „Ukraine-Krieg“ enthält das Wort „Krieg“.
- **Auch Teilwörter finden**: Jeder Begriff gilt als Wortteil, „ball“ findet dann auch
  „Fußballspiel“. Das erzeugt deutlich mehr Fehltreffer, Platzhalter sind meist besser.
  Begriffe mit höchstens drei Buchstaben („KI“, „AI“) zählen weiter nur als ganzes Wort,
  sonst träfe „KI“ auch „Mai“ und „Kaiser“.
- **Nie ausblenden**: Begriffe, die nie einen Treffer auslösen, in derselben Schreibweise.
  Mit `Wohnungskrise` bleibt „Die Wohnungskrise verschärft sich“ sichtbar. „Wohnungskrise
  und Klimakrise“ wird über „Klimakrise“ trotzdem ausgeblendet.
- **Unscharfer Abgleich**: fängt OCR-Lesefehler ab. Bei Wörtern ab 8 Zeichen mit gleichem Anfangsbuchstaben reicht eine
  Abweichung von einem Buchstaben (Levenshtein-Distanz 1). Standardmäßig aus.
- **Vorschlagslisten**: fertige Listen zu vorwiegend negativen Themen, einzeln an- und
  abwählbar. Standardmäßig sind alle aktiv:
  Künstliche Intelligenz · Klimawandel · Krieg und Militär · Terror und Gewalt ·
  Verbrechen · Missbrauch und sexuelle Gewalt · Unglücke und Katastrophen ·
  Tod, Trauer, Suizid · Psychische Belastung · Drogen und Sucht · Hass und Diskriminierung ·
  Tierleid · Pandemie und Krankheit · Wirtschaftskrise · Krisen und Skandale allgemein.
  Die Kategorien lehnen sich an die Themenbereiche der NEON-Typologie für Inhaltswarnungen
  an, einer systematischen Übersichtsarbeit über Content- und Trigger-Warnungen
  ([Charles et al., PLOS ONE 2022](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0266722)).
  Dazu kommen die Themen, die laut [Reuters Institute Digital News Report](https://reutersinstitute.politics.ox.ac.uk/digital-news-report/2023/dnr-executive-summary)
  am häufigsten zum Meiden von Nachrichten führen (Krieg, Klima, Krisen).
  Wer schon Version 1.0.0 benutzt hat, findet die fünf neuen Kategorien (Missbrauch,
  Psychische Belastung, Sucht, Hass, Tierleid) zunächst abgehakt.
  Mit „Begriffe anzeigen“ sieht man den Inhalt. „In eigene Liste kopieren“ übernimmt die
  Begriffe zum Anpassen; die Vorschlagsliste dann abhaken. Die Listen stehen in
  `extension/lib/presets.js`. Begriffe mit vielen Fehltreffern sind bewusst weggelassen,
  etwa `Klima*` (Klimaanlage, Klimaticket), `Krebs` (Sternzeichen) oder `Bombe*`
  (Bombenstimmung).
- **Seiten**: „Auf allen Seiten filtern, außer …“ oder „Nur auf diesen Seiten filtern …“,
  dazu eine Domain pro Zeile.
- **Gesperrte Bereiche**: ganze Rubriken einer Seite immer unscharf stellen, wie bei
  Adblock, aber für Inhalte:
  1. Rechtsklick auf einen Beitrag → **„Diesen Bereich auf dieser Seite immer sperren …“**.
  2. Die Erweiterung markiert die Rubrik um den Beitrag (blau gestrichelt).
  3. Mit **Größer** und **Kleiner** anpassen, dann **Sperren** (Esc bricht ab).

  Gespeichert wird je Domain ein CSS-Selektor: die id des Bereichs oder Tag und Klassen.
  Teilen sich mehrere Rubriken dieselben Klassen, wird zusätzlich die Überschrift der Rubrik
  gespeichert, z. B. „Sport“. Neu geladene Inhalte werden mit erfasst. Ein Klick auf einen
  gesperrten Bereich bietet „Nur anzeigen“ und „Nicht mehr sperren“. Alle Regeln stehen
  in den Einstellungen unter „Seiten“ und lassen sich dort löschen.
- **Darstellung bei Treffer**:
  - **unscharf** (Standard): Text und Bilder des Blocks werden unscharf, ohne Hinweis auf
    das Schlagwort und ohne Knöpfe.
    1. Auf den unscharfen Text oder das Bild drücken: In der Mitte des Bildes bzw. Textes
       (bei langen Artikeln in der Mitte des sichtbaren Teils) erscheint sofort ein Ladekreis.
    2. Gedrückt halten, bis er voll ist (2 Sekunden): Der Inhalt wird angezeigt. Loslassen,
       Wegziehen oder Scrollen bricht ab.
    3. Danach fragt eine kleine Leiste über dem Inhalt „Künftig anzeigen?“: **👍** (so etwas
       künftig zeigen), **👎** (künftig ausblenden, sofort wieder unscharf), **ⓘ** (warum war das
       unscharf?) oder **×** (nur dieses Mal, nichts lernen).
  - Platzhalter „Ausgeblendet“ mit Knöpfen zum Bewerten
  - komplett ausblenden
- **Aufdecken nur durch Gedrückthalten** (Standard: an): Unscharfe Inhalte (und in der
  Platzhalter-Darstellung die Knöpfe „Anzeigen“/„Will ich sehen“) reagieren erst nach
  2 Sekunden Gedrückthalten. Ein kurzer Klick zeigt nur einen Hinweis. Das schützt vor dem
  reflexhaften Klick. Ausgeschaltet genügt ein Klick. Abschaltbar unter „Darstellung bei
  Treffer“; beim Update auf 1.3.1 wird die Option einmalig eingeschaltet.

  Das gefundene Schlagwort wird in keiner Darstellung angezeigt.
- **Bilder**: OCR ein/aus, Mindestbildgröße (Standard 120 × 80 px) und das Verhalten,
  wenn ein Bild nicht gelesen werden kann (Fehler oder Zeitüberschreitung nach 10 s).
  Standard ist „scharf stellen“, alternativ „unscharf lassen“ oder „ausblenden“.
- **Lernfilter**: siehe unten.
- **Cache leeren**: löscht die gespeicherten OCR-Ergebnisse.
- **Exportieren/Importieren**: speichert alle Einstellungen als JSON-Datei bzw. lädt sie.

### Angriffe auf Kriegsziele (seit 1.29)

„Angriff“ allein steht in keiner Liste („Angriff auf die Tabellenspitze“). Die Liste „Krieg und
Militär“ enthält aber „Angriff/Angriffe/Attacke auf“ mit Zielen, die nur im Krieg angegriffen
werden: Flughafen, Hafen, Krankenhaus, Spital, Schule, Kraftwerk, Raffinerie, Botschaft,
Wohnhaus, Konvoi, Tanker, Stützpunkt, Kaserne, Flüchtlingslager, Stromnetz sowie Städte wie
Kyjiw, Charkiw, Riad, Teheran, Tel Aviv, Beirut. Anlass: „Nächster Angriff auf Flughafen Riad“
(orf.at) wurde nur von der KI erkannt.

Der Abgleich erlaubt dafür zwischen zwei Wörtern eines Begriffs einen Artikel („Angriff auf den
Flughafen“, „Angriffe auf das Krankenhaus“). So reichen rund 220 Einträge statt mehrerer tausend
Kombinationen; das Vorbereiten der Listen beim Seitenstart bleibt bei 4–9 ms. Gemessen an den
844 eingestuften echten Teasern: keine neuen Fehltreffer, keine Änderung bei den Treffern.

### Rechtsklickmenü

Rechtsklick auf einen Artikel, ein Bild oder markierten Text → Untermenü **Ruhepol**:

| Eintrag | Wirkung |
|---|---|
| 👎 Künftig ausblenden | stellt den Artikel unscharf, merkt es sich und schlägt Begriffe als Schlagwörter vor |
| 👍 Künftig anzeigen | zeigt einen unscharfen Artikel an und merkt sich, dass so etwas passt |
| Warum unscharf? | erklärt den Grund: welches Schlagwort aus welcher Liste, KI, gelernt, Bereich – oder dass ein Bild noch geprüft wird |
| „…“ als Schlagwort ausblenden | nur bei markiertem Text: Begriff kommt auf die eigene Schlagwortliste |
| „…“ nie ausblenden | nur bei markiertem Text: Begriff kommt auf „Nie ausblenden“ (für Fehltreffer) |
| Ganzen Bereich auf dieser Seite sperren … | Auswahl wie bei Adblock, siehe „Gesperrte Bereiche“ |
| Auf dieser Seite ein/aus | schaltet Ruhepol für die Domain um |
| Einstellungen … | öffnet die Einstellungen |

### Lernfilter: bewerten und lernen lassen

Schlagwörter allein unterscheiden nicht, ob „Krise“ eine Klimakrise oder eine
Wohnungskrise ist. Deshalb lernt die Erweiterung aus deinen Bewertungen.

**Bewerten:**
- **Nach dem Anzeigen eines unscharfen Blocks:** 👍 oder 👎, wie oben beschrieben.
- **Rechtsklick auf einen Artikel oder ein Bild** (in jeder Darstellung, auch auf
  unscharfe Blöcke):
  - **„Will ich nicht sehen – unscharf stellen und merken“** stellt auch Inhalte ohne
    Schlagwort sofort unscharf. Danach schlägt eine Leiste die markanten Begriffe des
    Artikels als Schlagwörter vor: Hauptwörter, bei Bildern auch aus alt-Text und OCR-Text,
    bevorzugt Wörter, die der Lernfilter schon mit „ausblenden“ verbindet. Anklicken und
    **Hinzufügen** übernimmt sie in die eigene Liste.
  - **„Will ich sehen – nicht mehr ausblenden“**.
- **Text markieren → Rechtsklick → „„…“ zu den Schlagwörtern hinzufügen“** nimmt genau
  diesen Begriff in die eigene Liste auf (anpassen, z. B. mit `*`, in den Einstellungen).
- **Nur in der Darstellung „Platzhalter“:** zusätzlich die Knöpfe **Passt so**,
  **Will ich sehen** und **Anzeigen**, nach dem Anzeigen die Rückfrage „War das Ausblenden
  richtig?“.

**Was passiert:**
- Gelernt wird der Text des Blocks, also Überschrift, Vorspann, alt-Texte und der per OCR
  gelesene Bildtext. Ein kleiner Naive-Bayes-Klassifikator, wie bei Spamfiltern, merkt sich,
  welche Wörter und Wortpaare bei dir für „weg“ oder „passt“ sprechen.
- **Startbedingung:** Ab 10 Bewertungen, davon mindestens 3 je Richtung, entscheidet das
  Modell mit:
  - **Schlagwort trifft, aber das Modell ist sich sehr sicher, dass du es sehen willst**
    (über 95 %, mindestens 4 bekannte Wörter): Der Inhalt bleibt sichtbar.
  - **Kein Schlagwort, aber das Modell ist sich sehr sicher, dass du es nicht willst:** Der
    Inhalt wird ausgeblendet. Die Schwelle ist einstellbar (90/95/98 %, empfohlen 95 %) und
    auch abschaltbar.
- **Wie es rechnet:** Gewichtet werden nur Wörter, die mindestens zweimal vorkamen; geglättet
  wird Richtung ihrer Gesamthäufigkeit, und kein einzelnes Wort entscheidet allein. Wie oft
  du „weg“ oder „passt“ wählst, zählt nicht – man bewertet vor allem, was falsch lief.

  Bis 1.15 war das anders und wurde mit vielen Bewertungen schlechter. In einer Simulation
  (verschiedene Nutzerprofile bewerten 10, 30 oder 100 echte Teaser, geprüft an unabhängigen
  echten Teasern) blendete der alte Lernfilter nach 100 Bewertungen bis zu 72 harmlose
  Meldungen aus, oder er ließ belastende durch (36 statt 52 von 56 erkannt). Jetzt: 47 von
  56 bei 13 Fehltreffern (ohne Bewertungen 52 · 18). Ein zusätzlich getesteter „persönlicher
  Klassifikator“ auf den KI-Vektoren war in derselben Simulation nicht besser und ist daher
  nicht eingebaut.
- **Übersicht in den Einstellungen:** Status, die stärksten Wörter je Richtung, die letzten
  Bewertungen (einzeln löschbar) und „Gelerntes zurücksetzen“.

**Gemessen und nicht eingebaut** (gleiche Simulation, jeweils gegen den Lernfilter wie oben):

- *Gezielt nachfragen* bei Grenzfällen (wo die KI am unsichersten ist): Diese Bewertungen
  lehren nicht mehr als die, die ohnehin anfallen, teils weniger („nur Gewalt“: 8 statt 4,5
  Fehler). Ein Wochenrückblick mit zufälligen Beispielen brächte wenig (22 → 19 Fehler),
  verschlechterte das Profil „sensibel“ und müsste besuchte Texte speichern.
- *Schlagwort-Vorschläge* aus häufigen Wörtern in 👎-Bewertungen: Vorgeschlagen werden vor
  allem Orts- und Parteinamen. Übernommen blenden sie alles dazu aus, bis zu dreimal so
  viele Fehltreffer.
- *Altern alter Bewertungen*: Mit den vorhandenen Daten (eine Momentaufnahme) nicht messbar.
  Es würde den gemessenen Nutzen schwächen. Bewertungen lassen sich einzeln löschen, und
  gespeichert werden höchstens die letzten 3000.

**Grenzen:** Das Modell lernt Wörter, keine Bedeutung. „Flut“ und „Hochwasser“ sind für es
verschiedene Dinge, bis beide bewertet wurden. Bilder ohne Schrift beurteilt es nur über
den Text drumherum.

### Bedeutung verstehen (Stufe 2, KI lokal)

Optional, standardmäßig aus (Einstellungen → „Bedeutung verstehen“). Ein kleines
mehrsprachiges Sprachmodell (`multilingual-e5-small`) rechnet Überschrift und Vorspann
jedes Teasers in einen Vektor mit 384 Zahlen um. Texte mit ähnlicher Bedeutung liegen nah
beieinander, auch ohne gemeinsame Wörter und auch auf Englisch.

Ein Teaser wird unscharf, wenn er deutlich näher liegt an
- deinen Bewertungen „ausblenden“ (Mittel der 3 nächsten) oder
- den Themen-Beschreibungen und je zwei Beispiel-Schlagzeilen der aktivierten
  Vorschlagslisten und deinen eigenen Schlagwörtern

als an
- deinen Bewertungen „will ich sehen“ oder
- neutralen Vergleichstexten (Kultur, Fußball, Wintersport, Natur und Tiere, Geschichte,
  Politik, Studien, Weltraum, Bildnachweise …).

Texte mit weniger als vier Wörtern (Rubriknamen, Bildnachweise wie „Reuters/…“) prüft das
Modell nicht, weil es sie zufällig in die Nähe von allem rückt.

Die Empfindlichkeit ist einstellbar (vorsichtig / mittel / stark).

**Ablauf:**
- Geprüft wird nur, was Schlagwörter und Lernfilter durchgelassen haben, gesammelt in
  Paketen von bis zu 24 Teasern (sichtbare: 12).
- Das Modell läuft in einem eigenen Worker-Thread des Offscreen Documents (transformers.js
  mit onnxruntime-web, WebAssembly), damit es die Bildvorbereitung für die Texterkennung
  nicht aufhält. Es lädt ausschließlich aus dem Paket, Downloads aus dem Internet sind
  abgeschaltet.
- **Mehrere Prozessorkerne (seit 1.23, angepasst in 1.30.2):** Das Modell rechnet mit so vielen
  Threads, wie neben der Seite (2 Kerne) und der Texterkennung frei sind: bei 4–6 Kernen 1,
  bei 8 Kernen 2, ab 10 Kernen 4 (siehe „Gesamtvergleich der Geschwindigkeit“). Dafür sind die Seiten der Erweiterung cross-origin-isoliert
  (`cross_origin_embedder_policy` / `cross_origin_opener_policy` in `manifest.json`). Sie laden
  ohnehin nur Dateien aus dem Paket. Auf Nachrichtenseiten selbst ändert das nichts.

  Gemessen an den 844 eingestuften echten Teasern (Testrechner mit 4 Kernen, je zwei Läufe):
  1 Thread 80 s, 2 Threads 47 s, 4 Threads 30 s. Die Entscheidungen sind identisch.

  Auf echten Seiten (frische Schlagzeilen, Modell geladen, je zwei Läufe 1.22 → 1.23), Median
  über alle KI-Treffer der Seite, gemittelt über beide Läufe: orf 5,7 → 2,7 s, derStandard 15,0 → 10,1 s, kurier 13,5 → 8,8 s,
  heute 4,3 → 3,2 s, spiegel 13,1 → 11,4 s. In den ersten 15 s fand die KI mehr: kurier 12 → 19,
  spiegel 6–7 → 12 Treffer. Die allerersten sichtbaren Teaser kommen nicht durchweg früher, auf
  orf und heute ja, auf derStandard und kurier nicht. Dort bremst nicht das Rechnen, sondern
  der Seitenaufbau. Nach einem Chrome-Neustart, sichtbare Teaser: orf 10,2 → 4,7 s, kurier
  12,7 → 6,3 s, heute 7,3 → 6,7 s, derStandard 6,5 → 6,8 s. Die Bilder werden nicht langsamer
  scharf (orf 1,53 → 1,50 s, kurier 1,09 → 1,03 s).
- Das Laden dauert beim ersten Mal ca. 5 s. Ruhepol beginnt damit schon beim Start von
  Chrome (und beim Einschalten des Bedeutungs-Filters), sonst beim ersten Seitenaufbau. So
  wird auch eine Nachrichten-Startseite gleich nach dem Start schneller beurteilt.
  Nach 15 Minuten ohne Arbeit wird das Modell entladen (ca. 250 MB Arbeitsspeicher frei).
- Berechnete Vektoren (Bezugstexte und Schlagzeilen) werden dauerhaft lokal gespeichert
  (höchstens 6000, ca. 2 KB je Text). Eine schon besuchte Nachrichtenseite wird dadurch
  sofort beurteilt, auch nachdem Chrome den Hintergrund-Prozess zwischendurch beendet hat.
- Geprüft wird parallel zum Textscan, nicht erst danach – auf Seiten mit Tickern wird der
  Textscan sonst nie fertig.
- Vektoren der Bewertungen werden lokal gespeichert (int8, ca. 0,5 KB je Bewertung) und
  nicht synchronisiert; jeder Rechner berechnet sie aus den synchronisierten Bewertungen.
- **Sichtbares zuerst (seit 1.22):** Teaser im sichtbaren Bereich (und eine halbe
  Bildschirmhöhe darunter) gehen in kleineren Paketen (12) zuerst ans Modell und überholen
  im Hintergrund Gegenprüfungen und Teaser weiter unten.
- **Überholspur beim Laden (seit 1.24):** Der Textscan läuft nur im Leerlauf der Seite, und
  den hat eine große Nachrichtenseite beim Aufbau oft erst nach Sekunden. Gemessen auf kurier.at:
  Der erste Teaser wurde nach 4 s geprüft, das Modell brauchte dann nur 0,8 s. Darum werden beim
  Laden alle 300 ms die sichtbaren Teaser ohne Schlagwort direkt ans Modell gegeben, je
  höchstens 6 ms Rechenzeit, bis die Seite geladen ist.

  Gemessen (frische Schlagzeilen, Modell geladen, je zwei Läufe 1.23 → 1.24, Mittel der Mediane
  sichtbarer KI-Treffer): derStandard 4,6 → 1,5 s, kurier 4,5 → 2,8 s, spiegel 2,3 → 1,6 s. Auf
  orf (1,4 → 1,9 s) und krone (2,5 → 2,9 s) kein Gewinn: Dort war der Textscan schon schnell, die
  Unterschiede liegen im Rauschen. Nach einem Chrome-Neustart bestimmt das Laden des Modells die
  Zeit, dort ändert sich nichts.
- **Pakete nach Länge (seit 1.22):** Das Modell füllt jeden Text eines Pakets auf die Länge des
  längsten auf. Ein Artikelabsatz mit 600 Zeichen machte so 15 kurze Schlagzeilen im selben
  Paket gleich teuer. Jetzt wird nach Länge sortiert und in Pakete von höchstens 2400
  Zeichen (Anzahl × längster Text) geteilt.

  Gemessen an den 844 eingestuften echten Teasern (siehe unten): Rechenzeit 108 s → 76 s. Die
  Entscheidungen bleiben gleich gut, 144 statt 142 von 152 belastenden erkannt, harmlose
  fälschlich unscharf unverändert 9 von 692.

  Gemessen auf echten Seiten mit frischen Schlagzeilen: Zeit vom Einfügen eines Teasers, den
  nur die KI erkennt, bis er unscharf ist, sichtbare Teaser, Median aus drei bis vier Läufen.

  | Modell schon geladen | vorher | jetzt |
  |---|---|---|
  | orf.at | 6,4 s | 1,9 s |
  | derStandard.at | 3,9 s | 2,9 s |
  | kurier.at | 13,0 s | 4,3 s |
  | heute.at | 5,0 s | 2,6 s |

  Nach einem Chrome-Neustart, Modell noch nicht geladen, je ein Lauf: orf 5,5 → 4,7 s,
  derStandard 13,3 → 9,8 s, kurier 14,8 → 7,2 s, heute 8,1 → 5,6 s. Bei krone.at und spiegel.de
  gab es zu wenige sichtbare KI-Treffer für einen Vergleich.

  Je Seite sind das nur 1 bis 4 sichtbare Treffer, und die Seiten ändern sich zwischen den
  Läufen. Die einzelnen Zahlen schwanken deshalb stark. Schneller war die neue Version aber in 16 von
  18 Einzelvergleichen; die beiden Ausnahmen waren Läufe auf derStandard.

**Speicher:** ca. 135 MB Modell + 27 MB Laufzeit auf der Festplatte, beim Rechnen ca.
200–300 MB Arbeitsspeicher.

**Wie entschieden wird:** Der Teaser-Text wird zuerst bereinigt (Postingzähler, Uhrzeiten,
Videolängen, Bildnachweise; seit 1.29.1 auch alles nach „©“ und doppelte Textstücke, etwa die
Desktop- und Mobil-Fassung desselben Teasers auf orf.at). Anlass: „Nächster Angriff auf Flughafen
Riad“ blieb bei einem Nutzer scharf, weil der Rest der Bildquelle („Copernicus Sentinel-2“) und die
doppelte Schlagzeile den Text knapp ins Harmlose zogen (0,855 belastend gegen 0,856 harmlos; die
Schlagzeile allein: 0,850 gegen 0,828). An den 844 eingestuften Teasern: gleich viele erkannt
(144/152), gleich viele Fehltreffer (9/692), 6 harmlose Schlagwort-Treffer mehr richtig aufgedeckt. Dann zählt das Mittel aus zwei Vergleichen:
1. Nähe zu den Themenbeschreibungen (und deinen Bewertungen, Schlagwörtern, Wünschen) minus
   Nähe zu neutralen Vergleichstexten,
2. Nähe zu den 3 ähnlichsten belastenden Beispielen der aktivierten Themen minus Nähe zu den
   3 ähnlichsten harmlosen. Die Beispiele: rund 160 belastende und 125 harmlose, selbst
   formuliert (`extension/lib/examples.js`), dazu 96 belastende und 357 harmlose **echte
   Teaser** von orf.at und derStandard, von Hand eingestuft. Von den echten Teasern sind nur
   die berechneten Vektoren in der Erweiterung (`extension/lib/real-vectors.json`, keine
   Texte); jeder belastende hat ein oder mehrere Themen und zählt nur, wenn eines davon
   gesperrt ist. Neu erzeugen mit `npm run beispielvektoren`.

**Gemessen** an echten Teasern von orf.at und derStandard vom 3. Oktober 2026, von Hand
eingestuft (`npm run kalibrieren`; die Teaser selbst sind als fremde Texte nicht im Repo,
nur lokal unter `test/fixtures/real-headlines.json`). Datensatz A
(453 Teaser) diente zum Abstimmen; Datensatz B (391 Teaser von anderen Seiten: orf.at
Bundesländer, FM4, Help, derStandard Inland/Panorama/Kultur/Etat/Lifestyle/Web/Gesundheit)
wurde erst danach gesammelt und nur zur Prüfung verwendet. Zahlen: belastende erkannt ·
harmlose fälschlich unscharf, Schlagwörter und Bedeutungs-Filter zusammen:

| | vorsichtig | mittel | stark |
|---|---|---|---|
| A vorher | 81/96 · 12 | 88/96 · 25 | 92/96 · 47 |
| A jetzt | 83/96 · 12 | 85/96 · 18 | 88/96 · 28 |
| B vorher | 46/56 · 22 | 51/56 · 26 | 52/56 · 38 |
| B mit eigenen Beispielen | 51/56 · 24 | 52/56 · 29 | 53/56 · 33 |
| **B mit echten Beispielen (jetzt)** | **52/56 · 14** | **52/56 · 19** | **52/56 · 21** |

Die letzte Zeile ist die ehrlichste Messung: B war beim Abstimmen nie im Spiel. Die Schwellen
mit echten Beispielen wurden auf A so bestimmt, dass jeder Teaser sich selbst nicht als
Beispiel sehen durfte (A dann: 90/96 · 12, 92/96 · 16, 93/96 · 21). In den B-Zahlen der letzten
Zeile stecken die eingebauten Ausnahmen der Schlagwortlisten (siehe unten). Von den 19
Fehltreffern auf Stufe mittel kommen 12 von den Schlagwortlisten selbst, nur 7 vom
Bedeutungs-Filter.

Echte Beispiele schlagen selbst formulierte: In einem Vorversuch brachten sie auf B bei
gleicher Fehltrefferzahl 2–3 Treffer mehr; noch mehr Beispiele (eigene + echte) brachten
darüber hinaus nichts. Laufend aktualisierte Datenbanken (etwa GDELT) würden daher wenig
bringen – deine eigenen 👍/👎-Bewertungen wirken genauso, nur auf dich zugeschnitten. Zusammen mit den Schlagwörtern ist der Gewinn
kleiner: Das kleine Sprachmodell kann Teaser wie „Wie Unternehmen 2027 Gehälter erhöhen“
und „Brücke in Kyjiw von Drohne getroffen“ nur begrenzt auseinanderhalten. Ein größeres
Modell (multilingual-e5-base, 280 MB) war in derselben Messung schlechter, nicht besser.

Ein Teil der Fehltreffer auf B kam von den Schlagwortlisten selbst („Die Toten Hosen“ →
„Toten“, „Rosenkrieg“, „Katastrophenübung“); dafür gibt es jetzt eingebaute Ausnahmen. Weil
diese erst nach Sichtung von B ergänzt wurden, ist dieser Teil der Verbesserung auf B nicht
unabhängig gemessen.

Die Kette selbst ist zusätzlich mit einem winzigen Testmodell automatisch getestet
(`test/make_tiny_model.py`, `test/semantik.mjs`).

### KI-Gegenprüfung von Schlagwort-Treffern

**Eigene Schlagwörter (seit 1.29.4, „gute Nachrichten“ seit 1.29.5):** Treffer eigener
Schlagwörter deckt weder die allgemeine Gegenprüfung noch Gemini Nano noch „Gute Nachrichten
trotzdem zeigen“ auf – wer einen Namen einträgt, will Meldungen dazu auch dann nicht sehen,
wenn die KI sie für neutral oder freundlich hält. Nur ein eigener Wunsch „Will ich trotzdem sehen“ darf
sie aufdecken (beides sind ausdrückliche Vorgaben). Außerdem treffen eigene Schlagwörter ohne `*` einfache Endungen mit („Tesla“ → „Teslas“,
„Krieg“ → „Krieges“; Endungen -s, -es, -n, -en).

Ist der Bedeutungs-Filter an, prüft das Modell Schlagwort-Treffer zusätzlich gegen
(abschaltbar unter Erkennung → „Schlagwort-Treffer gegenprüfen“). Liegt der Text klar näher
an neutralen Themen (Sport, Kultur, Alltag …) als an den gesperrten Themen und deinen
„ausblenden“-Bewertungen, wird er wieder scharf.

Gemessen:
- **wieder gezeigt:** „Trotz Iran-Krieges: Saisonfinale soll in Abu Dhabi steigen“,
  „ÖFB-Team will Vorsprung im Kosovo ausbauen“
- **unscharf geblieben:** „Drohnen treffen Kraftwerk, Millionen ohne Strom“, „Flut in
  Kärnten“, „Schüsse vor Synagoge“, „Künstlerin Ingrid Wiener verstorben“

Die Schwelle ist bewusst streng: Lieber bleibt eine doppeldeutige Sportmeldung unscharf, als
dass eine echte Meldung aufgedeckt wird.

Bis zur Prüfung bleibt der Treffer unscharf. Die eigenen Schlagwörter zählen dabei bewusst
nicht als Themen-Anker, sonst wäre ein Treffer auf „Museum“ immer „nah an Museum“.

### Wünsche in eigenen Worten

Unter Themen → „In eigenen Worten“ stehen zwei Felder für ganze Sätze, einer pro Zeile:
- **Will ich nicht sehen**, z. B. „Streit in der Innenpolitik und im Wahlkampf“
- **Will ich trotzdem sehen**, z. B. „Sportberichte, auch wenn ein Krieg erwähnt wird“

Jeder Satz wird für den Bedeutungs-Filter zu einem zusätzlichen Vergleichspunkt. Ähnelt
eine Meldung einem „nicht sehen“-Satz, wird sie unscharf, auch ohne Schlagwort. Ähnelt sie
einem „trotzdem sehen“-Satz, bleibt sie sichtbar bzw. wird nach einem Schlagwort-Treffer
wieder aufgedeckt. Eigene Wünsche gehen den eingebauten neutralen Vergleichstexten vor.
Wirkt nur mit eingeschaltetem Bedeutungs-Filter; Regeln wie „nur auf orf.at“ versteht er
nicht, nur Themen. Die Sätze werden wie alle Einstellungen synchronisiert.

Gemessen mit dem echten Modell: Mit dem Wunsch „Streit in der Innenpolitik und im
Wahlkampf“ werden „Koalition zerstreitet sich über das Budget“ und „Parteien liefern sich
heftigen Schlagabtausch im Wahlkampf“ unscharf. „Neue Straßenbahnlinie“, das Derby und
Sportmeldungen bleiben sichtbar, „Russische Truppen rücken vor“ bleibt trotz des
Sport-Wunsches unscharf.

### Chromes eingebautes Modell (Gemini Nano, optional)

Neuere Chrome-Versionen bringen ein eigenes kleines Sprachmodell mit, das lokal läuft. Wo es
vorhanden ist, nutzt Ruhepol es für zwei Dinge; wo nicht, funktioniert alles andere wie bisher.

**Assistent** (Themen → Assistent): Du schreibst, was du ändern willst, etwa „Fußball soll nie
unscharf sein, außer bei Gewalt im Stadion“. Das Modell schlägt Änderungen vor (Schlagwörter,
Nie-Liste, Themenlisten, Wünsche in eigenen Worten, Seiten ein/aus, Empfindlichkeit). Du
siehst sie als Liste und übernimmst oder verwirfst sie. Ungültige Vorschläge (unbekannte
Listen, nicht vorhandene Wörter) werden vorher aussortiert.

**Zweite Meinung bei Grenzfällen** (Erkennung → „Grenzfälle zusätzlich … prüfen“, an):
Schlagwort-Treffer, die die KI-Gegenprüfung nur knapp nicht als harmlos einstuft, beurteilt
Gemini Nano noch einmal: aktuelle belastende Meldung oder nur nebenbei (Sport, Rückblick,
Kultur)? Nur bei „harmlos“ wird der Treffer scharf, im Zweifel bleibt er unscharf. Das
betrifft wenige Meldungen je Seite und läuft in einer eigenen Warteschlange, damit der
schnelle Bedeutungs-Filter nicht wartet. Braucht den Bedeutungs-Filter.

**Voraussetzungen** (laut Chrome): Chrome 138 oder neuer, Windows 10/11, macOS 13+, Linux
oder Chromebook Plus; mindestens 22 GB frei auf dem Laufwerk des Chrome-Profils; eine
Grafikkarte mit mehr als 4 GB Speicher oder 16 GB Arbeitsspeicher und 4 Kerne. Das Modell
(einige GB) lädt Chrome selbst herunter; der Knopf „Chrome-Modell herunterladen“ stößt das
an. Nicht auf Android/iOS. Die Einstellungsseite zeigt an, ob es bereitsteht.

**Grenzen:** Gemini Nano ist für Englisch optimiert; Ruhepol fragt Deutsch an und weicht auf
Englisch aus, wenn Chrome Deutsch nicht anbietet – die Antworten können dann ungenauer sein.
Antworten eines Sprachmodells sind nicht bei jedem Durchlauf exakt gleich. Getestet ist die
Anbindung automatisch mit einem Ersatzmodell (`test/nano.mjs`); mit dem echten Gemini Nano
konnte ich mangels passender Hardware nicht testen.

Warum nicht Gemini Nano statt des mitgelieferten Modells? Chrome bietet keine Funktion, um
Texte in Vergleichsvektoren umzurechnen – Lernfilter, Gegenprüfung und „gute Nachrichten“
beruhen aber darauf. Außerdem bräuchte Nano für jede Meldung eine eigene Antwort; bei 85
Überschriften auf orf.at wäre das viel langsamer als das mitgelieferte Modell, das alle in
Paketen vergleicht.

**Anhalten oder entfernen:** Ruhepol kann Chromes Modell nur benutzen, nicht löschen oder den
Download abbrechen. In den Einstellungen (Themen → Assistent → „Chrome-Modell anhalten oder
entfernen“) öffnet ein Knopf die Chrome-Einstellung `chrome://flags/#optimization-guide-on-device-model`;
dort auf „Disabled“ stellen und Chrome neu starten, dann lädt Chrome das Modell nicht mehr und gibt
den Speicher frei. Ruhepol läuft auch ohne Gemini Nano.

### Bewusst geöffnete Artikel vollständig lesen

Öffnest du einen Artikel über einen Teaser, der **nicht** unscharf war (oder den du selbst
aufgedeckt hast), bleibt der Artikel lesbar, auch wenn darin Wörter wie „Krieg“ oder
„Schüsse“ vorkommen (Einstellungen → Darstellung, standardmäßig an).

- Ruhepol merkt sich beim Klick die Zieladresse (30 Minuten) und den Tab (20 Sekunden, für
  Umleitungen und neue Tabs). Mittelklick, Strg-/Cmd-Klick und „Link in neuem Tab öffnen“
  zählen auch, ebenso Teaser-Karten, bei denen die Überschrift nicht im Link steht
  (derStandard). Gespeichert nur bis zum Schließen des Browsers.
- Frei bleibt nur der Artikel selbst: der Bereich um die Hauptüberschrift (`article`/`main`).
  Teaser-Leisten („Mehr zum Thema“, „Meistgelesen“), Navigation und Seitenleisten werden
  weiter gefiltert.
- Was du selbst gesperrt hast (👎, „Künftig ausblenden“, Bereiche), bleibt auch im Artikel
  unscharf. Frei werden nur automatische Treffer (Schlagwörter, Bildtext, KI, Lernfilter).
- Direkt geöffnete Artikel (Lesezeichen, Suche, geteilte Links) werden normal gefiltert – den
  Teaser hast du dann ja nicht gesehen.

Geprüft auf derStandard: Im Artikel „Ein Stück Beton in Prishtina“ waren beim direkten
Öffnen vier Absätze zum Kosovo-Krieg unscharf; über den sichtbaren Teaser geöffnet ist er
vollständig lesbar.

**Nur echte Artikel (seit 1.29.2):** Links auf die Startseite oder eine einfache Rubrik (Logo,
„News“, `/wirtschaft/`) zählen nicht als „bewusst geöffnet“. Außerdem gilt eine Seite mit mindestens 5
verlinkten Überschriften als Übersichtsseite und nie als Artikel. Anlass: Nach einem Klick auf
„News“ hielt Ruhepol die orf.at-Startseite für einen Artikel, weil deren Aufmacher als
Hauptüberschrift (`<h1>`) ausgezeichnet ist, und deckte die Teaser darin auf.

**Artikel mit Teasern im Artikel (1.31.2):** Auf nachrichten.at wurde in einem über den Teaser geöffneten
Artikel ein Zwischentitel unscharf. Dort stehen im Artikelbereich selbst fünf verlinkte Überschriften
(„Lesen Sie auch“ mitten im Text, „Mehr aus dem Ressort“ am Ende), der Artikel galt deshalb als
Übersichtsseite und nichts darin als freigegeben. Dasselbe traf Artikel auf orf.at samt Bundesländern,
Sport und Help (6–9 verlinkte Überschriften) und diepresse.com (5–11). Dass es oft trotzdem klappte, war
Zufall: Der Bereich wurde beim ersten Mal bestimmt und behalten – waren die Teaser am Artikelende da noch
nicht geladen, galt die Seite als Artikel.
- Ein Bereich mit **Fließtext** bleibt ein Artikel, egal wie viele Teaser in ihm stehen. Fließtext heißt:
  mindestens drei lange Absätze (ab 120 Zeichen) im selben Elternelement, nicht in einem Link, einer
  Randspalte oder einer Teaser-Karte. Auf Übersichtsseiten hat jeder Teaser höchstens einen Anreißer in
  seiner eigenen Karte.
- Der Bereich wird neu bestimmt, solange die Seite lädt (höchstens alle 0,5 s), und erst an der fertig
  geladenen Seite behalten.
- Teaser im Artikel bleiben gefiltert, jetzt auch als bloßer Link mit Überschrift (`<a><h3>…</h3></a>`,
  so bei „Mehr aus dem Ressort“) und in eingebetteten Karten.

Gemessen mit der Regel allein auf echten Seiten (`tools/artikel-bereich.mjs`: 15 Übersichtsseiten und 45
davon verlinkte Meldungen von orf.at, OÖN, derStandard, Kurier, Krone, Heute, Presse, Kleine Zeitung):

| | bis 1.31.1 | 1.31.2 |
|---|---|---|
| Übersichtsseiten als Artikel erkannt (soll 0 sein) | 0 von 15 | 0 von 15 |
| Meldungen als Artikel erkannt | 18 von 45 | 32 von 45 |

Die übrigen 13 sind keine Artikel mit Text (Videos, Bildergalerien, Tabellen, Rätsel, Liveticker).
Gegenprobe an 25 weiteren Übersichtsseiten und 44 dort verlinkten Meldungen (ORF-Bundesländer, Science,
Help, FM4, MeinBezirk, Puls 24, oe24, Profil, Falter, Futurezone, Vienna.at, NÖN, SN, VOL, TT, Tagesschau,
Spiegel, Zeit, SZ, NZZ): bei den Übersichten kein Unterschied (zwei gelten alt wie neu als Artikel, weil um
ihren Aufmacher weniger als fünf verlinkte Überschriften stehen – Startseiten werden aber ohnehin nie
freigegeben), Meldungen als Artikel erkannt 22 → 30. Weiter nicht erkannt werden Artikel mit vielen
Teasern, deren Text nicht als lange Absätze nebeneinander steht (z. B. NÖN).

Und mit der Erweiterung (`tools/freigabe.mjs`, 12 Artikel von nachrichten.at, orf.at, vier ORF-Unterseiten
und diepresse.com, je Stand erst direkt und dann wie über den Teaser geöffnet): Direkt geöffnet waren 26
Stellen im Artikeltext unscharf. Über den Teaser geöffnet blieben mit 1.31.1 davon 9 unscharf (ein ganzer
Presse-Artikel), mit 1.31.2 keine; 5 Teaser in den Artikeln blieben gefiltert (vorher 2, weil der Rest
zufällig mit freigegeben war). Testseite `test/site/artikel5.html` (Aufbau wie nachrichten.at), mit dem
alten Stand bleiben dort Zwischentitel und Absatz trotz Freigabe unscharf.

### „Einer Sache nachtrauern“ ist keine Trauer (1.30.9)

In einem Sportbericht stand sinngemäß „Der Trainer trauerte dem verpassten Sieg nach“, und der Absatz
wurde über die Liste „Tod, Trauer, Suizid“ („Trauer*“) unscharf. Die KI-Gegenprüfung deckte ihn nicht
auf (sie ist bewusst streng). Seit 1.30.9 zählen „trauert/trauerte/trauern … nach“ nicht, wenn „nach“ als
abgetrennter Verbteil am Ende des Satzes oder Satzteils steht („… dem Erfolg nach.“, „nach:“, „nach,“).
„Die Stadt trauerte nach dem Unglück um die Opfer“ bleibt ein Treffer, ebenso „trauert um“. Gilt wie die
übrigen Ausnahmen der Vorschlagslisten (`ALLOW_RE` in `lib/presets.js`). In den 973 eingestuften echten
Teasern kommt „trauer…“ nicht vor; Testfälle in `test/match.test.mjs`. Auf der Seite des Berichts
(direkt geöffnet) ist danach nichts mehr unscharf.

### Artikelseiten: nur der betroffene Absatz

Steht ein Treffer in einem Absatz eines längeren Fließtexts (mindestens drei Absätze
nebeneinander), wird nur dieser Absatz unscharf, nicht der ganze Textbereich samt Fotos.

Ausnahme sind Teaser-Karten, deren erste Überschrift verlinkt ist. Bei orf.at steht unter
jeder Ticker-Meldung ein ausklappbarer Text. Ein Treffer darin macht die ganze Meldung samt
Schlagzeile unscharf, nicht nur den oft eingeklappten Absatz.

**Milde Listen im Fließtext:** Wörter aus „Wirtschaftskrise“ und „Krise & Skandal“
(„Massenentlassungen“, „Skandal“, „Inflation“ …) stehen in Artikeln oft nur nebenbei, etwa
in einem historischen Rückblick. In einem langen Artikel-Absatz (über 200 Zeichen) genügt
deshalb ein einzelnes solches Wort nicht. Unscharf wird der Absatz erst, wenn
- ein zweites Wort aus diesen Listen dazukommt, oder
- ein Wort aus einer anderen Liste oder ein eigenes Schlagwort darin steht, oder
- das Sprachmodell (falls eingeschaltet) den Absatz als belastend einstuft.

Schlagzeilen, Teaser und kurze Texte bleiben so streng wie bisher.

### Kein kurzes Aufblitzen beim Laden

Beim Öffnen einer Seite wurden Teaser früher für einige Bilder (30–80 ms) scharf gezeichnet,
bevor Ruhepol sie unscharf stellte. Drei Änderungen verhindern das:

- **Sofort starten:** Ruhepol filtert, sobald die Einstellungen geladen sind. Die Rückfrage
  „über einen Teaser geöffnet?“ beim Hintergrund-Teil (der oft erst aufwachen muss) läuft
  nebenher. Ist die Antwort ja, werden die automatischen Treffer im Artikel danach wieder
  aufgedeckt.
- **Bilder vorsorglich unscharf,** schon bevor die Einstellungen geladen sind.
- **Texte sofort prüfen, ohne Layout:** Neue Inhalte werden noch vor dem nächsten Zeichnen
  auf Schlagwörter geprüft. Bei einem Treffer wird der umgebende Teaser vorsorglich unscharf.
  Die genaue Entscheidung (welcher Block, Ausnahmen, Gegenprüfung) folgt kurz danach und hebt
  die Vorsorge wieder auf. Bisher hätte jeder Treffer beim Laden eine teure Neuberechnung des
  Layouts erzwungen (rund 8 ms je Treffer), und der Browser zeichnete dazwischen.

**Gemessen** Bild für Bild, je drei Läufe, nur Treffer im sichtbaren Bereich beim Öffnen:

| Seite | vorher scharf aufgeblitzt | jetzt |
|---|---|---|
| orf.at | 10 von 11, je 2–3 Bilder lang | 0 von 19 |
| derstandard.at (Cookie-Abfrage bestätigt) | der Aufmacher, 17–24 Bilder lang (ca. 0,3–0,4 s) | 0 von 7–12 |

Treffer weiter unten auf der Seite werden teils erst später erkannt, sind aber unscharf, bevor
man dorthin scrollt.

**Bilder warten auf die KI (seit 1.29.3):** Ein Bild ohne Treffer wird erst freigegeben, wenn auch
die KI über seinen Teaser entschieden hat (längstens 8 s). Vorher wurde etwa auf nachrichten.at
ein Unfallfoto nach der Texterkennung scharf und erst danach mit dem Teaser unscharf, wenn nur die
KI die Schlagzeile erkannte. Nachgestellt in `test/semantik.mjs` (KI künstlich verlangsamt; mit
1.29.2 war das Bild vorher scharf, jetzt nicht). Preis, gemessen mit eingeschalteter KI (erster
Besuch, sichtbare Bilder, Median): orf.at 1,5 → 2,1 s bzw. 1,3 → 3,7 s, derStandard 2,0 → 2,8 s
bzw. 2,7 → 2,7 s bis harmlose Bilder scharf sind. Ohne KI ändert sich nichts.

### Nur Inhalte, nicht die Bedienoberfläche

Knöpfe, Menüs und die feste Kopf- und Fußleiste einer Seite sind keine Meldungen. „KI-Modus“
bei Google oder ein Menüpunkt „Krieg“ werden deshalb nicht unscharf. Ausgenommen werden
nur kurze Texte (bis 6 Wörter):

- in Knöpfen, Reitern, Menüeinträgen, Suchfeldern und in der Navigation;
- in der Kopf- und Fußleiste der Seite, sofern sie keine Überschrift sind und nicht auf eine
  einzelne Meldung verlinken.

Ebenso Leisten aus kurzen Links (bis 4 Wörter je Link) auf Themen- oder Rubrikseiten, wo sie
auch stehen: „Aktuelle Themen: SPÖ, Teuerung“, ein Themen-Schlagwort „Erderwärmung“ oder ein
Menü „Club Shop Trauerportal“. Ob ein Link auf eine einzelne Meldung führt, erkennt Ruhepol an
der Adresse: an einer Artikelnummer (`krone.at/4325347`, `…-120246981`, `…-102.html`), an
einer Kennung aus Buchstaben und Ziffern oder an einem langen Titel in der Adresse.

Weiter gefiltert werden:
- **Überschriften,** auch wenn die Seite sie technisch als Knopf baut. orf.at macht
  Video-Titel zu Knöpfen, die den Player öffnen.
- **Teaser in Aufklapp-Menüs,** weil sie ganze Sätze sind.
- **Eilmeldungen im Seitenkopf,** weil sie auf eine Meldung verlinken.
- **`<header>` innerhalb eines Artikels.** derStandard setzt Überschrift und Vorspann jedes
  Teasers in ein `<header>`.
- **Bilder im Seitenkopf.** Ausgenommen sind nur Symbole in Knöpfen.

Gezählt werden dabei nur sichtbare Wörter (seit 1.28.1), unsichtbare Hinweise für
Bildschirmleser und Bildbeschreibungen zählen nicht.

**Navigation der Seite (seit 1.28.2):** Was in einem Navigationsbereich außerhalb des Artikels
steht (`nav`, `role="navigation"`, Menüs), ist nur dann Inhalt, wenn ein Link auf eine einzelne
Meldung dabei ist (Teaser im Menü), egal wie viel Text. Anlass: amazon.de hält in der Kopfleiste
das eingeklappte Rufus-Chatfenster bereit („Rufus AI Logo“ und Chat-Texte). Es ist nicht
ausgeblendet, nur verschoben, und machte die Leiste „Alle / Rufus / Prime entdecken“ zu einem
Inhalt, der die Themenliste KI traf. Nachgebaut in `test/site/oberflaeche.html` (mit 1.28.1
unscharf, jetzt scharf). Gegenprobe auf 13 Nachrichtenseiten: In keiner Version lag dort ein
Treffer in einem Navigationsbereich, die Regel ändert dort nichts.

**Gegenprobe 1.21 → 1.28.2** (alle Änderungen dieses Tages zusammen, 21 Seiten: Google-Suche,
Google News, MSN, orf, derStandard, krone, kurier, heute, oe24, diepresse, kleinezeitung,
spiegel, zeit, t-online, Wikipedia, wetter.com, Amazon, willhaben, geizhals, nextroom, YouTube):
Treffer insgesamt 314 → 318, davon in Bedienoberfläche 1 → 0. Weggefallen sind dort die
Menüpunkte „Politik“ und „Panorama“ auf t-online (ausgeklappte Rubrik-Links mit „Krieg“ und
„Unfälle“), ein Eintrag im Inhaltsverzeichnis von Wikipedia und das willhaben-Banner. Die übrigen
Unterschiede kamen von wechselnden Schlagzeilen zwischen den beiden Durchläufen.

Außerdem wird eine Meldung im Seitenkopf nicht mehr auf den ganzen Kopf samt Menü
ausgedehnt. „KI-Modus“ und „KI-Übersicht“ stehen in „Nie ausblenden“.
Ebenso Kennzeichnungen KI-erstellter Bilder wie „KI-generiertes Bild“, „mit KI erstellt“
oder „AI-generated image“ (seit 1.23.1; sie standen etwa in der Bildbeschreibung eines
Werbebanners auf willhaben.at und machten das ganze Karussell unscharf). „KI-generierte
Fakes …“ bleibt ein Treffer.

**Gemessen:** alte und neue Version nacheinander auf 17 Seiten (Google, Google News, MSN,
krone, kurier, heute, oe24, diepresse, kleinezeitung, spiegel, zeit, orf, derStandard,
Wikipedia, wetter.com, Amazon; tagesschau.de lud nicht fertig).
- **Weggefallen ist nur Oberfläche:** Menüpunkte („News zu KI“, „Ukraine-Krieg“,
  „Coronavirus“, „Tierecke“), Themen-Schlagwörter („Erderwärmung“, „Krieg im Nahen Osten“),
  Kopf- und Fußleisten („Trauerportal“, „Unwetterwarnungen“) und zwei Sprunglinks auf der
  Wikipedia-Hauptseite.
- **Alle Meldungen bleiben unscharf.** Einträge, die sich zwischen den Läufen änderten,
  verlinken auf Artikel und können von der Regel nicht betroffen sein.
- **Die Google-Startseite hat keinen Treffer mehr.** Suchergebnisse ließen sich nicht testen,
  weil Google automatische Aufrufe sperrt.

### Shops und Marktplätze: Bilder sofort sichtbar

Auf bekannten Nicht-Nachrichtenseiten (willhaben, Amazon, eBay, geizhals, idealo, booking,
Zalando, IKEA, Handelsketten, Mode, Apotheken, Reisen, Immobilien-, Job- und Autobörsen,
Rezeptseiten, insgesamt rund 390 Adressen, Liste in `extension/lib/sitekind.js`) sind Bilder
gleich sichtbar. Sie werden wie überall im Hintergrund geprüft. Steht etwas Belastendes darin,
werden sie danach unscharf. Texte werden überall gleich geprüft, auch das vorsorgliche
Unscharfstellen beim Laden bleibt.

- **Abschalten:** Einstellungen → „Auf Shops und Marktplätzen Bilder sofort zeigen“.
- **Seite selbst einstufen:** Im Popup steht „Nachrichtenseite“ mit Schalter. Ausgeschaltet
  heißt: keine Nachrichtenseite, Bilder sofort sichtbar. Gespeichert wird nur, was von der
  eingebauten Liste abweicht (`siteKinds`).
- **Unbekannte Seiten** gelten als Nachrichtenseite, dort bleibt alles wie bisher.
- **Wie die Liste geprüft ist (1.28):** Jede Adresse wurde abgerufen. Nicht erreichbare
  (z. B. geschlossene Shops wie Esprit, myToys, Depot) wurden gestrichen. Die Startseiten wurden
  nach belastenden Begriffen durchsucht; gefunden wurden nur Länderauswahlen („Israel“,
  „Ukraine“) und Krimititel. Weggelassen wurden Seiten mit Nachrichten- oder Feed-Teil
  (LinkedIn, XING, utopia.de, wetteronline, bergfex) und Unterseiten von Nachrichtenmarken.
- **Automatische Einstufung (seit 1.27, ohne Rückfrage):** Zeigt eine unbekannte Seite über
  mindestens 3 Aufrufe zusammen mindestens 30 geprüfte, harmlose Bilder und keinen einzigen
  Treffer (Text, Bild oder KI), gilt sie still als Nicht-Nachrichtenseite. Kommt dort später doch
  ein Treffer, gilt sie sofort und dauerhaft wieder als Nachrichtenseite. Gezählt wird lokal
  (`siteStats` und `autoKinds` in `chrome.storage.local`, höchstens 300 Seiten), je Aufruf nach
  12 Sekunden. Das Popup zeigt „Automatisch erkannt“; der Schalter dort geht immer vor.

  Geprüft an 11 Seiten, die in keiner Liste standen, je ein Aufruf: Die Nachrichtenseiten
  futurezone, vienna.at, salto.bz, news.joyn.at (puls24) und heise hatten 9 bis 41 Treffer und
  würden nie eingestuft. Die Shops Thomann, Bergfreunde, Lidl, Tchibo und Cyberport hatten 0
  Treffer und 5 bis 34 harmlose Bilder und würden nach etwa 3 Aufrufen eingestuft. Die
  Nachrichtenseiten daraus stehen jetzt in der Liste.
- **KI-Erkennung gemessen, nicht eingebaut:** Das Sprachmodell stufte Startseiten gut ein (37
  von 37 Nachrichtenseiten richtig, 20 von 21 Shops erkannt), hielt aber Deal-Unterseiten von
  Nachrichtenportalen für Shops (chip.de/deals, computerbild.de/deals, focus.de/deals,
  heise.de/bestenlisten). Wer zuerst so eine Seite öffnet, bekäme das ganze Portal als Shop
  eingestuft.
- **Werbe-Frames fremder Seiten** gelten ebenfalls als Nachrichtenseite.

**Warum eine Liste und keine automatische Erkennung:** Geprüft an 32 Seiten (18
Nachrichtenseiten, 14 Shops). Die Auszeichnung im Seitenkopf (Nachrichtenartikel bzw.
Produkt/Angebot) fehlt auf Startseiten fast immer: Von 14 Shops war nur IKEA erkennbar, dafür
galt heise.de als Shop. Auch die Zahl der Preise auf der Seite trennt nicht, heise.de zeigte
10, viele Shops beim ersten Laden 0.

**Gemessen** auf willhaben.at (erster Besuch, sichtbare Bilder alle 100 ms erfasst):
Fahrrad-Übersicht vorher rund 3,3 s lang unscharfe Bilder (zusammen 9,9 „Bild-Sekunden“),
jetzt 0; Startseite 0,4 → 0.

### Gute Nachrichten trotzdem zeigen

Optional (Einstellungen → Erkennung), braucht das Sprachmodell. Auch bei gesperrten Themen
werden eindeutig positive Meldungen angezeigt, z. B. „Waffenstillstand hält“, „Impfstoff
gegen Malaria“, „Arbeitslosigkeit sinkt“ oder „KI hilft Ärzten“.

**Ablauf:**
1. Ein Treffer wird wie immer sofort unscharf; Negatives blitzt nie auf.
2. Danach vergleicht das Modell den Text mit Gut/Schlecht-Beschreibungen je Thema, z. B.
   „Klimaschutz wirkt, Emissionen sinken“ gegen „Klimakrise verschärft sich“. Weil beide
   Seiten dasselbe Thema beschreiben, hebt sich das Thema heraus und der Ton bleibt übrig.
3. Seit 1.31 muss die Meldung zusätzlich einer Sammlung guter Nachrichten (137 selbst formulierte
   Beispiele, `lib/examples.js`) deutlich näher liegen als den belastenden Beispielen. Der Vergleich
   aus Schritt 2 allein hat sich im Alltag als unzuverlässig erwiesen (siehe „Auswertung des
   Aufdeck-Protokolls“).
4. Klar positive Meldungen werden wieder scharf.

Bei Treffern des Bedeutungs-Filters (ohne Schlagwort) kommen Bedeutung und Ton seit 1.31.3 in einer
Antwort: Eine gute Nachricht wird dort gar nicht erst unscharf (siehe „Gute Nachricht: kein Hin und Her“).

**Nie aufgedeckt werden:**
- Meldungen zu Tod/Suizid und Missbrauch, auch wenn sie positiv sind (dort belastet oft
  schon die Erwähnung); seit 1.31 alles, was Tod, Tötung, Leichen oder Folter nennt, auch in
  Zusammensetzungen und Beugungen („…tote“, „Toter“, „…mord…“, „Witwe“). Das gilt ebenso für die
  KI-Gegenprüfung und Gemini Nano.
- selbst gesperrte Inhalte (👎) und gesperrte Bereiche
- Inhalte, die der Lernfilter klar als unerwünscht kennt

Gemessen mit 36 selbst formulierten Schlagzeilen (`npm run kalibrieren`): mittel 5 von 12 guten
gezeigt, 0 von 24 schlechten; vorsichtig 4/12, stark 6/12, jeweils ohne Fehlanzeige (bis 1.30.9:
8/12, 6/12, 9/12 – aber an echten Meldungen viele Fehlanzeigen, siehe unten).

### Auswertung des Aufdeck-Protokolls (1.31.0)

Grundlage ist ein Aufdeck-Protokoll aus dem Alltag (November 2026, Chrome 158, alle 15 Vorschlagslisten,
Bedeutungs-Filter „mittel“, Gegenprüfung, gute Nachrichten und Gemini Nano an): 1.523 Seitenaufrufe,
31.111 Treffer, 2.875-mal automatisch wieder gezeigt (davon 2.280 „gute Nachricht“, 365 Gegenprüfung,
218 Gemini Nano), 182-mal „spät unscharf“, 122-mal von Hand aufgedeckt. Die Einzeleinträge (1.000, die
letzten zwei Wochen) wurden von Hand durchgesehen. Texte daraus stehen nirgends im Repo.

**1. „Gute Nachrichten“ zeigte viel Belastendes.** Die 683 Einträge „gute Nachricht“ sind 237
verschiedene Texte. Von Hand eingestuft: 43 belastend (Tötungsdelikte, Überfälle, Angriffe, Brände mit
Verletzten, Leichenfunde), 31 wirklich gute Nachrichten, 92 neutral, 71 harmlose Fehltreffer
(Shop-Texte, Bildbeschreibungen). Der Ton-Wert trennte nichts: belastende Meldungen im Median 0,025, gute
0,026 (Schwelle 0,02). Auch an den 96 echten belastenden Teasern der Beispielsammlung (Oktober) hätte die
alte Regel 16 als gute Nachricht gezeigt. Ein Teil der Unschärfe kam daher, dass der Text ungereinigt
ans Modell ging (eine vorangestellte Videolänge konnte den Ton umdrehen).

Neu: Ton-Wert **und** Beispielvergleich (gute gegen belastende Beispiele, Mittel der 2 nächsten) **und**
die erweiterte „nie“-Liste; der Text wird wie beim Bedeutungs-Filter bereinigt (derselbe Vektor liegt
meist schon im Zwischenspeicher). Die Schwellen wurden an den Protokoll-Texten bis 22.11. eingestellt
und an denen ab 23.11. geprüft (`tools/protokoll-ton.mjs` rechnet mit der Erweiterung selbst):

| von den 237 Texten wieder gezeigt | 1.30.9 | 1.31.0 | davon Prüfhälfte (ab 23.11.) |
|---|---|---|---|
| belastend (43) | 36 | **0** | 0 von 19 |
| gute Nachricht (31) | 28 | 11 | 5 von 18 |
| neutral (92) | 65 | 10 | 6 von 52 |
| harmloser Fehltreffer (71) | 60 | 10 | 5 von 44 |

(1.30.9 zeigt beim Nachrechnen nicht alle 237, weil das Protokoll nur die ersten 300 Zeichen festhält.)
An den 96 echten belastenden Teasern: 16 → 0. Stufen „vorsichtig“ / „stark“ am Protokoll: belastend
0 / 0, gute 3 / 15. Preis: Nur noch etwa ein Drittel der wirklich guten Meldungen wird gezeigt, und
harmlose Fehltreffer, die bisher zufällig als „gute Nachricht“ durchgingen, bleiben unscharf, solange
Gegenprüfung oder Ausnahmeliste sie nicht erkennen. Das Modell ist für feinere Unterscheidungen zu klein;
lieber bleibt eine gute Nachricht unscharf, als dass eine belastende gezeigt wird.

**2. Bilder blitzten vor einem KI-Treffer kurz scharf auf.** „Spät unscharf“ mit Grund KI kam vor allem
auf derStandard und nachrichten.at vor. Ursache: Steckt das Bild in einer Abbildung (`<figure>`)
innerhalb der Teaser-Karte, galt die Abbildung als eigener Block. Das Bild wartete deshalb nicht auf die
KI-Entscheidung über die Karte (siehe „Bilder warten auf die KI“), und die KI beurteilte zusätzlich die
Bildbeschreibung allein. Jetzt gehört die Abbildung zur Karte. Nachgestellt mit `tools/spaet.mjs`
(Wiederbesuch mit Bildtexten im Cache, in der Seite mitgemessen; orf.at, derStandard, nachrichten.at,
kurier.at, je 4 Aufrufe, Stände abwechselnd):

| | 1.30.9 | 1.31.0 |
|---|---|---|
| Bild sichtbar scharf, danach Teaser unscharf | 8 (alle KI, Median 146 ms) | 0 |
| Protokoll-Einträge „spät“ | 12 | 0 |
| Bildbeschreibung allein von der KI beurteilt | 12 | 0 |

Ein zweiter Lauf (3 Seiten × 3 Aufrufe) ohne passenden KI-Treffer im Bild: sichtbar 0 / 0, Protokoll 3 / 0,
Bildbeschreibung allein 15 / 0.

**3. „Spät“ bei Schlagwort-Treffern war meist ein Zählfehler.** Lag über dem Bild noch der vorsorglich
unscharfe Teaser, war nichts zu sehen; das Protokoll zählte es trotzdem (nachgemessen 3–5 Einträge je
Lauf, bei denen nichts sichtbar war). Es zählt jetzt nur noch wirklich sichtbare Bilder. Echt war der Fall bei Teasern ohne
`<article>`/`<li>` (orf.at: Link mit Bild und Überschrift): Vorsorglich unscharf wurde nur die
Überschrift, das Bild daneben konnte vorher frei werden. Jetzt der ganze Link samt Bild.

**4. Schlagwort-Fehltreffer.** Neue eingebaute Ausnahmen: „Explosionszeichnung“ (Ersatzteilseiten, 12-mal
von Hand aufgedeckt), „Unfallschaden/-schäden“, „Unfallversicherung“, „Unfallkrankenhaus“,
„Unfallchirurgie“, „Unfallambulanz“, „unfallfrei“, „Hochwasserschutz“, „Formkrise“,
„inflationsbereinigt“ (zusammen rund 100 Einträge, bisher erst nach Gegenprüfung oder als „gute
Nachricht“ wieder gezeigt).

**5. Großansicht in einem bewusst geöffneten Artikel.** Bildergalerien legen die Großansicht direkt unter
`<body>` ab (derStandard); deren Bildunterschrift wurde unscharf, obwohl der Artikel freigegeben war.
Solche Großansichten (`dialog`, Lightbox) zählen jetzt zum Artikel.

**Gesamtvergleich 1.30.9 → 1.31.0** (`tools/vergleich.mjs`, 6 Seiten × 3 Durchgänge, Chrome 158): Bilder
unscharf im Median 0,85 → 0,63 s, KI erkennt sichtbare Teaser 0,76 → 0,51 s, Blockierzeit 139 → 132 ms
(alles im Rauschen der Einzelseiten). Auf derStandard bleiben Bilder länger unscharf (0,31 → 0,56 s):
Dort warten sie jetzt wie vorgesehen auf die KI-Entscheidung über ihre Karte, statt vorher aufzublitzen.

**Nicht geändert, aber aufgefallen:** Am häufigsten von Hand aufgedeckt wurden KI-Meldungen (56 von 122);
die Liste „Künstliche Intelligenz“ sperrt das Thema als Ganzes. Kommentare unter einem geöffneten Artikel
zählen weiterhin nicht zum Artikel. Der Bedeutungs-Filter hält auf Stufe „mittel“ gelegentlich harmlose
Kurzmeldungen für belastend; dafür braucht es die eingestuften Teaser (`test/fixtures/real-headlines.json`)
für eine neue Abstimmung.

### Fehltreffer schneller wieder sichtbar (1.31.1)

Die Zeitstempel im Aufdeck-Protokoll (Schritte je Eintrag, November 2026) zeigen, wo im Alltag noch Zeit
liegt: nicht mehr bei den Bildern, sondern bei Meldungen, die ein Schlagwort unscharf macht und die danach
automatisch wieder gezeigt werden.

| unscharf → wieder gezeigt (Protokoll) | Einträge | Median | 75 % | 90 % |
|---|---|---|---|---|
| Gegenprüfung | 113 | 0,57 s | 2,1 s | 3,2 s |
| gute Nachricht nach Schlagwort-Treffer | 342 | 1,15 s | | 4,7 s |
| Gemini Nano | 109 | 8,7 s | 17,1 s | 22,1 s |

**Gegenprüfung und Ton mit Vorrang.** Beide Anfragen stellten sich im Hintergrund hinter die KI-Bewertung
aller übrigen Teaser der Seite. Jetzt gehen sichtbare Treffer zuerst, in kleinem Paket und mit Vorrang
(wie schon die Teaser, auf die ein Bild wartet). Gemessen mit Zeitmesspunkten in einem Messstand
(`tools/vergleich.mjs`, 6 Seiten × 3 Durchgänge wie ein erster Besuch, Stände abwechselnd), Zeit vom
Unscharfstellen bis zur Entscheidung bei sichtbaren Treffern:

| | 1.31.0 | 1.31.1 |
|---|---|---|
| Gegenprüfung (56 / 61 Treffer), Median | 545 ms | 278 ms |
| Ton (91 / 97 Treffer), Median | 548 ms | 263 ms |
| 90 % | 1,17 / 1,20 s | 0,99 / 1,15 s |

Am deutlichsten auf orf.at (582 → 193 ms), krone.at (866 → 384 ms) und heute.at (452 → 245 ms); auf
kurier.at und nachrichten.at gab es je Aufruf nur 1–3 sichtbare Treffer, dort streuen die Werte in beide
Richtungen. Nicht sichtbare Treffer warten dafür etwas länger (Median 0,74 → 1,06 s). Bilder (0,82 →
0,80 s) und KI-Erkennung sichtbarer Teaser (0,99 → 0,92 s) unverändert. `tools/aufdeckzeit.mjs` misst
dieselbe Zeit aus dem Protokoll der Seite (nach den Ausnahmen aus 1.31.0 nur noch wenige Fälle je Seite).

**Gemini Nano.** Auf dem Testrechner gibt es das Modell nicht; gemessen ist deshalb, was das Protokoll
hergibt, und geprüft wird mit dem Ersatzmodell (`test/nano.mjs`):
- **Urteile merken:** Von 109 protokollierten Urteilen waren 39 Wiederholungen desselben Textes (Seite
  neu geladen, Teaser auf mehreren Seiten); jedes kostete im Median 6–8 s. Urteile liegen jetzt in
  `chrome.storage.local` (höchstens 600, Schlüssel aus Vorgaben und bereinigtem Text; „Cache leeren“
  löscht sie mit).
- **Sitzung wiederverwenden:** Bisher wurde für jede Anfrage eine neue Sitzung mit den Vorgaben angelegt
  und wieder verworfen. Sie bleibt jetzt drei Minuten bestehen.
- **Einzeln, Sichtbares zuerst:** Bisher kamen bis zu vier Texte in ein Paket, und alle wurden erst mit
  dem letzten Urteil sichtbar.

Wie viel das auf dem Rechner mit Gemini Nano bringt, zeigt das nächste Protokoll (Schritt „nano“).

### Gute Nachricht: kein Hin und Her (1.31.3)

Erkennt der Bedeutungs-Filter einen Teaser als belastend, wurde er unscharf; eine zweite Anfrage prüfte
den Ton, und war es eine gute Nachricht, wurde er gleich wieder scharf – ein sichtbarer Wechsel ohne
Nutzen. Im Aufdeck-Protokoll vom November waren 300 der 683 als gute Nachricht gezeigten Einträge solche
KI-Treffer.

Jetzt liefert der Hintergrund zu jedem belastenden Teaser den Ton gleich mit (derselbe Vektor, kein
zusätzliches Rechnen des Sprachmodells). Ist es eine gute Nachricht, bleibt der Teaser einfach scharf;
sonst wird er unscharf, und die zweite Anfrage entfällt. Die Regeln sind dieselben (nie bei Tod, Tötung,
Missbrauch, eigenen Schlagwörtern, klarer Ablehnung im Lernfilter), das Protokoll hält solche Teaser
weiter als „gute Nachricht“ fest. Schlagwort-Treffer bleiben, wie sie waren: Dort stellt das Schlagwort
sofort unscharf, damit Belastendes nie aufblitzt.

Die Bezugstexte für den Ton (Themen-Paare, Beispiele) werden dafür schon beim Seitenstart vorbereitet.
Sind sie noch nicht berechnet (einmal je Installation, mit den übrigen Bezugstexten rund 15 s im Hintergrund), gilt so lange der
alte Ablauf – Belastendes wartet nicht sichtbar auf den Ton. Nach einem Neustart des Hintergrunds kommen
sie in unter 10 ms aus dem Speicher.

Gemessen mit `tools/wechsel.mjs` (6 Seiten × 3 Durchgänge, Stände abwechselnd, alle Themen gesperrt; in
der Seite mitgezählt, wann ein Teaser unscharf und als gute Nachricht wieder scharf wird):

| | 1.31.2 | 1.31.3 |
|---|---|---|
| Wechsel unscharf → scharf bei KI-Treffern (18 Aufrufe) | 5 (Median 169 ms) | 0 |
| … bei Schlagwort-Treffern | 4 | 7 |
| Ton-Anfragen an den Hintergrund (5 Seiten, je ein Aufruf) | 45 mit 287 Texten | 23 mit 193 Texten |

Die fünf Wechsel lagen bei dieser Messung alle unterhalb des sichtbaren Bereichs; seit 1.31.0 werden
insgesamt nur noch wenige gute Nachrichten gezeigt (9 bzw. 12 in 18 Aufrufen), der Gewinn ist heute also
klein. Die Schlagwort-Treffer schwanken mit den Meldungen des Augenblicks (orf.at: zwei oder drei gute
Nachrichten je Aufruf). Die Entscheidungen selbst sind gleich: Nach 45 s Wartezeit waren auf derStandard
82 bzw. 83 Teaser unscharf, mit Abweichungen in beide Richtungen.

Gesamtvergleich (`tools/vergleich.mjs`, drei Läufe, zusammen 42 Aufrufe je Stand): Bilder 0,66 → 0,63 s,
KI-Erkennung sichtbarer Teaser 0,57 → 0,63 s, Blockierzeit 135 → 142 ms – alles innerhalb der Schwankung.
Die KI-Zeit hängt an wenigen Treffern je Aufruf und wich in einzelnen Läufen in beide Richtungen ab
(nachrichten.at: erst 0,61 → 1,08 s, dann 0,85 → 0,63 s; orf.at 0,31 → 0,12 s; derStandard 0,44 → 0,53 s).
Im Hintergrund selbst dauern die Anfragen gleich lang oder kürzer.

Test: `test/semantik.mjs` („KI-Treffer mit gutem Ton wird gar nicht erst ausgeblendet“), schlägt mit dem
alten Stand fehl.

### Halbe Rechenzeit auf der Seite (1.31.5)

Ruhepol rechnete je Seitenaufruf rund 0,85 s im Hauptthread der Seite (dort, wo auch die Seite selbst
rechnet und zeichnet). Gemessen mit dem Profiler (`tools/profil.mjs`, jetzt auch aufgeteilt nach der
aufrufenden Funktion) und mit Zählern in einem Messstand:

**1. Jeder Bereich nur einmal.** Beim Laden meldet der Browser jedes neue Element einzeln. Ruhepol stellte
jedes davon in die Warteschlange und durchlief es später samt allem darunter – verschachtelte Inhalte also
einmal je Vorfahr. Gezählt auf fünf Seiten mit 10.000–15.000 Knoten: 45.000–150.000 besuchte Knoten je
Aufruf, das 8- bis 14-Fache. Jetzt wird ein neuer Knoten nicht eigens eingereiht, wenn ein Vorfahr schon
wartet (dessen Durchlauf kommt ohnehin vorbei); dasselbe gilt für die Sofortprüfung neuer Texte. Ändert
sich nur `alt`, `title` oder `aria-label` eines Elements (krone.at: rund 1200 Mal je Aufruf), wird nur
dieses Element angesehen statt alles darunter.

| besuchte Knoten je Aufruf | derStandard | Kurier | Krone | OÖN | Heute |
|---|---|---|---|---|---|
| 1.31.4 | 89.000 | 121.000 | 45.000 | 71.000 | 149.000 |
| 1.31.5 | 13.000 | 20.000 | 10.000 | 9.000 | 13.000 |

**2. Unscharfstellen gebündelt.** Die Unscharf-Klassen wirken auf den ganzen Teilbaum. Wurde ein Teaser
unscharf gestellt, musste der Browser bei der nächsten Größenabfrage (welcher Block gehört zum nächsten
Treffer?) die Stile neu berechnen: 25–42 Mal je Seitenaufruf. Jetzt werden die Klassen gesammelt und am
Ende des Arbeitsschritts gesetzt, spätestens gleich nach der laufenden Aufgabe und damit immer vor dem
nächsten gezeichneten Bild. Das Ergebnis der Blockprüfung wird innerhalb einer Aufgabe je Element gemerkt
(50–70 % der Aufrufe waren Wiederholungen mit demselben Ergebnis). Teure Größenabfragen je Aufruf: 42 / 26 /
25 / 11 → 6 / 6 / 11 / 11 (derStandard, Kurier, Krone, OÖN), ihre Dauer zusammen 397 → 276 ms. Der Rest
sind Neuberechnungen, die die Seite selbst ausgelöst hat.

**3. Kleinere Posten:** eigene Elemente am Klassen-Attribut erkennen statt je Element eine Klassenliste
anzulegen (53 → 11 ms); „bearbeitbar?“ nur bei Elementen mit dem Attribut fragen (die Eigenschaft sucht
sonst jedes Mal die Vorfahren ab); erst das Schlagwort prüfen und nur bei einem Treffer die Vorfahren nach
einem schon unscharfen Block absuchen (48 → 0 ms); die Ausnahmenliste nur anwenden, wenn der Text ohne sie
überhaupt etwas trifft (45 → 0 ms).

Rechenzeit der Erweiterung im Hauptthread (6 Seiten × 3 Aufrufe, Stände abwechselnd, wie ein erster Besuch):

| ms je Seitenaufruf | orf.at | derStandard | Kurier | Krone | Heute | OÖN | Mittel |
|---|---|---|---|---|---|---|---|
| 1.31.4 | 235 | 1040 | 1028 | 895 | 1335 | 789 | 887 |
| 1.31.5 | 201 | 419 | 515 | 530 | 517 | 404 | 431 |

Größte Posten vorher → nachher (ms je Aufruf): Textdurchlauf 118 → 23, Blockprüfung 99 → 61, Vorfahren-Suche
69 → 10, Knotenfilter 64 → 16, Ausnahmenliste 40 → 0. Die Treffer sind dieselben: auf fünf Seiten (nur
Schlagwörter, mit Scrollen) je Stand 52, 46, 40, 44 und 28 unscharfe Blöcke, kein Unterschied.

Sichtbar ändert sich dadurch nichts, und das soll es auch nicht: Gesamtvergleich (`tools/vergleich.mjs`,
18 Aufrufe je Stand) Bilder 0,60 → 0,62 s, KI-Erkennung sichtbarer Teaser 0,40 → 0,46 s, Blockierzeit
109 → 103 ms, alles innerhalb der Schwankung; Aufblitzen beim Wiederbesuch (`tools/spaet.mjs`, 12 Aufrufe
je Stand) in beiden Ständen 0. Die Arbeit lief schon bisher in kurzen Leerlauf-Häppchen und hat die Seite
kaum blockiert; sie ist jetzt nur halb so viel (weniger Last für Prozessor und Akku, die Prüfung einer Seite
ist früher fertig).

Tests (`test/extra.mjs`, Testseite `test/site/tief.html`): 60 einzeln eingehängte, zehn Ebenen tiefe Texte
werden 60 Mal geprüft statt 720 Mal (gezählt mit dem Aufrufzähler des Browsers); 120 Treffer auf einmal
lösen weniger als 60 Stilberechnungen aus statt 121.

**Gemessen, nicht umgesetzt:** ein handgeschriebener Durchlauf statt des `TreeWalker` mit Filterfunktion.
Er wäre 3- bis 5-mal schneller (ganze Seite: 9 → 1,9 ms auf kurier.at), aber seit jeder Bereich nur einmal
durchlaufen wird, macht der Durchlauf nur noch rund 40 ms je Aufruf aus; der Umbau des Kerns lohnt das
Risiko nicht. Die verbleibende Blockprüfung (61 ms) ließe sich nur noch senken, wenn Ruhepol ohne
Größenabfragen auskäme.

### Wortlisten und Bedeutungs-Filter an frischen Teasern nachgeschärft (1.31.4)

Grundlage sind zwei Sammlungen frischer Teaser vom 1. Dezember 2026 (`tools/teaser-sammeln.mjs`), jeweils
eine Zufallsstichprobe von Hand eingestuft, ohne die Entscheidung von Ruhepol zu sehen:
- **Sammlung 1:** 1425 Teaser von orf.at, derStandard, Kurier, Krone, Heute, OÖN, Presse, Kleine Zeitung;
  600 eingestuft (103 belastend, 417 unbedenklich, 80 Grenzfälle).
- **Sammlung 2:** 2076 Teaser von elf anderen Medien (SN, VOL, TT, MeinBezirk, Puls 24, oe24, Vienna.at,
  NÖN, Spiegel, SZ, NZZ, Profil, Futurezone) und aus Sport- und Kulturrubriken; 300 eingestuft (44 / 219 /
  37).

Ausgangslage (alle Themen, Stufe „mittel“): Von den 147 belastenden Teasern rutschten 15 durch (weder
Schlagwort noch KI), von den 636 unbedenklichen wurden 53 unscharf.

**1. Wortlisten.** Viele durchgerutschte Meldungen scheiterten an fehlenden Wortformen: „insolvent“ neben
„Insolvenz“, „Millionenpleite“, „Großbrände“ (Mehrzahl), „stand in Flammen“, „ist tot“, „beigesetzt“,
„ausgeraubt“, „überfallen“, „Schlägerei“, „verprügelt“, „erpresst“, „schwer verletzt“,
„lebensgefährlich“, Krebsarten, HIV/Aids, „Masernausbruch“, „an der Front“. Ergänzt in sieben Listen
(`lib/presets.js`, jeweils mit „Ergänzt 1.31.4“ markiert), gemessen mit `tools/listen-vergleich.mjs`:

| belastende Teaser mit Schlagwort-Treffer | vorher | nachher |
|---|---|---|
| Sammlung 1 (aus ihr stammen die Wörter) | 67 von 103 | 96 von 103 |
| Sammlung 2, erste Runde (unabhängige Probe) | 21 von 44 | 27 von 44 |
| Sammlung 2, nach einer zweiten Runde mit Wörtern aus ihr | | 37 von 44 |
| unbedenkliche mit Schlagwort-Treffer, Sammlung 1 / 2 | 14 von 417 / 5 von 219 | 15 von 417 / 5 von 219 |

Der eine neue Fehltreffer ist ein Interview über „Arbeitsunfälle“ (Versicherung). Unter den übrigen rund
2500 nicht eingestuften Teasern kamen 44 Treffer dazu, alle zum Thema. Zweite Runde: „…unfall“
(Arbeitsunfall, Alkoholunfälle), „Lebensgefahr“, „lichterloh“, „Brandanschlag“, „Gewalttäter“,
„Misshandlung“, „in die Pleite“, „IS-Anhänger“, „…sexismus“.

Bewusst **nicht** aufgenommen (würden Harmloses treffen): „Pleite“ und „…pleite“ (im Sport Niederlage:
„Heimpleite“), „…anschlag“ („Kostenvoranschlag“), „…lawine“ („Kostenlawine“), „Requiem“ (Konzerte),
„Brände“ (Schnäpse), „verunglückt“ („verunglückte Formulierung“). Testfälle in `test/match.test.mjs`.

**2. Bedeutungs-Filter.** Die KI hielt 41 der 636 unbedenklichen Teaser für belastend, fast alles Meldungen
aus Wirtschaft, Arbeitswelt, Justiz, Politik und Unterhaltung ohne Not (Warnstreik, Börse, Klage zwischen
Konzernen, Rechnungshofkritik, Trainerwechsel, Fernsehkritik). Dafür gibt es zehn neutrale Vergleichstexte
mehr (`NEUTRAL` in `lib/semantic.js`), und die Schwellen sind so gesenkt, dass gleich viel Belastendes
erkannt wird wie vorher. Gerechnet in der Erweiterung selbst (`tools/ki-vergleich.mjs`; in Node weichen
Grenzfälle leicht ab, dort nur zum Vorsortieren: `tools/ki-abstimmung.mjs`):

| Stufe „mittel“, beide Sammlungen (147 belastend / 636 unbedenklich) | 1.31.3 | 1.31.4 |
|---|---|---|
| belastende mit Schlagwort-Treffer | 88 | 133 |
| belastende, die die KI erkennt | 110 | 114 |
| **durchgerutscht** (weder Schlagwort noch KI) | 15 (10 %) | 3 (2 %) |
| unbedenkliche, von der KI unscharf | 41 | 31 |
| **unbedenkliche unscharf** (KI oder Schlagwort) | 53 (8,3 %) | 46 (7,2 %) |
| Gegenprüfung zeigt belastende Schlagwort-Treffer wieder | 1 von 88 | 1 von 133 |

Je Stufe (durchgerutscht · unbedenkliche unscharf): vorsichtig 22 · 40 → 7 · 35, mittel 15 · 53 → 3 · 46,
stark 10 · 61 → 3 · 50. In Sammlung 2 allein (andere Medien): durchgerutscht 5 → 2 von 44, unbedenkliche
unscharf 13 → 12 von 219 – dort kommt der Gewinn fast ganz von der besseren Erkennung. Zeitlich unabhängige
Probe aus dem Aufdeck-Protokoll vom November (99 KI-Treffer, die als gute Nachricht gezeigt und von Hand
eingestuft wurden): Fehltreffer weiterhin KI-Treffer 62 → 49 von 68, belastende 16 → 16 von 17.
`npm run kalibrieren` (selbst geschriebene Schlagzeilen) unverändert: 20 von 20 erkannt, 1 von 22
Fehltreffer.

Neue Schwellen (Mittel aus „Themen − neutral“ und Beispielvergleich): vorsichtig 0,0135, mittel 0,011,
stark 0,0095 (vorher 0,0175 / 0,0145 / 0,0125); ohne mitgelieferte Beispiele 0,022 / 0,018 / 0,015.

**Verworfen:** zwei weitere neutrale Texte für Polizei- und Gerichtsmeldungen „ohne Verletzte“ (Alkolenker,
Diebstahl, Prozess fortgesetzt). Im Protokoll sind das die häufigsten KI-Fehltreffer, aber damit galten
auch echte Verbrechensmeldungen als harmlos: Die Gegenprüfung hätte 10 statt 1 der 133 belastenden
Schlagwort-Treffer wieder gezeigt, und bei gleicher Fehltrefferzahl erkannte die KI weniger Belastendes als
vorher.

**Grenzen:** Die Einstufung stammt von einem Tag und von einer Person; die Schwellen sind an beiden
Sammlungen eingestellt. Was davon im Alltag ankommt, zeigt das nächste Aufdeck-Protokoll.

### Neuere Sprachmodelle geprüft (Dezember 2026, verworfen)

Das eingebaute Sprachmodell (`multilingual-e5-small`, 2023, 118 MB) gegen vier neuere, die im Browser
laufen können: Granite Embedding 97m multilingual R2 (IBM, April 2026), Bekko v1 a25m, EmbeddingGemma 300m
(Google, 2025) und EmbeddingGemma 2 (Oktober 2026).

**Daten.** 1425 frische Teaser von 15 Seiten (orf.at, derStandard, Kurier, Krone, Heute, OÖN, Presse,
Kleine Zeitung …), mitgeschnitten genau so, wie Ruhepol sie dem Sprachmodell vorlegt
(`tools/teaser-sammeln.mjs`). Eine Zufallsstichprobe von 600 von Hand eingestuft, ohne die Entscheidung
des eingebauten Modells zu sehen: 103 belastend, 417 unbedenklich, 80 Grenzfälle (nicht gewertet). Dazu
145 weitere Schlagwort-Treffer (harmlos / belastend / gute Nachricht) und die 237 eingestuften Texte aus
dem Aufdeck-Protokoll. Texte und Einstufung liegen nur lokal (`.vergleich/modelle/`).

**Aufgaben** wie in der Erweiterung, mit denselben Themenbeschreibungen, neutralen Texten und Beispielen,
aber ohne Schwellen: gemessen wird die Trennschärfe (Anteil der Paare aus beiden Klassen, die das Modell
richtig reiht; 1,0 = perfekt, 0,5 = Zufall), `tools/modelle-vergleich.mjs`. ✔/✘: Der Unterschied zum
eingebauten Modell ist sicher (90-%-Bereich aus 2000 Neuziehungen der Texte ganz über/unter 0,
`tools/modelle-streuung.mjs`).

| | e5 (eingebaut) | Granite R2 | Bekko | EmbeddingGemma 300m | EmbeddingGemma 2 |
|---|---|---|---|---|---|
| Größe | 118 MB | 98 MB | 199 MB | 197 MB (4 Bit), 309 MB (8 Bit) | 174 MB (4 Bit), 314 MB (8 Bit) |
| Bedeutungs-Filter (103 belastend / 417 unbedenklich) | 0,956 | 0,936 ✘ | 0,945 | 0,957 | 0,958 / 0,968 |
| … davon erkannt bei 5 % Fehltreffern | 71 % | 71 % | 70 % | 79 % | 80 % / 84 % |
| … mit frisch eingestuften Teasern als Beispielen | 0,965 | 0,949 ✘ | 0,980 ✔ | 0,971 | 0,977 / 0,980 ✔ |
| Gegenprüfung, frische Treffer (46 harmlos / 128 echt) | 0,702 | 0,686 | 0,688 | 0,718 | 0,694 / 0,772 ✔ |
| Gegenprüfung, Protokoll (71 / 43) | 0,790 | 0,848 | 0,733 | 0,930 ✔ | 0,782 / 0,903 ✔ |
| Ton, frisch (27 gute / 164 belastende) | 0,810 | 0,699 ✘ | 0,847 | 0,834 | 0,857 / 0,908 ✔ |
| Ton, Protokoll (31 / 43) | 0,818 | 0,769 | 0,906 ✔ | 0,935 ✔ | 0,964 ✔ / 0,979 ✔ |
| Rechenzeit je Text in Node (4 Kerne) | 5 ms | 6 ms | 10 ms | 45 ms | 50 ms |
| … im Browser wie in der Erweiterung, 1 / 4 Threads | 70 / 36 ms | 87 / 46 ms | 179 / 60 ms | 579 / 571 ms (8 Bit) | läuft nicht |

EmbeddingGemma 2: erster Wert mit dem Vorsatz „classification“, zweiter mit „sentence similarity“ (beide
4 Bit). Ton = Themen-Paare und Beispielvergleich zusammen.

- **Granite R2** (gleiche Größe, fast gleich schnell): beim Bedeutungs-Filter und beim Ton sicher
  schlechter. Verworfen.
- **Bekko:** nur mit echten Teasern als Beispielen und beim Ton im Protokoll besser, sonst gleich oder
  schlechter; doppelte Rechenzeit, 199 MB. Verworfen.
- **EmbeddingGemma 2** trennt am besten, mit dem Vorsatz „sentence similarity“ in jeder Aufgabe, am
  deutlichsten beim Ton (+0,10 / +0,16) und bei der Gegenprüfung (+0,07 / +0,11). Es rechnet aber zehnmal so
  lang, und im Browser laufen die kompakten Fassungen ohne Grafikkarte gar nicht: Der WebAssembly-Rechenkern
  kennt eine Rechenart des Modells nicht (`GatherBlockQuantized`), weder 4 noch 8 Bit. Bleibt nur WebGPU.
- **EmbeddingGemma 300m** läuft in 8 Bit (309 MB), braucht aber 0,6 s je Text (achtmal e5), und sicher
  besser ist es nur an den Protokoll-Texten.

**Ergebnis:** Das eingebaute Modell bleibt. Für alle Teaser einer Seite ist keines der neueren Modelle
besser, ohne deutlich langsamer zu sein. Offen bleibt EmbeddingGemma 2 als Zweitmeinung nur für Treffer
(Ton und Gegenprüfung, wenige Texte je Seite) – das geht nur mit WebGPU und ist nur auf dem Rechner des
Nutzers messbar.

**Nebenbefund: Echte Teaser als Beispiele helfen nur am selben Tag.** Die mitgelieferten Vektoren echter
Teaser (`lib/real-vectors.json`, orf.at und derStandard vom 3. Oktober 2026) bringen an den frischen
Teasern nichts mehr, frisch eingestufte dagegen scheinbar viel. Nachgerechnet mit dem eingebauten Modell
(`tools/beispiele-alter.mjs`; Trennschärfe · erkannt bei 5 % Fehltreffern):

| Beispiele | alle Seiten (103 / 417) | nur orf.at und derStandard (30 / 138) | andere Zeitungen (73 / 279) |
|---|---|---|---|
| nur die eingebauten, selbst geschriebenen | 0,956 · 73 % | 0,945 · 67 % | 0,966 · 78 % |
| + mitgelieferte echte (Oktober) | 0,947 · 69 % | 0,945 · 73 % | 0,958 · 77 % |
| + frisch eingestufte, alle anderen Teaser | 0,966 · 80 % | 0,968 · 73 % | 0,969 · 85 % |
| + frisch eingestufte, nur andere Zeitungen | 0,958 · 74 % | 0,950 · 63 % | 0,965 · 78 % |

Die Oktober-Beispiele helfen auch auf ihren eigenen Seiten nicht mehr – es liegt also am Alter, nicht an
der Auswahl der Seiten. Und der Gewinn der frischen Beispiele verschwindet fast ganz, sobald ein Teaser
keine Beispiele derselben Zeitung sehen darf: Er kam daher, dass dieselben Meldungen am selben Tag
mehrfach auf einer Seite stehen (Startseite, Rubrik, „Meistgelesen“). Für Meldungen von morgen ist davon
nichts zu erwarten. **Verworfen:** Beispiele auffrischen. Was sich im Alltag anpasst, ist der Lernfilter
(eigene Bewertungen).

### Gesamtvergleich der Geschwindigkeit (1.30.2)

Bis 1.30 wurde jede Änderung nur gegen die Version davor gemessen. Ein Gesamtvergleich gegen 1.21
(`tools/vergleich.mjs`: 6 Nachrichtenseiten, Stände abwechselnd geladen, jeweils wie ein erster Besuch,
Bedeutungs-Filter mit Gegenprüfung und „gute Nachrichten“ an, Testrechner mit 4 Kernen) zeigte eine
schleichende Verlangsamung:

| | 1.21 | 1.28.2 | 1.30.1 |
|---|---|---|---|
| KI erkennt sichtbaren Teaser (Median) | 1,1 s | 0,56 s | 0,55 s |
| harmloses sichtbares Bild unscharf (Median) | 1,27 s | 1,53 s | 1,78 s |
| Blockierzeit der Seite je Aufruf (lange Tasks, Mittel) | 497 ms | 883 ms | 769 ms |

**Ursache:** Mit dem CPU-Profiler (`tools/profil.mjs`) Version für Version eingegrenzt: Die Rechenzeit
der Erweiterung im Hauptthread der Seite sprang mit 1.23 (KI auf mehreren Kernen) von 1,9 s auf 2,7 s
je Aufruf (derStandard), obwohl sich am Code im Hauptthread fast nichts geändert hatte. Die 3 KI-Threads
nahmen Seite und Texterkennung die Kerne weg, und das gerade beim Laden, wenn die KI rechnet.

**Behoben in 1.30.2:**
- KI-Threads nur so viele, wie neben Seite und Texterkennung frei sind (4 Kerne: 1 statt 3).
  Gemessen (6 Seiten, je 2 Durchgänge): Blockierzeit 957 → 723 ms (1.21: 709 ms), die KI erkennt
  sichtbare Teaser beim Laden gleich schnell (1,03 → 1,06 s; 2 Threads: 853 ms / 0,69 s).
- Sichtbarkeit von Teasern meldet ein `IntersectionObserver`, statt dass Ruhepol bei jedem KI-Paket und
  alle 300 ms beim Laden die Lage abfragt (jedes Mal ein neues Layout). Rechenzeit der Erweiterung je
  Aufruf: derStandard, kurier, nachrichten.at zusammen rund 140 ms weniger (Sichtbarkeit 53 → 0 ms,
  Bildgröße 110 → 68 ms). Die KI bleibt gleich schnell (Median 0,61 → 0,62 s, 5 Seiten × 4 Durchgänge).

**Danach** (6 Seiten, je 3 Durchgänge): Blockierzeit 1.21: 616 ms, 1.30.2: 693 ms (Unterschied im
Rauschen der Einzelseiten); KI 3,8 s → 0,8 s. Bilder sind unverändert etwa 0,1–0,3 s länger unscharf als
bei 1.21. Das ist vor allem die bewusste Wartezeit auf die KI (1.29.3, siehe „Kein kurzes Aufblitzen“).
Die einzelnen Werte schwanken stark, weil sich die Seiten zwischen den Durchgängen ändern und es je Seite
nur 3–16 sichtbare Bilder und 0–5 sichtbare KI-Treffer gibt.

**Gemessen und nicht eingebaut: Vorprüfung „kann hier Schrift stehen?“** Idee: Fotos ohne Schrift ohne
Texterkennung freigeben (die braucht je Bild 0,3–2 s). Die Vorprüfung zählt kurze, kontrastreiche Striche
nebeneinander (`tools/textcheck.js`, 1,5 ms je Bild). Gemessen an 289 echten Bildern von 9
Nachrichtenseiten (30 mit echtem Text, 216 ohne; `tools/bilder-sammeln.mjs`, `tools/bilder-pruefen.mjs`):
Bei der Einstellung, die 68 Bilder überspringen würde, liegt das schwächste Bild mit echtem Text genau auf
der Grenze; mit etwas Sicherheitsabstand fallen nur 12–18 Bilder (4–6 %) weg. Gitter, Zäune, Laub und
Stoffmuster sehen für die Vorprüfung wie Schrift aus, kleine Einblendungen in Ecken sind oft schwach.
Zu unsicher für zu wenig Gewinn.

### Bilder doppelt so schnell gelesen (1.30.3)

Aufgabe war eine Tesseract-Vorstufe: erst nur nach Textzeilen suchen und Fotos ohne Zeilen
gleich freigeben. Gemessen wurde an 293 echten Nachrichtenbildern von 10 Seiten (33 mit echtem Text;
`tools/bilder-sammeln.mjs`, `tools/bilder-vorstufe.mjs`, `tools/vorstufe-auswerten.js`, ein
Tesseract-Worker, Bilder nacheinander, Testrechner). Dabei zeigte sich, wohin die Zeit wirklich geht:

| je Bild (Median) | bis 1.30.2 | 1.30.3 |
|---|---|---|
| volle Texterkennung | 388 ms | 192 ms |
| davon nur das Bild an Tesseract übergeben | 193 ms | 12 ms |
| nur Seitenaufteilung („wo sind Textzeilen?“) | 216 ms | 34 ms |
| alle 293 Bilder zusammen | 148,5 s | 73,7 s |

**Ursache:** Ruhepol gab das Bild als BMP an tesseract.js. Für BMP nimmt tesseract.js einen sehr
langsamen Umweg in JavaScript (jedes der rund 3 Millionen Bytes einzeln in ein Objekt kopiert, dann
neu kodiert). Das war die Hälfte der ganzen Zeit. **Seit 1.30.3 geht das Bild als PPM** an Tesseract,
ein ebenso einfaches Rohformat, das Tesseract direkt liest. Die Bildpunkte sind dieselben: Bei allen
293 Bildern ist das Ergebnis Zeichen für Zeichen gleich, die Erkennung wird also nicht schlechter.
Im echten Ablauf der Erweiterung (Service Worker → Offscreen Document) ist der Unterschied noch
größer: ein Bild mit 1200 × 800 Bildpunkten 1,25 s → 0,29 s (neuer Test in `test/extra.mjs`).

Gesamtvergleich auf 6 Nachrichtenseiten (`tools/vergleich.mjs`, 1.30.2 gegen 1.30.3 abwechselnd,
je 3 Durchgänge, KI an): sichtbare harmlose Bilder bleiben im Median **2,52 s → 1,48 s** unscharf
(orf.at 2,54 → 1,06 s, heute.at 2,77 → 1,43 s; kurier.at 2,52 → 4,27 s, dort wartet das Bild auf die KI,
die in diesen Durchgängen langsamer war). Blockierzeit der Seite 1044 → 926 ms (im Rauschen).
Ohne KI (`KI=0`, nur Texterkennung, sonst gleich) zeigt sich der Unterschied auf jeder der 6 Seiten:
Bilder bleiben im Median **1,49 s → 0,71 s** unscharf (orf.at 1,20 → 0,57 s, kurier.at 1,09 → 0,53 s,
krone.at 5,34 → 2,92 s, heute.at 2,00 → 1,00 s, nachrichten.at 1,63 → 0,82 s, derStandard 0,79 → 0,62 s).
Blockierzeit 834 → 769 ms (im Rauschen; die Texterkennung läuft nicht im Hauptthread der Seite).

**Gemessen und nicht eingebaut:**
- **Tesseract-Vorstufe (nur Seitenaufteilung):** Die Seitenaufteilung ist ein großer Teil der
  Texterkennung selbst (34 von 192 ms), und Fotos haben fast immer „Textzeilen“ (Kanten, Muster).
  Die beste Regel ohne ein einziges übersehenes Bild mit Text (eine Zeile mit mindestens 2 Zeichen auf
  halber Bildgröße) überspringt 55 von 293 Bildern und spart unterm Strich 1,5 s von 73,7 s (2 %).
  Wer eine Regel nimmt, die 91 Bilder überspringt, verpasst schon ein Bild mit Ortsnamen. Zu wenig
  Gewinn für das Risiko.
- **Nur Deutsch statt Deutsch + Englisch:** 37 % schneller (73,7 → 46,5 s), aber das deutsche Modell
  liest Großbuchstaben deutlich schlechter. In 5 der 33 Bilder mit Text gingen echte Wörter verloren,
  z. B. „POLIZEI“ in Großbuchstaben (Sicherheit 31 statt 77, fällt unter die Schwelle) oder „Heute“
  (als „Heurte“ gelesen). Englisch bleibt deshalb dabei: Es wird nicht für englische Texte gebraucht,
  sondern weil es deutsche Wörter in Großbuchstaben besser liest.

**Gemessen und nicht eingebaut (nach 1.30.3): mit Deutsch lesen, Unsicheres mit Englisch nachlesen.**
Idee: Das Bild zuerst nur mit dem Deutsch-Modell lesen (37 % schneller) und nur dort, wo ein Wort unsicher
ist, mit Deutsch + Englisch nachlesen – so sollten Wörter in Großbuchstaben nicht verloren gehen.
(Die Sprache nach der Seite zu wählen hilft nicht: Englisch wird gerade auf deutschen Seiten für deutsche
Großbuchstaben gebraucht.) Gemessen an denselben 293 Bildern (`tools/bilder-nachlesen.mjs`,
`tools/nachlesen-auswerten.js`; verloren = Wort mit mindestens 4 Buchstaben, das Deutsch + Englisch liest,
Umlaute gleichgesetzt):

| Variante | Zeit für 293 Bilder | verlorene Bilder mit Text |
|---|---|---|
| Deutsch + Englisch (1.30.3) | 60,9 s | – |
| nur Deutsch | 38,4 s | 5 |
| unsichere Zeilen ausschneiden und nachlesen, ab 2 Zeilen ganzes Bild | 90,5 s | 0 |
| ebenso, ab 4 Zeilen ganzes Bild | 85 s | 2 |
| nur Wörter ab 3 Buchstaben als unsicher zählen | 55–62 s | 5–7 |

Fotos ohne Schrift liefern fast immer einige unsichere Scheinwörter (Kanten, Laub, Stoff). Diese lassen
sich nicht von echten, schlecht gelesenen Wörtern wie „POLIZEI“ (Sicherheit 31) trennen. Also wird fast
jedes Foto nachgelesen, und das kostet mehr, als das Deutsch-Modell spart. Ausgeschnittene Zeilen liest
Tesseract außerdem manchmal anders als im ganzen Bild. Ohne Verlust ist jede Variante langsamer als
1.30.3, schneller geht es nur mit verlorenen Wörtern.

**Gemessen und nicht eingebaut (nach 1.30.4): Bilder kleiner lesen.** Ruhepol verkleinert Bilder für die
Texterkennung auf höchstens 1200 px (lange Seite) und vergrößert Bilder unter 500 px bis 2-fach. Die
meisten Nachrichtenbilder haben ohnehin 600–640 px (Median 616 px; nur 16 von 293 sind größer als
1000 px). Gemessen an den 293 Bildern (`tools/bilder-groesse.mjs`, `tools/groesse-auswerten.js`;
verloren = Wort ab 4 Buchstaben, das die jetzige Einstellung liest):

| höchstens / vergrößern unter | Zeit | Bilder mit verlorenen Wörtern |
|---|---|---|
| 1200 / 500 px (so bleibt es) | 58,7 s | – |
| 1000 / 500 px | 57,2 s | 3 |
| 800 / 500 px | 53,2 s | 4 |
| 640 / 500 px | 48,8 s | 5 |
| 1200 / 400 px | 49,6 s | 2 |
| 1200 px, nie vergrößern | 30,9 s | 18 (z. B. „Polizei“) |

Jede Einstellung verliert Wörter, die mit wenig Gewinn verbundenen (1000 px: 2,5 %) ebenso wie die
schnellen. Die Bildgröße bleibt deshalb, wie sie ist.

### Gleichmäßige Unschärfe, kein „Springen“ (1.30.4)

Bis 1.30.3 gab es drei Stärken: Bilder in Prüfung 18 px, vorsorglich unscharfe Teaser 8 px, endgültig
unscharfe Teaser 14 px. Dazu wurde doppelt weichgezeichnet: Ein Bild in Prüfung innerhalb eines
vorsorglich unscharfen Teasers bekam 8 px und 18 px übereinander. Fiel nach der Prüfung eine der beiden
weg, sprang das Bild sichtbar um.

Seit 1.30.4 gilt überall **14 px**, auch in Web-Komponenten (Shadow-DOM). Was in einem schon unscharfen
Block liegt, bekommt keine zweite Unschärfe. Gemessen mit den Stilregeln selbst (Test in
`test/extra.mjs`): vorher 18 / 8 / 14 px und doppelt 8 + 18 px, jetzt 14 px und nie doppelt. Mit 14 px ist
auch große Schrift in Bildern nicht lesbar (Testbild mit eingebrannter Schlagzeile verglichen).

### Schlagwortprüfung: Texte schneller vorbereiten (1.30.4)

Profil der Rechenzeit (`tools/profil.mjs`, Feld „Gesamtzeit je Funktion“; 6 Nachrichtenseiten, alle
Vorschlagslisten an, 622 Begriffe): Ruhepol rechnet je Seitenaufruf rund 1,4 s im Hauptthread der
Seite, davon rund 300–340 ms für die Schlagwortprüfung. Der eigentliche Vergleich mit den Listen war
schon schnell (Nachschlagen im Verzeichnis, ca. 90 ms). Die meiste Zeit ging ins **Vorbereiten der
Texte**: Kleinschreibung, Umlaute vereinheitlichen, Akzente entfernen, in Wörter zerlegen – rund zehn
Umformungen hintereinander, und das für denselben Text oft mehrmals (vorsorglich beim Laden, dann
genau, für mehrere Listen, bei nachgeladenen Seitenteilen).

Seit 1.30.4:
- **Ein Durchgang** über den Text statt zehn Umformungen. Das Ergebnis ist Zeichen für Zeichen
  dasselbe: geprüft gegen die frühere Fassung an jedem einzelnen Unicode-Zeichen (allein, zwischen
  Buchstaben, an Bindestrichen), 300.000 Zufallstexten aus Sonderfällen und den 973 eingestuften echten
  Teasern (3,6 Mio. Texte, alle gleich). Seltene Texte mit nachträglich zusammengesetzten Zeichen
  (z. B. „o“ + Trema) gehen weiter über die frühere Fassung.
- **Kleiner Speicher** für schon vorbereitete Texte (höchstens rund 1 Mio. Zeichen, Texte bis 4000
  Zeichen).

Gemessen: 973 echte Teaser vorbereiten 10,1 ms → 3,7 ms (schon gesehene Texte 0,16 ms).
Auf den 6 Seiten (1.30.3 und 1.30.4 abwechselnd, je 3 Durchgänge) braucht die Schlagwortprüfung je
Seitenaufruf **302 → 170 ms** (auf jeder Seite weniger, z. B. kurier.at 439 → 193 ms, derStandard
390 → 244 ms). Die gesamte Rechenzeit der Erweiterung sinkt im Mittel 1360 → 1272 ms. Die
einzelnen Seitenaufrufe schwanken um ±200 ms, weil sich die Seiten ändern. Sichtbar wird das nicht
direkt, die Seite bleibt beim Laden aber etwas flüssiger.

### Bilder warten kürzer auf die KI (1.30.5)

Seit 1.29.3 wird ein Bild ohne Treffer erst freigegeben, wenn auch die KI über seinen Teaser entschieden
hat (siehe „Kein kurzes Aufblitzen“). Gemessen mit Zeitmesspunkten in einem Messstand
(`tools/vergleich.mjs` sammelt Konsolenzeilen „SFDIAG“; 6 Nachrichtenseiten, je 2–3 Durchgänge): Die Zeit
ging fast nie in die KI-Rechnung für den Teaser selbst (Median 0,1 s), sondern ins **Warten in der
Schlange**. Jede Seite schickte immer nur eine KI-Anfrage gleichzeitig. Lief gerade ein großes Paket
(bis 24 Teaser weiter unten), wartete der Teaser des fertig gelesenen Bildes, bis es zurück war, auf
kurier.at bis 2,5 s.

Seit 1.30.5:
- Ein Teaser, auf den ein fertig geprüftes Bild wartet, geht **sofort mit Vorrang** los, auch wenn
  gerade eine andere Anfrage läuft (höchstens eine ohne und eine mit Vorrang gleichzeitig). Bilder,
  die kurz nacheinander fertig werden, gehen gesammelt in einer Anfrage (30 ms sammeln). Einzeln
  geschickt waren es auf krone.at so viele kleine Anfragen, dass es langsamer wurde.
- Im Hintergrund kommt eine vorrangige Anfrage **zwischen zwei Teilpaketen** einer großen Anfrage dran,
  nicht erst an deren Ende (Test in `test/semantik.mjs`).

Gemessen (1.30.4 und 1.30.5 abwechselnd, 6 Seiten × 3 Durchgänge):

| | 1.30.4 | 1.30.5 |
|---|---|---|
| alle Bilder, die auf die KI warten: Wartezeit (Median) | 1,04 s | 0,50 s |
| … davon bis zur Grenze von 8 s gewartet | 39 | 1 |
| … davon Zeit in der Schlange (Median) | 0,47 s | 0,15 s |
| sichtbare Bilder: Wartezeit auf die KI (Median) | 0,15 s | 0,11 s |
| sichtbare harmlose Bilder unscharf (Median) | 0,76 s | 0,72 s |

Am meisten bringt es bei Bildern weiter unten auf der Seite, die beim Scrollen ins Bild kommen. Beim
Öffnen sichtbare Bilder warteten in diesen Messungen ohnehin nur kurz auf die KI (0,1–0,15 s). Ein
Durchgang mit derselben Änderung ohne Sammeln und ohne die Hintergrund-Änderung brachte weniger
(Wartezeit 0,54 → 0,49 s, Bilder 0,69 → 0,68 s). Die einzelnen Seiten schwanken stark.

### Winzige Werbe-Rahmen: erst starten, wenn sie sichtbar werden (1.30.6)

Ruhepol läuft in jedem eingebetteten Rahmen einer Seite mit (`all_frames`), damit auch eingebettete
Ticker, Videos und Beiträge gefiltert werden. Gezählt auf 6 Nachrichtenseiten (je 2 Aufrufe): Auf orf.at,
kurier, krone, heute und nachrichten.at sind es 2–4 Rahmen, auf **derStandard 30–45**, davon 20–37
winzig (unter 50 Bildpunkten, Werbe- und Zählrahmen). Das Einrichten in den Rahmen kostete dort
**0,7–0,9 s Rechenzeit je Seitenaufruf** (Hauptseite: 0,015 s), davon 0,6–0,8 s in den winzigen.
Diese Zeit fällt in eigenen Prozessen an; die bisherigen Profile der Hauptseite sahen sie nicht.

Seit 1.30.6 richtet sich Ruhepol in einem winzigen Rahmen erst ein, wenn er sichtbar groß wird (das
Ereignis kommt vor dem Zeichnen, es blitzt also nichts auf). Test in `test/extra.mjs`
(`test/site/rahmen.html`). Gemessen auf derStandard: Einrichten in Rahmen 0,7–0,9 s → 0,14–0,21 s je
Seitenaufruf. Sichtbar schneller wird dadurch nichts (Gesamtvergleich auf 4 Seiten × 4 Durchgänge:
Bilder 0,52 s vorher wie nachher, Blockierzeit im Rauschen), der Rechner hat aber weniger zu tun.

**Gemessen und nicht eingebaut:** 3 statt 2 Texterkennungs-Helfer auf 4 Kernen (6 Seiten × 3 Durchgänge,
abwechselnd): Bilder 0,67 → 0,71 s, KI 0,52 → 0,75 s (Median). Der dritte Helfer nimmt der KI Rechenzeit
weg; es bleibt bei einem Helfer je zwei Kernen.

**Gemessen und nicht eingebaut:** Bilder aus fremden Rahmen nachrangig lesen. Auf derStandard
schickten Werberahmen 11 Bilder zur Texterkennung, die Seite selbst 6–7. Mit Vorrang für die
Seitenbilder (5 Durchgänge) blieben sichtbare Bilder trotzdem gleich lange unscharf (0,29 / 0,28 s).

### Wohin die Zeit bis zum Scharfwerden geht (1.30.7)

Aufgeschlüsselt mit Zeitmesspunkten (Messstand, `tools/vergleich.mjs` mit „SFDIAG“; 6 Seiten × 3
Durchgänge, 99 sichtbare, neu gelesene Bilder, Median ab „Bild geladen, Prüfung vorgemerkt“):

| Abschnitt | Zeit |
|---|---|
| bis der Browser „sichtbar“ meldet | 0,05 s |
| Texterkennung angestoßen → Ergebnis da | 0,33 s |
| … davon die Erkennung selbst (inkl. Warten auf einen freien Helfer) | 0,26 s |
| Ergebnis → scharf (u. a. Warten auf die KI) | 0,06 s |
| zusammen | 0,56 s |

Die frühere Vermutung, die späte Sichtbarkeitsmeldung koste 0,5–0,6 s, stimmt nicht mehr (0,05 s);
die Zeit liegt in der Texterkennung selbst. Ein Bild „auf Verdacht“ früher zu lesen, bringt deshalb
nichts.

**Geändert in 1.30.7:** Das Ergebnis einer Bildprüfung ging erst zurück, wenn es im Cache gespeichert
war. Das erste Speichern nach jedem Aufwachen des Hintergrunds (Chrome legt ihn nach 30 s Ruhe schlafen)
las dafür den ganzen Speicher, auch die bis zu 6000 KI-Vektoren. Jetzt kommt das Ergebnis sofort, gespeichert
wird danach, und gelesen werden nur die OCR-Einträge (`getKeys`). Gemessen mit einem Speicher wie nach
langer Nutzung (6000 Vektoren, 2000 OCR-Ergebnisse): 130–315 ms → 25–38 ms beim ersten Bild nach dem
Aufwachen. Im Gesamtvergleich mit dem jungen Testprofil ist es kaum zu sehen (Erkennung angestoßen →
Ergebnis 331 → 315 ms; Bilder 0,57 / 0,59 s, im Rauschen). Test in `test/extra.mjs` (langsamer Speicher
nachgestellt: vorher 3,1 s bis zur Antwort).

### Weniger Neuvermessen der Seite (1.30.8)

Profil des Hauptthreads (`tools/profil.mjs`, 6 Seiten): Zwei Stellen zwangen den Browser, die halb
geladene Seite sofort neu zu vermessen.
- **Bildgröße:** Für jedes neue Bild fragte Ruhepol sofort die angezeigte Größe ab, um Symbole und
  Logos auszusortieren (rund 100 ms je Seitenaufruf). Jetzt wird das entschieden, wenn der Browser
  meldet, dass das Bild in die Nähe des sichtbaren Bereichs kommt (`IntersectionObserver`). Die Lage
  liefert er dabei ohne Neuvermessung mit. Vorab heruntergeladen wird nur, was nicht schon von Haus aus
  kleiner als die Mindestgröße ist.
- **Rahmen-Größe (seit 1.30.6):** Die Abfrage der Fenstergröße beim Start eines Rahmens zwang die
  Hauptseite zum Neuvermessen (45 ms). Jetzt meldet ein `ResizeObserver` die Größe nach dem ohnehin
  fälligen Vermessen.

Gemessen (1.30.7 und 1.30.8 abwechselnd, 6 Seiten × 3 Durchgänge): Rechenzeit der Erweiterung im
Hauptthread je Seitenaufruf **1138 → 975 ms** (derStandard 1608 → 1227 ms, krone 1226 → 953 ms, heute
1007 → 866 ms, kurier 1582 → 1416 ms, nachrichten.at 1029 → 1032 ms, orf.at 374 → 359 ms). Test in
`test/extra.mjs` (`test/site/bilder-viele.html`): 150 nachgeladene Bilder, Layouts der Seite
115–121 → 50–60.

### Gesamtvergleich 1.30.2 → 1.30.8

Nach den Änderungen 1.30.3–1.30.8 (`tools/vergleich.mjs`, 6 Seiten × 3 Durchgänge, Stände abwechselnd,
wie ein erster Besuch, KI mit Gegenprüfung und „gute Nachrichten“ an, Testrechner mit 4 Kernen):

| Seite | Bilder unscharf 1.30.2 | 1.30.8 |
|---|---|---|
| orf.at | 0,96 s | 0,56 s |
| derstandard.at | 0,60 s | 0,29 s |
| kurier.at | 3,46 s | 0,51 s |
| krone.at | 2,40 s | 0,49 s |
| heute.at | 1,55 s | 0,76 s |
| nachrichten.at | 1,00 s | 0,58 s |
| **alle (Median)** | **1,00 s** | **0,51 s** |

KI erkennt sichtbare Teaser 0,70 → 0,68 s (unverändert; je Seite 0–5 Treffer, nachrichten.at 0,71 →
1,03 s, kurier 4,61 → 1,40 s). Blockierzeit der Seite 474 → 403 ms. Keine schleichende Verlangsamung.

### Aufdeck-Protokoll (seit 1.30, standardmäßig aus)

Damit lässt sich Ruhepol an echten Fehlfällen verbessern, ohne dass du etwas beschreiben musst.
Eingeschaltet wird es unter **Einstellungen → Erweitert → Aufdeck-Protokoll führen**. Danach
schreibt Ruhepol im Hintergrund mit; Fragen gibt es keine.

- **Was festgehalten wird:**
  - **aufgedeckt:** du hast etwas angezeigt, wie (gedrückt, geklickt, „Will ich sehen“,
    Rechtsklick, Bild während der Prüfung) und ob danach 👍/👎 kam.
  - **automatisch:** Ruhepol hat selbst wieder aufgedeckt (KI-Gegenprüfung, Gemini Nano,
    gute Nachricht, bewusst geöffneter Artikel, Lernfilter), mit dem Wert, der entschieden hat.
    Gute Nachrichten, die gar nicht erst unscharf wurden (seit 1.31.3), stehen auch hier, mit
    `ohneUnscharf`.
  - **Stichprobe** (seit 1.31.6, eigener Schalter, standardmäßig aus): auf etwa jeder fünften Seite bis zu
    drei zufällige Teaser samt Entscheidung – einer, den Ruhepol sichtbar gelassen hat, einer, den der
    Bedeutungs-Filter unscharf gestellt hat, und einer mit Schlagwort-Treffer. Höchstens 12 am Tag und 300
    insgesamt. Siehe „Protokoll: Stichprobe, KI-Wert, Hinweise“.
  - **Hinweis** (seit 1.31.6): eine bewusst geöffnete Seite, auf der kein Artikelbereich erkannt wurde.
  - **spät unscharf:** ein Bild war schon scharf zu sehen und wurde erst danach unscharf, mit
    der Dauer.
  - **selbst ausgeblendet:** per Rechtsklick, also was Ruhepol übersehen hat.
  - **bewertet:** „Passt so“ / 👎 auf schon Unscharfes.
- **Pro Eintrag:** Zeit, Seite (Adresse ohne Parameter), Treffer und Liste, Grund, Text des
  Blocks (300 Zeichen), Rolle (Teaser, Artikel-Absatz, Navigation …), Entscheidungsverlauf mit
  Zeitpunkten (z. B. unscharf nach 0,4 s, Gegenprüfung nach 1,8 s), ein gekürzter Ausschnitt
  des Seitenaufbaus (Elternkette und HTML ohne Skripte, Stile und Link-Parameter, höchstens
  2500 Zeichen), Ruhepol-Version und die wichtigsten Einstellungen.
- **Zähler je Seite und Tag** (ohne Texte): Seitenaufrufe, Treffer nach Liste, aufgedeckt,
  automatisch, spät unscharf, selbst ausgeblendet.
- **Grenzen:** nur in diesem Chrome (`chrome.storage.local`), 30 Tage, höchstens 1000 Einträge,
  höchstens 40 automatische Einträge je Seitenaufruf. Nie automatisch verschickt. Alte Einträge
  werden auch dann gelöscht, wenn das Protokoll inzwischen aus ist (beim Chrome-Start).
- **Weitergeben:** „Protokoll exportieren“ erzeugt `ruhepol-protokoll-JJJJ-MM-TT.json` mit
  Einträgen, Zählern und den aktuellen Einstellungen. „Protokoll löschen“ leert es.

**Kosten, gemessen** (orf, derStandard, kurier, krone, nachrichten.at, Bedeutungs-Filter mit
Gegenprüfung und „gute Nachrichten“ an, Seite geladen und gescrollt):
- Zuerst wurde alles beim Unscharfstellen sofort erfasst. Das kostete auf derStandard bis zu
  16 ms am Stück und 140 ms je Seitenaufruf, vor allem durch Abfragen von Lage und Sichtbarkeit
  und durch den Seitenausschnitt.
- Jetzt wird beim Filtern nur das Nötigste festgehalten (höchstens 0,5 ms je Schritt, zusammen
  1–5 ms je Seite). Text, Ausschnitt, Liste und Sichtbarkeit werden in Leerlaufzeiten des
  Browsers ergänzt (7–61 ms je Seite, verteilt). Ausgeschaltet kostet es nichts.
- Größe: 0–14 Einträge je Startseite, rund 2 KB je Eintrag, volles Protokoll etwa 2–3 MB.

### Protokoll: Stichprobe, KI-Wert, Hinweise (1.31.6)

Das Aufdeck-Protokoll hielt nur fest, was wieder gezeigt wurde. Für die Auswertungen bis 1.31.5 fehlte
dreierlei; für 1.31.4 mussten deshalb eigens 3500 Teaser eines einzigen Tages gesammelt werden.

- **Stichprobe aller Entscheidungen** (Einstellungen → Erweitert, eigener Schalter unter dem Protokoll,
  standardmäßig aus). Was unscharf blieb, obwohl es harmlos war, und was sichtbar blieb, obwohl es
  belastend war, steht in keinem Aufdeck-Eintrag. Jetzt wird auf etwa jeder fünften Seite aus drei
  Schichten je ein zufälliger Teaser festgehalten: „sichtbar“ (der Bedeutungs-Filter hat ihn gelassen),
  „ki“ (er hat ihn unscharf gestellt) und „schlagwort“. Der Eintrag wird nach 60 s oder beim Verlassen der
  Seite geschrieben, mit dem Stand, den der Teaser dann hat (unscharf, Gegenprüfung, gute Nachricht, von dir
  aufgedeckt, sichtbar), dem Text, dem KI-Wert und der Zahl der Kandidaten seiner Schicht auf der Seite
  (zum Hochrechnen). Grenzen: 12 am Tag, 300 insgesamt, 30 Tage; die übrigen 1000 Einträge werden davon
  nicht verdrängt. Ohne die Beschränkung auf jede fünfte Seite waren die 12 des Tages schon nach vier
  Seitenaufrufen verbraucht (gemessen auf orf.at, derStandard, Kurier, OÖN) – es wären immer die ersten
  Seiten am Morgen gewesen.
- **KI-Wert und Schwelle.** Bei Treffern des Bedeutungs-Filters stehen jetzt der Wert und die Schwelle im
  Verlauf und unter `werte` (`ki`, `kiSchwelle`); bei der Gegenprüfung der Wert, mit dem wirklich
  entschieden wurde (Neutrales − Themen; bisher stand dort Neutrales − alle Anker), samt Schwelle.
- **Der Text, wie ihn das Modell bekam** (`kiText`: bis 600 Zeichen, bereinigt), bei allen Einträgen, über
  die das Sprachmodell geurteilt hat. Bisher gab es nur 300 Zeichen Rohtext; nachgerechnete Werte passten
  deshalb nur teilweise zu den protokollierten.
- **Gemini Nano:** im Verlauf, ob das Urteil aus dem Speicher kam (`ausSpeicher`).
- **Hinweis „Freigabe ohne Artikelbereich“:** Wird eine Seite über einen sichtbaren Teaser geöffnet und
  Ruhepol erkennt darauf keinen Artikel, bleibt alles gefiltert. Das steht jetzt im Protokoll (Adresse,
  Hauptüberschrift ja/nein, Bereich, Zahl der verlinkten Überschriften, Fließtext ja/nein) und als Zähler
  je Seite und Tag. Der Fehler aus 1.31.2 wäre so aufgefallen, ohne dass ihn jemand melden musste.

Der Export hat jetzt `version: 2`. Mit der Stichprobe enthält er auch Ausschnitte von Seiten, auf denen
Ruhepol nichts getan hat; er bleibt lokal und wird nur über „Protokoll exportieren“ weitergegeben.

Gemessen: Rechenzeit der Erweiterung im Hauptthread mit Protokoll (4 Seiten × 2 Aufrufe, `LOG=1
tools/profil.mjs`; im neuen Stand mit Stichprobe auf jeder Seite) 373 → 361 ms je Seitenaufruf, also kein
messbarer Unterschied; die Protokoll-Funktionen brauchen zusammen rund 10 ms. Probelauf auf vier echten
Seiten: 12 Stichproben-Einträge aus acht Seitenaufrufen, Protokoll danach 52 KB. Tests: `test/protokoll.mjs`
(Schalter aus → nichts, an → Schlagwort-Treffer mit Text; Hinweis mit Gründen), `test/semantik.mjs`
(sichtbar gelassener und von der KI unscharf gestellter Teaser mit Wert und Schwelle), `test/revlog.test.mjs`
(Grenzen).

### Daumen-Leiste: verdeckt nichts mehr, neu gestaltet (1.31.7)

Nach dem Aufdecken fragt eine kleine Leiste „Künftig anzeigen?“. Bei kurzen Textzeilen und kleinen Bildern lag
sie genau über dem, was man gerade aufgedeckt hatte – man konnte es nicht lesen.

- **Ursache:** Die Leiste wurde über dem Block platziert, bevor Frage und Knöpfe darin waren. Ihre Höhe wurde
  also mit fast 0 gemessen, und sie wuchs danach nach unten über den Block. Bei schmalen Blöcken brach sie
  zusätzlich in zwei Zeilen um.
- **Jetzt:** Platziert wird erst, wenn die Leiste gefüllt ist (noch vor dem nächsten gezeichneten Bild), und
  erneut, wenn sie ihre Größe ändert (Begründung aufgeklappt). Sie steht über dem Block; ist dort kein Platz,
  darunter. Sie ist mindestens so breit, dass alles in eine Zeile passt, und ragt nie aus dem Fenster.
- **Gestaltung:** weiße Karte mit runden Ecken und weichem Schatten, 38 px hoch. Statt Emoji (sehen je System
  anders aus, klein schlecht lesbar) eigene gezeichnete Symbole in runden Knöpfen: Daumen rauf färbt sich beim
  Überfahren grün, Daumen runter rot; ⓘ und × sind zurückhaltender und durch einen Strich abgesetzt. ⓘ klappt
  die Begründung als zweite Zeile auf **und wieder zu** (vorher verschwand der Knopf). Nach 👍 bestätigt ein
  grüner Haken „Gemerkt“. Die Leiste mit den Schlagwort-Vorschlägen sieht genauso aus; dunkles Farbschema und
  „weniger Bewegung“ des Systems werden beachtet.

Gemessen auf echten Seiten (orf.at, derstandard.at, kurier.at, nachrichten.at, heute.at, krone.at; kleine
unscharfe Blöcke bis 110 px Höhe aufgedeckt, Überlappung von Leiste und Block): 1.31.6 lag bei **20 von 20**
Blöcken über dem Inhalt und verdeckte 40–100 % der Blockhöhe (Median 60 %); jetzt **0 von 14**. Auf der
Testseite: Textzeile vorher ganz verdeckt (24 von 24 px), kleines Bild zu mehr als der Hälfte (56 px), jetzt 0 –
auch mit aufgeklappter Begründung. Test: `test/extra.mjs` („Daumen-Leiste … verdeckt den Inhalt nicht“,
Testseite `test/site/kurz.html`; prüft auch Höhe, gezeichnete Symbole und das Auf- und Zuklappen).

### Freigegebenes Bild blieb unscharf und ließ sich nicht aufdecken (1.31.8)

Gemeldet an der Seite eines Hilfsvereins: Unten steht ein einziges Bild mit den Logos aller Partner. Es war
unscharf, und Gedrückthalten zeigte es nicht.

- **Warum unscharf:** Ruhepol liest die Schrift im Bild. In einem der Logos steht ein Wort aus der Liste „Klima“
  (der Name eines Ministeriums). Das ist ein gewöhnlicher Schrift-Treffer.
- **Warum nicht aufdeckbar:** Die Gegenprüfung sah den gelesenen Text als Grenzfall, die zweite Meinung (Chromes
  Modell) gab ihn als harmlos frei. Der Rahmen um das Bild wurde damit wieder gezeigt – das Bild selbst behielt aber
  den Zustand „Treffer“ und blieb dadurch unscharf. Weil kein unscharfer Block mehr darum lag, hing nirgends
  mehr das Aufdecken. Betroffen war jede Freigabe eines Schrift-Treffers (Gegenprüfung, zweite Meinung, gute
  Nachricht); bei Treffern im Text oder in der Bildbeschreibung trat es nicht auf.
- **Jetzt:** Wird ein Block freigegeben, werden seine Bilder mit Schrift-Treffer ebenfalls scharf. Zusätzlich
  lässt sich ein Bild im Zustand „Treffer“ ohne unscharfen Block immer durch Gedrückthalten zeigen (Sicherung,
  falls so ein Zustand noch einmal auf anderem Weg entsteht).

Gemessen auf der gemeldeten Seite mit den Einstellungen des Nutzers (die zweite Meinung durch ein Ersatzmodell
gespielt, das „harmlos“ urteilt – Chromes Modell läuft in der Testumgebung nicht): 1.31.7 Bild nach dem Urteil
unscharf, nach 2,6 s Gedrückthalten weiter unscharf; jetzt nach dem Urteil scharf. Ohne zweite Meinung bleibt das
Bild in beiden Ständen unscharf und lässt sich aufdecken. Häufigkeit: Im Aufdeck-Protokoll des Nutzers waren
2 von 907 automatischen Freigaben Schrift-Treffer – selten, aber jedes Mal ein Bild, das nicht mehr sichtbar zu
machen war. Test: `test/nano.mjs` („Bild mit Schrift-Treffer, das die zweite Meinung freigibt …“, Testseite
`test/site/nano-bild.html`, Bild `test/fixtures/ocr-grenzfall.png`).

### Synchronisieren zwischen Rechnern

- **Einstellungen** liegen in `chrome.storage.sync`.
- **Bewertungen:** Die neuesten (Text auf 280 Zeichen gekürzt, je nach Länge einige hundert)
  werden zusätzlich dort gespiegelt. Gelernt wird auf jedem Rechner lokal aus den
  zusammengeführten Bewertungen. Gelöschte Bewertungen und „Zurücksetzen“ werden mit
  abgeglichen.
- **Voraussetzungen:**
  - Auf jedem Rechner (Windows, Mac, Linux) ist die Erweiterung aus diesem Ordner geladen,
    dank fester Kennung überall dieselbe.
  - Chrome ist mit demselben Google-Konto angemeldet.
  - Die Synchronisierung ist eingeschaltet (`chrome://settings/syncSetup` →
    „Synchronisierung verwalten“ → **Erweiterungen** an).
- **Andere Browser:** Bei Edge, Brave und anderen Chromium-Browsern läuft der Abgleich über
  deren eigenes Konto. Der Austausch zwischen verschiedenen Browsern geht nur per
  Export/Import.

**iPhone/iPad:** Chrome auf iOS unterstützt keine Erweiterungen. Möglich wäre nur eine
Safari-Erweiterung. Die muss mit Xcode auf einem Mac als App gebaut werden, und Safari kennt
kein Offscreen Document, die OCR müsste also umgebaut werden. Einstellungen und Bewertungen
lassen sich dort nicht über Chrome synchronisieren, sondern nur per Export/Import (oder
später über iCloud).

## So funktioniert es

**Text**: Textknoten der Seite sowie `alt`, `title`, `aria-label` und `figcaption` werden
geprüft. Bei einem Treffer wird der umgebende Inhaltsblock ausgeblendet:
1. das nächste `article`, `li` oder `figure`;
2. sonst ein Teaser-Container, also der größte Vorfahre mit nur einer Überschrift und
   wenigen Links (so sind z. B. die `div`-Meldungen auf orf.at aufgebaut);
3. sonst `section` oder `a`.

Nie ausgeblendet werden `body`, `main`, Elemente mit `role="main"`/`role="feed"`, Blöcke
mit vier oder mehr Beiträgen und Blöcke etwa so groß wie das Fenster. Ein
`MutationObserver` erfasst nachgeladene Inhalte. Die Arbeit wird gebündelt und in kleinen
Häppchen per `requestIdleCallback` erledigt, damit die Seite nicht ruckelt.

**Bilder**:
1. Jedes neue Bild wird beim Einfügen per CSS unscharf gestellt. Das gilt auch bei
   Lazy Loading: Änderungen an `src`/`srcset` und `load`-Ereignisse werden beobachtet,
   verwendet wird `currentSrc`.
2. **Vorauswahl**: Zuerst werden alt-Text, Titel und Bildunterschrift geprüft, noch bevor
   das Bild geladen ist. Steht das Schlagwort schon dort oder im Teaser-Text daneben, wird
   der Block sofort ausgeblendet und das Bild gar nicht erst per OCR gelesen.
   Schlagwortlisten von Agenturfotos („Geld, Münzen, Eurokrise, Finanzkrise, …“, ab sechs
   kurzen Einträgen) zählen nicht: Sie beschreiben das Symbolbild, nicht die Meldung.
3. Bilder unter der Mindestgröße (Symbole, Logos) werden sofort wieder scharf.
4. Sonst lädt der Service Worker das Bild per `fetch`. Dank `host_permissions` gibt es
   dabei keine CORS-Probleme mit fremden Bild-Domains. Das Bild geht an ein Offscreen
   Document, weil Service Worker keine Web Worker starten können. Dort wird es skaliert
   (lange Seite höchstens 1200 px, nur Bilder unter 500 px werden bis 2-fach vergrößert),
   als unkomprimiertes PPM an tesseract.js übergeben und gelesen (Deutsch + Englisch).
   Das Format ist wichtig für das Tempo: Übergibt man tesseract.js ein Canvas, wandelt es dieses
   per `canvas.toBlob()` um – das dauert im Offscreen Document jedes Mal genau 1 Sekunde.
   Ein BMP (bis 1.30.2) schickt tesseract.js durch einen langsamen Umweg in JavaScript, der die
   Hälfte der Zeit kostete (siehe „Bilder doppelt so schnell gelesen“).
5. Die Worker (je zweiter Prozessorkern einer, 2 bis 4) werden einmal erzeugt und
   wiederverwendet. Herunterladen läuft parallel zur Texterkennung. Geprüft wird
   vorausschauend, sobald ein Bild bis auf 1200 px an den sichtbaren Bereich herankommt.
   Gemessen auf orf.at beim Durchscrollen (erster Besuch): Bilder bleiben nach dem
   Sichtbarwerden im Median 1,1 s unscharf (vorher 7 s), höchstens 2 s (vorher 15 s);
   beim zweiten Besuch meist gar nicht (Cache).

   Seit 1.21 beim Öffnen einer Seite zusätzlich:
   - **Vorab laden:** Sobald ein Bild zur Prüfung vorgemerkt ist, lädt der Service Worker es
     schon herunter. Die Texterkennung startet erst, wenn es sichtbar ist, und diese Meldung
     kommt beim Laden einer Seite spät (rund 0,5 bis 0,6 s).
   - **Nicht mehr auf den ganzen Textscan warten:** Der Teaser-Text ist dank der Sofort-Prüfung
     schon bekannt. Gewartet wird nur noch bei vorsorglich unscharfen Teasern.

   Gemessen auf orf.at beim Öffnen (erster Besuch, je drei Läufe, sichtbare Bilder): Bild
   laden 0,7 s → 0,08 s. Unscharf im Median 1,32 s → 1,18 s, höchstens 1,78 s → 1,51 s. Den Rest
   bestimmt die Texterkennung selbst; auf dem Testrechner sind das rund 0,6 s je Bild, auf
   schnelleren Rechnern weniger. Eine Texterkennung „auf Verdacht“ vor dem Sichtbarwerden
   brachte nichts Messbares und ist nicht eingebaut.
   Ebenso nichts Messbares brachte es, die Texterkennung beim Seitenstart vorzuwärmen
   (Worker laden, bevor das erste Bild kommt). Nach einem Kaltstart blieben die Bilder auf
   orf.at, derStandard und kurier gleich lange unscharf (je zwei Läufe, Unterschiede im
   Rauschen). Der Kaltstart der Worker kostet nur rund 0,2 s und läuft ohnehin parallel zum
   Laden der Bilder.
6. Übernommen werden nur Wörter, bei denen Tesseract ziemlich sicher ist (Sicherheit ≥ 70,
   überwiegend Buchstaben). Fotos ohne Schrift – Rasen, Laub, Stoff – liefern sonst
   Buchstabensalat, der die Schlagwort- und KI-Prüfung in die Irre führt.
   Lazy-Loading-Platzhalter (1×1-GIFs) werden nicht gelesen.
7. Der erkannte Text wird pro Bild-URL in `chrome.storage.local` gecacht (höchstens 2000
   Einträge, die ältesten werden zuerst gelöscht). Weil der Text gespeichert wird und nicht
   nur „Treffer ja/nein“, braucht eine geänderte Schlagwortliste keinen neuen OCR-Lauf.
8. Bei einem Treffer wird der Block ausgeblendet, sonst wird das Bild wieder scharf. Ein Bild,
   das noch geprüft wird, lässt sich per Gedrückthalten sofort aufdecken.
9. **CSS-Hintergrundbilder** (`background-image`) und **Video-Vorschaubilder**
   (`<video poster>`) werden genauso per OCR geprüft und währenddessen unscharf gestellt.
   Erfasst werden Elemente wie `div`, `a`, `span`, `figure`, `li`, `article`, `section`.
   Die Prüfung läuft in einer eigenen Warteschlange nur in echter Leerlaufzeit, weil das
   Auslesen der Stile sonst das Laden bremsen würde. Seitenhintergründe in Fenstergröße
   werden ausgelassen.
10. **Shadow-DOM**: Offene Shadow-Roots (Web-Komponenten) werden gefunden, beobachtet und
   mit eigenen Regeln versehen, sodass Text, Bilder und Nachgeladenes darin genauso
   gefiltert werden. Viele Seiten legen Shadow-Roots erst nachträglich an (MSN: bis zu sieben
   Ebenen tief), und dafür meldet der Browser keine Änderung. Ein kleines Skript in der Seite
   (`shadow-hook.js`, läuft vor den Skripten der Seite) meldet deshalb jeden neuen offenen
   Shadow-Root. Kurz nach dem Laden folgt noch ein Ersatz-Durchgang. Ob etwas schon in einem
   unscharfen Block liegt, wird über Shadow-Grenzen hinweg geprüft, sodass jede Meldung nur
   einmal markiert wird. Gemessen auf msn.com/de-at: vorher 0 Meldungen unscharf, jetzt 20.

## Grenzen

- **Rechenzeit**: OCR braucht je nach Bild und Rechner etwa 0,3–2 s pro Bild. Auf
  bildlastigen Seiten bleiben Bilder deshalb kurz unscharf. Bereits gelesene Bilder kommen
  aus dem Cache.
- **Speicher**: Die beiden OCR-Worker belegen zusammen grob 100–200 MB, solange sie
  arbeiten. Nach 5 Minuten ohne Arbeit werden sie beendet.
- **Nicht erfasst**: `<canvas>`, laufende Videos (nur das Vorschaubild), in `<svg>`
  gezeichnete Schrift, geschlossene Shadow-Roots sowie Hintergrundbilder auf
  Pseudo-Elementen (`::before`/`::after`).
- **Hintergrundbilder kurz sichtbar**: Anders als `<img>` werden CSS-Hintergrundbilder
  erst im Leerlauf erkannt und können daher kurz scharf zu sehen sein, bevor sie unscharf
  werden.
- **Gesperrte Bereiche**: Baut eine Seite ihr Layout um (neue Klassen oder ids), passt die
  Regel nicht mehr. Dann den Bereich einfach neu sperren.
- **OCR-Fehler**: Stark stilisierte, sehr kleine, gedrehte oder schräge Schrift wird oft
  nicht oder falsch erkannt. Der unscharfe Abgleich hilft bei einzelnen Buchstabenfehlern.
- **Fehltreffer**: Wortlisten sind nie perfekt. „Tote“ trifft auch „Die Toten Hosen“,
  „Drama“ auch Theaterkritiken. Einzelne Listen abwählen oder Begriffe in die eigene Liste
  kopieren und anpassen.
- **Bildquellen mit Schutz**: Manche Server liefern Bilder nur mit passendem `Referer`
  oder Cookies aus. Solche Bilder kann die Erweiterung nicht laden; dann greift die
  Einstellung für Fehler (Standard: scharf stellen).
- **Layout**: Die Erkennung des Inhaltsblocks ist eine Heuristik. Auf ungewöhnlich
  aufgebauten Seiten verschwindet manchmal zu wenig (nur die Überschrift) oder ein
  größerer Block.
- **Blitzer**: Die Einstellungen werden asynchron geladen. Sehr früh gezeichnete Bilder
  können deshalb für wenige Millisekunden scharf zu sehen sein.

## Entwicklung und Tests

```bash
npm install
npm run setup        # vendor/ und Sprachdaten
npm test             # Unit-Tests (Abgleich, Listen, Lernmodell, Bedeutungs-Logik) + Playwright-Tests
                     # (Testseite, Lernfilter, Hintergrundbilder/Shadow-DOM/Gedrückthalten/Bereiche,
                     #  Bedeutungs-Filter mit Testmodell, Wünsche und Chrome-Modell mit Ersatzmodell,
                     #  Aufdeck-Protokoll)
npm run test:orf     # Praxistest gegen https://orf.at (braucht Internet; HEADED=1 für sichtbares Fenster)
tools/zip.sh         # ZIP zum Verteilen → dist/
tools/versionen.sh 1.21.0 aktuell                       # Stände zum Vergleichen → .vergleich/
VERS=1.21.0,aktuell node tools/vergleich.mjs <Seiten>   # Gesamtvergleich auf echten Seiten
VERS=1.21.0,aktuell node tools/profil.mjs <Seiten>      # Rechenzeit im Hauptthread (Profiler)
node tools/bilder-sammeln.mjs <Seiten>                   # echte Bilder samt OCR-Text → .vergleich/bilder/
node tools/bilder-vorstufe.mjs deu+eng                  # Tesseract-Zeiten je Bild; Auswertung: tools/vorstufe-auswerten.js
node tools/teaser-sammeln.mjs <Seiten>                   # frische Teaser, wie Ruhepol sie der KI vorlegt → .vergleich/modelle/
node tools/modelle-vergleich.mjs e5 granite …            # Sprachmodelle an denselben Aufgaben vergleichen (+ modelle-streuung, modelle-zeit)
node tools/beispiele-alter.mjs                           # helfen echte Teaser als Beispiele über den Tag hinaus?
node tools/listen-vergleich.mjs HEAD --texte             # Vorschlagslisten: früherer Stand gegen Arbeitsstand an eingestuften Teasern
VERS=1.31.3,aktuell node tools/ki-vergleich.mjs         # Bedeutungs-Filter je Stand: erkannt, durchgerutscht, Fehltreffer
node tools/artikel-bereich.mjs <Übersichtsseiten>        # was als „Artikel“ gilt (bewusst geöffnete Artikel), alte/neue Regel
VERS=1.31.1,aktuell node tools/freigabe.mjs <Artikel>   # was in freigegebenen Artikeln trotzdem unscharf ist
VERS=1.31.2,aktuell node tools/wechsel.mjs <Seiten>     # sichtbarer Wechsel unscharf → als gute Nachricht wieder scharf
```

Arbeitsregeln für Claude-Sitzungen stehen in `CLAUDE.md`.

Der Playwright-Test startet zwei lokale Server: die Testseite auf `127.0.0.1` und die
Bilder auf `localhost` als fremde Domain. Geprüft werden:
- normaler Text-Teaser
- Bild mit Schlagwort im alt-Attribut
- Bild mit eingebrannter deutscher Schrift (selbst erzeugt mit `test/make-images.mjs`)
- Kontrollbild ohne Treffer
- kleines Symbol
- nachgeladener Text und nachgeladenes Lazy-Bild
- orf.at-artiger `div`-Aufbau
- alle drei Darstellungsarten
- Zähler im Popup
- Cache
- Fehlerfälle
- Vorschlagslisten
- Lasttest mit 4000 Listeneinträgen, bei dem die Erweiterung keine langen Tasks erzeugt

`npm run test:orf` gibt die ausgeblendeten Blöcke, den Bildstatus und lange Tasks aus und
legt Screenshots in `test-results/` ab.

### Aufbau

```
extension/
  manifest.json      MV3-Manifest
  background.js      Service Worker: Bild-fetch, OCR-Warteschlange, Cache, Zähler
  offscreen.html/js  tesseract.js-Worker (Offscreen Document, reason WORKERS)
  content.js/.css    Text- und Bildfilter auf der Seite
  popup.html/js      Popup
  options.html/js    Einstellungsseite
  lib/match.js       Abgleich (Normalisierung, Platzhalter, Levenshtein)
  lib/presets.js     Vorschlagslisten
  lib/onboarding.js  Kennenlernen: Beispiel-Schlagzeilen, Auswahl daraus ableiten
  kennenlernen.html/js  Kennenlernen-Seite (öffnet sich bei der Installation)
  lib/learn.js       Lernfilter (Naive Bayes)
  lib/semantic.js    Bedeutungs-Filter: Entscheidung, Schwellen, Vektor-Speicherung
  semantic.js        Sprachmodell im Offscreen Document (transformers.js)
  lib/nano.js        Chromes eingebautes Modell (Gemini Nano): Assistent, zweite Meinung
  shadow-hook.js     meldet nachträglich angelegte Shadow-Roots (läuft in der Seite)
  lib/settings.js    Einstellungen und Seitenregeln
  lib/revlog.js      Aufdeck-Protokoll: Speichern, Grenzen, Zähler
  vendor/            wird von „npm run setup“ erzeugt (nicht im Git)
scripts/             Build, Sprachdaten, Symbole
tools/               ZIP bauen, ältere Stände holen, Gesamtvergleich, Profiler
test/                Unit-Tests, Playwright-Test, Testseite, Testbilder
```

## Drittanbieter

- tesseract.js und tesseract.js-core: Apache-2.0
- Sprachdaten `tessdata_fast`: Apache-2.0
- transformers.js: Apache-2.0
- onnxruntime-web: MIT
- Sprachmodell `multilingual-e5-small` (intfloat, ONNX-Fassung von Xenova): MIT

Die Lizenztexte der Bibliotheken werden nach `extension/vendor/` kopiert.
