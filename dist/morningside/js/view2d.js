// Top-down drawing of the block as a pixel map, one pixel per meter: buildings shaded by their real
// height, asphalt with center lines, zebra crossings, paved sidewalks, garden yards and tree crowns.
import {isCrossingCode, insideRings} from './data.js';
import {UNKNOWN, OBSTACLE} from './world.js';

// Map colors. Colors are presentation only; the rules live in world.js.
export const PIXEL = {
  void: '#07080b', asphalt: '#1f2228', junction: '#2b2f37', centerLine: '#a68a3d', zebra: '#e4e4df', midblock: '#f3df8f',
  sidewalk: '#3a3f4a', seam: '#343843', curb: '#565c6a', grass: '#1d462f', speck: '#255a3b',
  canopy: '#2f8a4f', canopyLight: '#4cb06b', canopyDark: '#215f38',
  shed: '#ff8a3d', shedStripe: '#d4521c', lane: '#38d98a', laneStripe: '#1f9c5f', shadeTint: '#0a1230',
  depot: '#fafaf7', charger: '#56efd0', checkpoint: '#c2a5ff', door: '#ffe655',
  courier: '#effaff', scout: '#5ff2f6', trail: '#ffc478', plan: '#94ddff', frame: '#2a2c33', grid: 'rgba(255,255,255,0.05)'
};
// Taller buildings are lighter, so the plan still reads the third dimension.
const TOWERS = [[12, '#2445b8'], [22, '#2c56e0'], [35, '#3d6aff'], [Infinity, '#5a85ff']];
// Interface colors shared with the chart.
export const INK = {paper: '#0b0c10', faint: '#26272e', mid: '#9296a4', line: '#f1f2f5', blue: '#3d6aff'};

const hex = color => [1, 3, 5].map(n => parseInt(color.slice(n, n + 2), 16));
const mix = (a, b, t) => a.map((v, n) => Math.round(v + (b[n] - v) * t));
const shift = (rgb, amount) => rgb.map(v => Math.max(0, Math.min(255, Math.round(amount > 0 ? v + (255 - v) * amount : v * (1 + amount)))));
const C = Object.fromEntries(Object.entries(PIXEL).filter(([, v]) => v.startsWith('#')).map(([k, v]) => [k, hex(v)]));
const TOWER_RGB = TOWERS.map(([h, c]) => [h, hex(c)]);

// Which way each crossing's stripes run: across a street the bars run along it.
function crossingAxis(base) {
  if (base._crossingAxis) return base._crossingAxis;
  const boxes = {};
  base.codes.forEach((code, index) => {
    if (!isCrossingCode(code)) return;
    const i = index % base.width, j = Math.floor(index / base.width), b = boxes[code] ||= [i, i, j, j];
    b[0] = Math.min(b[0], i); b[1] = Math.max(b[1], i); b[2] = Math.min(b[2], j); b[3] = Math.max(b[3], j);
  });
  return base._crossingAxis = Object.fromEntries(Object.entries(boxes).map(([code, [x0, x1, z0, z1]]) => [code, z1 - z0 >= x1 - x0 ? 'z' : 'x']));
}
// How many crossing areas cover each cell; at a corner several overlap.
function crossingCover(base) {
  if (base._crossingCover) return base._crossingCover;
  const cover = new Uint8Array(base.width * base.height);
  for (const {outline} of base.crossings) {
    const xs = outline.map(p => p[0]), zs = outline.map(p => p[1]);
    for (let j = Math.floor(Math.min(...zs)); j <= Math.ceil(Math.max(...zs)); j++)
      for (let i = Math.floor(Math.min(...xs)); i <= Math.ceil(Math.max(...xs)); i++)
        if (i >= 0 && j >= 0 && i < base.width && j < base.height && insideRings([outline], i + .5, j + .5)) cover[j * base.width + i]++;
  }
  return base._crossingCover = cover;
}

