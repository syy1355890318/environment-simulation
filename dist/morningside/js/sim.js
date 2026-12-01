// Runs the agents against the true block in fixed steps, and measures how well they do.
import {UNKNOWN, GROUND, passable, distance} from './world.js';
import {perceive} from './perception.js';
import {createAgent} from './agent.js';

export const STEP = 0.2;
export const LIMITS = {min: 2, max: 10};
const MAX_STEPS_PER_CALL = 200, BODY = 0.3, GAP = 0.7, SQUEEZE_GAP = 0.3, SAME_PATCH = 9;

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Agents alternate courier, scout, courier, courier, scout… so any count has both kinds.
export const typeOf = n => n % 3 === 1 ? 'scout' : 'courier';

export function createSim(world, {count = 6, seed = 1, useLandmarks = true} = {}) {
  const {grid} = world, agents = [], visits = new Uint16Array(grid.W * grid.H);
  const depot = world.places.find(place => place.kind === 'depot');
  const doors = world.places.filter(place => place.kind === 'door');
  const checkpoints = world.places.filter(place => place.kind === 'checkpoint');
  const charger = world.places.find(place => place.kind === 'charger');
  let time = 0, pending = 0, landmarks = useLandmarks;

  function setCount(next) {
    const wanted = Math.max(LIMITS.min, Math.min(LIMITS.max, Math.round(next)));
    while (agents.length > wanted) agents.pop();
    while (agents.length < wanted) {
      const n = agents.length, type = typeOf(n);
      const serial = agents.filter(agent => agent.type === type).length + 1;
      agents.push(createAgent({id: `${type === 'courier' ? 'C' : 'S'}${serial}`, type, home: depot, grid, random: mulberry(seed * 1000 + n), doors, checkpoints, charger}));
    }
  }

  // The body must fit: its center and four points around it stand on passable ground.
  function fits(x, z) {
    for (const [ox, oz] of [[0, 0], [BODY, 0], [-BODY, 0], [0, BODY], [0, -BODY]]) {
      const index = grid.indexOf(x + ox, z + oz);
      if (index < 0 || !passable(world.cells[index])) return false;
    }
    return true;
  }
  function crowded(agent, x, z) {
    const gap = agent.squeezing() ? SQUEEZE_GAP : GAP;
    return agents.some(other => other !== agent && Math.hypot(other.position.x - x, other.position.z - z) < gap &&
      Math.hypot(other.position.x - x, other.position.z - z) < distance(other.position, agent.position));
  }

  // Cameras refresh every other step; seeing other robots, which is cheap, happens every step.
  const views = new Map();
  let tick = 0;
  function step() {
    time += STEP;
    tick++;
    for (const agent of agents) {
      const others = agents.filter(other => other !== agent);
      let percept = views.get(agent);
      if (!percept || tick % 2 === 0) views.set(agent, percept = perceive(world, agent, others));
      else percept = {...percept, places: [], agents: others.filter(other => distance(other.position, agent.position) < 3)
        .map(other => ({id: other.id, position: {...other.position}, heading: other.heading}))};
      const velocity = agent.step(STEP, percept, time, landmarks);
      const from = agent.position, ground = world.cells[grid.indexOf(from.x, from.z)];
      const scale = STEP * (GROUND[ground]?.speed ?? 1);
      const dx = velocity.x * scale, dz = velocity.z * scale, wanted = Math.hypot(dx, dz);
      let to = from;
      // Try the full move, then sliding along a wall, then stepping back to the middle of the cell.
      const middle = grid.centerOf(grid.indexOf(from.x, from.z)), off = distance(from, middle) || 1;
      const recenter = [(middle.x - from.x) / off * wanted, (middle.z - from.z) / off * wanted];
      for (const [mx, mz] of [[dx, dz], [dx, 0], [0, dz], recenter]) {
        const x = from.x + mx, z = from.z + mz;
        if (Math.hypot(mx, mz) >= wanted * 0.3 && wanted > 0 && fits(x, z) && !crowded(agent, x, z)) { to = {x, z}; break; }
      }
      const before = grid.indexOf(from.x, from.z), after = grid.indexOf(to.x, to.z);
      if (after !== before && visits[after] < 65535) visits[after]++;
      agent.moved(to, ground, wanted, STEP);
    }
  }

  setCount(count);

  return {
    world, agents, visits,
    get time() { return time; },
    get useLandmarks() { return landmarks; },
    setCount,
    setLandmarks(value) { landmarks = !!value; },
    step,
    run(seconds) { while (time < seconds - 1e-9) step(); },
    // Advance by wall-clock milliseconds already multiplied by the playback speed.
    advance(milliseconds) {
      pending += milliseconds;
      let steps = 0;
      while (pending >= STEP * 1000 - 1e-6 && steps++ < MAX_STEPS_PER_CALL) { pending -= STEP * 1000; step(); }
      if (pending > STEP * 1000) pending = 0;
    },
    agent: id => agents.find(agent => agent.id === id) || null,
    // For each cell, how many agents know it.
    sharedKnowledge() {
      const counts = new Uint8Array(grid.W * grid.H);
      for (const agent of agents) {
        const cells = agent.memory.cells;
        for (let index = 0; index < counts.length; index++) if (cells[index] !== UNKNOWN) counts[index]++;
      }
      return counts;
    },
    // For each landmark anyone has left, how many agents have it.
    landmarkHeat() {
      const heat = [];
      for (const agent of agents) for (const landmark of agent.memory.landmarks) {
        let entry = heat.find(item => landmark.placeId ? item.placeId === landmark.placeId
          : item.kind === landmark.kind && distance(item.position, landmark.position) < SAME_PATCH);
        if (!entry) heat.push(entry = {name: landmark.name, kind: landmark.kind, placeId: landmark.placeId, position: landmark.position, holders: new Set()});
        entry.holders.add(agent.id);
      }
      return heat.map(({holders, ...entry}) => ({...entry, count: holders.size}));
    },
    metrics: () => measure(world, agents, time)
  };
}

