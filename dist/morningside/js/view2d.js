// Top-down drawing of the block as a neon pixel map, one pixel per meter: dark violet streets, buildings
// shaded by their real height with glowing cyan and magenta rims, magenta road lines, cyan crossings,
// and a soft bloom over everything that shines.
import {isCrossingCode, insideRings} from './data.js';
import {UNKNOWN, OBSTACLE} from './world.js';

// Map colors. Colors are presentation only; the rules live in world.js.
export const PIXEL = {
  void: '#05030d', asphalt: '#0d0b1a', junction: '#16122b', centerLine: '#ff2bd6', zebra: '#00e5ff', midblock: '#ffe600',
  sidewalk: '#18132d', seam: '#1e1838', curb: '#4b36b8', grass: '#08201d', speck: '#0d3a31',
  canopy: '#00a37a', canopyLight: '#3dffc2', canopyDark: '#00594a',
  shed: '#ff3d6e', shedStripe: '#ff9e2c', lane: '#39ff14', laneStripe: '#1c9e0a', shadeTint: '#2a0a4a',
  rimLight: '#00e5ff', rimDark: '#ff2bd6',
  depot: '#ffffff', charger: '#c6ff00', checkpoint: '#b26bff', door: '#ffe600',
  courier: '#00e5ff', scout: '#ff2bd6', plan: '#ffe600', frame: '#2a1f55', grid: 'rgba(0,229,255,0.06)'
};
// Taller buildings are brighter, so the plan still reads the third dimension.
const TOWERS = [[12, '#1a1240'], [22, '#22175a'], [35, '#2d1d78'], [Infinity, '#3c279c']];
// Interface colors shared with the chart.
export const INK = {paper: '#07050f', faint: '#1c1636', mid: '#8b84b5', line: '#e9e6ff', blue: '#00e5ff', pink: '#ff2bd6'};

const hex = color => [1, 3, 5].map(n => parseInt(color.slice(n, n + 2), 16));
const mix = (a, b, t) => a.map((v, n) => Math.round(v + (b[n] - v) * t));
const C = Object.fromEntries(Object.entries(PIXEL).filter(([, v]) => v.startsWith('#')).map(([k, v]) => [k, hex(v)]));
const TOWER_RGB = TOWERS.map(([h, c]) => [h, hex(c)]);
const WINDOW_RGB = ['#00e5ff', '#ff2bd6', '#ffe600'].map(hex);
// Analysis layers use colors the street does not: a warm ramp for traffic, a green one for shared knowledge.
const ramp = stops => t => {
  const n = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1))), f = t * (stops.length - 1) - n;
  return stops[n].map((v, c) => Math.round(v + (stops[n + 1][c] - v) * f));
};
const HEAT = ramp([[120, 30, 0, 150], [255, 110, 0, 210], [255, 220, 0, 240], [255, 255, 235, 255]]);
const SHARED = ramp([[10, 70, 30, 150], [40, 190, 80, 210], [150, 255, 120, 240], [235, 255, 220, 255]]);
const blank = (W, H) => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), {width: W, height: H});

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

