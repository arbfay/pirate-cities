/**
 * Where the demo port goes and how its streets run, worked out from the land alone (see terrain/Land.js) so that it can
 * be tested without a map.
 *
 * The town is laid out in a frame of its own: +u runs along the shore, +v out to sea, and v = 0 is where the water
 * starts, on average. `L(u, v)` turns that into map metres, `toLocal(x, z)` turns it back.
 */
import { DEG2RAD, clamp, lerp } from '../shared/math.js';

/** Half the length of the town along the shore, and how far it reaches inland. */
export const WIDE = 215, DEEP = 330;
/** Streets that run up from the shore. The third is the cobbled market street. */
export const COLS = [-188, -98, -6, 88, 186], MARKET = 2;
const STEP = 20, TRY = 10;

/**
 * The best stretch of coast on the map: level, dry, straight and deep enough for ships, with soil, woods and rock that a
 * cart can get to. → the frame, `shore(u)`, `rows`: v of the front street and the two behind it, and `lanes` to the land.
 */
export function pickSite(land) {
  const sites = [];
  for (let x = -land.half * 0.68; x <= land.half * 0.68; x += 35) sites.push(siteAt(land, x));
  for (const site of sites.sort((a, b) => b.score - a.score).slice(0, TRY)) {
    site.lanes = lanesOf(land, site);
    site.score += 0.2 * site.lanes.length;
  }
  return sites.slice(0, TRY).sort((a, b) => b.score - a.score)[0];
}

function siteAt(land, x0) {
  // a straight line through the coast on either side gives the frame
  let n = 0, sx = 0, sz = 0, sxx = 0, sxz = 0;
  for (let x = x0 - WIDE; x <= x0 + WIDE; x += STEP) { const z = land.coast(x); n++; sx += x; sz += z; sxx += x * x; sxz += x * z; }
  const slope = (n * sxz - sx * sz) / (n * sxx - sx * sx), len = Math.hypot(1, slope);
  // right-handed with +v out to sea, which is always towards +z
  const ux = 1 / len, uz = slope / len, vx = -uz, vz = ux;
  const ox = x0, oz = (sz - slope * sx) / n + slope * x0;
  const L = (u, v) => ({ x: ox + ux * u + vx * v, z: oz + uz * u + vz * v });
  const toLocal = (x, z) => ({ u: (x - ox) * ux + (z - oz) * uz, v: (x - ox) * vx + (z - oz) * vz });
  const shore = shoreline(land, L);

  let level = 0, wet = 0, all = 0, bend = 0, deep = 0;
  for (let u = -WIDE; u <= WIDE; u += 43) {
    const s = shore(u);
    bend += Math.abs(s) / 10;
    if (land.waterLevel - land.height(...xz(L(u, s + 55))) > 1.2) deep++;
    for (let v = -DEEP; v <= -45; v += 41) {
      const p = L(u, v + s * clamp(1 + v / DEEP, 0, 1));
      all++;
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) > land.half - 90 || !land.dry(p.x, p.z)) wet++;
      else if (land.slope(p.x, p.z) < 0.012) level++;
    }
  }
  const score = level / all - 4 * wet / all - 0.1 * bend / 11 + 0.25 * Math.min(1, deep / 6);
  // the front street follows the shore; the streets behind it straighten out
  const front = (u) => shore(clamp(u, -WIDE, WIDE)) - 56, middle = [-150, -75, 0, 75, 150].reduce((s, u) => s + front(u) / 5, 0);
  const rows = [front, (u) => lerp(front(u), middle, 0.6) - 90, (u) => lerp(front(u), middle, 0.85) - 180];
  return { x: ox, z: oz, vx, vz, yaw: Math.atan2(-uz, ux), L, toLocal, shore, rows, middle, score, level: level / all, wet: wet / all, deep: deep / 11 };
}
const xz = (p) => [p.x, p.z];

