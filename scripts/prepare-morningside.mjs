// Turns the bounded NYC extract (Broadway–Amsterdam, W 110th–W 114th) into the compact file the app loads.
// Inputs: data/morningside/geometry.json (NYC building footprints, planimetric sidewalks/roadbeds, 2015 tree census,
// prepared in local UTM meters) and data/morningside/dob-permits.json (DOB NOW approved permits, dataset rbx6-tga4).
// Output: dist/morningside/data/morningside.json
//
// The extract is rotated so that streets run along x and avenues along z (the Manhattan grid), then rasterized at 1 m.
import {readFileSync, writeFileSync} from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const geometry = JSON.parse(readFileSync(root + 'data/morningside/geometry.json', 'utf8'));
const permits = JSON.parse(readFileSync(root + 'data/morningside/dob-permits.json', 'utf8'));

// Boundary corners: Broadway & 110th, Amsterdam & 110th, Amsterdam & 114th, Broadway & 114th.
const [A, B, , D] = geometry.boundary.coordinates[0];
const angle = Math.atan2(B[1] - A[1], B[0] - A[0]);
const cos = Math.cos(-angle), sin = Math.sin(-angle);
const rotate = ([x, y]) => [(x - A[0]) * cos - (y - A[1]) * sin, (x - A[0]) * sin + (y - A[1]) * cos];
const corners = geometry.boundary.coordinates[0].slice(0, 4).map(rotate);
const MARGIN = 1;
const W = Math.ceil(Math.max(...corners.map(p => p[0]))) + 2 * MARGIN;
const H = Math.ceil(Math.max(...corners.map(p => p[1]))) + 2 * MARGIN;
// Simulation frame: x east along the streets from Broadway, z south along the avenues from W 114th.
const toSim = p => { const [x, y] = rotate(p); return [x + MARGIN, H - MARGIN - y]; };
const round = v => Math.round(v * 100) / 100;
const ring = coordinates => coordinates.map(toSim);
const polygon = feature => feature.geometry.coordinates.map(ring);

function inside(rings, x, z) {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}
function bbox(rings) {
  const xs = rings.flat().map(p => p[0]), zs = rings.flat().map(p => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}
function paint(rings, code, grid) {
  const [x0, z0, x1, z1] = bbox(rings);
  for (let j = Math.max(0, Math.floor(z0)); j <= Math.min(H - 1, Math.ceil(z1)); j++)
    for (let i = Math.max(0, Math.floor(x0)); i <= Math.min(W - 1, Math.ceil(x1)); i++)
      if (inside(rings, i + .5, j + .5)) grid[j * W + i] = code;
}

// Cell codes: . outside, y private yard or lot, r roadbed, s sidewalk, b building, t tree pit, A–V an optional crossing.
const grid = new Array(W * H).fill('.');
const boundary = [ring(geometry.boundary.coordinates[0])];
for (let index = 0; index < grid.length; index++)
  if (inside(boundary, index % W + .5, Math.floor(index / W) + .5)) grid[index] = 'y';
for (const feature of geometry.roadbeds) paint(polygon(feature), 'r', grid);
for (const feature of geometry.sidewalks) paint(polygon(feature), 's', grid);
const crossings = geometry.inferredCrossings.map((feature, n) => {
  const rings = polygon(feature), code = String.fromCharCode(65 + n);
  paint(rings, code, grid);
  return {id: `X${n + 1}`, code, outline: rings[0].map(p => p.map(round))};
});
for (let index = 0; index < grid.length; index++) if (!inside(boundary, index % W + .5, Math.floor(index / W) + .5)) grid[index] = '.';

const owner = new Int16Array(W * H).fill(-1);
const buildings = geometry.buildings.map((feature, n) => {
  const rings = polygon(feature), p = feature.properties;
  paint(rings, 'b', grid);
  const [x0, z0, x1, z1] = bbox(rings);
  for (let j = Math.max(0, Math.floor(z0)); j <= Math.min(H - 1, Math.ceil(z1)); j++)
    for (let i = Math.max(0, Math.floor(x0)); i <= Math.min(W - 1, Math.ceil(x1)); i++)
      if (inside(rings, i + .5, j + .5)) owner[j * W + i] = n;
  return {
    bin: String(p.BIN), name: p.NAME || null, year: p.CONSTRUCTION_YEAR || null,
    height: round(p.HEIGHT_ROOF * 0.3048), ground: round(p.GROUND_ELEVATION * 0.3048),
    outline: rings.map(r => r.map(q => q.map(round)))
  };
});
for (const tree of geometry.trees) {
  const [x, z] = toSim(tree.positionLocalMeters);
  const reach = Math.max(0.6, tree.trunkRadiusMeters + 0.3);
  for (let j = Math.floor(z - reach); j <= Math.ceil(z + reach); j++) for (let i = Math.floor(x - reach); i <= Math.ceil(x + reach); i++) {
    if (i < 0 || j < 0 || i >= W || j >= H || Math.hypot(i + .5 - x, j + .5 - z) > reach) continue;
    if (grid[j * W + i] === 's') grid[j * W + i] = 't';
  }
}

// Frontage: the sidewalk within 3 m of each building, which a sidewalk shed would cover.
const frontage = buildings.map(() => []);
for (let index = 0; index < grid.length; index++) {
  if (grid[index] !== 's') continue;
  const i = index % W, j = Math.floor(index / W);
  let best = -1, bestDistance = 3.01;
  for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
    const ni = i + di, nj = j + dj;
    if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
    const b = owner[nj * W + ni], d = Math.hypot(di, dj);
    if (b >= 0 && d < bestDistance) { best = b; bestDistance = d; }
  }
  if (best >= 0) frontage[best].push(index);
}
buildings.forEach((building, n) => { building.frontage = frontage[n]; });

