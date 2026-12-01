// Top-down drawing of the block: black, white and gray line work, with blue kept for agents and places.
import {isCrossingCode} from './data.js';
import {UNKNOWN, OBSTACLE} from './world.js';

export const INK = {paper: '#ffffff', road: '#ececec', yard: '#f6f6f6', line: '#111111', mid: '#8a8a8a', faint: '#d0d0d0', blue: '#1f33c4'};
const DETAIL = 3; // static layer pixels per meter

function hatch(ctx, cells, W, s, spacing, color, width) {
  ctx.save();
  ctx.beginPath();
  for (const index of cells) ctx.rect((index % W) * s, Math.floor(index / W) * s, s, s);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  const size = Math.max(ctx.canvas.width, ctx.canvas.height);
  for (let d = -size; d < size; d += spacing) { ctx.moveTo(d, 0); ctx.lineTo(d + size, size); }
  ctx.stroke();
  ctx.restore();
}

// The unchanging picture of one world: ground, buildings, and the design's marks.
export function paintStatic(world, scale = DETAIL) {
  const {base, grid} = world, {W, H} = grid, s = scale;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W * s, H * s) : Object.assign(document.createElement('canvas'), {width: W * s, height: H * s});
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = INK.paper;
  ctx.fillRect(0, 0, W * s, H * s);
  const crossings = [];
  for (let index = 0; index < base.codes.length; index++) {
    const code = base.codes[index];
    const color = code === 'r' ? INK.road : code === 'y' ? INK.yard : isCrossingCode(code) ? INK.road : null;
    if (isCrossingCode(code)) crossings.push(index);
    if (!color) continue;
    ctx.fillStyle = color;
    ctx.fillRect((index % W) * s, Math.floor(index / W) * s, s, s);
  }
  // Crosswalks and the designer's mid-block crossings as zebra stripes.
  hatch(ctx, crossings, W, s, 5, INK.mid, 1.2);
  hatch(ctx, world.layers.midblock, W, s, 4, INK.line, 1.6);
  // Real building shade at this hour: a light gray wash.
  ctx.fillStyle = 'rgba(0,0,0,0.09)';
  for (const index of world.layers.shade) ctx.fillRect((index % W) * s, Math.floor(index / W) * s, s, s);
  // Sheds and scaffolds from the permit record: dense black hatch.
  hatch(ctx, world.layers.works, W, s, 3, INK.line, 0.9);
  // Robot lanes: thin blue dashes along the sidewalk.
  ctx.fillStyle = 'rgba(31,51,196,0.16)';
  for (const index of world.layers.lanes) ctx.fillRect((index % W) * s, Math.floor(index / W) * s, s, s);
  hatch(ctx, world.layers.lanes, W, s, 6, INK.blue, 0.8);
  // Buildings: white with a black outline.
  ctx.lineJoin = 'round';
  for (const building of base.buildings) {
    ctx.beginPath();
    for (const ring of building.outline) ring.forEach(([x, z], n) => n ? ctx.lineTo(x * s, z * s) : ctx.moveTo(x * s, z * s));
    ctx.fillStyle = INK.paper;
    ctx.fill('evenodd');
    ctx.strokeStyle = INK.line;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Street trees (2015 census) as small gray dots.
  ctx.fillStyle = INK.faint;
  for (const tree of base.trees) {
    ctx.beginPath();
    ctx.arc(tree.position[0] * s, tree.position[1] * s, 0.9 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}

export function createView2D(canvas) {
  const ctx = canvas.getContext('2d');
  let world = null, layer = null, fit = {scale: 1, x: 0, y: 0};

  function resize() {
    const ratio = window.devicePixelRatio || 1, rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    if (world) layout();
  }
  function layout() {
    const {W, H} = world.grid, pad = 12 * (window.devicePixelRatio || 1);
    const scale = Math.min((canvas.width - 2 * pad) / W, (canvas.height - 2 * pad) / H);
    fit = {scale, x: (canvas.width - W * scale) / 2, y: (canvas.height - H * scale) / 2};
  }
  const toScreen = p => ({x: fit.x + p.x * fit.scale, y: fit.y + p.z * fit.scale});

  function setWorld(next) {
    world = next;
    layer = paintStatic(world);
    resize();
  }

  function dot(p, radius, fill, stroke) {
    const q = toScreen(p);
    ctx.beginPath();
    ctx.arc(q.x, q.y, radius, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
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
  function cells(list, color) {
    ctx.fillStyle = color;
    const size = Math.max(1, fit.scale);
    for (const index of list) {
      const q = toScreen(world.grid.centerOf(index));
      ctx.fillRect(q.x - size / 2, q.y - size / 2, size, size);
    }
  }

  // What one agent knows: everything it has not seen is grayed out.
  function knowledge(agent) {
    const {W, H} = world.grid, mask = new ImageData(W, H), memory = agent.memory.cells;
    for (let index = 0; index < memory.length; index++) {
      mask.data[index * 4 + 3] = memory[index] === UNKNOWN ? 150 : 0;
      mask.data[index * 4] = mask.data[index * 4 + 1] = mask.data[index * 4 + 2] = 120;
    }
    const temp = Object.assign(document.createElement('canvas'), {width: W, height: H});
    temp.getContext('2d').putImageData(mask, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(temp, fit.x, fit.y, W * fit.scale, H * fit.scale);
  }
  function heat(values, max) {
    const {W, H} = world.grid, image = new ImageData(W, H);
    for (let index = 0; index < values.length; index++) {
      if (!values[index]) continue;
      const a = Math.min(1, values[index] / max);
      image.data.set([31, 51, 196, Math.round(40 + 200 * a)], index * 4);
    }
    const temp = Object.assign(document.createElement('canvas'), {width: W, height: H});
    temp.getContext('2d').putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(temp, fit.x, fit.y, W * fit.scale, H * fit.scale);
  }

  function placeMark(place, small) {
    const q = toScreen(place.position), r = small ? 3 : 5;
    ctx.lineWidth = 1.5;
    if (place.kind === 'depot') { ctx.fillStyle = INK.blue; ctx.fillRect(q.x - r, q.y - r, 2 * r, 2 * r); }
    else if (place.kind === 'charger') {
      ctx.strokeStyle = INK.blue; ctx.strokeRect(q.x - r, q.y - r, 2 * r, 2 * r);
      ctx.beginPath(); ctx.moveTo(q.x + 1, q.y - r + 1); ctx.lineTo(q.x - 2, q.y + 1); ctx.lineTo(q.x + 2, q.y - 1); ctx.lineTo(q.x - 1, q.y + r - 1); ctx.stroke();
    } else if (place.kind === 'checkpoint') {
      ctx.strokeStyle = INK.blue; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = INK.blue; ctx.beginPath(); ctx.arc(q.x, q.y, 1.6, 0, Math.PI * 2); ctx.fill();
    } else if (place.kind === 'door') {
      ctx.fillStyle = INK.line; ctx.fillRect(q.x - 2, q.y - 2, 4, 4);
    }
  }

  // options: selected agent id, layer ('paths' | 'heat' | 'shared'), measure {points, route}, small (thumbnail marks).
  function draw(sim, options = {}) {
    if (!world) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = INK.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(layer, fit.x, fit.y, world.grid.W * fit.scale, world.grid.H * fit.scale);
    const selected = sim && options.selected ? sim.agent(options.selected) : null;
    if (sim && options.layer === 'heat') heat(sim.visits, 12);
    if (sim && options.layer === 'shared') heat(sim.sharedKnowledge(), sim.agents.length);
    if (selected) knowledge(selected);
    for (const place of world.places) placeMark(place, options.small);
    if (!sim) return;
    const r = (options.small ? 2.2 : 3.4) * ratio;
    for (const agent of sim.agents) {
      const faded = selected && agent !== selected;
      if (options.layer === 'paths' || agent === selected) line(agent.trail, faded ? 'rgba(31,51,196,0.15)' : 'rgba(31,51,196,0.45)', ratio);
    }
    if (selected) {
      line(selected.pathAhead(), INK.blue, 1.5 * ratio, [4 * ratio, 3 * ratio]);
      cells(selected.visible, 'rgba(31,51,196,0.08)');
      for (const landmark of selected.memory.landmarks) dot(landmark.position, 6 * ratio, null, INK.blue);
    }
    for (const agent of sim.agents) {
      const faded = selected && agent !== selected ? 0.35 : 1;
      ctx.globalAlpha = faded;
      ctx.lineWidth = 1.5 * ratio;
      // Couriers solid, scouts ringed.
      dot(agent.position, r, agent.type === 'courier' ? INK.blue : INK.paper, INK.blue);
      const q = toScreen(agent.position);
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(q.x + Math.cos(agent.heading) * r * 1.9, q.y + Math.sin(agent.heading) * r * 1.9);
      ctx.strokeStyle = INK.blue;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (selected) dot(selected.position, r + 4 * ratio, null, INK.line);
    if (options.measure) {
      const {points, route} = options.measure;
      if (route) line(route, INK.line, 1.5 * ratio);
      if (points.length === 2) line(points, INK.line, ratio, [3 * ratio, 3 * ratio]);
      for (const p of points) dot(p, 4 * ratio, INK.paper, INK.line);
    }
  }

  // Screen pixel (CSS) to world point.
  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect(), ratio = canvas.width / rect.width;
    return {x: ((clientX - rect.left) * ratio - fit.x) / fit.scale, z: ((clientY - rect.top) * ratio - fit.y) / fit.scale};
  }
  function nearestAgent(sim, point, radius = 6) {
    let best = null, bestDistance = radius;
    for (const agent of sim.agents) {
      const d = Math.hypot(agent.position.x - point.x, agent.position.z - point.z);
      if (d < bestDistance) { best = agent; bestDistance = d; }
    }
    return best;
  }

  return {canvas, setWorld, draw, resize, pick, nearestAgent, get world() { return world; }};
}

export {OBSTACLE};
