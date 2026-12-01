// Ersatz für Chromes LanguageModel im Offscreen Document (nur automatische Tests, siehe test/nano.mjs).
// Urteil: „harmlos“, wenn der Text „Konzert“ enthält, sonst „belastend“. Wie das echte Modell braucht das
// Anlegen einer Sitzung deutlich länger (400 ms) als ein einzelnes Urteil (100 ms).
(function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const session = () => ({
    async clone() { return session(); },
    destroy() {},
    async prompt(text) { await wait(100); return JSON.stringify({ urteil: /Konzert/.test(text) ? 'harmlos' : 'belastend' }); },
  });
  globalThis.LanguageModel = {
    async availability() { return 'available'; },
    async create() { await wait(400); return session(); },
  };
})();
