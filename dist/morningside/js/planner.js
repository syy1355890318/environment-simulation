// Route planning over an agent's own memory. Nothing here can see the true block.
import {FREE, OBSTACLE, SLOW, FAST, SHADE, passable, distance} from './world.js';

const DIAGONAL = Math.SQRT2;
const MOVES = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, DIAGONAL], [1, -1, DIAGONAL], [-1, 1, DIAGONAL], [-1, -1, DIAGONAL]];

function createHeap() {
  const keys = [], values = [];
  return {
    get size() { return keys.length; },
    clear() { keys.length = values.length = 0; },
    push(key, value) {
      let i = keys.length;
      keys.push(key); values.push(value);
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (keys[parent] <= key) break;
        keys[i] = keys[parent]; values[i] = values[parent];
        i = parent;
      }
      keys[i] = key; values[i] = value;
    },
    pop() {
      const top = values[0], key = keys.pop(), value = values.pop(), size = keys.length;
      if (size) {
        let i = 0;
        for (;;) {
          let child = 2 * i + 1;
          if (child >= size) break;
          if (child + 1 < size && keys[child + 1] < keys[child]) child++;
          if (keys[child] >= key) break;
          keys[i] = keys[child]; values[i] = values[child];
          i = child;
        }
        keys[i] = key; values[i] = value;
      }
      return top;
    }
  };
}

// Search buffers are reused between searches on grids of the same size; a stamp marks what is current.
const buffers = new Map();
function scratch(size) {
  let entry = buffers.get(size);
  if (!entry) buffers.set(size, entry = {cost: new Float32Array(size), parent: new Int32Array(size), stamp: new Uint32Array(size), done: new Uint32Array(size), now: 0, heap: createHeap()});
  entry.now++;
  entry.heap.clear();
  return entry;
}

// The default ground costs: how many meters of plain sidewalk a meter of each ground is worth.
export const COSTS = {[FREE]: 1, [SHADE]: 1, [SLOW]: 2.2, [FAST]: 0.62};
const cheapest = costs => Math.min(...Object.values(costs));

// Cheapest-first search through known, passable cells. `visit` may stop it by returning true.
function search(grid, cells, start, {costs = COSTS, blocked = null, heuristic = null}, visit) {
  const {W, H} = grid, s = scratch(W * H), {cost, parent, stamp, done, now, heap} = s;
  const open = index => passable(cells[index]) && !(blocked && blocked.has(index));
  const get = index => stamp[index] === now ? cost[index] : Infinity;
  stamp[start] = now; cost[start] = 0; parent[start] = -1;
  heap.push(0, start);
  while (heap.size) {
    const index = heap.pop();
    if (done[index] === now) continue;
    done[index] = now;
    if (visit(index, cost[index])) return {parent, stamp, now, reached: index};
    const i = index % W, j = (index - i) / W;
    for (const [di, dj, length] of MOVES) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const next = nj * W + ni;
      if (done[next] === now || !open(next)) continue;
      // No squeezing diagonally past a corner.
      if (di && dj && (!open(index + di) || !open(index + dj * W))) continue;
      const total = cost[index] + length * (costs[cells[next]] ?? 1);
      if (total >= get(next)) continue;
      stamp[next] = now; cost[next] = total; parent[next] = index;
      heap.push(total + (heuristic ? heuristic(next) : 0), next);
    }
  }
  return {parent, stamp, now, reached: -1};
}

function trace(result, end) {
  const route = [];
  for (let index = end; index >= 0; index = result.parent[index]) route.push(index);
  return route.reverse();
}

export function findPath(grid, cells, start, goal, options = {}) {
  if (start < 0 || goal < 0 || !passable(cells[goal])) return null;
  const target = grid.centerOf(goal), scale = cheapest(options.costs || COSTS);
  const result = search(grid, cells, start, {...options, heuristic: index => distance(grid.centerOf(index), target) * scale}, index => index === goal);
  return result.reached < 0 ? null : trace(result, goal);
}

// Cheapest cost of walking from start to every cell, for measuring true walking distance.
export function costField(grid, cells, start, options = {}) {
  const field = new Float32Array(grid.W * grid.H).fill(Infinity);
  search(grid, cells, start, options, (index, cost) => { field[index] = cost; return false; });
  return field;
}

// A frontier is a known, passable cell next to ground not yet looked at.
export function isFrontier(grid, cells, swept, index) {
  if (!passable(cells[index])) return false;
  const {W} = grid, i = index % W;
  for (const next of [i > 0 ? index - 1 : -1, i < W - 1 ? index + 1 : -1, index - W, index + W]) {
    if (next >= 0 && next < cells.length && !swept[next] && cells[next] !== OBSTACLE) return true;
  }
  return false;
}

// The nearest frontier, or with `toward` the one that best leads to that point.
// Beyond what it knows, an agent expects to walk the Manhattan grid: blocks along, then blocks across,
// so the search is drawn toward the address by that distance and stops at the first frontier it settles.
export function findFrontier(grid, cells, swept, start, options = {}) {
  if (start < 0) return null;
  const toward = options.toward;
  const heuristic = toward ? index => { const p = grid.centerOf(index); return 3 * (Math.abs(p.x - toward.x) + Math.abs(p.z - toward.z)); } : null;
  const result = search(grid, cells, start, {...options, heuristic}, index => isFrontier(grid, cells, swept, index));
  return result.reached < 0 ? null : trace(result, result.reached);
}

// A straight walk is clear when the remembered ground along it, at body width, is passable and of one kind.
export function clearLine(grid, cells, a, b, kind = FREE) {
  const length = distance(a, b), steps = Math.max(1, Math.ceil(length / 0.3));
  const px = length ? -(b.z - a.z) / length * 0.35 : 0, pz = length ? (b.x - a.x) / length * 0.35 : 0;
  for (let step = 0; step <= steps; step++) {
    const x = a.x + (b.x - a.x) * step / steps, z = a.z + (b.z - a.z) * step / steps;
    for (const side of [-1, 0, 1]) {
      const index = grid.indexOf(x + px * side, z + pz * side);
      if (index < 0) return false;
      const type = cells[index];
      if (!passable(type)) return false;
      // Do not cut across ground that costs more than what the route was planned over.
      if (type === SLOW && kind !== SLOW) return false;
    }
  }
  return true;
}

// Turn a cell-by-cell route into a few straight legs.
export function smoothPath(grid, cells, route) {
  const points = route.map(grid.centerOf);
  if (points.length < 3) return points;
  const result = [points[0]];
  let anchor = 0;
  for (let i = 2; i < points.length; i++) {
    const kind = cells[route[anchor]] === SLOW || cells[route[i]] === SLOW ? SLOW : FREE;
    if (clearLine(grid, cells, points[anchor], points[i], kind)) continue;
    result.push(points[i - 1]);
    anchor = i - 1;
  }
  result.push(points.at(-1));
  return result;
}

export function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
  return total;
}