// RGBA for every cell of one world, and a second image holding only what glows.
export function paintPixels(world) {
  const {base, grid} = world, {W, H} = grid, codes = base.codes;
  const data = new Uint8ClampedArray(W * H * 4), glow = new Uint8ClampedArray(W * H * 4);
  const lanes = new Set(world.layers.lanes), works = new Set(world.layers.works), shade = new Set(world.layers.shade), midblock = new Set(world.layers.midblock);
  const axis = crossingAxis(base), cover = crossingCover(base), building = n => n >= 0 && n < codes.length && codes[n] === 'b';
  const lines = new Set([...base.streets.map(s => `z${Math.min(H - 1, Math.floor(s.z))}`), ...base.avenues.map(a => `x${Math.min(W - 1, Math.floor(a.x))}`)]);
  const windowsLit = world.sun.elevation <= 0 ? 0.55 : 0.22;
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
    let rgb = C.void, shine = 0;
    if (code === 'b') {
      const h = base.heights[index], tone = TOWER_RGB.find(([limit]) => h < limit)[1];
      // Neon rims: cyan on the top and left edges, magenta opposite; taller buildings shine brighter.
      const lit = Math.min(1, 0.45 + h / 60);
      if (!building(index - W) || (i > 0 && !building(index - 1))) { rgb = mix(tone, C.rimLight, 0.7 * lit); shine = 0.8 * lit; }
      else if (!building(index + W) || (i < W - 1 && !building(index + 1))) { rgb = mix(tone, C.rimDark, 0.6 * lit); shine = 0.7 * lit; }
      else if (h > 12 && i % 3 === 1 && j % 3 === 1 && ((i * 73 + j * 151) % 100) / 100 < windowsLit) {
        // A lit window: cyan, magenta or yellow, more of them after dark.
        rgb = mix(tone, WINDOW_RGB[(Math.floor(i / 3) * 7 + Math.floor(j / 3) * 5) % 3], 0.6);
        shine = 0.3;
      } else rgb = tone;
    } else if (code === 'y') rgb = (i * 7 + j * 13) % 11 === 0 ? C.speck : C.grass;
    else if (code === 'r') {
      if (midblock.has(index)) { rgb = j % 2 ? C.midblock : C.asphalt; shine = j % 2 ? 0.9 : 0; }
      else if ((lines.has(`z${j}`) && i % 6 < 3) || (lines.has(`x${i}`) && j % 6 < 3)) { rgb = C.centerLine; shine = 0.9; }
      else rgb = C.asphalt;
    } else if (isCrossingCode(code)) {
      if (cover[index] > 1) rgb = C.junction;
      else if ((axis[code] === 'z' ? j : i) % 2) { rgb = mix(C.asphalt, C.zebra, 0.75); shine = 0.6; }
      else rgb = C.asphalt;
    } else if (code === 's' || code === 't') {
      const curb = [index - 1, index + 1, index - W, index + W].some(n => n >= 0 && n < codes.length && (codes[n] === 'r' || isCrossingCode(codes[n])));
      rgb = curb ? C.curb : i % 4 === 0 || j % 4 === 0 ? C.seam : C.sidewalk;
      if (curb) shine = 0.25;
    }
    if (crowns.has(index) && code !== 'b' && !works.has(index) && !lanes.has(index)) { rgb = C[crowns.get(index)]; shine = crowns.get(index) === 'canopyLight' ? 0.5 : 0.15; }
    if (works.has(index)) { rgb = (i + j) % 4 < 2 ? C.shed : C.shedStripe; shine = 0.8; }
    else if (lanes.has(index)) { rgb = (i - j) % 6 === 0 ? C.laneStripe : C.lane; shine = 0.8; }
    if (shade.has(index)) { rgb = mix(rgb, C.shadeTint, 0.55); shine *= 0.5; }
    data.set([...rgb, 255], index * 4);
    if (shine) glow.set([...rgb, Math.round(255 * shine)], index * 4);
  }
  return {data, glow};
}

