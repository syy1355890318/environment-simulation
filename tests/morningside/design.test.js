import test from 'node:test';
import assert from 'node:assert/strict';
import {loadBase} from '../../dist/morningside/js/data.js';
import {createWorld} from '../../dist/morningside/js/world.js';
import {baselineDesign, vary, valid, evaluate, score, mulberry, BUDGET} from '../../dist/morningside/js/design.js';

const base = await loadBase(new URL('../../dist/morningside/data/morningside.json', import.meta.url));
const when = {date: '2026-06-21', hour: 14};

test('variations change the design, stay in budget and stay connected', () => {
  const random = mulberry(5);
  let design = baselineDesign(base);
  for (let n = 0; n < 12; n++) {
    const child = vary(base, design, random, when);
    assert.ok(child.changes.length >= 1);
    assert.ok(child.design.lanes.length <= BUDGET.lanes && child.design.midblocks.length <= BUDGET.midblocks);
    assert.ok(valid(createWorld(base, child.design, when)));
    design = child.design;
  }
  assert.notDeepEqual(design, baselineDesign(base));
});

test('the baseline scores 100 against itself; a far-off depot scores worse', () => {
  const options = {seconds: 600, seeds: [1]};
  const reference = evaluate(base, baselineDesign(base), when, options);
  assert.equal(Math.round(score(reference, reference)), 100);
  const far = {...baselineDesign(base), depot: {x: base.avenues[1].x - 9, z: base.streets[4].z + 9}};
  assert.ok(score(evaluate(base, far, when, options), reference) < 100);
});
