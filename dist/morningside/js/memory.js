// One agent's spatial knowledge: the cells it has seen and the landmarks it has left.
import {UNKNOWN, SLOW, FAST, passable, distance} from './world.js';

const NOTES = {
  depot: 'Parcels are collected here.', charger: 'Recharges a battery.', checkpoint: 'A survey stop.',
  door: 'A customer\'s door.', slow: 'A shed or scaffold: slow going.', fast: 'A robot lane: quick going.'
};
const SPACING = 16;

export function createMemory(grid) {
  const size = grid.W * grid.H, cells = new Uint8Array(size), swept = new Uint8Array(size), landmarks = [];
  let known = 0, passableKnown = 0, serial = 0;

  function leave(data, time) {
    const landmark = {id: `L${++serial}`, foundAt: time, visits: 0, routes: {}, note: NOTES[data.kind], ...data, position: {...data.position}};
    landmarks.push(landmark);
    return landmark;
  }

  // Records a percept and returns the landmarks it led to.
  function observe(percept, time) {
    const found = [];
    percept.cells.forEach((index, n) => {
      const before = cells[index], type = percept.types[n];
      if (before === UNKNOWN) known++;
      passableKnown += (passable(type) ? 1 : 0) - (passable(before) ? 1 : 0);
      cells[index] = type;
      swept[index] = 1;
      // Ground that changes how fast one can go is worth remembering as a landmark.
      if ((type === SLOW || type === FAST) && before !== type) {
        const kind = type === SLOW ? 'slow' : 'fast', position = grid.centerOf(index);
        if (!landmarks.some(item => item.kind === kind && distance(item.position, position) < SPACING))
          found.push(leave({kind, name: kind === 'slow' ? 'Shed' : 'Robot lane', position, cell: index}, time));
      }
    });
    for (const place of percept.places) {
      if (!landmarks.some(item => item.placeId === place.id))
        found.push(leave({kind: place.kind, name: place.name, placeId: place.id, position: place.position, cell: place.cell}, time));
    }
    return found;
  }

  // Remember how far it was to walk between two landmarks, keeping the shortest.
  function recordRoute(from, to, length) {
    if (!from || from === to) return;
    const best = Math.min(length, from.routes[to.id] ?? Infinity);
    from.routes[to.id] = to.routes[from.id] = best;
  }

  // Without landmarks nothing about where things are carries over, so the block must be searched again.
  function startTrip(keepLandmarks) {
    if (keepLandmarks) return;
    landmarks.length = 0;
    swept.fill(0);
  }

  return {
    grid, cells, swept, landmarks, observe, recordRoute, startTrip,
    resweep: () => swept.fill(0),
    landmarkFor: placeId => landmarks.find(item => item.placeId === placeId) || null,
    stats: () => ({known, passableKnown, landmarks: landmarks.length})
  };
}