// RGBA for every cell of one world.
export function paintPixels(world) {
  const {base, grid} = world, {W, H} = grid, codes = base.codes, data = new Uint8ClampedArray(W * H * 4);
  const lanes = new Set(world.layers.lanes), works = new Set(world.layers.works), shade = new Set(world.layers.shade), midblock = new Set(world.layers.midblock);
  const axis = crossingAxis(base), cover = crossingCover(base), building = n => n >= 0 && n < codes.length && codes[n] === 'b';
  const lines = new Set([...base.streets.map(s => `z${Math.min(H - 1, Math.floor(s.z))}`), ...base.avenues.map(a => `x${Math.min(W - 1, Math.floor(a.x))}`)]);
  const crowns = new Map();
  for (const tree of base.trees) {
    const [x, z] = tree.position;
    for (let j = Math.floor(z - 3); j <= z + 3; j++) for (let i = Math.floor(x - 3); i <= x + 3; i++) {
      const d = Math.hypot(i + .5 - x, j + .5 - z);
      if (d > 2.4 || i < 0 || j < 0 || i >= W || j >= H) continue;
      const index = j * W + i, tone = d > 1.9 ? 'canopyDark' : (i + .5 < x && j + .5 < z && d > .6) ? 'canopyLight' : 'canopy';
      if (!crowns.has(index) || tone === 'canopyLight') crowns.set(index, tone);
    }
  }
  for (let index = 0; index < codes.length; index++) {
    const code = codes[index], i = index % W, j = (index - i) / W;
    let rgb = C.void;
    if (code === 'b') {
      const h = base.heights[index], tone = TOWER_RGB.find(([limit]) => h < limit)[1];
      // Light from the upper left: a bright rim on the top and left edges, a dark one opposite.
      rgb = !building(index - W) || (i > 0 && !building(index - 1)) ? shift(tone, 0.28)
        : !building(index + W) || (i < W - 1 && !building(index + 1)) ? shift(tone, -0.35) : tone;
    } else if (code === 'y') rgb = (i * 7 + j * 13) % 11 === 0 ? C.speck : C.grass;
    else if (code === 'r') {
      if (midblock.has(index)) rgb = j % 2 ? C.midblock : C.asphalt;
      else rgb = (lines.has(`z${j}`) && i % 6 < 3) || (lines.has(`x${i}`) && j % 6 < 3) ? C.centerLine : C.asphalt;
    } else if (isCrossingCode(code)) rgb = cover[index] > 1 ? C.junction : (axis[code] === 'z' ? j : i) % 2 ? C.zebra : C.asphalt;
    else if (code === 's' || code === 't') {
      const curb = [index - 1, index + 1, index - W, index + W].some(n => n >= 0 && n < codes.length && (codes[n] === 'r' || isCrossingCode(codes[n])));
      rgb = curb ? C.curb : i % 4 === 0 || j % 4 === 0 ? C.seam : C.sidewalk;
    }
    if (crowns.has(index) && code !== 'b' && !works.has(index) && !lanes.has(index)) rgb = C[crowns.get(index)];
    if (works.has(index)) rgb = (i + j) % 4 < 2 ? C.shed : C.shedStripe;
    else if (lanes.has(index)) rgb = (i - j) % 6 === 0 ? C.laneStripe : C.lane;
    if (shade.has(index)) rgb = mix(rgb, C.shadeTint, 0.5);
    data.set([...rgb, 255], index * 4);
  }
  return data;
}

// The unchanging picture of one world, one pixel per meter.
export function paintStatic(world) {
  const {W, H} = world.grid;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), {width: W, height: H});
  canvas.getContext('2d').putImageData(new ImageData(paintPixels(world), W, H), 0, 0);
  return canvas;
}

// The building under a point, or -1.
export function buildingAt(world, point) {
  const index = world.grid.indexOf(point.x, point.z);
  return index < 0 ? -1 : world.base.owner[index];
}

