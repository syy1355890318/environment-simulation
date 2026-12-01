// Evolves designs from the baseline under one real date and hour, for the gallery.
// Usage: node scripts/curate-gallery.mjs <date> <hour> <epochs> <seed> > result.json
import {loadBase} from '../dist/morningside/js/data.js';
import {baselineDesign, vary, evaluate, score, mulberry} from '../dist/morningside/js/design.js';

const [date = '2026-06-21', hour = '14', epochs = '10', seed = '1'] = process.argv.slice(2);
const when = {date, hour: Number(hour)}, random = mulberry(Number(seed));
const base = await loadBase(new URL('../dist/morningside/data/morningside.json', import.meta.url));
const reference = evaluate(base, baselineDesign(base), when);
let champion = {design: baselineDesign(base), score: 100, result: reference};
const history = [{epoch: 0, score: 100, changes: []}], all = [];
for (let epoch = 1; epoch <= Number(epochs); epoch++) {
  for (let k = 0; k < 4; k++) {
    const child = vary(base, champion.design, random, when);
    const result = evaluate(base, child.design, when), value = score(result, reference);
    all.push({epoch, score: value, changes: child.changes, design: child.design});
    if (value > champion.score) { champion = {design: child.design, score: value, result}; history.push({epoch, score: value, changes: child.changes}); }
  }
  console.error(`${date} ${hour} epoch ${epoch}: best ${champion.score.toFixed(1)}`);
}
const worst = all.reduce((a, b) => b.score < a.score ? b : a);
console.log(JSON.stringify({when, reference, champion, history, worst}));
