// Wie sicher sind die Unterschiede aus tools/modelle-vergleich.mjs? Zieht die eingestuften Texte 2000-mal neu
// (mit Zurücklegen, für beide Modelle dieselben Texte) und gibt je Aufgabe den Unterschied der Trennschärfe
// zum Bezugsmodell samt 90-%-Bereich aus. Liegt der Bereich ganz über 0, ist das Modell dort sicher besser.
//   node tools/modelle-streuung.mjs [Bezug=e5] [Modelle …]
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const D = join(dirname(fileURLToPath(import.meta.url)), '..', '.vergleich', 'modelle') + '/';
const lade = (n) => JSON.parse(readFileSync(D + `ergebnis-${n}.json`, 'utf8')).werte;
const ref = process.argv[2] || 'e5';
const namen = process.argv.slice(3).length ? process.argv.slice(3) : readdirSync(D).map((f) => (f.match(/^ergebnis-(.+)\.json$/) || [])[1]).filter((n) => n && n !== ref);
const R = lade(ref);
const auc = (pos, neg) => { let s = 0; for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0; return s / (pos.length * neg.length); };
let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const AUFG = process.env.AUFG ? process.env.AUFG.split(',') : ['A zusammen', 'A zusammen+echte', 'B frisch', 'B protokoll', 'C frisch beispiele', 'C protokoll beispiele', 'C frisch beides', 'C protokoll beides'];
console.log('Unterschied der Trennschärfe zu', ref, '(90-%-Bereich)');
for (const n of namen) {
  const W = lade(n), out = [];
  for (const a of AUFG) {
    if (!W[a] || !R[a]) continue;
    const [p1, n1] = W[a], [p0, n0] = R[a], d = [];
    for (let b = 0; b < 2000; b++) {
      const ip = p1.map(() => Math.floor(rnd() * p1.length)), ineg = n1.map(() => Math.floor(rnd() * n1.length));
      d.push(auc(ip.map((i) => p1[i]), ineg.map((i) => n1[i])) - auc(ip.map((i) => p0[i]), ineg.map((i) => n0[i])));
    }
    d.sort((x, y) => x - y);
    const f = (x) => (x >= 0 ? '+' : '') + x.toFixed(3);
    const lo = d[100], hi = d[1899];
    out.push(`${a}: ${f(auc(p1, n1) - auc(p0, n0))} (${f(lo)} … ${f(hi)})${lo > 0 ? ' ✔' : hi < 0 ? ' ✘' : ''}`);
  }
  console.log(n.padEnd(12), out.join(' | '));
}
