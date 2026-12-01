import test from 'node:test';
import assert from 'node:assert/strict';
import {loadBase} from '../../dist/morningside/js/data.js';
import {createWorld, baselineDesign, passable, FREE, SLOW, FAST, SHADE, OBSTACLE, activeWorks, laneCells} from '../../dist/morningside/js/world.js';
import {sunPosition, utcOffset} from '../../dist/morningside/js/sun.js';
import {valid} from '../../dist/morningside/js/design.js';

const base = await loadBase(new URL('../../dist/morningside/data/morningside.json', import.meta.url));
const summer = {date: '2026-06-21', hour: 14};

test('the real extract decodes to a 1 m grid of the four blocks', () => {
  assert.equal(base.codes.length, base.width * base.height);
  assert.equal(base.buildings.length, 96);
  assert.equal(base.streets.length, 5);
  // Blocks between cross streets are about 80 m deep, as on the Manhattan grid.
  for (let n = 1; n < 5; n++) assert.ok(Math.abs(base.streets[n - 1].z - base.streets[n].z - 80) < 4);
  assert.ok(base.buildings.every(building => building.height > 0));
});

test('buildings and roadbeds block, sidewalks and open crossings carry robots', () => {
  const world = createWorld(base, baselineDesign(base), summer);
  const tall = base.heights.findIndex(h => h > 20);
  assert.equal(world.cells[tall], OBSTACLE);
  assert.equal(world.opaque[tall], 1);
  const road = base.codes.indexOf('r');
  assert.equal(world.cells[road], OBSTACLE);
  assert.equal(world.opaque[road], 0, 'roads do not block sight');
  assert.ok(valid(world), 'every place is reachable from the depot');
});

test('closing every crossing cuts the blocks apart', () => {
  const world = createWorld(base, {...baselineDesign(base), crossings: []}, summer);
  assert.equal(valid(world), false);
});

test('the sun is high at a June noon and below the horizon at midnight', () => {
  assert.equal(utcOffset(2026, 6, 21), -4);
  assert.equal(utcOffset(2026, 12, 1), -5);
  const noon = sunPosition('2026-06-21', 13);
  assert.ok(noon.elevation > 70 && noon.elevation < 74, `elevation ${noon.elevation}`);
  assert.ok(Math.abs(noon.azimuth - 180) < 15);
  assert.ok(sunPosition('2026-06-21', 0).elevation < 0);
});

test('time changes the ground: shade under a strong sun, sheds only while their permit is active', () => {
  const june = createWorld(base, baselineDesign(base), summer), winter = createWorld(base, baselineDesign(base), {date: '2026-12-01', hour: 10});
  assert.ok(june.layers.shade.length > 0);
  assert.equal(winter.layers.shade.length, 0, 'a low winter sun gives no cooling bonus');
  assert.ok(june.layers.works.every(index => june.cells[index] === SLOW));
  const busy = activeWorks(base, '2022-06-01'), quiet = activeWorks(base, '2025-06-01');
  assert.ok(new Set(busy.map(w => w.building)).size > new Set(quiet.map(w => w.building)).size);
  assert.equal(activeWorks(base, '2017-01-01').length, 0);
});

test('designs add fast lanes and mid-block crossings', () => {
  const design = {...baselineDesign(base), lanes: [{block: 1, side: 'n', center: 140, length: 40}], midblocks: [{street: 2, x: 140}]};
  const world = createWorld(base, design, {date: '2026-12-01', hour: 10});
  assert.ok(world.layers.lanes.length > 40);
  assert.ok(world.layers.lanes.some(index => world.cells[index] === FAST));
  assert.ok(world.layers.midblock.length > 30);
  assert.ok(world.layers.midblock.every(index => passable(world.cells[index])));
  assert.deepEqual(laneCells(base, base.codes, design.lanes[0]).every(index => base.codes[index] === 's'), true);
  assert.equal(FREE, 1);
  assert.notEqual(SHADE, FAST);
});
