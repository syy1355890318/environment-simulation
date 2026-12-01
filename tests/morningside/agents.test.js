import test from 'node:test';
import assert from 'node:assert/strict';
import {loadBase} from '../../dist/morningside/js/data.js';
import {createWorld, baselineDesign, UNKNOWN} from '../../dist/morningside/js/world.js';
import {createSim} from '../../dist/morningside/js/sim.js';
import {perceive, lineOfSight} from '../../dist/morningside/js/perception.js';
import {findPath} from '../../dist/morningside/js/planner.js';

const base = await loadBase(new URL('../../dist/morningside/data/morningside.json', import.meta.url));
const world = createWorld(base, baselineDesign(base), {date: '2026-06-21', hour: 14});

test('agents see only nearby ground, and not through buildings', () => {
  const sim = createSim(world, {count: 2, seed: 1});
  const agent = sim.agents[0], percept = perceive(world, agent, []);
  assert.ok(percept.cells.length > 0);
  for (const index of percept.cells) {
    const p = world.grid.centerOf(index);
    assert.ok(Math.hypot(p.x - agent.position.x, p.z - agent.position.z) <= world.vision + 1e-9);
  }
  // Across a block the buildings stand in the way; along a street the view is open.
  const s = base.streets, x = base.avenues[0].x + 140;
  const north = {x, z: s[1].z - 8}, south = {x, z: s[2].z + 8};
  assert.equal(lineOfSight(world, north, south, world.grid.indexOf(south.x, south.z)), false);
  const along = {x: x + 9, z: north.z};
  assert.equal(lineOfSight(world, north, along, world.grid.indexOf(along.x, along.z)), true);
});

test('night shortens sight', () => {
  const night = createWorld(base, baselineDesign(base), {date: '2026-06-21', hour: 22});
  assert.ok(night.vision < world.vision);
});

test('agents start knowing nothing and plan only over what they remember', () => {
  const sim = createSim(world, {count: 2, seed: 1}), agent = sim.agents[0];
  assert.ok(agent.memory.cells.every(type => type === UNKNOWN));
  const door = world.places.find(place => place.kind === 'door');
  assert.equal(findPath(world.grid, agent.memory.cells, world.grid.indexOf(agent.position.x, agent.position.z), door.cell), null);
  assert.ok(findPath(world.grid, world.cells, world.grid.indexOf(agent.position.x, agent.position.z), door.cell), 'a route exists on the real ground');
});

test('couriers deliver, scouts survey, and both leave landmarks', () => {
  const sim = createSim(world, {count: 6, seed: 3});
  sim.run(600);
  const m = sim.metrics();
  assert.equal(m.courier.count, 4);
  assert.equal(m.scout.count, 2);
  assert.ok(m.courier.parcels > 0, 'parcels delivered');
  assert.ok(m.scout.surveyed > 0, 'checkpoints surveyed');
  assert.ok(sim.agents.every(agent => agent.memory.landmarks.length > 0));
  assert.ok(sim.agents.some(agent => agent.memory.landmarks.some(landmark => landmark.kind === 'slow')), 'sheds are remembered');
});

test('the same seed gives the same run', () => {
  const a = createSim(world, {count: 4, seed: 9}), b = createSim(world, {count: 4, seed: 9});
  a.run(120); b.run(120);
  assert.deepEqual(a.agents.map(agent => agent.position), b.agents.map(agent => agent.position));
});
