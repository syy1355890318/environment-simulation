// The true state of the block, built from real geometry, a design and a moment in time.
// Agents never read this directly; only perception and the simulation's physics do.
import {isCrossingCode} from './data.js';
import {sunPosition, shadeMask} from './sun.js';

export const UNKNOWN = 0, FREE = 1, OBSTACLE = 2, SLOW = 3, FAST = 4, SHADE = 5;
export const passable = type => type === FREE || type === SLOW || type === FAST || type === SHADE;

// What each kind of ground does to an agent. Slow ground: sidewalk sheds and scaffolds (real DOB permits).
// Fast ground: a robot lane the designer paints. Shade: real building shadows at that hour keep a robot cool.
export const GROUND = {
  [FREE]: {speed: 1, energy: 1},
  [SLOW]: {speed: 0.45, energy: 2},
  [FAST]: {speed: 1.6, energy: 0.8},
  [SHADE]: {speed: 1, energy: 0.6}
};
export const VISION = {day: 10, night: 6};
export const HOT_SUN = 30; // degrees of sun elevation above which shade counts

// Real places, positioned from their street address on the grid (approximate within a storefront or two).
// at: [n, f] lies a fraction f of the way from cross street n (0 = W 110th) to the next one north.
export const CHECKPOINTS = [
  {id: 'station', name: '110 St Station', avenue: 'Broadway', at: [0, 0.12]},
  {id: 'toms', name: "Tom's Restaurant", avenue: 'Broadway', at: [1, 0.88]},
  {id: 'pastry', name: 'Hungarian Pastry Shop', avenue: 'Amsterdam Ave', at: [0, 0.5]},
  {id: 'books', name: 'Book Culture', x: 0.64, at: [1, 0.88]}
];

export function createGrid(W, H) {
  return {
    W, H,
    indexOf: (x, z) => {
      const i = Math.floor(x), j = Math.floor(z);
      return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i;
    },
    centerOf: index => ({x: index % W + .5, z: Math.floor(index / W) + .5})
  };
}

export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// The baseline design: every crossing open, depot and charger at fixed corners, no lanes or mid-block crossings.
export function baselineDesign(base) {
  const [s110, , s112] = base.streets, broadway = base.avenues[0].x, amsterdam = base.avenues[1].x;
  return {
    crossings: base.crossings.map(c => c.id),
    midblocks: [],
    lanes: [],
    depot: {x: broadway + 10, z: s112.z + 9},
    charger: {x: amsterdam - 40, z: s110.z - 8}
  };
}

// The cross street a block face or a mid-block crossing refers to: 0 is W 110th … 4 is W 114th.
const streetZ = (base, n) => base.streets[n].z;

// Snap a point to the nearest sidewalk-like cell of `cells`.
export function snap(grid, cells, point, ok = passable) {
  let best = -1, bestDistance = Infinity;
  const ci = Math.floor(point.x), cj = Math.floor(point.z);
  for (let r = 0; r < 40 && best < 0; r += 4) {
    for (let j = cj - r - 4; j <= cj + r + 4; j++) for (let i = ci - r - 4; i <= ci + r + 4; i++) {
      if (i < 0 || j < 0 || i >= grid.W || j >= grid.H || !ok(cells[j * grid.W + i])) continue;
      const d = Math.hypot(i + .5 - point.x, j + .5 - point.z);
      if (d < bestDistance) { bestDistance = d; best = j * grid.W + i; }
    }
  }
  return best;
}

// Cells of a lane: sidewalk along one face of a block. side: n, s (street faces) or w, e (avenue faces).
export function laneCells(base, codes, lane) {
  const {width: W} = base, block = lane.block, north = streetZ(base, block + 1), south = streetZ(base, block);
  const broadway = base.avenues[0].x, amsterdam = base.avenues[1].x, half = lane.length / 2, cells = [];
  let x0, x1, z0, z1;
  if (lane.side === 'n') [x0, x1, z0, z1] = [lane.center - half, lane.center + half, north, north + 12];
  else if (lane.side === 's') [x0, x1, z0, z1] = [lane.center - half, lane.center + half, south - 12, south];
  else if (lane.side === 'w') [x0, x1, z0, z1] = [broadway, broadway + 16, lane.center - half, lane.center + half];
  else [x0, x1, z0, z1] = [amsterdam - 12, amsterdam, lane.center - half, lane.center + half];
  for (let j = Math.max(0, Math.floor(z0)); j < Math.min(base.height, Math.ceil(z1)); j++)
    for (let i = Math.max(0, Math.floor(x0)); i < Math.min(W, Math.ceil(x1)); i++)
      if (codes[j * W + i] === 's') cells.push(j * W + i);
  return cells;
}

