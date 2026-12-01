import test from 'node:test';
import assert from 'node:assert/strict';
import {loadBase} from '../../dist/morningside/js/data.js';
import {createWorld, baselineDesign, snap} from '../../dist/morningside/js/world.js';
import {toLonLat, streetAddress, relativeTo, euclidean, manhattan, walking} from '../../dist/morningside/js/frames.js';

const base = await loadBase(new URL('../../dist/morningside/data/morningside.json', import.meta.url));
const world = createWorld(base, baselineDesign(base), {date: '2026-06-21', hour: 14});

test('the geographic frame puts the corners of the extract at their surveyed coordinates', () => {
  // Broadway & W 110th St.
  const corner = toLonLat(base, {x: base.avenues[0].x, z: base.streets[0].z});
  assert.ok(Math.abs(corner.lon + 73.96670) < 2e-5 && Math.abs(corner.lat - 40.80417) < 2e-5, JSON.stringify(corner));
  const north = toLonLat(base, {x: base.avenues[0].x, z: base.streets[4].z});
  assert.ok(north.lat > corner.lat, 'uptown is north');
});

test('the street frame names the sidewalk and the distance along it', () => {
  const p = {x: base.avenues[0].x + 60, z: base.streets[2].z + 9};
  const address = streetAddress(base, p);
  assert.match(address.face, /W 112th St, south side/);
  assert.match(address.along, /^60 m east of Broadway$/);
  assert.match(streetAddress(base, {x: base.avenues[1].x - 8, z: (base.streets[0].z + base.streets[1].z) / 2}).face, /Amsterdam Ave, west side/);
});

test('an agent locates points relative to a landmark it remembers', () => {
  const here = relativeTo([{name: 'Depot', position: {x: 10, z: 100}}], {x: 22, z: 95});
  assert.deepEqual(here, {landmark: 'Depot', text: '12 m east, 5 m north'});
  assert.equal(relativeTo([], {x: 0, z: 0}), null);
});

test('straight line ≤ grid ≤ walking around a block', () => {
  const a = world.places.find(p => p.id === 'toms').position, b = world.places.find(p => p.id === 'books').position;
  const walk = walking(world.grid, world.cells, a, b);
  assert.ok(walk);
  assert.ok(euclidean(a, b) <= manhattan(a, b) + 1e-9);
  assert.ok(manhattan(a, b) <= walk.meters + 2);
  // Across W 111th St, the walk must go round to a crosswalk.
  const on = p => world.grid.centerOf(snap(world.grid, world.cells, p));
  const c = on({x: base.avenues[0].x + 140, z: base.streets[1].z + 8}), d = on({x: base.avenues[0].x + 140, z: base.streets[1].z - 8});
  const across = walking(world.grid, world.cells, c, d);
  assert.ok(across.meters > 3 * euclidean(c, d));
});