// options.interactive: wheel to zoom, drag to pan, double-click to fit; options.onPick(point) on a plain click.
export function createView2D(canvas, options = {}) {
  const ctx = canvas.getContext('2d');
  let world = null, layer = null, fit = {scale: 1, x: 0, y: 0}, view = {scale: 1, x: 0, y: 0}, fitted = true;
  const ratio = () => window.devicePixelRatio || 1;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(rect.width * ratio()));
    canvas.height = Math.max(1, Math.round(rect.height * ratio()));
    if (world) layout();
  }
  function layout() {
    const {W, H} = world.grid, pad = 16 * ratio();
    const scale = Math.min((canvas.width - 2 * pad) / W, (canvas.height - 2 * pad) / H);
    fit = {scale, x: (canvas.width - W * scale) / 2, y: (canvas.height - H * scale) / 2};
    if (fitted) view = {...fit};
  }
  function fitView() { fitted = true; view = {...fit}; }
  const toScreen = p => ({x: view.x + p.x * view.scale, y: view.y + p.z * view.scale});

  function setWorld(next) {
    world = next;
    layer = paintStatic(world);
    resize();
  }

  // Zoom about a screen point (device pixels).
  function zoomAt(sx, sy, factor) {
    const scale = Math.max(fit.scale, Math.min(fit.scale * 24, view.scale * factor));
    const wx = (sx - view.x) / view.scale, wz = (sy - view.y) / view.scale;
    view = {scale, x: sx - wx * scale, y: sy - wz * scale};
    fitted = scale <= fit.scale * 1.0001;
    if (fitted) view = {...fit};
  }
  if (options.interactive) {
    let press = null;
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAt((event.clientX - rect.left) * ratio(), (event.clientY - rect.top) * ratio(), Math.exp(-event.deltaY * 0.0015));
    }, {passive: false});
    canvas.addEventListener('pointerdown', event => {
      press = {x: event.clientX, y: event.clientY, vx: view.x, vy: view.y, moved: false};
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (!press) return;
      const dx = event.clientX - press.x, dy = event.clientY - press.y;
      if (!press.moved && Math.hypot(dx, dy) < 4) return;
      press.moved = true;
      fitted = false;
      view = {...view, x: press.vx + dx * ratio(), y: press.vy + dy * ratio()};
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointerup', event => {
      if (press && !press.moved) options.onPick?.(pick(event.clientX, event.clientY));
      press = null;
      canvas.style.cursor = '';
    });
    canvas.addEventListener('dblclick', () => fitView());
  }

  function dot(p, radius, fill, stroke, width = 1) {
    const q = toScreen(p);
    ctx.beginPath();
    ctx.arc(q.x, q.y, radius, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
  }
  function line(points, color, width, dash = []) {
    if (points.length < 2) return;
    ctx.beginPath();
    points.forEach((p, n) => { const q = toScreen(p); n ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // A per-cell overlay drawn as its own pixel image.
  function overlay(paint) {
    const {W, H} = world.grid, image = new ImageData(W, H);
    paint(image.data);
    const temp = Object.assign(document.createElement('canvas'), {width: W, height: H});
    temp.getContext('2d').putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(temp, view.x, view.y, W * view.scale, H * view.scale);
  }
  // What one agent knows: ground it has not seen goes dark; what it sees now glows.
  function knowledge(agent) {
    const memory = agent.memory.cells, visible = new Set(agent.visible);
    overlay(data => {
      for (let index = 0; index < memory.length; index++) {
        if (memory[index] === UNKNOWN) data.set([0, 0, 0, 165], index * 4);
        else if (visible.has(index)) data.set([165, 221, 255, 40], index * 4);
      }
    });
  }
  function heat(values, max, rgb) {
    overlay(data => {
      for (let index = 0; index < values.length; index++) {
        if (!values[index]) continue;
        data.set([...rgb, Math.round(60 + 180 * Math.min(1, Math.sqrt(values[index] / max)))], index * 4);
      }
    });
  }
  function gridLines() {
    const {W, H} = world.grid, step = view.scale >= 8 * ratio() ? 1 : 0;
    if (!step) return;
    ctx.strokeStyle = PIXEL.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const x0 = Math.max(0, Math.floor(-view.x / view.scale)), x1 = Math.min(W, Math.ceil((canvas.width - view.x) / view.scale));
    const z0 = Math.max(0, Math.floor(-view.y / view.scale)), z1 = Math.min(H, Math.ceil((canvas.height - view.y) / view.scale));
    for (let i = Math.ceil(x0 / step) * step; i <= x1; i += step) { const x = Math.round(view.x + i * view.scale) + .5; ctx.moveTo(x, view.y + z0 * view.scale); ctx.lineTo(x, view.y + z1 * view.scale); }
    for (let j = Math.ceil(z0 / step) * step; j <= z1; j += step) { const y = Math.round(view.y + j * view.scale) + .5; ctx.moveTo(view.x + x0 * view.scale, y); ctx.lineTo(view.x + x1 * view.scale, y); }
    ctx.stroke();
  }

  const SYMBOL = {depot: 'D', charger: '+', checkpoint: '◆', door: '◇'};
  function placeMark(place, small) {
    const q = toScreen(place.position), size = Math.round(Math.max((small ? 5 : 8) * ratio(), view.scale * (place.kind === 'door' ? 2.2 : 3.2)));
    const x = Math.round(q.x - size / 2), y = Math.round(q.y - size / 2), drop = Math.max(1, Math.round(size * 0.18));
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x + drop, y + drop, size, size);
    ctx.fillStyle = PIXEL[place.kind];
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(1, size * 0.12);
    ctx.strokeRect(x, y, size, size);
    if (size >= 11 * ratio()) {
      ctx.fillStyle = '#000000';
      ctx.font = `bold ${Math.round(size * 0.66)}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(SYMBOL[place.kind], q.x, q.y + 1);
    }
    // Real places are named once zoomed in.
    if (place.kind === 'checkpoint' && view.scale >= 5 * ratio()) {
      ctx.font = `${11 * ratio()}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#000000cc';
      const text = place.name, w = ctx.measureText(text).width + 8 * ratio();
      ctx.fillRect(x + size + 4 * ratio(), q.y - 8 * ratio(), w, 16 * ratio());
      ctx.fillStyle = PIXEL.checkpoint;
      ctx.fillText(text, x + size + 8 * ratio(), q.y);
    }
  }
  function robot(agent, size, selected) {
    const q = toScreen(agent.position), r = size / 2;
    ctx.lineWidth = Math.max(1, size * 0.14);
    ctx.strokeStyle = '#000000';
    const drop = Math.max(1, Math.round(size * 0.2));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    if (agent.type === 'courier') ctx.fillRect(Math.round(q.x - r) + drop, Math.round(q.y - r) + drop, size, size);
    else { ctx.beginPath(); ctx.arc(q.x + drop, q.y + drop, r, 0, Math.PI * 2); ctx.fill(); }
    if (agent.type === 'courier') {
      // A white square robot with two eyes.
      const x = Math.round(q.x - r), y = Math.round(q.y - r);
      ctx.fillStyle = PIXEL.courier;
      ctx.fillRect(x, y, size, size);
      ctx.strokeRect(x, y, size, size);
      if (size >= 9 * ratio()) {
        ctx.fillStyle = '#111111';
        const eye = Math.max(1, Math.round(size * 0.16));
        ctx.fillRect(x + Math.round(size * 0.24), y + Math.round(size * 0.3), eye, eye);
        ctx.fillRect(x + Math.round(size * 0.6), y + Math.round(size * 0.3), eye, eye);
      }
    } else {
      ctx.beginPath();
      ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
      ctx.fillStyle = PIXEL.scout;
      ctx.fill();
      ctx.stroke();
    }
    if (selected) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * ratio();
      ctx.strokeRect(Math.round(q.x - r) - 3 * ratio(), Math.round(q.y - r) - 3 * ratio(), size + 6 * ratio(), size + 6 * ratio());
    }
  }

  // options: selected agent id, layer ('paths' | 'heat' | 'shared'), measure {points, route}, small (thumbnail marks).
  function draw(sim, drawOptions = {}) {
    if (!world) return;
    const k = ratio();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PIXEL.void;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layer, view.x, view.y, world.grid.W * view.scale, world.grid.H * view.scale);
    gridLines();
    // Dusk and night darken the street; robots and places stay lit.
    const dark = world.sun.elevation <= -6 ? 0.5 : world.sun.elevation <= 0 ? 0.35 : world.sun.elevation < 6 ? 0.18 : 0;
    if (dark) { ctx.fillStyle = `rgba(3,6,24,${dark})`; ctx.fillRect(view.x, view.y, world.grid.W * view.scale, world.grid.H * view.scale); }
    ctx.strokeStyle = PIXEL.frame;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(view.x) + .5, Math.round(view.y) + .5, Math.round(world.grid.W * view.scale), Math.round(world.grid.H * view.scale));
    const selected = sim && drawOptions.selected ? sim.agent(drawOptions.selected) : null;
    if (sim && drawOptions.layer === 'heat') heat(sim.visits, 12, [61, 99, 210]);
    if (sim && drawOptions.layer === 'shared') heat(sim.sharedKnowledge(), sim.agents.length, [34, 170, 170]);
    if (selected) knowledge(selected);
    if (drawOptions.building >= 0) {
      ctx.beginPath();
      for (const ring of world.base.buildings[drawOptions.building].outline) ring.forEach(([x, z], n) => { const q = toScreen({x, z}); n ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fill('evenodd');
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * k;
      ctx.stroke();
    }
    for (const place of world.places) placeMark(place, drawOptions.small);
    if (!sim) return;
    for (const agent of sim.agents) {
      if (drawOptions.layer === 'paths' || agent === selected) line(agent.trail, agent === selected ? PIXEL.trail : 'rgba(255,196,120,0.4)', (agent === selected ? 1.6 : 1) * k);
    }
    if (selected) {
      line(selected.pathAhead(), PIXEL.plan, 2 * k, [5 * k, 4 * k]);
      for (const landmark of selected.memory.landmarks) dot(landmark.position, Math.max(5 * k, view.scale * 2.4), null, PIXEL.checkpoint, 1.5 * k);
    }
    const size = Math.round(Math.max((drawOptions.small ? 4 : 7) * k, view.scale * 1.6));
    for (const agent of sim.agents) {
      ctx.globalAlpha = selected && agent !== selected ? 0.45 : 1;
      robot(agent, size, agent === selected);
      ctx.globalAlpha = 1;
    }
    if (drawOptions.measure) {
      const {points, route} = drawOptions.measure;
      if (route) line(route, PIXEL.door, 2 * k);
      if (points.length === 2) line(points, '#ffffff', 1.2 * k, [4 * k, 4 * k]);
      for (const p of points) dot(p, 5 * k, '#ffffff', '#000000', 2 * k);
    }
  }

  // Screen pixel (CSS) to world point.
  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect(), k = canvas.width / rect.width;
    return {x: ((clientX - rect.left) * k - view.x) / view.scale, z: ((clientY - rect.top) * k - view.y) / view.scale};
  }
  // Within a few screen pixels of a robot, however far zoomed out.
  function nearestAgent(sim, point, pixels = 14) {
    const radius = Math.max(2, pixels * ratio() / view.scale);
    let best = null, bestDistance = radius;
    for (const agent of sim.agents) {
      const d = Math.hypot(agent.position.x - point.x, agent.position.z - point.z);
      if (d < bestDistance) { best = agent; bestDistance = d; }
    }
    return best;
  }

  return {canvas, setWorld, draw, resize, pick, nearestAgent, fit: fitView, zoom: factor => zoomAt(canvas.width / 2, canvas.height / 2, factor), get world() { return world; }};
}

export {OBSTACLE};