// Cells of a mid-block crossing: a 3 m strip across a cross street from curb to curb.
export function midblockCells(base, codes, crossing) {
  const {width: W} = base, z = streetZ(base, crossing.street), cells = [];
  for (let j = Math.floor(z - 14); j <= Math.ceil(z + 14); j++) for (let i = Math.floor(crossing.x - 1.5); i < Math.ceil(crossing.x + 1.5); i++) {
    if (i < 0 || j < 0 || i >= W || j >= base.height) continue;
    if (codes[j * W + i] === 'r') cells.push(j * W + i);
  }
  return cells;
}

// Households the couriers deliver to: a fixed sample of buildings, each with a doorstep on its frontage.
export function doorsteps(base, count = 10) {
  const candidates = base.buildings.map((building, n) => ({building, n})).filter(({building}) => building.frontage.length > 20);
  const picked = [];
  // Spread evenly through the list, which follows the footprint dataset's order.
  for (let k = 0; k < count && candidates.length; k++) picked.push(candidates[Math.floor((k + .5) * candidates.length / count)]);
  return picked.map(({building, n}, k) => {
    const cell = building.frontage.reduce((best, index) => {
      const p = {x: index % base.width + .5, z: Math.floor(index / base.width) + .5}, q = {x: best % base.width + .5, z: Math.floor(best / base.width) + .5};
      return distance(p, building.center) < distance(q, building.center) ? index : best;
    });
    return {id: `door-${n}`, name: `Door ${k + 1}`, kind: 'door', building: n, cell, position: {x: cell % base.width + .5, z: Math.floor(cell / base.width) + .5}};
  });
}

// Which buildings have a shed, scaffold or fence up on a date, from the permit record.
export function activeWorks(base, date) {
  return base.works.filter(work => work.from <= date && date <= work.to);
}

export function createWorld(base, design = baselineDesign(base), when = {date: '2026-06-21', hour: 14}) {
  const {width: W, height: H, codes} = base, grid = createGrid(W, H);
  const cells = new Uint8Array(W * H), opaque = new Uint8Array(W * H);
  const open = new Set(design.crossings);
  const openCodes = new Set(base.crossings.filter(c => open.has(c.id)).map(c => c.code));
  for (let index = 0; index < cells.length; index++) {
    const code = codes[index];
    cells[index] = code === 's' || (isCrossingCode(code) && openCodes.has(code)) ? FREE : OBSTACLE;
    if (code === 'b') opaque[index] = 1;
  }
  const midblock = design.midblocks.flatMap(crossing => midblockCells(base, codes, crossing));
  for (const index of midblock) cells[index] = FREE;

  // Shade only helps under a strong sun, when pavement and batteries heat up; in winter or at dusk it does nothing.
  const sun = sunPosition(when.date, when.hour);
  const shade = sun.elevation >= HOT_SUN ? shadeMask(base, sun, index => cells[index] === FREE) : new Uint8Array(cells.length);
  const shadeCells = [];
  for (let index = 0; index < cells.length; index++) if (shade[index]) { cells[index] = SHADE; shadeCells.push(index); }
  const laneSet = design.lanes.flatMap(lane => laneCells(base, codes, lane));
  for (const index of laneSet) cells[index] = FAST;
  const works = activeWorks(base, when.date), worked = new Set(works.map(work => work.building)), workCells = [];
  for (const n of worked) for (const index of base.buildings[n].frontage) if (passable(cells[index])) { cells[index] = SLOW; workCells.push(index); }

  const placeAt = (point, data) => {
    const cell = snap(grid, cells, point);
    return {...data, cell, position: grid.centerOf(cell)};
  };
  const street = n => base.streets[n].z, avenue = name => base.avenues.find(a => a.name === name).x;
  const checkpoints = CHECKPOINTS.map(item => {
    const [n, f] = item.at, z = street(n) + f * (street(n + 1) - street(n));
    const x = item.avenue === 'Broadway' ? avenue('Broadway') + 9 : item.avenue ? avenue(item.avenue) - 9 : avenue('Broadway') + item.x * (avenue('Amsterdam Ave') - avenue('Broadway'));
    return placeAt({x, z}, {id: item.id, name: item.name, kind: 'checkpoint'});
  });
  const places = [
    placeAt(design.depot, {id: 'depot', name: 'Depot', kind: 'depot'}),
    placeAt(design.charger, {id: 'charger', name: 'Charger', kind: 'charger'}),
    ...checkpoints,
    ...doorsteps(base).map(door => placeAt(door.position, door))
  ];
  let passableCount = 0;
  for (const type of cells) if (passable(type)) passableCount++;
  return {
    base, design, when, grid, cells, opaque, places, sun, passableCount,
    vision: sun.elevation > -6 ? VISION.day : VISION.night,
    layers: {shade: shadeCells, lanes: laneSet, works: workCells, midblock},
    works
  };
}
