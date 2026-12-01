// The page: simulate one design, compare two side by side, evolve designs automatically, keep a gallery.
import {loadBase} from './data.js';
import {createWorld, baselineDesign, snap, passable, activeWorks} from './world.js';
import {createSim} from './sim.js';
import {AGENT} from './agent.js';
import {vary, score, mulberry, RUN} from './design.js';
import {createView2D, buildingAt, INK} from './view2d.js';
import {createPool} from './pool.js';
import {toLonLat, formatLonLat, streetAddress, relativeTo, euclidean, manhattan, walking} from './frames.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const base = await loadBase();
const pool = createPool();

const state = {
  when: {date: $('#date').value, hour: Number($('#hour').value)},
  design: baselineDesign(base),
  tab: 'simulate', playing: true, speed: 16, layer: '', selected: null, building: -1,
  measuring: false, measure: {points: [], route: null}, count: 6, useLandmarks: true
};

const fmt = (value, digits = 0) => value === null || value === undefined || Number.isNaN(value) ? '—' : Number(value).toFixed(digits);
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const hourText = hour => `${String(Math.floor(hour)).padStart(2, '0')}:${hour % 1 ? '30' : '00'}`;
const html = (strings, ...values) => strings.reduce((out, s, n) => out + s + (n < values.length ? String(values[n]).replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'})[c]) : ''), '');
const rows = pairs => `<dl>${pairs.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const moved = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) > 2;
const describeChanges = design => {
  const start = baselineDesign(base);
  return [moved(design.depot, start.depot) && 'depot moved', moved(design.charger, start.charger) && 'charger moved',
    design.lanes.length && plural(design.lanes.length, 'lane'), design.midblocks.length && plural(design.midblocks.length, 'crossing')].filter(Boolean).join(' · ') || 'Baseline';
};
const swatch = kind => `<i class="k-${kind}"></i>`;

// Reference performance of the baseline design at the current date and hour; scores are relative to it.
const references = new Map();
function reference(when = state.when) {
  const key = `${when.date} ${when.hour}`;
  if (!references.has(key)) references.set(key, pool.evaluate(baselineDesign(base), when, {}));
  return references.get(key);
}
async function scoreOf(design, when = state.when) {
  const [result, ref] = await Promise.all([pool.evaluate(design, when, {}), reference(when)]);
  return {result, score: score(result, ref)};
}

// ---------- Simulate ----------
const map = createView2D($('#map'), {interactive: true, onPick: pickOnMap});
let world = null, sim = null;

function reset() {
  world = createWorld(base, state.design, state.when);
  sim = createSim(world, {count: state.count, seed: 1, useLandmarks: state.useLandmarks});
  state.selected = null;
  state.building = -1;
  state.measure = {points: [], route: null};
  map.setWorld(world);
  updateSun();
  renderInspect();
}

function updateSun() {
  const w = world || createWorld(base, state.design, state.when);
  $('#sun-label').textContent = w.sun.elevation > 0 ? `☀ ${fmt(w.sun.elevation)}°` : '☾';
  $('#shed-label').innerHTML = `${swatch('shed')}${new Set(w.works.map(work => work.building)).size}`;
  $('#hour-label').textContent = hourText(state.when.hour);
}

function renderMetrics() {
  const m = sim.metrics();
  const rounds = m.scout.laterTime ? `${clock(m.scout.firstTime)} → ${clock(m.scout.laterTime)}` : m.scout.firstTime ? clock(m.scout.firstTime) : '—';
  $('#metrics').innerHTML = `<h3 class="clock">${clock(m.time)}</h3>`
    + `<p class="sub">${swatch('courier')}Couriers</p>` + rows([['Delivered', m.courier.parcels], ['Per robot·h', fmt(m.courier.perHour, 1)], ['Battery / parcel', fmt(m.courier.energyPerParcel)]])
    + `<p class="sub">${swatch('scout')}Scouts</p>` + rows([['Checkpoints', m.scout.surveyed], ['Per robot·h', fmt(m.scout.perHour, 1)], ['Round time', rounds]])
    + rows([['Map known', `${fmt(100 * m.mapped)}%`]]);
}

function locationRows(p, agent) {
  const address = streetAddress(base, p), list = [['Lat / Lon', formatLonLat(toLonLat(base, p))], ['Street', address.face], ['', address.along]];
  if (agent) {
    const own = relativeTo(agent.memory.landmarks, p);
    list.push(['Own frame', own ? `${own.text} of ${own.landmark}` : '—']);
  }
  return list;
}

function renderInspect() {
  const card = $('#inspect');
  if (state.measuring && state.measure.points.length) {
    const [a, b] = state.measure.points;
    let body = '<h3>Measure</h3><p class="sub">A</p>' + rows(locationRows(a));
    if (b) {
      const walk = walking(world.grid, world.cells, a, b);
      state.measure.route = walk?.points || null;
      body += '<p class="sub">B</p>' + rows(locationRows(b)) + '<p class="sub">Distance A–B</p>' + rows([
        ['Straight line', `${fmt(euclidean(a, b))} m`], ['Along the grid', `${fmt(manhattan(a, b))} m`], ['Walking', walk ? `${fmt(walk.meters)} m` : 'No route']
      ]);
    }
    card.innerHTML = body;
    card.hidden = false;
    return;
  }
  if (state.building >= 0) {
    const building = base.buildings[state.building], works = base.works.filter(work => work.building === state.building);
    const now = activeWorks(base, state.when.date).find(work => work.building === state.building);
    card.innerHTML = html`<h3>Building</h3>` + rows([
      ['Height', `${fmt(building.height, 1)} m`], ['Built', building.year || '—'], ['Ground', `${fmt(building.ground, 1)} m`],
      ['Shed', now ? `until ${now.to}` : 'none'], ['Permits', `${works.length} since 2018`]
    ]) + rows(locationRows(building.center).slice(1));
    card.hidden = false;
    return;
  }
  const agent = state.selected && sim.agent(state.selected);
  if (!agent) { card.hidden = true; return; }
  const stats = agent.memory.stats();
  card.innerHTML = `<h3>${swatch(agent.type)}${html`${agent.id}`}</h3>` + html`<p>${agent.status}</p>` + rows([
    ...(agent.type === 'courier' ? [['Battery', `${fmt(100 * agent.battery / AGENT.battery)}%`], ['Delivered', agent.trips.length]] : [['Surveyed', agent.surveyed], ['Rounds', agent.trips.length]]),
    ['Walked', `${fmt(agent.odometer)} m`], ['Known', `${fmt(100 * stats.passableKnown / world.passableCount)}%`], ['Landmarks', stats.landmarks]
  ]) + '<p class="sub">Location</p>' + rows(locationRows(agent.position, agent));
  card.hidden = false;
}

// A plain click on the map (not a drag): pick a robot, or a point to measure.
function pickOnMap(p) {
  if (state.measuring) {
    const cell = snap(world.grid, world.cells, p, passable);
    const point = cell >= 0 ? world.grid.centerOf(cell) : p;
    state.measure.points = state.measure.points.length >= 2 ? [point] : [...state.measure.points, point];
    state.measure.route = null;
  } else {
    // A robot first; otherwise the building clicked on.
    state.selected = map.nearestAgent(sim, p)?.id || null;
    state.building = state.selected ? -1 : buildingAt(world, p);
  }
  renderInspect();
}
$('#fit').addEventListener('click', () => map.fit());
$('#zoom-in').addEventListener('click', () => map.zoom(1.5));
$('#zoom-out').addEventListener('click', () => map.zoom(1 / 1.5));

function choose(group, attribute, handler) {
  for (const button of $$(`${group} button`)) button.addEventListener('click', () => {
    $$(`${group} button`).forEach(other => other.classList.toggle('on', other === button));
    handler(button.dataset[attribute]);
  });
}
choose('#speed', 'speed', value => { state.speed = Number(value); });
choose('#layer', 'layer', value => { state.layer = value; });
$('#play').addEventListener('click', () => {
  state.playing = !state.playing;
  $('#play').textContent = state.playing ? '❚❚' : '▶';
  $('#play').title = state.playing ? 'Pause' : 'Play';
});
$('#reset').addEventListener('click', reset);
$('#count').addEventListener('change', () => { state.count = Math.max(2, Math.min(10, Number($('#count').value) || 6)); $('#count').value = state.count; sim.setCount(state.count); });
$('#landmarks').addEventListener('change', () => { state.useLandmarks = $('#landmarks').checked; sim.setLandmarks(state.useLandmarks); });
$('#measure').addEventListener('click', () => {
  state.measuring = !state.measuring;
  state.measure = {points: [], route: null};
  state.selected = null;
  state.building = -1;
  $('#measure').classList.toggle('primary', state.measuring);
  renderInspect();
});

// ---------- Date and hour: the real world changes, so every view starts again ----------
function changeWhen() {
  state.when = {date: $('#date').value || '2026-06-21', hour: Number($('#hour').value)};
  reset();
  if (duel) startDuel(duel.sides.map(side => ({design: side.design, changes: side.changes})));
}
$('#date').addEventListener('change', changeWhen);
$('#hour').addEventListener('input', () => { $('#hour-label').textContent = hourText(Number($('#hour').value)); });
$('#hour').addEventListener('change', changeWhen);

// ---------- Design: two variations run side by side; choosing one breeds two more ----------
let duel = null;
const random = mulberry(Date.now() % 1e9);
const duelViews = $$('#design figure').map(figure => createView2D(figure.querySelector('canvas')));

function startDuel(sides) {
  duel = {
    generation: duel?.generation || 1, history: duel?.history || [], chosen: duel?.chosen ?? null,
    speed: duel?.speed || 60,
    sides: sides.map((side, n) => {
      const w = createWorld(base, side.design, state.when);
      duelViews[n].setWorld(w);
      const entry = {...side, world: w, sim: createSim(w, {count: state.count, seed: 1}), score: null};
      scoreOf(side.design).then(({score: value}) => { entry.score = value; renderDuel(); }).catch(() => {});
      return entry;
    })
  };
  $$('#design figure').forEach(figure => figure.classList.remove('chosen'));
  renderDuel();
}
function renderDuel() {
  $('#generation').textContent = `Gen ${duel.generation}`;
  $$('#design figure').forEach((figure, n) => {
    const side = duel.sides[n];
    figure.querySelector('.changes').textContent = side.changes.length ? side.changes.join(' · ') : describeChanges(side.design);
    figure.querySelector('.score').textContent = side.score === null ? '…' : fmt(side.score);
  });
  $('#lineage').innerHTML = duel.history.map(item => html`<li>${item}</li>`).join('');
}
function breed(parent) {
  return [vary(base, parent, random, state.when), vary(base, parent, random, state.when)];
}
$$('#design .choose').forEach((button, n) => button.addEventListener('click', () => {
  const side = duel.sides[n];
  duel.history.push(`${n ? 'B' : 'A'}${side.score === null ? '' : ` ${fmt(side.score)}`}`);
  duel.chosen = side.design;
  duel.generation++;
  startDuel(breed(side.design));
}));
$('#duel-restart').addEventListener('click', () => startDuel(duel.sides.map(side => ({design: side.design, changes: side.changes}))));
$('#duel-use').addEventListener('click', () => {
  if (!duel.chosen) return;
  state.design = duel.chosen;
  showTab('simulate');
  reset();
});
choose('#duel-speed', 'speed', value => { duel.speed = Number(value); });

// ---------- Evolve: each epoch varies the best design so far and keeps an improvement ----------
const chart = $('#chart'), bestView = createView2D($('#best'));
let evolution = null;

function drawChart() {
  const ctx = chart.getContext('2d'), ratio = window.devicePixelRatio || 1, rect = chart.getBoundingClientRect();
  chart.width = rect.width * ratio; chart.height = rect.height * ratio;
  ctx.fillStyle = INK.paper; ctx.fillRect(0, 0, chart.width, chart.height);
  if (!evolution) return;
  const pad = 44 * ratio, w = chart.width - 2 * pad, h = chart.height - 2 * pad, points = evolution.points;
  const scores = points.map(p => p.score).concat(100), lo = Math.floor(Math.min(...scores) / 10) * 10, hi = Math.ceil(Math.max(...scores, 110) / 10) * 10;
  const x = epoch => pad + (evolution.epochs > 0 ? epoch / evolution.epochs : 0) * w, y = value => pad + h - (value - lo) / (hi - lo) * h;
  ctx.strokeStyle = INK.faint; ctx.fillStyle = INK.mid; ctx.lineWidth = ratio; ctx.font = `${11 * ratio}px ui-monospace, Menlo, monospace`;
  for (let v = lo; v <= hi; v += 10) { ctx.beginPath(); ctx.moveTo(pad, y(v)); ctx.lineTo(pad + w, y(v)); ctx.stroke(); ctx.fillText(String(v), 8 * ratio, y(v) + 4 * ratio); }
  ctx.fillText('Epoch', pad + w - 30 * ratio, pad + h + 28 * ratio);
  ctx.fillText('Score', 8 * ratio, pad - 16 * ratio);
  // Every environment evaluated as a magenta square; the best so far as a glowing cyan line.
  ctx.fillStyle = INK.pink;
  for (const p of points) ctx.fillRect(x(p.epoch) - 3 * ratio, y(p.score) - 3 * ratio, 6 * ratio, 6 * ratio);
  ctx.save();
  ctx.shadowColor = INK.blue; ctx.shadowBlur = 12 * ratio;
  ctx.strokeStyle = INK.blue; ctx.lineWidth = 2.5 * ratio; ctx.beginPath();
  evolution.best.forEach((value, epoch) => epoch ? ctx.lineTo(x(epoch), y(value)) : ctx.moveTo(x(epoch), y(value)));
  ctx.stroke();
  ctx.restore();
}

async function runEvolution() {
  const epochs = Math.max(1, Math.min(100, Number($('#epochs').value) || 12)), per = Math.max(2, Math.min(8, Number($('#per-epoch').value) || 4));
  const when = {...state.when}, rng = mulberry(Date.now() % 1e9);
  evolution = {running: true, epochs, points: [], best: [100], champion: {design: state.design, score: null}, evaluated: 0, log: []};
  $('#evolve-run').textContent = 'Stop';
  const start = await scoreOf(state.design, when);
  evolution.champion.score = start.score;
  evolution.best[0] = start.score;
  evolution.points.push({epoch: 0, score: start.score});
  evolution.evaluated = 1;
  showBest();
  for (let epoch = 1; epoch <= epochs && evolution.running; epoch++) {
    const children = Array.from({length: per}, () => vary(base, evolution.champion.design, rng, when));
    const scored = await Promise.all(children.map(child => scoreOf(child.design, when).then(result => ({...child, ...result})).catch(() => null)));
    if (!evolution.running) break;
    for (const child of scored.filter(Boolean)) {
      evolution.points.push({epoch, score: child.score});
      evolution.evaluated++;
      if (child.score > evolution.champion.score) {
        evolution.champion = {design: child.design, score: child.score};
        evolution.log.unshift(`${epoch} · ${child.changes.join(', ')} → ${fmt(child.score)}`);
      }
    }
    evolution.best[epoch] = evolution.champion.score;
    $('#evolve-status').textContent = `Epoch ${epoch}/${epochs} · ${evolution.evaluated} evaluated`;
    $('#evolve-log').innerHTML = evolution.log.map(line => html`<li><b>${line}</b></li>`).join('');
    drawChart();
    showBest();
  }
  evolution.running = false;
  $('#evolve-run').textContent = 'Run';
}
function showBest() {
  const w = createWorld(base, evolution.champion.design, state.when);
  bestView.setWorld(w);
  bestView.draw(null);
  $('#best-score').textContent = fmt(evolution.champion.score);
  $('#best-changes').textContent = describeChanges(evolution.champion.design);
}
$('#evolve-run').addEventListener('click', () => {
  if (evolution?.running) { evolution.running = false; pool.clear(); return; }
  runEvolution().catch(error => { $('#evolve-status').textContent = error.message; $('#evolve-run').textContent = 'Run'; });
});
$('#best-use').addEventListener('click', () => { if (!evolution) return; state.design = evolution.champion.design; showTab('simulate'); reset(); });
$('#best-save').addEventListener('click', () => {
  if (!evolution) return;
  const note = prompt('Note', '') || '';
  saveToGallery({name: `Evolved ${new Date().toLocaleDateString()}`, note, design: evolution.champion.design, when: {...state.when}, score: evolution.champion.score});
});

// ---------- Gallery: curated environments plus any saved in this browser ----------
const LOCAL = 'morningside-gallery';
const saved = () => { try { return JSON.parse(localStorage.getItem(LOCAL)) || []; } catch { return []; } };
function saveToGallery(entry) {
  try { localStorage.setItem(LOCAL, JSON.stringify([...saved(), entry])); } catch { /* storage unavailable */ }
  renderGallery();
}
let curated = [], galleryLayer = 'heat';
// Each environment is run once (15 simulated minutes, seed 1) to show how the robots behave in it.
const traces = new Map();
function traceOf(entry) {
  const key = JSON.stringify([entry.design, entry.when]);
  if (!traces.has(key)) traces.set(key, pool.trace(entry.design, entry.when, {seed: 1}).then(result => ({
    time: result.time, visits: result.visits, metrics: result.metrics,
    agents: result.agents.map(agent => {
      const trail = [];
      for (let n = 0; n < agent.trail.length; n += 2) trail.push({x: agent.trail[n], z: agent.trail[n + 1]});
      return {id: agent.id, type: agent.type, trail, position: trail.at(-1), heading: 0};
    }),
    agent: () => null
  })));
  return traces.get(key);
}
const views = [];
async function renderGallery() {
  if (!curated.length) curated = await fetch(new URL('../data/gallery.json', import.meta.url)).then(r => r.ok ? r.json() : []).catch(() => []);
  const entries = [...curated, ...saved()], grid = $('#gallery-grid');
  grid.innerHTML = '';
  views.length = 0;
  for (const entry of entries) {
    const tile = document.createElement('article');
    tile.className = 'tile';
    tile.innerHTML = html`<canvas></canvas><div><h3><span>${entry.name}</span><span>${entry.score ? fmt(entry.score) : ''}</span></h3><p>${entry.when.date} · ${hourText(entry.when.hour)}</p><p>${entry.note || ''}</p><p class="stats"></p></div>`;
    const open = document.createElement('button');
    open.textContent = 'Open';
    open.addEventListener('click', () => {
      state.design = entry.design;
      $('#date').value = entry.when.date; $('#hour').value = entry.when.hour;
      state.when = {...entry.when};
      showTab('simulate');
      reset();
    });
    tile.querySelector('div').append(open);
    grid.append(tile);
    const view = createView2D(tile.querySelector('canvas')), item = {view, replay: null};
    views.push(item);
    view.setWorld(createWorld(base, entry.design, entry.when));
    view.draw(null, {small: true});
    traceOf(entry).then(replay => {
      item.replay = replay;
      view.draw(replay, {layer: galleryLayer, small: true});
      const m = replay.metrics;
      tile.querySelector('.stats').innerHTML = `<span title="Parcels per robot-hour">${swatch('courier')}${fmt(m.courier.perHour, 1)}/h</span>`
        + `<span title="Battery per parcel">⚡${fmt(m.courier.energyPerParcel)}</span>`
        + `<span title="Checkpoints per robot-hour">${swatch('scout')}${fmt(m.scout.perHour, 1)}/h</span>`;
    }).catch(() => {});
  }
}
choose('#gallery-layer', 'layer', value => {
  galleryLayer = value;
  for (const {view, replay} of views) if (replay) view.draw(replay, {layer: galleryLayer, small: true});
});

// ---------- Tabs and the frame loop ----------
function showTab(name) {
  state.tab = name;
  $$('#tabs button').forEach(button => button.classList.toggle('on', button.dataset.tab === name));
  $$('.tab').forEach(section => section.classList.toggle('on', section.id === name));
  if (name === 'design' && !duel) startDuel([{design: state.design, changes: ['Current']}, vary(base, state.design, random, state.when)]);
  if (name === 'gallery') renderGallery();
  requestAnimationFrame(() => {
    map.resize(); duelViews.forEach(view => view.resize()); bestView.resize();
    if (name === 'evolve') { drawChart(); if (evolution) bestView.draw(null); }
  });
}
$$('#tabs button').forEach(button => button.addEventListener('click', () => showTab(button.dataset.tab)));
window.addEventListener('resize', () => { map.resize(); duelViews.forEach(view => view.resize()); bestView.resize(); drawChart(); if (evolution) bestView.draw(null); });

let last = performance.now(), lastPanel = 0;
function frame(now) {
  const elapsed = Math.min(100, now - last);
  last = now;
  if (state.tab === 'simulate') {
    if (state.playing) sim.advance(elapsed * state.speed);
    map.draw(sim, {selected: state.selected, building: state.building, layer: state.layer, measure: state.measuring ? state.measure : null});
    if (now - lastPanel > 250) { lastPanel = now; renderMetrics(); if (state.selected) renderInspect(); }
  } else if (state.tab === 'design' && duel) {
    duel.sides.forEach((side, n) => {
      if (side.sim.time < RUN.seconds) side.sim.advance(elapsed * duel.speed);
      duelViews[n].draw(side.sim, {layer: 'paths'});
    });
  }
  requestAnimationFrame(frame);
}

reset();
renderMetrics();
requestAnimationFrame(frame);

// For scripted demos and screenshots.
window.morningside = {state, get sim() { return sim; }, get world() { return world; }};
