// Rechenzeit der Modell-Kandidaten im Browser (WebAssembly, wie in der Erweiterung), mit 1 und mehreren
// Threads: Zeit je Text in Paketen wie in der Erweiterung und einzeln (Vorrang-Fall, ein sichtbarer Treffer).
// Texte: die ersten 200 (N=…) der Stichprobe aus tools/teaser-sammeln.mjs. Modelle wie in tools/modelle-vergleich.mjs.
//   TJWEB=<Ordner mit transformers.min.js> ORT=<Ordner mit ort-wasm-*.wasm> node tools/modelle-zeit.mjs e5 granite …
// Ohne TJWEB/ORT: die Fassung aus extension/vendor/transformers (kennt EmbeddingGemma 2 noch nicht).
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(ROOT, '.vergleich', 'modelle') + '/';
const S = require('../extension/lib/semantic.js');
const VENDOR = join(ROOT, 'extension', 'vendor');
const TJWEB = process.env.TJWEB || join(VENDOR, 'transformers');
const ORT = process.env.ORT || join(VENDOR, 'transformers');
const TJFILE = 'transformers.min.js'; // die gebündelte Fassung, wie in extension/vendor
const GEMMA = 'task: classification | query: ';
const MODELLE = {
  e5: { id: 'Xenova/multilingual-e5-small', dtype: 'q8', pooling: 'mean', prefix: 'query: ' },
  granite: { id: 'onnx-community/granite-embedding-97m-multilingual-r2-ONNX', dtype: 'q8', pooling: 'cls', prefix: '' },
  bekko: { id: 'hotchpotch/bekko-embedding-v1-a25m', dtype: 'fp32', pooling: 'mean', prefix: '' },
  gemma2: { id: 'onnx-community/embeddinggemma-2-ONNX', dtype: 'q4', satz: true, nurText: true, prefix: GEMMA },
  gemma300: { id: 'onnx-community/embeddinggemma-300m-ONNX', dtype: 'q4', satz: true, prefix: GEMMA },
  // Die 4-Bit-Fassungen brauchen eine Rechenart, die es in WebAssembly nicht gibt (nur mit WebGPU): 8 Bit
  'gemma2-q8': { id: 'onnx-community/embeddinggemma-2-ONNX', dtype: 'q8', satz: true, nurText: true, prefix: GEMMA },
  'gemma300-q8': { id: 'onnx-community/embeddinggemma-300m-ONNX', dtype: 'q8', satz: true, prefix: GEMMA },
};
const wahl = process.argv.slice(2).length ? process.argv.slice(2) : ['e5', 'granite', 'bekko', 'gemma300', 'gemma2'];
const THREADS = (process.env.THREADS || '1,4').split(',').map(Number);
const teaser = JSON.parse(readFileSync(D + 'teaser.json', 'utf8'));
const texts = JSON.parse(readFileSync(D + 'stichprobe.json', 'utf8')).slice(0, +(process.env.N || 200)).map((i) => S.cleanText(teaser[i].text.slice(0, 600)) || teaser[i].text.slice(0, 600));

const TYPES = { js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm', json: 'application/json', html: 'text/html' };
const srv = createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  if (u === '/') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><meta charset="utf-8">'); return; }
  let file = null;
  if (u.startsWith('/tj/')) file = join(TJWEB, u.slice(4));
  else if (u.startsWith('/ort/')) file = join(ORT, u.slice(5));
  else if (u.startsWith('/m/')) file = [join(VENDOR, 'models', u.slice(3)), join(D, u.slice(3))].find((f) => existsSync(f));
  if (!file || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
  res.setHeader('content-type', TYPES[file.split('.').pop()] || 'application/octet-stream');
  createReadStream(file).pipe(res);
}).listen(0);
await new Promise((r) => srv.on('listening', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch({ channel: 'chromium' });
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
for (const name of wahl) for (const threads of THREADS) {
  const m = MODELLE[name];
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => console.error('Seite:', e.message));
  await page.goto(base);
  try {
    const r = await page.evaluate(async ({ m, texts, threads, TJFILE }) => {
      const T = await import('/tj/' + TJFILE);
      T.env.allowRemoteModels = false; T.env.allowLocalModels = true; T.env.localModelPath = '/m/'; T.env.useBrowserCache = false;
      T.env.backends.onnx.wasm.wasmPaths = '/ort/';
      T.env.backends.onnx.wasm.numThreads = threads;
      let t = performance.now(), run;
      if (m.satz) {
        const tok = await T.AutoTokenizer.from_pretrained(m.id);
        const opt = { dtype: m.dtype, device: 'wasm' };
        if (m.nurText) { opt.config = await T.AutoConfig.from_pretrained(m.id); opt.config.vision_config = opt.config.audio_config = null; }
        const model = await T.AutoModel.from_pretrained(m.id, opt);
        run = async (x) => (await model(await tok(x, { padding: true, truncation: true, max_length: 512 }))).sentence_embedding.dims;
      } else {
        const ex = await T.pipeline('feature-extraction', m.id, { dtype: m.dtype, device: 'wasm' });
        run = async (x) => (await ex(x, { pooling: m.pooling, normalize: true })).dims;
      }
      await run([m.prefix + 'Aufwärmen']);
      const lade = performance.now() - t;
      const idx = texts.map((x, i) => i).sort((a, b) => texts[a].length - texts[b].length);
      const chunks = [];
      for (const i of idx) { const c = chunks[chunks.length - 1]; if (c && c.length < 16 && (c.length + 1) * texts[i].length <= 2400) c.push(i); else chunks.push([i]); }
      t = performance.now();
      for (const c of chunks) await run(c.map((i) => m.prefix + texts[i]));
      const paket = (performance.now() - t) / texts.length;
      const einzeln = [];
      for (const x of texts.slice(0, 30)) { t = performance.now(); await run([m.prefix + x]); einzeln.push(performance.now() - t); }
      return { lade, paket, einzeln, iso: self.crossOriginIsolated };
    }, { m, texts, threads, TJFILE });
    console.log(name.padEnd(9), `${threads} Thread(s): Laden ${Math.round(r.lade)} ms, ${r.paket.toFixed(1)} ms je Text im Paket, ${med(r.einzeln).toFixed(0)} ms einzeln (Median)`, r.iso ? '' : '– nicht isoliert, nur 1 Thread möglich');
  } catch (e) { console.log(name.padEnd(9), `${threads} Thread(s): Fehler`, String(e.message).split('\n')[0].slice(0, 200)); }
  await page.context().close();
}
await browser.close(); srv.close();
