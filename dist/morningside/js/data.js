// The prepared Morningside extract: decoding the 1 m grid and its codes.
export const CODES = {OUTSIDE: '.', YARD: 'y', ROAD: 'r', SIDEWALK: 's', BUILDING: 'b', TREE: 't'};
export const isCrossingCode = code => code >= 'A' && code <= 'V';

export function decodeGrid(text, size) {
  const cells = new Array(size);
  let at = 0;
  text.replace(/(\d*)(\D)/g, (match, count, code) => {
    for (let n = Number(count) || 1; n > 0; n--) cells[at++] = code;
    return '';
  });
  if (at !== size) throw new Error(`Grid has ${at} cells, expected ${size}`);
  return cells;
}

// Shapes the raw file for the rest of the app. Works on the parsed JSON in both browser and Node.
export function insideRings(rings, x, z) {
  let hit = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

export function prepareBase(raw) {
  const {width: W, height: H} = raw;
  const codes = decodeGrid(raw.grid, W * H);
  // Roof height of the building standing on each cell, and which building it is.
  const heights = new Float32Array(W * H), owner = new Int16Array(W * H).fill(-1);
  raw.buildings.forEach((building, n) => {
    const points = building.outline.flat(), xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    building.center = {x: xs.reduce((a, b) => a + b) / xs.length, z: zs.reduce((a, b) => a + b) / zs.length};
    for (let j = Math.max(0, Math.floor(Math.min(...zs))); j <= Math.min(H - 1, Math.ceil(Math.max(...zs))); j++)
      for (let i = Math.max(0, Math.floor(Math.min(...xs))); i <= Math.min(W - 1, Math.ceil(Math.max(...xs))); i++)
        if (insideRings(building.outline, i + .5, j + .5)) { heights[j * W + i] = building.height; owner[j * W + i] = n; }
  });
  return {...raw, codes, heights, owner};
}

export async function loadBase(url = new URL('../data/morningside.json', import.meta.url)) {
  if (typeof window === 'undefined' && String(url).startsWith('file:')) {
    const {readFile} = await import('node:fs/promises');
    return prepareBase(JSON.parse(await readFile(url, 'utf8')));
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}`);
  return prepareBase(await response.json());
}
