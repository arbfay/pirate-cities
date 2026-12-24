/**
 * What stands where in a field: rows of plants, the yard with its hut or drying shed, a fence along the street.
 * Pure and seeded, so the same field always comes out the same.
 *
 *   plantField(world, field) → { plants: [{ x, z, yaw, tall }…], items: [{ kind, x, z, yaw, s }…], yard: { x, z, r } }
 *
 * The yard goes where the street is closest, unless `field.yard` says where it has been all along.
 * Rows run along `field.yaw`, ROW metres apart, in bands of BAND rows; every third band is a low crop (beans among the
 * maize). The ground shader in look.js draws its furrows by the same rule: `rowOf` and `lowBand` must agree with it.
 */
import { makeRng } from '../../shared/random.js';

export const ROW = 1.8, BAND = 6;
const STEP = { crops: 1.25, tobacco: 1.35 }, HEADLAND = 1.7, TRACK = 46;

/** Metres along (u) and across (v) the furrows. */
export const rowOf = (x, z, yaw) => { const s = Math.sin(yaw), c = Math.cos(yaw); return { u: x * s + z * c, v: x * c - z * s }; };
export const lowBand = (v) => ((Math.floor(v / (ROW * BAND)) % 3) + 3) % 3 === 1;

export function plantField(world, field, { density = 1 } = {}) {
  const { region, yaw, use, seed } = field, rng = makeRng(seed >>> 0), { cells, window: win } = region;
  const at = (k) => { const i = k % win.N; return { x: i - win.h, z: (k - i) / win.N - win.h }; };
  // the yard: the roomiest spot close to the street
  let yard = field.yard || null, best = Infinity;
  for (let q = 0; !field.yard && q < cells.length; q += 7) {
    const p = at(cells[q]), e = region.edge(p.x, p.z);
    if (e < 5 || e > 9) continue;
    const road = [6, 9, 12, 16, 22, 30].find((r) => world.land.nearRoad(p.x, p.z, r)) || 60, score = road + Math.hypot(p.x - region.x, p.z - region.z) * 0.03;
    if (score < best) { best = score; yard = { ...p, r: use === 'tobacco' ? 6.4 : 5.2 }; }
  }
  const items = [], put = (kind, x, z, a = rng() * 6.283, s = 1) => { if (region.edge(x, z) > 0.8) items.push({ kind, x, z, yaw: a, s }); };
  if (yard) {
    const roads = world.roads.api, hit = roads && roads.nearest ? roads.nearest(yard.x, yard.z, 80) : null;
    const a = hit && hit.point ? Math.atan2(hit.point.x - yard.x, hit.point.z - yard.z) : yaw, s = Math.sin(a), c = Math.cos(a), P = (u, v) => [yard.x + u * c + v * s, yard.z - u * s + v * c];
    put(use === 'tobacco' ? 'drying_shed' : 'field_hut', yard.x, yard.z, a);
    for (const [kind, u, v] of use === 'tobacco' ? [['handcart', 4.6, 1.2], ['barrel', -4.3, 1.8], ['barrel', -4.7, 0.9]] : [['sacks', 2.9, 1.5], ['basket', 2.5, 2.4], ['handcart', -3.6, 0.8], ['basket', -2.2, 2.6]]) put(kind, ...P(u, v));
  }
  const plants = [], step = STEP[use] / Math.max(0.45, Math.min(1, density)), b = region.bounds, R = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2 + 2, mid = rowOf((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, yaw), s = Math.sin(yaw), c = Math.cos(yaw);
  for (let r = Math.ceil((mid.v - R) / ROW); r * ROW <= mid.v + R; r++) {
    const v = (r + 0.5) * ROW, low = use === 'crops' && lowBand(v);
    for (let u = Math.ceil((mid.u - R) / step) * step; u <= mid.u + R; u += step) {
      const along = ((u % TRACK) + TRACK) % TRACK;
      if (along < 2.6) continue;                                  // a cart track across the rows
      const pu = u + (rng() - 0.5) * 0.35, pv = v + (rng() - 0.5) * 0.22, x = pu * s + pv * c, z = pu * c - pv * s;
      if (region.edge(x, z) < HEADLAND || (yard && Math.hypot(x - yard.x, z - yard.z) < yard.r)) continue;
      plants.push({ x, z, yaw: yaw + (rng() - 0.5) * 0.7, s: 0.84 + rng() * 0.34, low, shade: 0.84 + rng() * 0.3 });
    }
  }
  if (use === 'crops' && plants.length > 500) for (let n = 0; n < Math.min(3, plants.length / 1800 + 1); n++) { const p = plants[(rng() * plants.length) | 0]; if (region.edge(p.x, p.z) > 8) put('scarecrow', p.x, p.z); }
  // a fence where the street runs past, with a gap in front of the yard
  for (const loop of region.outline) {
    let carry = 0;
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i], q = loop[(i + 1) % loop.length], l = Math.hypot(q.x - p.x, q.z - p.z);
      if (l < 1e-6) continue;
      let t = carry;
      for (; t < l; t += 2) {
        const x = p.x + (q.x - p.x) * t / l, z = p.z + (q.z - p.z) * t / l;
        if (yard && Math.hypot(x - yard.x, z - yard.z) < yard.r + 3.4) continue;
        if (world.land.nearRoad(x, z, 7) && !world.land.nearRoad(x, z, 1)) items.push({ kind: rng() < 0.5 ? 'fence_drift' : 'fence_drift_b', x, z, yaw: Math.atan2(q.x - p.x, q.z - p.z) - Math.PI / 2, s: 1 });
      }
      carry = t - l;
    }
  }
  return { plants, items, yard };
}
