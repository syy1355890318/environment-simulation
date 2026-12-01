// Top-down drawing of the block as a pixel map: one pixel per meter, black sidewalks, blue buildings,
// orange sheds, green robot lanes, and game-style markers for places and robots.
import {isCrossingCode} from './data.js';
import {UNKNOWN, OBSTACLE} from './world.js';

// Map colors. Colors are presentation only; the rules live in world.js.
export const PIXEL = {
  void: '#000000', sidewalk: '#0c0d11', road: '#30343a', yard: '#1b1d24',
  building: '#245bff', buildingEdge: '#163cc0', crossing: '#d8d1ad', midblock: '#ffe9a8',
  shade: '#1f3466', shed: '#ff5938', shedStripe: '#9c3219', lane: '#37de75', laneStripe: '#1c8f4a', tree: '#2a9d5c',
  depot: '#fafaf7', charger: '#56efd0', checkpoint: '#c2a5ff', door: '#ffe655',
  courier: '#effaff', scout: '#5ff2f6', trail: '#ffc478', plan: '#94ddff', frame: '#3b3e48', grid: 'rgba(255,255,255,0.07)'
};
// Interface colors shared with the chart and the 3D view.
export const INK = {paper: '#0b0c10', faint: '#26272e', mid: '#9296a4', line: '#f1f2f5', blue: '#245bff'};

const hex = color => [1, 3, 5].map(n => parseInt(color.slice(n, n + 2), 16));

// The unchanging picture of one world, one pixel per meter.
export function paintStatic(world) {
  const {base, grid, cells} = world, {W, H} = grid;
  const image = new ImageData(W, H), lanes = new Set(world.layers.lanes), works = new Set(world.layers.works);
  const shade = new Set(world.layers.shade), midblock = new Set(world.layers.midblock);
  const isBuilding = index => base.codes[index] === 'b';
  for (let index = 0; index < base.codes.length; index++) {
    const code = base.codes[index], i = index % W, j = Math.floor(index / W);
    let color = PIXEL.void;
    if (code === 'b') {
      // Buildings get a darker rim where they meet anything else, like a game tile.
      const edge = [index - 1, index + 1, index - W, index + W].some(n => n < 0 || n >= base.codes.length || !isBuilding(n));
      color = edge ? PIXEL.buildingEdge : PIXEL.building;
    } else if (code === 'y') color = PIXEL.yard;
    else if (code === 'r') color = midblock.has(index) ? ((i + j) % 4 < 2 ? PIXEL.midblock : PIXEL.road) : PIXEL.road;
    else if (isCrossingCode(code)) color = (i + j) % 4 < 2 ? PIXEL.crossing : PIXEL.road;
    else if (code === 't') color = PIXEL.tree;
    else if (code === 's') color = PIXEL.sidewalk;
    if (works.has(index)) color = (i - j) % 3 === 0 ? PIXEL.shedStripe : PIXEL.shed;
    else if (lanes.has(index)) color = (i + j) % 5 === 0 ? PIXEL.laneStripe : PIXEL.lane;
    else if (shade.has(index)) color = PIXEL.shade;
    image.data.set([...hex(color), 255], index * 4);
  }
  void cells;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), {width: W, height: H});
  canvas.getContext('2d').putImageData(image, 0, 0);
  return canvas;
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
    const {W, H} = world.grid, step = view.scale >= 6 * ratio() ? 1 : view.scale * 5 >= 10 * ratio() ? 5 : 0;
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
    const x = Math.round(q.x - size / 2), y = Math.round(q.y - size / 2);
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
    ctx.strokeStyle = PIXEL.frame;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(view.x) + .5, Math.round(view.y) + .5, Math.round(world.grid.W * view.scale), Math.round(world.grid.H * view.scale));
    const selected = sim && drawOptions.selected ? sim.agent(drawOptions.selected) : null;
    if (sim && drawOptions.layer === 'heat') heat(sim.visits, 12, [61, 99, 210]);
    if (sim && drawOptions.layer === 'shared') heat(sim.sharedKnowledge(), sim.agents.length, [34, 170, 170]);
    if (selected) knowledge(selected);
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