/** The v where the water starts along the shore, smoothed so that a street can follow it. */
function shoreline(land, L) {
  const raw = [], N = Math.ceil((WIDE + 180) / STEP);
  for (let i = -N; i <= N; i++) {
    let hit = 90;
    for (let v = -130; v <= 90; v += 5) { const p = L(i * STEP, v); if (land.height(p.x, p.z) < land.waterLevel) { hit = v; break; } }
    raw.push(hit);
  }
  let line = raw;
  for (let pass = 0; pass < 2; pass++) line = line.map((_, i) => { let s = 0, w = 0; for (let k = -2; k <= 2; k++) if (line[i + k] !== undefined) { s += line[i + k] * (3 - Math.abs(k)); w += 3 - Math.abs(k); } return s / w; });
  return (u) => { const t = clamp(u / STEP + N, 0, 2 * N - 0.001), i = Math.floor(t); return lerp(line[i], line[i + 1], t - i); };
}

/** Lanes to the nearest good soil, woods and rock (copper if there is any), each from where a street ends. */
function lanesOf(land, site) {
  const { rows } = site, taken = [], lanes = [];
  // [u, v, du, dv]: where streets stop and which way they were going
  const ends = [...COLS.slice(1, 4).map((u) => [u, rows[2](u), 0, -1]), [COLS[0] - 112, rows[2](COLS[0]) + 32, -1, -0.3], [COLS[4] + 128, rows[0](COLS[4]) - 34, 1, -0.4]];
  const find = (kind, least, reach) => {
    const lane = countryLane(site, land, ends, taken, land[kind], least, reach);
    if (lane) { taken.push(...lane.way); lanes.push({ kind, ...lane }); }
    return !!lane;
  };
  find('soil', 0.45, 60);
  find('ore', 0.16, 75) || find('stone', 0.25, 75);
  find('woods', 0.55, 60);
  return lanes;
}

/**
 * A lane from one of the `ends` to the nearest ground that is `worth` something, on average within `reach` metres of
 * where it stops: { way, line }, points 15 m apart and the curve to build; null if no cart could get there. It stays
 * clear of the houses and of `taken`, the points of other lanes.
 */
function countryLane({ L, toLocal, rows }, land, ends, taken, worth, least, reach) {
  const edge = rows[2](0) - 34;
  const passable = (way) => way.every((p, i) => {
    if (Math.max(Math.abs(p.x), Math.abs(p.z)) > land.half - 70 || !land.dry(p.x, p.z)) return false;
    const { u, v } = toLocal(p.x, p.z);
    if (i > 2 && ((Math.abs(u) < WIDE + 10 && v > edge) || taken.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 80))) return false;
    return !i || Math.abs(land.height(p.x, p.z) - land.height(way[i - 1].x, way[i - 1].z)) < 1.6;
  });
  const around = (p) => { let s = 0; for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, r = reach * (k % 2 ? 0.5 : 1); s += worth(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r); } return s / 12; };
  let best = null;
  for (const [u, v, du, dv] of ends) for (let turn = -70; turn <= 70; turn += 14) for (let far = 90; far <= 390; far += 25) {
    const a = Math.atan2(dv, du) + turn * DEG2RAD, u1 = u + Math.cos(a) * far, v1 = v + Math.sin(a) * far, end = L(u1, v1);
    const value = around(end), score = value - far / 700;
    if (value < least || (best && score <= best.score)) continue;
    // it leaves town the way the street was going, then turns
    const h = 0.45 * far / Math.hypot(du, dv), ub = u + du * h, vb = v + dv * h, n = Math.ceil(far / 15);
    const way = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, s = 1 - t; return L(s * s * u + 2 * s * t * ub + t * t * u1, s * s * v + 2 * s * t * vb + t * t * v1); });
    if (passable(way)) best = { score, value, way, line: [L(u, v), L(ub, vb), end] };
  }
  return best;
}
