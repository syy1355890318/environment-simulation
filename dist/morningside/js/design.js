// The environment designer's choices, how to vary them, and how a design is scored.
// A design places the depot and charger, paints robot lanes on sidewalks (fast ground) and opens
// mid-block crossings across the long cross-street blocks. Everything else is the real neighborhood.
import {baselineDesign, createWorld, passable} from './world.js';
import {createSim, mulberry} from './sim.js';

export const BUDGET = {lanes: 3, midblocks: 2, laneLength: [30, 70]};
export const RUN = {seconds: 900, count: 6, seeds: [1, 2]};

const clone = design => JSON.parse(JSON.stringify(design));
const pick = (random, list) => list[Math.floor(random() * list.length)];
const between = (random, lo, hi) => lo + random() * (hi - lo);
const round = value => Math.round(value);

function bounds(base) {
  return {x0: base.avenues[0].x + 12, x1: base.avenues[1].x - 12, z: base.streets.map(street => street.z)};
}
// A point somewhere on the sidewalks, chosen along a block face.
function sidewalkPoint(base, random) {
  const {x0, x1, z} = bounds(base), block = Math.floor(random() * 4), side = pick(random, ['n', 's', 'w', 'e']);
  if (side === 'n') return {x: round(between(random, x0, x1)), z: round(z[block + 1] + 8)};
  if (side === 's') return {x: round(between(random, x0, x1)), z: round(z[block] - 8)};
  const zz = round(between(random, z[block + 1] + 10, z[block] - 10));
  return side === 'w' ? {x: round(base.avenues[0].x + 9), z: zz} : {x: round(base.avenues[1].x - 9), z: zz};
}
function randomLane(base, random) {
  const {x0, x1, z} = bounds(base), block = Math.floor(random() * 4), side = pick(random, ['n', 's', 'n', 's', 'w', 'e']);
  const length = round(between(random, ...BUDGET.laneLength));
  const center = side === 'n' || side === 's' ? round(between(random, x0 + length / 2, x1 - length / 2))
    : round(between(random, z[block + 1] + length / 2, z[block] - length / 2));
  return {block, side, center, length};
}
const randomMidblock = (base, random) => {
  const {x0, x1} = bounds(base);
  return {street: 1 + Math.floor(random() * 3), x: round(between(random, x0 + 30, x1 - 30))};
};

// One change to a design. Each keeps within the budget.
const MUTATIONS = [
  (design, base, random) => { design.depot = sidewalkPoint(base, random); return 'Moved the depot'; },
  (design, base, random) => { design.charger = sidewalkPoint(base, random); return 'Moved the charger'; },
  (design, base, random) => {
    if (design.lanes.length >= BUDGET.lanes) design.lanes.splice(Math.floor(random() * design.lanes.length), 1);
    design.lanes.push(randomLane(base, random));
    return 'Painted a robot lane';
  },
  (design, base, random) => {
    if (!design.lanes.length) return null;
    const lane = pick(random, design.lanes);
    lane.center = round(lane.center + between(random, -30, 30));
    return 'Shifted a robot lane';
  },
  (design, base, random) => {
    if (design.midblocks.length >= BUDGET.midblocks) design.midblocks.splice(Math.floor(random() * design.midblocks.length), 1);
    design.midblocks.push(randomMidblock(base, random));
    return 'Opened a mid-block crossing';
  },
  (design, base, random) => {
    if (!design.midblocks.length) return null;
    design.midblocks.splice(Math.floor(random() * design.midblocks.length), 1);
    return 'Closed a mid-block crossing';
  },
  (design, base, random) => {
    if (!design.lanes.length) return null;
    design.lanes.splice(Math.floor(random() * design.lanes.length), 1);
    return 'Removed a robot lane';
  }
];

// Every place must be reachable from the depot on the real ground.
export function valid(world) {
  const {grid, cells} = world, seen = new Uint8Array(cells.length), depot = world.places.find(p => p.kind === 'depot');
  if (depot.cell < 0) return false;
  const stack = [depot.cell];
  seen[depot.cell] = 1;
  while (stack.length) {
    const index = stack.pop();
    for (const next of [index - 1, index + 1, index - grid.W, index + grid.W]) {
      if (next >= 0 && next < cells.length && !seen[next] && passable(cells[next])) { seen[next] = 1; stack.push(next); }
    }
  }
  return world.places.every(place => place.cell >= 0 && seen[place.cell]);
}

// A new design one or two changes away from `parent`.
export function vary(base, parent, random, when) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const design = clone(parent), changes = [];
    const count = random() < 0.5 ? 1 : 2;
    while (changes.length < count) {
      const change = pick(random, MUTATIONS)(design, base, random);
      if (change) changes.push(change);
    }
    if (valid(createWorld(base, design, when))) return {design, changes};
  }
  return {design: clone(parent), changes: []};
}

export {baselineDesign, mulberry};

// Run a design under the same conditions as every other and report the averaged measurements.
export function evaluate(base, design, when, {seconds = RUN.seconds, count = RUN.count, seeds = RUN.seeds} = {}) {
  const world = createWorld(base, design, when), runs = [];
  for (const seed of seeds) {
    const sim = createSim(world, {count, seed});
    sim.run(seconds);
    runs.push(sim.metrics());
  }
  const mean = pick => runs.reduce((sum, run) => sum + (pick(run) ?? 0), 0) / runs.length;
  return {
    parcelsPerHour: mean(run => run.courier.perHour),
    energyPerParcel: mean(run => run.courier.energyPerParcel ?? run.courier.parcels),
    surveysPerHour: mean(run => run.scout.perHour),
    mapped: mean(run => run.mapped),
    runs: runs.length
  };
}

// One number to compare designs by: 100 is the baseline street. Couriers' throughput counts for 40,
// their battery per parcel for 20, and scouts' surveys for 40.
export function score(result, reference) {
  const ratio = (value, base) => base > 0 ? value / base : 1;
  const efficiency = result.energyPerParcel > 0 && reference.energyPerParcel > 0 ? reference.energyPerParcel / result.energyPerParcel : 1;
  return 100 * (0.4 * ratio(result.parcelsPerHour, reference.parcelsPerHour) + 0.2 * efficiency + 0.4 * ratio(result.surveysPerHour, reference.surveysPerHour));
}

// One recorded run, for showing how agents behave in a design: where they went and how often.
export function trace(base, design, when, {seconds = RUN.seconds, count = RUN.count, seed = 1} = {}) {
  const sim = createSim(createWorld(base, design, when), {count, seed});
  sim.run(seconds);
  return {
    time: sim.time,
    visits: sim.visits,
    agents: sim.agents.map(agent => ({id: agent.id, type: agent.type, trail: agent.trail.flatMap(p => [p.x, p.z])})),
    metrics: sim.metrics()
  };
}

// Short description of what a design changes from the baseline.
export function summarize(design) {
  return {lanes: design.lanes.length, midblocks: design.midblocks.length};
}