// Streets: the cross streets are the bands of roadbed between the blocks.
const roadRows = [];
for (let j = 0; j < H; j++) {
  let road = 0, total = 0;
  for (let i = Math.floor(W * .3); i < Math.floor(W * .7); i++) { total++; if (grid[j * W + i] === 'r' || /[A-V]/.test(grid[j * W + i])) road++; }
  if (road / total > 0.5) roadRows.push(j);
}
const bands = [];
for (const j of roadRows) { const last = bands.at(-1); if (last && j - last.at(-1) <= 1) last.push(j); else bands.push([j]); }
const streetZ = bands.map(band => (band[0] + band.at(-1) + 1) / 2).sort((a, b) => b - a);
const streetNames = ['W 110th St', 'W 111th St', 'W 112th St', 'W 113th St', 'W 114th St'];
if (streetZ.length < 3) throw new Error(`Found ${streetZ.length} cross streets`);
// The boundary runs along the centerlines of 110th and 114th, so those are its edges.
const streets = [{name: streetNames[0], z: round(H - MARGIN)}, ...streetZ.filter(z => z < H - 10 && z > 10).map((z, n) => ({name: streetNames[n + 1], z: round(z)})), {name: streetNames[4], z: MARGIN}];
const avenues = [{name: 'Broadway', x: MARGIN}, {name: 'Amsterdam Ave', x: round(corners[1][0] + MARGIN)}];

// Geographic frame: an affine fit from the simulation frame to longitude/latitude through the boundary corners.
const lonLat = geometry.boundary && JSON.parse(readFileSync(root + 'data/morningside/geometry.json', 'utf8')).boundary;
const lonLatCorners = [[-73.96670168213001, 40.8041738779275], [-73.96386255523, 40.802980296748], [-73.962009037431, 40.805517712717], [-73.9648466266985, 40.8067137805005]];
const simCorners = geometry.boundary.coordinates[0].slice(0, 4).map(toSim);
function fit(values) {
  // Least squares for v = a·x + b·z + c over the four corners.
  const rows = simCorners.map(([x, z]) => [x, z, 1]);
  const ata = [0, 1, 2].map(r => [0, 1, 2].map(c => rows.reduce((s, row) => s + row[r] * row[c], 0)));
  const atb = [0, 1, 2].map(r => rows.reduce((s, row, n) => s + row[r] * values[n], 0));
  const m = ata.map((row, n) => [...row, atb[n]]);
  for (let c = 0; c < 3; c++) {
    const pivot = m[c][c];
    for (let k = c; k < 4; k++) m[c][k] /= pivot;
    for (let r = 0; r < 3; r++) if (r !== c) { const f = m[r][c]; for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map(row => row[3]);
}
void lonLat;
const geo = {lon: fit(lonLatCorners.map(p => p[0])), lat: fit(lonLatCorners.map(p => p[1]))};

// Permits that put a shed, fence or scaffold in front of a building, with their active dates.
const byBin = new Map(buildings.map((building, n) => [building.bin, n]));
const works = permits.filter(p => byBin.has(p.bin) && p.issued_date).map(p => ({
  building: byBin.get(p.bin), type: p.work_type, address: `${p.house_no} ${p.street_name.replace(/\s+/g, ' ')}`,
  from: p.issued_date.slice(0, 10), to: (p.expired_date || p.issued_date).slice(0, 10)
})).sort((a, b) => a.from.localeCompare(b.from));

// Rough grid run-length encoding keeps the file small.
const rle = [];
for (let index = 0; index < grid.length;) {
  let n = 1;
  while (index + n < grid.length && grid[index + n] === grid[index] && n < 999) n++;
  rle.push(n > 1 ? `${n}${grid[index]}` : grid[index]);
  index += n;
}

const out = {
  name: 'Morningside Heights · Broadway to Amsterdam, W 110th to W 114th St',
  width: W, height: H, cell: 1, rotationDegrees: round(-angle * 180 / Math.PI),
  grid: rle.join(''), streets, avenues, geo, crossings, buildings, works,
  trees: geometry.trees.map(tree => ({position: toSim(tree.positionLocalMeters).map(round), dbh: Number(tree.properties.tree_dbh) || 0})),
  sources: [
    'NYC OTI Building Footprints (roof height, ground elevation)', 'NYC Planimetric sidewalks and roadbeds',
    '2015 NYC Street Tree Census', 'NYC DOB NOW: Build Approved Permits (sidewalk sheds, scaffolds, fences)'
  ]
};
writeFileSync(root + 'dist/morningside/data/morningside.json', JSON.stringify(out));
const count = code => grid.filter(c => c === code).length;
console.log(`grid ${W}×${H}; sidewalk ${count('s')}, building ${count('b')}, road ${count('r')}, tree ${count('t')}, crossing ${grid.filter(c => /[A-V]/.test(c)).length}`);
console.log('streets', streets.map(s => `${s.name}@${s.z}`).join(', '), '| avenues', avenues.map(a => `${a.name}@${a.x}`).join(', '));
console.log('works', works.length, 'size', JSON.stringify(out).length);