// The unchanging picture of one world, one pixel per meter, with a blurred copy of what glows.
export function paintStatic(world) {
  const {W, H} = world.grid, {data, glow} = paintPixels(world);
  const canvas = blank(W, H), shine = blank(W, H);
  canvas.getContext('2d').putImageData(new ImageData(data, W, H), 0, 0);
  shine.getContext('2d').putImageData(new ImageData(glow, W, H), 0, 0);
  // Two halvings with smoothing spread each glowing pixel into a soft halo, in every browser.
  const half = blank(Math.ceil(W / 2), Math.ceil(H / 2)), quarter = blank(Math.ceil(W / 4), Math.ceil(H / 4));
  const hc = half.getContext('2d'), qc = quarter.getContext('2d');
  hc.imageSmoothingEnabled = qc.imageSmoothingEnabled = true;
  hc.drawImage(shine, 0, 0, half.width, half.height);
  qc.drawImage(half, 0, 0, quarter.width, quarter.height);
  return {canvas, bloom: quarter, near: half};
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
        if (memory[index] === UNKNOWN) data.set([3, 2, 10, 185], index * 4);
        else if (visible.has(index)) data.set([0, 229, 255, 34], index * 4);
      }
    });
  }
  // Traffic as a field: visits spread over a few meters, recomputed about three times a second.
  let field = null;
  function trafficField(sim) {
    const now = performance.now();
    if (field && field.sim === sim && (now - field.at < 300 || field.time === sim.time)) return field;
    const {W, H} = world.grid, visits = sim.visits, across = new Float32Array(W * H), out = new Float32Array(W * H), R = 3;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      let sum = 0;
      for (let d = -R; d <= R; d++) { const x = i + d; if (x >= 0 && x < W) sum += visits[j * W + x]; }
      across[j * W + i] = sum;
    }
    let max = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      let sum = 0;
      for (let d = -R; d <= R; d++) { const z = j + d; if (z >= 0 && z < H) sum += across[z * W + i]; }
      out[j * W + i] = sum;
      if (sum > max) max = sum;
    }
    return field = {sim, time: sim.time, at: now, values: out, max};
  }

  // A per-cell layer whose color comes from a ramp over 0..1.
  function heat(values, max, ramp) {
    overlay(data => {
      for (let index = 0; index < values.length; index++) {
        if (values[index]) data.set(ramp(Math.min(1, Math.sqrt(values[index] / max))), index * 4);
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
  // Neon: what is drawn inside `paint` gets a soft halo of `color`.
  function glowing(color, blur, paint) {
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    paint();
    ctx.restore();
  }
  function placeMark(place, small) {
    const q = toScreen(place.position), size = Math.round(Math.max((small ? 5 : 8) * ratio(), view.scale * (place.kind === 'door' ? 2.2 : 3.2)));
    const x = Math.round(q.x - size / 2), y = Math.round(q.y - size / 2);
    glowing(PIXEL[place.kind], size * 1.4, () => { ctx.fillStyle = PIXEL[place.kind]; ctx.fillRect(x, y, size, size); });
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
      ctx.fillStyle = 'rgba(5,3,13,0.85)';
      const text = place.name, w = ctx.measureText(text).width + 8 * ratio();
      ctx.fillRect(x + size + 4 * ratio(), q.y - 8 * ratio(), w, 16 * ratio());
      ctx.strokeStyle = 'rgba(178,107,255,0.6)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + size + 4 * ratio() + .5, q.y - 8 * ratio() + .5, w, 16 * ratio());
      glowing(PIXEL.checkpoint, 6 * ratio(), () => { ctx.fillStyle = PIXEL.checkpoint; ctx.fillText(text, x + size + 8 * ratio(), q.y); });
    }
  }
  function robot(agent, size, selected) {
    const q = toScreen(agent.position), r = size / 2;
    ctx.lineWidth = Math.max(1, size * 0.14);
    ctx.strokeStyle = '#000000';
    const color = agent.type === 'courier' ? PIXEL.courier : PIXEL.scout;
    if (agent.type === 'courier') {
      // A cyan square robot with two eyes.
      const x = Math.round(q.x - r), y = Math.round(q.y - r);
      glowing(color, size * 1.6, () => { ctx.fillStyle = color; ctx.fillRect(x, y, size, size); });
      ctx.strokeRect(x, y, size, size);
      if (size >= 9 * ratio()) {
        ctx.fillStyle = '#05030d';
        const eye = Math.max(1, Math.round(size * 0.16));
        ctx.fillRect(x + Math.round(size * 0.24), y + Math.round(size * 0.3), eye, eye);
        ctx.fillRect(x + Math.round(size * 0.6), y + Math.round(size * 0.3), eye, eye);
      }
    } else {
      ctx.beginPath();
      ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
      glowing(color, size * 1.6, () => { ctx.fillStyle = color; ctx.fill(); });
      ctx.stroke();
    }
    if (selected) glowing('#ffffff', 10 * ratio(), () => {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * ratio();
      ctx.strokeRect(Math.round(q.x - r) - 3 * ratio(), Math.round(q.y - r) - 3 * ratio(), size + 6 * ratio(), size + 6 * ratio());
    });
  }

  // options: selected agent id, layer ('paths' | 'heat' | 'shared'), measure {points, route}, small (thumbnail marks).
  function draw(sim, drawOptions = {}) {
    if (!world) return;
    const k = ratio();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PIXEL.void;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    const mapW = world.grid.W * view.scale, mapH = world.grid.H * view.scale;
    ctx.drawImage(layer.canvas, view.x, view.y, mapW, mapH);
    gridLines();
    // Dusk and night darken the street; the neon keeps shining through.
    const dark = world.sun.elevation <= -6 ? 0.5 : world.sun.elevation <= 0 ? 0.38 : world.sun.elevation < 6 ? 0.2 : 0;
    if (dark) { ctx.fillStyle = `rgba(8,0,28,${dark})`; ctx.fillRect(view.x, view.y, mapW, mapH); }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.45 + dark;
    ctx.drawImage(layer.near, view.x, view.y, mapW, mapH);
    ctx.globalAlpha = 0.6 + dark;
    ctx.drawImage(layer.bloom, view.x, view.y, mapW, mapH);
    ctx.restore();
    ctx.imageSmoothingEnabled = false;
    ctx.strokeStyle = PIXEL.frame;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(view.x) + .5, Math.round(view.y) + .5, Math.round(world.grid.W * view.scale), Math.round(world.grid.H * view.scale));
    const selected = sim && drawOptions.selected ? sim.agent(drawOptions.selected) : null;
    // Any analysis layer dims the street so it stands out from the neon.
    if (sim && drawOptions.layer) { ctx.fillStyle = 'rgba(5,3,13,0.68)'; ctx.fillRect(view.x, view.y, mapW, mapH); }
    if (sim && drawOptions.layer === 'heat') { const f = trafficField(sim); heat(f.values, Math.max(1, f.max * 0.7), HEAT); }
    if (sim && drawOptions.layer === 'shared') heat(sim.sharedKnowledge(), sim.agents.length, SHARED);
    if (selected) knowledge(selected);
    if (drawOptions.building >= 0) {
      ctx.beginPath();
      for (const ring of world.base.buildings[drawOptions.building].outline) ring.forEach(([x, z], n) => { const q = toScreen({x, z}); n ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
      ctx.fillStyle = 'rgba(0,229,255,0.16)';
      ctx.fill('evenodd');
      glowing(PIXEL.courier, 12 * k, () => { ctx.strokeStyle = PIXEL.courier; ctx.lineWidth = 2 * k; ctx.stroke(); });
    }
    for (const place of world.places) placeMark(place, drawOptions.small);
    if (!sim) return;
    for (const agent of sim.agents) {
      const rgb = agent.type === 'courier' ? '0,229,255' : '255,43,214';
      if (agent === selected) line(agent.trail, `rgba(${rgb},0.9)`, 1.8 * k);
      else if (drawOptions.layer === 'paths') glowing(`rgba(${rgb},0.9)`, 6 * k, () => line(agent.trail, `rgba(${rgb},0.75)`, 2 * k));
    }
    if (selected) {
      glowing(PIXEL.plan, 8 * k, () => line(selected.pathAhead(), PIXEL.plan, 2 * k, [5 * k, 4 * k]));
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
      if (route) glowing(PIXEL.door, 10 * k, () => line(route, PIXEL.door, 2 * k));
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