// Performance, per goal. Couriers: parcels delivered per hour and battery spent per parcel.
// Scouts: checkpoints surveyed per hour, and the time of their later rounds against the first.
export function measure(world, agents, time) {
  const hours = Math.max(time, 1) / 3600;
  const average = list => list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : null;
  const couriers = agents.filter(agent => agent.type === 'courier'), scouts = agents.filter(agent => agent.type === 'scout');
  const parcels = couriers.flatMap(agent => agent.trips), rounds = scouts.flatMap(agent => agent.trips);
  const energy = couriers.reduce((sum, agent) => sum + agent.energy, 0);
  return {
    time,
    courier: {
      count: couriers.length,
      parcels: parcels.length,
      perHour: couriers.length ? parcels.length / couriers.length / hours : 0,
      meanTime: average(parcels.map(trip => trip.time)),
      energyPerParcel: parcels.length ? energy / parcels.length : null,
      charges: couriers.reduce((sum, agent) => sum + agent.charges, 0)
    },
    scout: {
      count: scouts.length,
      rounds: rounds.length,
      surveyed: scouts.reduce((sum, agent) => sum + agent.surveyed, 0),
      perHour: scouts.length ? scouts.reduce((sum, agent) => sum + agent.surveyed, 0) / scouts.length / hours : 0,
      firstTime: average(rounds.filter(trip => trip.index === 1).map(trip => trip.time)),
      laterTime: average(rounds.filter(trip => trip.index > 1).map(trip => trip.time)),
      // Partial credit for the round in progress keeps short runs comparable.
      found: scouts.reduce((sum, agent) => sum + (agent.trip?.visited.size || 0), 0)
    },
    mapped: average(agents.map(agent => agent.memory.stats().passableKnown / world.passableCount))
  };
}
