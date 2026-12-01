/*
 * Vorschlagslisten (vorwiegend negative Themen), nach Kategorien.
 *
 * Schreibweise:
 *   Wort      ganzes Wort (Groß/klein und Umlaute egal: „Unfälle“ = „Unfaelle“)
 *   Wort*     Wortanfang  („Klimawandel*“ findet „Klimawandels“, „Klimawandelfolgen“)
 *   *wort     Wortende    („*krieg“ findet „Ukrainekrieg“, „Bürgerkrieg“)
 *   *wort*    Wortteil
 *   A B       Wortfolge („künstliche Intelligenz“); Platzhalter gehen auch je Wort.
 *
 * Bindestriche trennen Wörter: „KI-Modell“ enthält das Wort „KI“, „Ukraine-Krieg“ das Wort „Krieg“.
 * Bewusst weggelassen sind Begriffe mit vielen Fehltreffern, z. B. „Klima*“ (Klimaanlage,
 * Klimaticket), „Krebs“ (Sternzeichen), „Bombe*“ (Bombenstimmung), „Angriff“ (Sport).
 */
(function (root) {
  'use strict';

  const PRESETS = [
    {
      id: 'ki',
      // Beschreibung für den Bedeutungs-Filter (Stufe 2): wird als Themen-Anker eingebettet.
      about: 'Künstliche Intelligenz, KI-Modelle, ChatGPT und Chatbots, Algorithmen ersetzen Menschen. Artificial intelligence, AI models, chatbots.',
      name: 'Künstliche Intelligenz',
      terms: [
        'KI', 'AI', 'künstliche Intelligenz', 'künstlicher Intelligenz', 'artificial intelligence',
        'ChatGPT', 'OpenAI', 'GPT', 'Chatbot*', 'Deepfake*', 'Sprachmodell*', 'LLM', 'LLMs',
        'Midjourney', 'maschinelles Lernen', 'machine learning', 'Deep Learning',
        'neuronale* Netz*', 'generative* KI', 'Superintelligenz', 'AGI',
      ],
    },
    {
      id: 'klima',
      about: 'Klimawandel, Erderwärmung und Klimakrise: Gletscher schmelzen, Hitze und Dürre, CO2-Emissionen, steigender Meeresspiegel. Climate change, global warming.',
      name: 'Klimawandel',
      terms: [
        'Klimawandel*', 'Klimakrise*', 'Klimakatastrophe*', 'Klimaerwärmung', 'Erderwärmung',
        'globale* Erwärmung', 'Klimaschutz*', 'Klimaziel*', 'Klimagipfel*', 'Klimakonferenz*',
        'Klimapolitik', 'Klimaaktivist*', 'Klimakleber*', 'Klimaprotest*', 'Klimaforsch*',
        'klimaneutral*', 'Klimaneutralität', 'Klimarat', 'Klimabonus', 'Klimaflüchtling*',
        'Letzte Generation', 'Fridays for Future', 'CO2', 'Treibhausgas*', 'Treibhauseffekt',
        'Emissionen', 'Kipppunkt*', 'Gletscherschmelze', 'Meeresspiegel*', 'Pariser Klimaabkommen',
      ],
    },
    {
      id: 'krieg',
      about: 'Krieg, Soldaten und Panzer an der Front, Raketen und Luftangriffe, Bombardierung, zerstörte Städte, Kriegsopfer. War, military attack, missiles.',
      name: 'Krieg und Militär',
      terms: [
        'Krieg', '*krieg', '*kriege', '*krieges', 'kriegs*', 'Luftangriff*',
        'Raketenangriff*', 'Drohnenangriff*', 'Drohnenattacke*', 'Drohnenschlag*', 'Kampfdrohne*', 'Drohne getroffen', 'Drohnen getroffen', 'von Geschossen getroffen', 'ballistische Rakete*', 'Rakete abgefeuert', 'Raketen abgefeuert', 'Marschflugkörper*', 'Raketenbeschuss', 'Beschuss', 'Bombardement*',
        'Bombardierung*', 'Bombenangriff*', 'Invasion', 'Militäroffensive*', 'Gegenoffensive*',
        'Militärschlag', 'Waffenstillstand*', 'Waffenruhe', 'Kampfhandlungen', 'Frontlinie*', 'an der Front',
        'Truppen', 'Soldaten', 'Gefechte', 'Genozid', 'Völkermord', 'Gaza*', 'Hamas', 'Hisbollah',
        'Huthi*', 'Atomwaffe*', 'Atomkrieg*', 'Mobilmachung', 'Wehrpflicht', 'Gleitbombe*',
        // Angriffe mit Herkunftsangabe („Tote nach russischen Angriffen“); genaue Formen, damit
        // „russische Angriffslust“ im Sport nicht trifft
        ...['russisch', 'ukrainisch', 'israelisch', 'iranisch'].flatMap((a) =>
          [`${a}e Angriffe`, `${a}en Angriffen`, `${a}en Angriff`, `${a}er Angriff`, `${a}em Angriff`]),
        // „Angriff auf“ + Ziel, das nur im Krieg angegriffen wird („Nächster Angriff auf Flughafen
        // Riad“, orf.at). „Angriff“ allein trifft nicht: „Angriff auf die Tabellenspitze“ (Sport).
        // (Artikel dazwischen erlaubt der Abgleich: „Angriff auf den Flughafen“.)
        ...['Angriff', 'Angriffe', 'Angriffen', 'Attacke', 'Attacken'].flatMap((h) =>
          ['Flughafen*', 'Hafen', 'Hafenstadt', 'Krankenhaus*', 'Krankenhäuser*', 'Klinik', 'Kliniken', 'Spital', 'Spitäler',
            'Schule', 'Schulen', 'Kraftwerk*', 'Atomkraftwerk*', 'Raffinerie*', 'Ölanlage*', 'Botschaft', 'Wohnhaus', 'Wohnhäuser',
            'Wohnblock', 'Wohngebiet*', 'Zivilist*', 'Konvoi*', 'Hilfskonvoi*', 'Tanker', 'Öltanker', 'Frachter', 'Frachtschiff*',
            'Militärbasis', 'Stützpunkt*', 'Militärstützpunkt*', 'Kaserne', 'Flüchtlingslager', 'Energieinfrastruktur',
            'Stromnetz', 'Kyjiw', 'Kiew', 'Charkiw', 'Odessa', 'Israel', 'Iran', 'Riad', 'Teheran', 'Tel Aviv', 'Beirut']
            .map((z) => `${h} auf ${z}`)),
      ],
    },
    {
      id: 'terror',
      about: 'Terroranschlag, Attentat, Amoklauf, Geiselnahme, Schüsse und Explosion, Extremisten. Terror attack, shooting, extremists.',
      name: 'Terror und Gewalt',
      terms: [
        'Terror*', 'Anschlag', 'Anschlags', 'Anschläge*', 'Terroranschlag*', 'Bombenanschlag*',
        'Attentat*', 'Attentäter*', 'Amok*', 'Geiselnahme*', 'Geiseln', 'Islamist*', 'Dschihad*',
        'Extremist*', 'Rechtsextrem*', 'Linksextrem*', 'Messerangriff*', 'Messerattacke*',
        'Schießerei*', 'Schüsse auf', 'Schüsse gefallen', 'Schüsse abgegeben', 'Schüsse abgefeuert',
        'Schusswechsel', 'Schussverletzung*', 'erschossen', 'angeschossen', 'niedergeschossen', 'Schusswaffe*', 'Massaker*', 'Lynchjustiz', 'Lynchmord*', 'gelyncht', 'Gewalttat*', 'Gewaltverbrechen', 'Brandanschlag*', 'Brandanschläge*', 'Mordanschlag*', 'Mordanschläge*',
        'Giftanschlag*', 'Sprengstoffanschlag*', 'IS-Anhänger*', 'IS-Kämpfer*', 'Islamischer Staat', 'Islamischen Staat',
        'Ausschreitung*', 'Krawalle',
      ],
    },
    {
      id: 'verbrechen',
      about: 'Mord, Tötung, Gewaltverbrechen, Leiche gefunden, Messerangriff, Raubüberfall, Entführung, Mordprozess. Murder, violent crime.',
      name: 'Verbrechen',
      terms: [
        'Mord', 'Morde', 'Mordes', 'Mordfall*', 'Mordprozess*', 'Mordversuch*', 'Mordanklage*', 'ermordet*',
        'Mörder*', 'Totschlag', 'Tötung*', 'getötet', 'Leiche', 'Leichen', 'Leichnam', 'Messerstecherei*',
        'Raubüberfall*', 'Überfall', 'Einbrecher*', 'Entführung*', 'entführt', 'Menschenhandel',
        // Gewalttaten mit Todesopfer – „Tote“ allein steht nur in „Unglücke“
        'tote Frau', 'toter Mann', 'tote Person', 'toten Frau', 'toten Mann', 'tot aufgefunden', 'Frauenmord*',
        'Bluttat*', 'erstochen', 'erschlagen', 'erwürgt', 'erdrosselt', 'Mordverdacht*', 'Leichenfund*',
        'Tötungsdelikt*', 'Mordermittlung*',
        // Ergänzt 1.31.4 (frische Teaser 12/2026: als belastend eingestuft, aber ohne Schlagwort-Treffer)
        'Mordalarm*', 'ausgeraubt', 'überfallen', 'Stichwunde*', 'Stichverletzung*', 'niedergestochen', 'Messerstich*',
        'mit Messer bedroht', 'mit dem Messer bedroht', 'Schlägerei*', 'Massenschlägerei*', 'verprügelt*', 'spitalsreif',
        'krankenhausreif', 'erpresst*', 'Erpressung*', 'Körperverletzung*', 'Morddrohung*', 'mit dem Umbringen', 'Gewalttäter*', 'gewalttätig*',
        'Rattengift', 'Vergiftung*',
      ],
    },
    {
      id: 'missbrauch',
      about: 'Sexueller Missbrauch, Vergewaltigung, sexuelle Gewalt, Kindesmissbrauch, häusliche Gewalt gegen Frauen, Femizid. Sexual abuse, rape, domestic violence.',
      name: 'Missbrauch und sexuelle Gewalt',
      terms: [
        'Missbrauch*', 'missbraucht', 'Kindesmissbrauch*', 'Vergewaltig*', 'sexuelle* Übergriff*',
        'sexuelle* Gewalt', 'sexualisierte* Gewalt', 'sexuelle* Belästigung', 'Femizid*', 'häusliche* Gewalt',
        'Gewalt gegen Frauen', 'Kinderpornograf*', 'Kinderpornograph*', 'Missbrauchsdarstellung*', 'Grooming',
        'Stalking', 'Kinderschänder*', 'Pädophil*', 'Zwangsprostitution', 'K.-o.-Tropfen', 'Ko-Tropfen', 'Kindesmisshandlung*', 'misshandelt*',
        'Misshandlung*', 'Schütteltrauma',
      ],
    },
    {
      id: 'unglueck',
      about: 'Schwerer Unfall, Absturz, Erdbeben, Überschwemmung, Hochwasser, Lawine, Waldbrand, Explosion, Tote und Verletzte. Disaster, accident, deaths.',
      name: 'Unglücke und Katastrophen',
      terms: [
        'Unglück', 'Unglücks', 'Unfall*', 'Unfälle*', 'Verkehrsunfall*', 'Flugzeugabsturz*',
        'Zugunglück*', 'Busunglück*', 'Bergunglück*', 'Grubenunglück*', 'Erdbeben*', 'Nachbeben',
        'Tsunami*', 'Überschwemmung*', 'Hochwasser*', 'Flutkatastrophe*', 'Unwetter*', 'Lawine*',
        'Lawinenabgang', 'Murenabgang*', 'Mure', 'Muren', 'Erdrutsch*', 'Waldbrand*', 'Waldbrände*',
        'Großbrand*', 'Brandkatastrophe*', 'Explosion*', 'Hurrikan*', 'Taifun*', 'Tornado*',
        'Wirbelsturm*', 'Dürre*', 'Hitzewelle*', 'Katastrophe*', 'Todesopfer*', 'Tote', 'Toten',
        'Schwerverletzt*', 'Vermisste*', 'Großeinsatz',
        // Ergänzt 1.31.4: Mehrzahl und Zusammensetzungen von Brand, Verletzungen
        'Großbrände*', 'in Flammen', 'Wohnhausbrand*', 'Wohnungsbrand*', 'Hausbrand*', 'Bauernhofbrand*',
        'Dachstuhlbrand*', 'Zimmerbrand*', 'Kellerbrand*', 'Sturzflut*', 'Supersturm*', 'schwer verletzt', 'lebensgefährlich',
        'Lebensgefahr', 'lichterloh', 'niedergebrannt', 'abgebrannt', '*unfall', '*unfalls', '*unfälle', '*unfällen',
      ],
    },
    {
      id: 'tod',
      about: 'Tod, Todesfall, gestorben, Trauer und Begräbnis, Nachruf, Suizid und Selbstmord. Death, grief, suicide.',
      name: 'Tod, Trauer, Suizid',
      terms: [
        'Tod', 'Todes', 'Todesfall*', 'tödlich*', 'gestorben', 'verstorben*', 'stirbt', 'starb',
        'Trauer*', 'Nachruf*', 'Begräbnis*', 'Beerdigung*', 'Suizid*', 'Selbstmord*', 'Sterbehilfe',
        // Ergänzt 1.31.4
        'tot', 'beigesetzt', 'Beisetzung*', 'ums Leben', 'leblos',
      ],
    },
    {
      id: 'psyche',
      about: 'Depression, Angststörung, Panikattacken, Essstörung, Magersucht, Selbstverletzung, Trauma, Burnout, psychische Krise. Mental illness, depression, anxiety.',
      name: 'Psychische Belastung',
      terms: [
        'Depression*', 'depressiv*', 'Angststörung*', 'Panikattacke*', 'Essstörung*', 'Magersucht',
        'magersüchtig*', 'Anorexie', 'Bulimie', 'Selbstverletz*', 'Burnout', 'Psychose*',
        'psychotisch*', 'Trauma', 'Traumata', 'traumatisiert*', 'PTBS', 'posttraumatisch*', 'Zwangsstörung*',
        'Einsamkeit', 'Psychiatrie*', 'Nervenzusammenbruch',
      ],
    },
    {
      id: 'sucht',
      about: 'Drogen, Überdosis, Heroin, Kokain, Fentanyl, Alkoholsucht, Spielsucht, Drogentote. Drugs, addiction, overdose.',
      name: 'Drogen und Sucht',
      terms: [
        'Drogen*', 'Drogentod*', 'Drogentote*', 'Überdosis', 'Heroin', 'Kokain', 'Crystal Meth', 'Fentanyl',
        'Opioid*', 'süchtig*', 'Suchtkrank*', 'Drogensucht', 'Handysucht', 'Kaufsucht', 'Alkoholsucht', 'Alkoholiker*', 'Spielsucht', 'Glücksspielsucht',
        'Komasaufen', 'Entzug*', 'Rauschgift*',
      ],
    },
    {
      id: 'diskriminierung',
      about: 'Rassismus, Antisemitismus, Hassverbrechen, Hetze und Hasspostings, Homophobie, Sexismus, Diskriminierung, Mobbing. Racism, hate crime, discrimination.',
      name: 'Hass und Diskriminierung',
      terms: [
        'Rassismus', 'rassistisch*', 'Antisemitismus', 'antisemitisch*', 'Hassverbrechen', 'Hasskriminalität',
        'Hassrede', 'Hasspostings', 'Hetze', 'Homophobie', 'homophob*', 'Transfeindlich*', 'Queerfeindlich*',
        'Sexismus', 'sexistisch*', '*sexismus', 'Frauenfeindlich*', 'Misogynie', 'Diskriminierung*', 'diskriminiert',
        'Fremdenfeindlich*', 'Islamfeindlich*', 'Mobbing', 'Cybermobbing', 'Shitstorm*',
      ],
    },
    {
      id: 'tierleid',
      about: 'Tierquälerei, Tierversuche, Massentierhaltung, Tiertransporte, Schlachthof, verendete Tiere. Animal cruelty, animal suffering.',
      name: 'Tierleid',
      terms: [
        'Tierquälerei', 'Tierquäler*', 'Tierversuch*', 'Massentierhaltung', 'Tiertransport*', 'Schlachthof*',
        'Wilderei', 'Wilderer', 'gekeult', 'Keulung*', 'Tierleid', 'verendet', 'Tiermisshandlung*',
      ],
    },
    {
      id: 'krankheit',
      about: 'Pandemie, Corona und Covid, Virus und Infektionen, Lockdown, Seuche, Epidemie, schwere Krankheit. Pandemic, virus, disease outbreak.',
      name: 'Pandemie und Krankheit',
      terms: [
        'Corona*', 'Covid*', 'Pandemie*', 'Epidemie*', 'Lockdown*', 'Impfpflicht', 'Vogelgrippe',
        'Schweinepest', 'Masern', 'Mpox', 'Affenpocken', 'Ebola', 'Cholera', 'Krebserkrankung*',
        'Krebstod', 'Seuche*', 'Infektionswelle*', 'Virusvariante*',
        // Ergänzt 1.31.4: Ausbrüche und Krebsarten
        'Masern*', 'HIV', 'Aids', 'West-Nil*', 'infiziert', 'Infizierte*', 'Krebsdiagnose*', 'Krebspatient*', 'krebskrank*',
        'Brustkrebs', 'Lungenkrebs', 'Darmkrebs', 'Hautkrebs', 'Prostatakrebs', 'Schilddrüsenkrebs', 'Blutkrebs', 'Leukämie',
        'Tumor*', 'Hirntumor*',
      ],
    },
    {
      id: 'wirtschaft',
      about: 'Wirtschaftskrise, Inflation und Teuerung, Rezession, Pleite und Insolvenz, Stellenabbau und Kündigungen, Börsencrash. Economic crisis, inflation, layoffs.',
      name: 'Wirtschaftskrise',
      terms: [
        'Inflation*', 'Teuerung*', 'Rezession*', 'Wirtschaftskrise*', 'Finanzkrise*', 'Energiekrise*',
        'Firmenpleite*', 'Pleitewelle*', 'pleitegegangen', 'Insolvenz*', 'Konkurs*', 'Stellenabbau*', 'Jobabbau*', 'Kündigungswelle*',
        // Ergänzt 1.31.4: weitere Wortformen von Insolvenz und Pleite, Stellenstreichungen. „Pleite“ allein und
        // „…pleite“ nicht: im Sport heißt das Niederlage („Heimpleite“).
        'insolvent*', 'Millionenpleite*', 'Milliardenpleite*', 'Großpleite*', 'Pleitefirma*', 'Sanierungsverfahren', 'Stellenstreichung*', 'in die Pleite',
        'Jobs gestrichen', 'Jobs werden gestrichen', 'Stellen gestrichen', 'Stellen werden gestrichen',
        'Arbeitsplätze gestrichen', 'Arbeitsplätze werden gestrichen', 'Werksschließung*',
        'Massenentlassung*', 'Arbeitslosigkeit', 'Börsencrash*', 'Kurssturz*', 'Kurseinbruch*',
        'Staatsschulden', 'Sparpaket*', 'Strafzoll*', 'Strafzölle*', 'Zollstreit*', 'Handelskrieg*',
      ],
    },
    {
      id: 'krise',
      about: 'Krise, Skandal, Eskalation, Tragödie, Schock und Panik, Korruption, Notstand. Crisis, scandal, escalation.',
      name: 'Krisen und Skandale allgemein',
      terms: [
        '*krise', '*krisen', 'Skandal*', 'Eskalation*', 'eskaliert', 'Tragödie*',
        'Korruption*', 'Affäre', 'Bedrohung*', 'Notstand*', 'Alarmstufe*',
      ],
    },
  ];

  const ALL_IDS = PRESETS.map((p) => p.id);

  /*
   * Milde Listen: Wörter wie „Massenentlassungen“ oder „Skandal“ tauchen in Fließtexten oft
   * nebenbei auf (Rückblicke, Hintergrund). In langen Artikeltexten genügt ein einzelner
   * Treffer daraus nicht; Schlagzeilen und Teaser bleiben streng.
   */
  const MILD_IDS = ['wirtschaft', 'krise'];

  /*
   * Beispiel-Schlagzeilen je Thema: zusätzliche Bezugspunkte für den Bedeutungs-Filter.
   * Das Sprachmodell vergleicht Sätze mit Sätzen genauer als Sätze mit Wortlisten.
   */
  const EXAMPLES = {
    ki: ['Neues KI-Modell schreibt Texte und ersetzt Arbeitsplätze', 'Chatbot erzeugt gefälschte Bilder von Politikern'],
    klima: ['Hitzewelle und Dürre: Rekordtemperaturen in Europa', 'Gletscher schmelzen, Meeresspiegel steigt weiter'],
    krieg: ['Armee startet Offensive, Raketen schlagen in Stadt ein', 'Kämpfe an der Front: Soldaten getötet, Zivilisten fliehen'],
    terror: ['Anschlag auf Konzert: Attentäter tötet mehrere Menschen', 'Amoklauf an Schule, Polizei im Großeinsatz'],
    verbrechen: ['Mann nach Messerangriff festgenommen', 'Überfall auf Pensionistin: Täter flüchtig'],
    missbrauch: ['Lehrer wegen sexuellen Missbrauchs von Kindern angeklagt', 'Frau von Ex-Partner geschlagen und vergewaltigt'],
    unglueck: ['Gebäude eingestürzt: Bewohner unter Trümmern verschüttet', 'Schwerer Unfall auf der Autobahn fordert Verletzte'],
    tod: ['Bekannte Sängerin ist tot', 'Trauer um verstorbenen Bürgermeister'],
    psyche: ['Immer mehr Jugendliche leiden an Depressionen', 'Burnout und Einsamkeit nehmen stark zu'],
    sucht: ['Drogentote: Zahl der Überdosen steigt', 'Spielsucht ruiniert Familien'],
    diskriminierung: ['Rassistischer Angriff auf Familie in der U-Bahn', 'Hasspostings gegen Minderheit im Netz'],
    tierleid: ['Verwahrloste Tiere aus Wohnung gerettet, Halter angezeigt', 'Massentierhaltung: Schweine leiden in engen Ställen'],
    krankheit: ['Krebs: Zahl der Neuerkrankungen steigt', 'Virus breitet sich aus, Spitäler überlastet'],
    wirtschaft: ['Firma insolvent: Hunderte verlieren ihren Job', 'Inflation steigt, Preise für Lebensmittel explodieren'],
    krise: ['Regierungskrise eskaliert nach Korruptionsskandal', 'Notstand ausgerufen, Lage spitzt sich zu'],
  };

  function termsFor(ids) {
    const set = new Set(ids || []);
    const out = [];
    for (const p of PRESETS) if (set.has(p.id)) out.push(...p.terms);
    return out;
  }

  function aboutFor(ids) {
    const set = new Set(ids || []);
    return PRESETS.filter((p) => set.has(p.id) && p.about).map((p) => p.about);
  }

  /*
   * Eingebaute Ausnahmen für die Vorschlagslisten: Wendungen, in denen ein Listenwort nichts
   * Belastendes bedeutet (gefunden in echten Teasern von orf.at/derStandard/FM4).
   */
  const ALLOW = ['Die Toten Hosen', 'Toten Hosen', 'Rosenkrieg*', 'Katastrophenübung*', 'Katastrophenschutzübung*',
    'Vermisste und zugelaufene',
    // Feste Bezeichnungen von Suchmaschinen-Oberflächen, keine Meldungen über KI
    'KI-Modus', 'KI-Übersicht',
    // Kennzeichnung KI-erstellter Bilder (z. B. Werbebanner auf willhaben.at), keine Meldung über KI
    // – nur die Bildkennzeichnung selbst; „KI-generierte Fakes …“ bleibt ein Treffer.
    'KI-generiertes Bild', 'KI-generiertes Foto', 'KI-generierte Grafik', 'KI-generierte Illustration',
    'mit KI generiert', 'mit KI erstellt', 'AI-generated image',
    // Zusammensetzungen ohne Unglück (Aufdeck-Protokoll 11/2026): technische Zeichnung, Versicherung und
    // Garantie, Spitalsnamen, Schutzbauten, Sport, Statistik
    'Explosionszeichnung*', 'Unfallversicherung*', 'Unfallschaden*', 'Unfallschäden*', 'Unfallkrankenhaus*',
    'Unfallchirurg*', 'Unfallambulanz*', 'unfallfrei*', 'Hochwasserschutz*', 'Formkrise*', 'inflationsbereinigt*'];

  /**
   * Wendungen, die sich nicht als feste Wortfolge schreiben lassen: Der Treffer wird vor dem Abgleich
   * aus dem Text entfernt. „Einer Chance nachtrauern“ steht getrennt im Satz („Der Trainer trauerte dem
   * Sieg nach.“) und hat mit Tod nichts zu tun. Gilt nur, wenn „nach“ als abgetrennter Verbteil am Ende
   * des Satzes bzw. Satzteils steht – „Die Stadt trauerte nach dem Unglück um die Opfer“ bleibt ein Treffer.
   */
  /**
   * Nie als „gute Nachricht“ aufdecken, was Tod, Tötung, Folter oder Misshandlung nennt (zusätzlich zu
   * den Listen „Tod, Trauer, Suizid“ und „Missbrauch“). Jene Listen sind auf ganze Wörter für das
   * Unscharfstellen ausgelegt und kennen z. B. „Toter“, „Frauenleiche“, „Witwe“ oder „Mordalarm“ nicht.
   * Im Aufdeck-Protokoll (11/2026) waren 15 von 43 fälschlich gezeigten belastenden Meldungen solche
   * Fälle (Leichenfund, Todesfall ohne Fremdverschulden, Mordalarm).
   */
  const NEVER_GOOD = ['tot', 'tote', 'toter', 'totem', 'toten', 'totes', 'Tod*', '*tod', '*tote', '*toten', '*toter', 'tödlich*', 'getötet*', 'töten', 'tötet',
    'tötete*', 'Tötung*', '*mord*', 'ermordet*', 'erschossen', 'erschoss', 'erschießt', 'erstochen', 'Leiche*', 'Frauenleiche*', 'Männerleiche*', 'Kinderleiche*', 'Babyleiche*', 'Wasserleiche*',
    'Leichnam*', 'gestorben', 'verstorben*', 'stirbt', 'starb', 'starben', 'sterben', 'Witwe', 'Witwer', 'Witwen',
    'Folter*', 'gefoltert', 'foltern', 'foltert', 'misshandel*', 'vergewaltig*'];

  const ALLOW_RE = [
    /\btrauer(?:e|n|t|te|ten|tet|st|test)\b(?=[^.!?;:]*?\bnach\b\s*(?:[.!?;:,–—"“”„»«)]|$))/gi,
  ];

  function examplesFor(ids) {
    const set = new Set(ids || []);
    const out = [];
    for (const p of PRESETS) if (set.has(p.id) && EXAMPLES[p.id]) out.push(...EXAMPLES[p.id]);
    return out;
  }

  root.SFPresets = { PRESETS, ALL_IDS, MILD_IDS, ALLOW, ALLOW_RE, NEVER_GOOD, termsFor, aboutFor, examplesFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.SFPresets;
})(typeof globalThis !== 'undefined' ? globalThis : this);
