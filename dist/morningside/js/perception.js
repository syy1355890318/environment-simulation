// What an agent can sense right now: a cone of vision that buildings block, plus its immediate surroundings.
import {distance} from './world.js';

// Delivery robots carry cameras all round; buildings, not the field of view, limit what they see.
export const FOV = 2 * Math.PI, NEAR = 1.6;
const SAMPLE = 0.5;

export const angleBetween = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// True when no building lies between the eye and the target cell. The target itself may be a building.
export function lineOfSight(world, eye, target, targetIndex) {
  const length = distance(eye, target), steps = Math.ceil(length / SAMPLE);
  for (let step = 1; step < steps; step++) {
    const index = world.grid.indexOf(eye.x + (target.x - eye.x) * step / steps, eye.z + (target.z - eye.z) * step / steps);
    if (index === targetIndex) return true;
    if (index < 0 || world.opaque[index]) return false;
  }
  return true;
}

export function inView(observer, point, range) {
  const d = distance(observer.position, point);
  if (d > range) return false;
  if (d <= NEAR || FOV >= 2 * Math.PI) return true;
  return angleBetween(Math.atan2(point.z - observer.position.z, point.x - observer.position.x), observer.heading) <= FOV / 2;
}

export function perceive(world, observer, others = [], range = world.vision) {
  const {grid} = world, eye = observer.position, cells = [], types = [];
  const reach = Math.ceil(range), home = grid.indexOf(eye.x, eye.z), seen = new Set();
  for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
    const index = grid.indexOf(eye.x + dx, eye.z + dz);
    if (index < 0) continue;
    const center = grid.centerOf(index);
    if (!inView(observer, center, range)) continue;
    if (index !== home && !lineOfSight(world, eye, center, index)) continue;
    cells.push(index);
    types.push(world.cells[index]);
    seen.add(index);
  }
  return {
    cells, types,
    places: world.places.filter(place => seen.has(place.cell)),
    agents: others.filter(other => inView(observer, other.position, range) && lineOfSight(world, eye, other.position, grid.indexOf(other.position.x, other.position.z)))
      .map(other => ({id: other.id, position: {...other.position}, heading: other.heading}))
  };
}
