// Where the sun is over Morningside Heights, and which ground the real buildings shade.
export const SITE = {lat: 40.8049, lon: -73.9644};

// New York local clock time to UTC: daylight saving runs from the second Sunday of March to the first Sunday of November.
export function utcOffset(year, month, day) {
  const sunday = (m, nth) => { const first = new Date(Date.UTC(year, m - 1, 1)).getUTCDay(); return 1 + (7 - first) % 7 + 7 * (nth - 1); };
  const start = sunday(3, 2), end = sunday(11, 1);
  const dst = (month > 3 && month < 11) || (month === 3 && day >= start) || (month === 11 && day < end);
  return dst ? -4 : -5;
}

// NOAA's low-precision solar position. `date` is YYYY-MM-DD, `hour` local clock hours (may be fractional).
// Returns elevation and azimuth in degrees; azimuth is clockwise from true north.
export function sunPosition(date, hour, site = SITE) {
  const [year, month, day] = date.split('-').map(Number);
  const utcHour = hour - utcOffset(year, month, day);
  const start = Date.UTC(year, 0, 1), dayOfYear = Math.floor((Date.UTC(year, month - 1, day) - start) / 864e5) + 1;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const g = 2 * Math.PI / (leap ? 366 : 365) * (dayOfYear - 1 + (utcHour - 12) / 24);
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const solarMinutes = utcHour * 60 + eqtime + 4 * site.lon;
  const ha = (solarMinutes / 4 - 180) * Math.PI / 180, lat = site.lat * Math.PI / 180;
  const elevation = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha));
  const azimuth = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
  return {elevation: elevation * 180 / Math.PI, azimuth: (azimuth * 180 / Math.PI + 360) % 360};
}

// Horizontal unit vector toward the sun in the simulation frame (x along the streets, z south along the avenues).
// The Manhattan grid is turned `rotation` degrees east of true north.
export function sunDirection(azimuth, rotation) {
  const a = (azimuth - rotation) * Math.PI / 180;
  return {x: Math.sin(a), z: -Math.cos(a)};
}

// Marks each wanted cell that a building stands between and the sun. `heights` is the roof height per cell.
export function shadeMask(base, sun, wanted) {
  const {width: W, height: H, heights} = base, mask = new Uint8Array(W * H);
  if (sun.elevation <= 0) return mask;
  const rise = Math.tan(sun.elevation * Math.PI / 180), dir = sunDirection(sun.azimuth, base.rotationDegrees);
  let tallest = 0;
  for (const h of heights) if (h > tallest) tallest = h;
  const reach = Math.min(300, tallest / rise);
  for (let index = 0; index < mask.length; index++) {
    if (!wanted(index)) continue;
    const x = index % W + .5, z = Math.floor(index / W) + .5;
    for (let t = 1; t <= reach; t += 0.75) {
      const i = Math.floor(x + dir.x * t), j = Math.floor(z + dir.z * t);
      if (i < 0 || j < 0 || i >= W || j >= H) break;
      if (heights[j * W + i] > t * rise) { mask[index] = 1; break; }
    }
  }
  return mask;
}
