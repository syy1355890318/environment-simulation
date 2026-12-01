// Two notions of location and three of distance.
// Locations: geographic (latitude/longitude, from the NYC survey geometry) and the street address frame
// (which sidewalk, how far along the block), plus each agent's own frame relative to a landmark it remembers.
// Distances: straight line (Euclidean), along the grid (Manhattan, avenues then streets) and walking
// (the shortest real route on sidewalks and open crossings).
import {FREE, SLOW, FAST, SHADE, distance} from './world.js';
import {findPath, smoothPath, pathLength} from './planner.js';

export function toLonLat(base, p) {
  const [a, b, c] = base.geo.lon, [d, e, f] = base.geo.lat;
  return {lon: a * p.x + b * p.z + c, lat: d * p.x + e * p.z + f};
}
export const formatLonLat = ({lon, lat}) => `${lat.toFixed(6)}° N, ${Math.abs(lon).toFixed(6)}° W`;

// Which block face a point is on, and how far along it from the corner.
export function streetAddress(base, p) {
  const streets = base.streets, [broadway, amsterdam] = base.avenues;
  // Streets run from W 110th (largest z) north to W 114th (smallest z).
  let n = 0;
  while (n < streets.length - 2 && p.z < streets[n + 1].z) n++;
  const south = streets[n], north = streets[n + 1];
  const faces = [
    {d: Math.abs(p.z - south.z), text: () => `${south.name}, north side`, along: () => `${Math.round(p.x - broadway.x)} m east of ${broadway.name}`},
    {d: Math.abs(p.z - north.z), text: () => `${north.name}, south side`, along: () => `${Math.round(p.x - broadway.x)} m east of ${broadway.name}`},
    {d: Math.abs(p.x - broadway.x), text: () => `${broadway.name}, east side`, along: () => `${Math.round(south.z - p.z)} m north of ${south.name.replace(' St', '')}`},
    {d: Math.abs(p.x - amsterdam.x), text: () => `${amsterdam.name}, west side`, along: () => `${Math.round(south.z - p.z)} m north of ${south.name.replace(' St', '')}`}
  ];
  const face = faces.reduce((best, item) => item.d < best.d ? item : best);
  // In the roadway between two blocks, name the street itself.
  const onStreet = streets.find(street => Math.abs(p.z - street.z) < 6);
  if (onStreet && face.d > 4) return {face: onStreet.name, along: `${Math.round(p.x - broadway.x)} m east of ${broadway.name}`};
  return {face: face.text(), along: face.along()};
}

// An agent's own frame: where a point lies from the nearest landmark it remembers, in grid directions.
export function relativeTo(landmarks, p) {
  if (!landmarks.length) return null;
  const nearest = landmarks.reduce((best, item) => distance(item.position, p) < distance(best.position, p) ? item : best);
  const east = p.x - nearest.position.x, north = nearest.position.z - p.z;
  const part = (value, plus, minus) => Math.abs(value) < 0.5 ? null : `${Math.abs(value).toFixed(0)} m ${value > 0 ? plus : minus}`;
  return {landmark: nearest.name, text: [part(east, 'east', 'west'), part(north, 'north', 'south')].filter(Boolean).join(', ') || 'here'};
}

export const euclidean = (a, b) => distance(a, b);
export const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);

// The shortest walk on the real ground, or on one agent's memory of it. Uniform cost: meters are meters.
const PLAIN = {[FREE]: 1, [SLOW]: 1, [FAST]: 1, [SHADE]: 1};
export function walking(grid, cells, a, b) {
  const route = findPath(grid, cells, grid.indexOf(a.x, a.z), grid.indexOf(b.x, b.z), {costs: PLAIN});
  if (!route) return null;
  const points = smoothPath(grid, cells, route);
  return {meters: pathLength(points), points};
}
