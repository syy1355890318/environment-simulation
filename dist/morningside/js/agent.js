// A spatial agent: it senses, remembers, decides and steers. It never touches the true block.
// Couriers carry parcels from the depot to doors, watching their battery.
// Scouts survey the neighborhood: they must find every checkpoint and report back to the depot.
import {FREE, SLOW, FAST, SHADE, GROUND, distance} from './world.js';
import {createMemory} from './memory.js';
import {findPath, findFrontier, isFrontier, smoothPath, clearLine} from './planner.js';

export const AGENT = {
  speed: {courier: 1.6, scout: 1.3},
  // What each ground is worth when planning: couriers weigh battery as well as time.
  costs: {
    courier: {[FREE]: 1, [SHADE]: 0.8, [SLOW]: 2.6, [FAST]: 0.6},
    scout: {[FREE]: 1, [SHADE]: 1, [SLOW]: 2.2, [FAST]: 0.62}
  },
  battery: 600, lowBattery: 0.3, flatSpeed: 0.35,
  arrive: 1.4, turnRate: 5, personalSpace: 1.8
};
const STOP = {x: 0, z: 0};
const TRAIL_SPACING = 1, TRAIL_LENGTH = 600;

export function createAgent({id, type, home, grid, random, doors = [], checkpoints = [], charger = null}) {
  const memory = createMemory(grid);
  const agent = {
    id, type, memory,
    position: {...home.position},
    heading: random() * Math.PI * 2,
    status: 'Starting', path: null, target: null, visible: [],
    odometer: 0, energy: 0, battery: AGENT.battery,
    trips: [], trip: null, stage: 'pickup', job: null, trail: [{...home.position}], charges: 0, surveyed: 0
  };
  let pathIndex = 0, pause = 0, pendingTrip = false, decideIn = 0, stuck = 0, lastLandmark = null, legStart = 0, squeeze = 0;

  const here = () => grid.indexOf(agent.position.x, agent.position.z);
  const options = () => ({costs: AGENT.costs[type]});

  function startTrip(time, useLandmarks) {
    memory.startTrip(useLandmarks);
    agent.trip = {index: agent.trips.length + 1, startedAt: time, odometer: agent.odometer, energy: agent.energy, visited: new Set(), landmarks: useLandmarks};
    if (type === 'courier') agent.job = doors[Math.floor(random() * doors.length)];
    lastLandmark = null;
    legStart = agent.odometer;
    agent.path = agent.target = null;
  }
  function finishTrip(time) {
    const {index, startedAt, odometer, energy, landmarks} = agent.trip;
    agent.trips.push({index, time: time - startedAt, distance: agent.odometer - odometer, energy: agent.energy - energy, landmarks});
    pendingTrip = true;
    pause = 1;
  }

  // Where the agent wants to be: a remembered landmark, or a known address it has not yet seen.
  function wanted() {
    if (type === 'courier') {
      // Low battery: the charger's address is known; finding the way there is not.
      if (charger && agent.battery / AGENT.battery < AGENT.lowBattery) return {landmark: memory.landmarkFor(charger.id), address: charger.position};
      if (agent.stage === 'pickup') return {landmark: memory.landmarkFor('depot'), address: home.position};
      // Dispatch gives the address; the way there is the courier's own problem.
      return {landmark: memory.landmarkFor(agent.job.id), address: agent.job.position};
    }
    // The survey list gives addresses; a checkpoint already found is a landmark to walk straight to.
    const left = checkpoints.filter(place => !agent.trip.visited.has(place.id));
    if (!left.length) return {landmark: memory.landmarkFor('depot'), address: home.position};
    const found = left.map(place => memory.landmarkFor(place.id)).filter(Boolean);
    if (found.length) return {landmark: nearest(found)};
    const blocks = place => Math.abs(place.position.x - agent.position.x) + Math.abs(place.position.z - agent.position.z);
    return {address: left.reduce((best, place) => blocks(place) < blocks(best) ? place : best).position};
  }
  // Prefer a distance the agent has actually walked over a straight-line guess.
  function nearest(landmarks) {
    const estimate = item => lastLandmark?.routes[item.id] ?? distance(agent.position, item.position) * 1.3;
    return landmarks.reduce((best, item) => estimate(item) < estimate(best) ? item : best);
  }

  function follow(route, target, status) {
    agent.path = smoothPath(grid, memory.cells, route);
    pathIndex = Math.min(1, agent.path.length - 1);
    agent.target = target;
    agent.status = status;
  }
  function describe(goal) {
    if (goal.landmark?.kind === 'charger') return 'Going to charge';
    if (type === 'courier') return agent.stage === 'pickup' ? 'Back to the depot' : `Delivering to ${agent.job.name}`;
    if (goal.landmark?.kind === 'depot') return 'Reporting to the depot';
    if (goal.landmark) return `Surveying ${goal.landmark.name}`;
    return `Looking for a checkpoint (${agent.trip.visited.size} of ${checkpoints.length})`;
  }

  function decide() {
    const cell = here(), goal = wanted();
    if (goal.landmark) {
      const route = findPath(grid, memory.cells, cell, goal.landmark.cell, options());
      if (route) { follow(route, {kind: 'landmark', landmark: goal.landmark}, describe(goal)); return; }
    }
    // Keep walking to a frontier that is still worth reaching.
    if (!goal.landmark && !goal.address && agent.target?.kind === 'frontier' && agent.path && isFrontier(grid, memory.cells, memory.swept, agent.target.cell)) return;
    const toward = goal.address || goal.landmark?.position;
    let route = findFrontier(grid, memory.cells, memory.swept, cell, {...options(), toward});
    if (!route) {
      memory.resweep();
      route = findFrontier(grid, memory.cells, memory.swept, cell, {...options(), toward});
    }
    if (route) follow(route, {kind: 'frontier', cell: route.at(-1)}, describe(goal));
    else { agent.path = agent.target = null; agent.status = 'Nowhere left to look'; }
  }

  function arrive(landmark, time) {
    memory.recordRoute(lastLandmark, landmark, agent.odometer - legStart);
    lastLandmark = landmark;
    legStart = agent.odometer;
    landmark.visits++;
    agent.path = agent.target = null;
    if (landmark.kind === 'charger') { agent.battery = AGENT.battery; agent.charges++; pause = 3; agent.status = 'Charging'; return; }
    if (type === 'scout') {
      if (landmark.kind === 'checkpoint') { agent.trip.visited.add(landmark.placeId); agent.surveyed++; pause = 0.5; agent.status = `Surveyed ${landmark.name}`; }
      else if (landmark.kind === 'depot' && agent.trip.visited.size >= checkpoints.length) { agent.status = 'Reported'; finishTrip(time); }
      return;
    }
    if (agent.stage === 'pickup' && landmark.kind === 'depot') {
      agent.stage = 'deliver';
      pause = 1;
      agent.status = `Parcel for ${agent.job.name}`;
    } else if (agent.stage === 'deliver' && landmark.placeId === agent.job.id) {
      agent.stage = 'pickup';
      agent.status = `Delivered to ${agent.job.name}`;
      finishTrip(time);
    }
  }

  // Did the agent just reach something it was after?
  function reached(time) {
    const near = item => distance(agent.position, item.position) < AGENT.arrive;
    if (agent.target?.kind === 'landmark' && near(agent.target.landmark)) return arrive(agent.target.landmark, time), true;
    if (type !== 'scout') return false;
    const passing = memory.landmarks.find(item => item.kind === 'checkpoint' && !agent.trip.visited.has(item.placeId) && near(item));
    if (passing) arrive(passing, time);
    return !!passing;
  }

  // One tick of thinking. Returns the velocity the agent wants.
  agent.step = (dt, percept, time, useLandmarks) => {
    if (!agent.trip) startTrip(time, useLandmarks);
    agent.visible = percept.cells;
    squeeze = Math.max(0, squeeze - dt);
    const found = memory.observe(percept, time);
    if (pause > 0) {
      pause -= dt;
      if (pause <= 0 && pendingTrip) { pendingTrip = false; startTrip(time, useLandmarks); }
      return STOP;
    }
    if (reached(time)) return STOP;
    decideIn -= dt;
    if (!agent.path || found.some(item => item.placeId) || decideIn <= 0) { decide(); decideIn = 1.5; }
    if (!agent.path) return STOP;
    // Move on to the next leg early only when the way to it is already clear; otherwise finish the corner.
    while (pathIndex < agent.path.length - 1) {
      const gap = distance(agent.position, agent.path[pathIndex]);
      if (gap >= 0.7 || (gap >= 0.2 && !clearLine(grid, memory.cells, agent.position, agent.path[pathIndex + 1], SLOW))) break;
      pathIndex++;
    }
    const waypoint = agent.path[pathIndex];
    if (pathIndex === agent.path.length - 1 && distance(agent.position, waypoint) < 0.3) { agent.path = null; decideIn = 0; return STOP; }

    let dx = waypoint.x - agent.position.x, dz = waypoint.z - agent.position.z;
    const length = Math.hypot(dx, dz) || 1;
    dx /= length; dz /= length;
    // Steer around others in view, keeping to the right, and slow when one is close ahead.
    let slow = 1;
    for (const other of percept.agents) {
      const gap = distance(agent.position, other.position);
      if (gap >= AGENT.personalSpace || gap === 0) continue;
      const weight = (AGENT.personalSpace - gap) / AGENT.personalSpace;
      const ax = (agent.position.x - other.position.x) / gap, az = (agent.position.z - other.position.z) / gap;
      const ahead = -(ax * Math.cos(agent.heading) + az * Math.sin(agent.heading)) > 0.3;
      dx += ax * weight * 1.5 - Math.sin(agent.heading) * weight * (ahead ? 0.9 : 0);
      dz += az * weight * 1.5 + Math.cos(agent.heading) * weight * (ahead ? 0.9 : 0);
      if (ahead && gap < 1) slow = Math.min(slow, 0.45);
    }
    const turn = Math.atan2(Math.sin(Math.atan2(dz, dx) - agent.heading), Math.cos(Math.atan2(dz, dx) - agent.heading));
    agent.heading += Math.max(-AGENT.turnRate * dt, Math.min(AGENT.turnRate * dt, turn));
    const flat = type === 'courier' && agent.battery <= 0 ? AGENT.flatSpeed : 1;
    const speed = AGENT.speed[type] * Math.max(0.15, Math.cos(Math.min(Math.abs(turn), Math.PI / 2))) * slow * flat;
    return {x: Math.cos(agent.heading) * speed, z: Math.sin(agent.heading) * speed};
  };

  // The simulation reports where the agent actually ended up and on what ground.
  agent.moved = (position, ground, wanted, dt) => {
    const step = distance(agent.position, position), spent = step * (GROUND[ground]?.energy ?? 1);
    agent.position = position;
    agent.odometer += step;
    agent.energy += spent;
    if (type === 'courier') agent.battery = Math.max(0, agent.battery - spent);
    if (distance(agent.trail.at(-1), position) >= TRAIL_SPACING) {
      agent.trail.push({...position});
      if (agent.trail.length > TRAIL_LENGTH) agent.trail.shift();
    }
    stuck = wanted > 0.02 && step < wanted * 0.25 ? stuck + dt : 0;
    if (stuck > 2.5) {
      // Boxed in: turn aside, allow a tighter squeeze for a moment, and think again.
      stuck = 0;
      squeeze = 2;
      agent.heading += (random() - 0.5) * 3;
      decideIn = 0;
    }
  };
  agent.squeezing = () => squeeze > 0;
  agent.pathAhead = () => agent.path ? [agent.position, ...agent.path.slice(pathIndex)] : [];
  return agent;
}
