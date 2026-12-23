/**
 * demo — the ground inside the blocks.
 *
 * Nothing in the module stack owns the ground *inside* a block: terrain paints landscape, roads pave the
 * corridor, zoning hands lots to buildings, and whatever is left between them stays meadow. In a haven that
 * middle ground is where everybody works, so every block gets a programme by land use:
 *   office / com-high   a cobbled square with market stalls
 *   com-low             a market court, half cobbles and half mud
 *   res-high            trodden courts round a green core
 *   res-low             untouched — cottages keep their gardens
 *   workshops           a shipyard: a hull in frame, spars, casks, cordage, tar on the fire
 *
 * The surface conforms to the terrain and carries a short skirt so it catches contact shadow instead of
 * reading as a decal. Where the cobbles have sunk, the mud shows through (gfx.js, patchCourt).
 */
import { hash2 } from '../shared/random.js';
import { SimplexNoise } from '../shared/noise.js';
import { pavedField, mergeInto, Bucket, Kit } from './gfx.js';
import { hullFrame } from './Harbour.js';

const STEP = 4;              // paving cell, metres
const KERB = 0.15;           // enough to clear the 2 m terrain mesh between paving corners

/** deterministic 0..1 from two ints */
const h01 = (a, b) => (hash2(a | 0, b | 0) >>> 8) / 16777216;

export function buildDistrictGround(ctx, gfx, g) {
  const { world } = ctx;
  const roads = world.roads.api;
  const terrain = world.terrain;
  const onRoad = (x, z) => roads.surfaceHeight(x, z) != null;
  const ground = (x, z) => terrain.getHeight(x, z);
  const rng = world.rng.fork(0x9a11d);
  const nz = new SimplexNoise(((world.seed | 0) ^ 0x7c3a) >>> 0);
  const wear = (x, z) => 0.5 + 0.32 * nz.noise2D(x * 0.017, z * 0.017) + 0.14 * nz.noise2D(x * 0.061 + 4.7, z * 0.061 - 2.3);

  /** true if the cell (centre in local u,v) is clear of roads and water */
  const OFFS = [[0, 0], [-1, -1], [1, 1], [-1, 1], [1, -1]];
  const clear = (u, v, r = STEP * 0.52) => {
    for (let k = 0; k < OFFS.length; k++) {
      const p = g.L(u + OFFS[k][0] * r, v + OFFS[k][1] * r);
      if (!world.inBounds(p.x, p.z)) return false;
      if (terrain.isWater && terrain.isWater(p.x, p.z)) return false;
      if (onRoad(p.x, p.z)) return false;
    }
    return true;
  };

  /** …and of every plot with a building on it, for things that stand on the ground. */
  const plots = (world.buildings.list || []).map((b) => ({ x: b.x, z: b.z, r: Math.hypot(b.w, b.d) * 0.5, w: b.w * 0.5, d: b.d * 0.5, c: Math.cos(b.yaw || 0), s: Math.sin(b.yaw || 0) }));
  const open = (u, v, r) => {
    if (!clear(u, v, r)) return false;
    const p = g.L(u, v);
    return !plots.some((b) => {
      const dx = p.x - b.x, dz = p.z - b.z;
      if (dx * dx + dz * dz > (b.r + r) ** 2) return false;
      return Math.abs(dx * b.c - dz * b.s) < b.w + r && Math.abs(dx * b.s + dz * b.c) < b.d + r;
    });
  };

  const kitAt = (u, v) => { const p = g.L(u, v); return new Kit(gfx, props, p.x, ground(p.x, p.z) + KERB, p.z, g.yaw); };
  const buckets = new Map();
  const props = new Bucket();
  let cells = 0, lots = 0;

  // ------------------------------------------------------------------ downtown / mixed blocks
  for (let i = 0; i < g.COLS.length - 1; i++) {
    for (let j = 0; j < g.ROWS.length - 1; j++) {
      const key = `${i},${j}`;
      if (g.PARKS.has(key)) {
        common(kitAt, rng, (g.COLS[i] + g.COLS[i + 1]) / 2, g.COAST_V + (g.ROWS[j] + g.ROWS[j + 1]) / 2, open);
        continue;
      }
      const civic = g.CIVIC.has(key), taken = civic || g.LANDMARK.has(key);
      const type = civic ? 'civic' : g.blockType(i, j);
      if (type === 'res-low') continue;
      const u0 = g.COLS[i], u1 = g.COLS[i + 1];
      const v1 = g.COAST_V + g.ROWS[j], v0 = g.COAST_V + g.ROWS[j + 1];
      const prog = programme(type, i, j);
      if (!prog) continue;

      const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
      const halfU = (u1 - u0) / 2, halfV = (v1 - v0) / 2;
      // market square at the centre of the block
      const parkHalfU = Math.max(9, halfU - 26), parkHalfV = Math.max(7, halfV - 27);
      const hasPark = prog.park && parkHalfU > 10 && parkHalfV > 8;

      const field = pavedField({
        u0, u1, v0, v1, step: STEP, lift: KERB, skirt: 0.4,
        toWorld: g.L, heightAt: ground,
        cell: (u, v) => {
          if (!clear(u, v)) return null;
          const du = Math.abs(u - uc), dv = Math.abs(v - vc);
          const w = g.L(u, v);
          const n = wear(w.x, w.z) * 0.86 + h01(Math.round(u * 4), Math.round(v * 4)) * 0.14;
          if (prog.core && Math.hypot(du, dv) < prog.core * (0.8 + 0.5 * n)) return null;   // courtyard green
          const inSquare = hasPark && du < parkHalfU && dv < parkHalfV;
          // where nobody walks it goes back to grass: the rim of a landmark's square, the corners behind the houses
          const far = taken ? Math.max(0, (Math.hypot(du, dv) - 21) / 24) : inSquare ? 0 : prog.turf + 0.5 * Math.max(0, n - 0.5);
          const apron = taken && Math.hypot(du, dv) < 22 ? 0.40 : 0;
          return { mat: prog.fine ? 'court_setts' : 'court_rubble', tile: 3.4, rgb: [0.84 + n * 0.28, Math.min(1, prog.stone + apron + (inSquare ? 0.28 : 0)), Math.min(1, far)] };
        },
      });
      for (const arr of field.values()) cells += arr.length;
      mergeInto(buckets, field);

      if (hasPark) {
        lots++;
        // civic and landmark blocks already have a building in the middle; the market sets up in the corners instead
        if (!taken) square(kitAt(uc, vc), rng, parkHalfU, parkHalfV, (i * 5 + j * 3) % 4);
        else for (const [su, sv] of [[-1, 1], [1, 1]]) square(kitAt(uc + su * 28, vc + sv * 30), rng, 10, 8, 9);
      }
      if (!taken) courtyard(kitAt, rng, uc, vc, halfU, halfV, open);
    }
  }

  // ------------------------------------------------------------------ shipyard and workshops
  const IU0 = g.IND_U0 - 130, IU1 = g.IND_U1 + 60, IV0 = g.IND_V0 - 40, IV1 = g.IND_V1 + 40;
  const indField = pavedField({
    u0: IU0, u1: IU1, v0: IV0, v1: IV1, step: 6, lift: KERB, skirt: 0.45,
    toWorld: g.L, heightAt: ground,
    cell: (u, v) => {
      if (!clear(u, v, 3.2)) return null;
      const w = g.L(u, v);
      const n = wear(w.x, w.z) * 0.9 + h01(Math.round(u * 3) + 91, Math.round(v * 3)) * 0.1;
      return { mat: 'court_earth', tile: 3.2, rgb: [0.72 + n * 0.5, 0.62, Math.max(0, n - 0.35) * 0.9] };
    },
  });
  for (const arr of indField.values()) cells += arr.length;
  mergeInto(buckets, indField);
  shipyard(kitAt, rng, IU0, IU1, IV0, IV1, open);

  // ------------------------------------------------------------------ emit
  const made = [];
  for (const [mat, geos] of buckets) {
    const m = gfx.mesh(mat, geos, { cast: false, receive: true, tag: 'ground' });
    if (m) made.push(m);
  }
  props.emit(gfx, { cast: true, receive: true, tag: 'yard' });
  return { cells, parks: lots, meshes: made.length };
}

/** Ground programme per land use: `stone` = share still cobbled, `fine` = dressed setts rather than field stone, `turf` = grass behind the houses. */
function programme(type, i, j) {
  switch (type) {
    case 'office':
    case 'com-high': return { stone: 0.46, fine: true, park: ((i + j) % 3) !== 2, core: 0, turf: 0.34 };
    case 'com-low': return { stone: 0.24, fine: false, park: true, core: 0, turf: 0.42 };
    case 'civic': return { stone: 0.42, fine: true, park: ((i + j) % 2) === 0, core: 0, turf: 0.40 };
    case 'res-high': return { stone: 0.12, fine: false, park: ((i * 3 + j) % 3) !== 1, core: 17, turf: 0.62 };
    case 'ind': return { stone: 0.06, fine: false, park: true, core: 0, turf: 0.25 };
    default: return null;
  }
}

/** Heap of casks, `n` along the bottom row, stacked on their bilges two rows up. */
function casks(k, u, w, yaw, n) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (let i = 0; i < n; i++) for (const d of [0, 0.86]) k.put('barrel', u + c * i * 0.84 + s * d, w - s * i * 0.84 + c * d, i * 1.3 + d);
  for (let i = 0; i < n - 1; i++) k.put('barrel', u + c * (i + 0.5) * 0.84 + s * 0.43, w - s * (i + 0.5) * 0.84 + c * 0.43, i, { v: 0.95 });
}

/** Market square: stalls round the edge, and one thing in the middle people arrange to meet at. */
function square(k, rng, halfU, halfW, theme) {
  const U = Math.min(halfU, 17) - 3, W = Math.min(halfW, 14) - 3;
  const thin = theme === 9 ? 0.55 : 0.22;
  for (const [u, w, yaw] of [[-U * 0.62, W, Math.PI], [U * 0.62, W, Math.PI], [0, W, Math.PI], [-U * 0.62, -W, 0], [U * 0.62, -W, 0], [-U, 0, Math.PI / 2], [U, 0, -Math.PI / 2]]) {
    if (rng() < thin) continue;
    k.put('stall', u + rng() - 0.5, w + rng() - 0.5, yaw + (rng() - 0.5) * 0.2, { tint: rng.pick([[0.42, 0.33, 0.21], [0.30, 0.055, 0.035], [0.06, 0.12, 0.17], [0.38, 0.21, 0.05]]) });
    k.put(rng() < 0.5 ? 'barrel' : 'crate_a', u + Math.cos(yaw) * 2.2, w - Math.sin(yaw) * 2.2, rng() * 6);
    if (rng() < 0.5) k.put('sacks', u - Math.cos(yaw) * 2.3, w + Math.sin(yaw) * 2.3, rng() * 6);
  }
  if (theme === 0) k.put('pillory', 0, 0, 0.3);
  else if (theme === 1) { k.put('black_flag', 0, 0, 0.6); for (const a of [0.8, 2.9, 5.0]) k.put('cannon', Math.sin(a) * 2.0, Math.cos(a) * 2.0, a); }
  else if (theme === 2) { k.put('cookfire', 0, 0); for (const a of [0.4, 2.2, 4.1]) k.put('plank_bench', Math.sin(a) * 2.6, Math.cos(a) * 2.6, a + Math.PI); }
  else if (theme === 3) { k.put('palm_b', 0.4, 0); k.put('plank_bench', 0, 1.6, 0); k.put('anchor', -2.4, -0.6, 0.8); }
  for (const s of [-1, 1]) if (theme < 9) k.put('torch', s * U * 0.5, s * 2.4);
}

/** Common ground: palms, scrub, and the sails of whoever could not pay for a room. */
function common(kitAt, rng, uc, vc, open) {
  const spot = (r) => { const u = uc + (rng() - 0.5) * 66, v = vc + (rng() - 0.5) * 66; return open(u, v, r) ? kitAt(u, v) : null; };
  for (let n = 0; n < 16; n++) { const k = spot(2), r = rng(); if (k) k.put(r < 0.35 ? 'palm_a' : r < 0.62 ? 'palm_b' : r < 0.74 ? 'palm_c' : r < 0.88 ? 'tree_broad' : 'tree_small', 0, 0, rng() * 6.28, { v: -0.1, s: 0.9 + rng() * 0.3 }); }
  for (let n = 0; n < 16; n++) { const k = spot(1); if (k) k.put(rng() < 0.5 ? 'bush_a' : 'bush_b', 0, 0, rng() * 6.28, { v: -0.1, s: 0.8 + rng() * 0.5 }); }
  for (let n = 0; n < 4; n++) {
    const k = spot(5), yaw = rng() * 6.28, L = 4 + rng() * 1.6;
    if (!k) continue;
    k.gable('cloth', 0, 0.1, 0, L, 2.2, 3.4, { ry: yaw, rgb: rng.pick([[0.34, 0.28, 0.19], [0.27, 0.23, 0.17], [0.24, 0.07, 0.045]]) });
    for (const s of [-1, 1]) k.beam([Math.cos(yaw) * s * L / 2, 0, -Math.sin(yaw) * s * L / 2], [Math.cos(yaw) * s * L / 2, 2.6, -Math.sin(yaw) * s * L / 2], 0.12, { round: true });
    k.put('barrel', Math.sin(yaw) * 2.6, Math.cos(yaw) * 2.6).put('cookfire', Math.sin(yaw) * 4.4 + 1, Math.cos(yaw) * 4.4);
  }
  const k = spot(4);
  if (k) k.put('plank_bench', 0, 0, rng() * 6.28).put('rowboat', 4, 1, rng() * 6.28);
}

/** Behind the houses: whatever was too heavy or too stolen to leave out front. */
function courtyard(kitAt, rng, uc, vc, halfU, halfV, open) {
  for (let n = 0; n < 5; n++) {
    const u = uc + (rng() - 0.5) * halfU * 1.2, v = vc + (rng() - 0.5) * halfV * 1.1;
    if (!open(u, v, 2.5)) continue;
    const k = kitAt(u, v), r = rng(), yaw = rng() * 6.283;
    if (r < 0.30) casks(k, 0, 0, yaw, 2 + ((rng() * 3) | 0));
    else if (r < 0.48) k.put('handcart', 0, 0, yaw).put('sacks', 1.8, 0.4, yaw);
    else if (r < 0.62) k.put('timber_stack', 0, 0, yaw);
    else if (r < 0.76) k.put('crate_a', 0, 0, yaw).put('crate_b', 1.3, 0.3, yaw + 0.2).put('crate_b', 0.4, 0.1, yaw + 0.5, { v: 0.52 });
    else if (r < 0.88) k.put('palm_a', 0, 0, yaw).put('basket', 1.1, 0.6, yaw);
    else k.put('net_rack', 0, 0, yaw);
  }
}

/** Open shed on posts, somewhere to keep the weather off the oakum. */
function shed(k, yaw, len = 9, deep = 5.5) {
  const c = Math.cos(yaw), s = Math.sin(yaw), P = (a, y, b) => [a * c + b * s, y, -a * s + b * c];
  for (let i = 0; i <= 3; i++) for (const b of [-1, 1]) k.beam(P((i / 3 - 0.5) * len, -0.3, b * deep / 2), P((i / 3 - 0.5) * len, 3.1, b * deep / 2), 0.24, { round: true });
  for (const b of [-1, 1]) k.beam(P(-len / 2 - 0.3, 3.1, b * deep / 2), P(len / 2 + 0.3, 3.1, b * deep / 2), 0.22);
  k.gable('shakes', 0, 3.15, 0, len + 1.4, 2.4, deep + 1.6, { ry: yaw });
}

/** The careening ground: two hulls in frame, sheds, mast timber and the smell of hot pitch. */
function shipyard(kitAt, rng, u0, u1, v0, v1, open) {
  let hulls = 0, sheds = 0;
  for (let n = 0; n < 150; n++) {
    const u = u0 + rng() * (u1 - u0), v = v0 + rng() * (v1 - v0), yaw = rng() * 6.283;
    if (hulls < 2 && open(u, v, 15)) {
      const k = kitAt(u, v), ry = rng() < 0.5 ? 0 : Math.PI / 2, L = 22;
      hullFrame(k, 0, 1.1, 0, { length: L, beam: 7.4, height: 5.4, ry });
      for (let i = -4; i <= 4; i++) k.block('timber', Math.cos(ry) * i * 2.5, 0, -Math.sin(ry) * i * 2.5, 1.0, 1.0, 1.6, { ry, tile: 1.6 });
      for (const side of [-1, 1]) for (let i = -2; i <= 2; i++) {
        const a = i * 4.2, b = side * 7.2, P = (A, y, B) => [A * Math.cos(ry) + B * Math.sin(ry), y, -A * Math.sin(ry) + B * Math.cos(ry)];
        k.beam(P(a, -0.3, b), P(a, 4.2, side * 3.7), 0.22, { round: true });
      }
      k.put('timber_stack', 10 * Math.sin(ry) - 4 * Math.cos(ry), 10 * Math.cos(ry), ry + 1.57).put('cookfire', -10, -9.5).put('handcart', 9, 9.8, 1).put('barrel', -8.8, -9.8).put('barrel', -8, -9.4);
      hulls++;
      continue;
    }
    if (!open(u, v, 6)) continue;
    const k = kitAt(u, v), r = rng();
    if (r < 0.12 && sheds < 9) {
      shed(k, yaw);
      casks(k, -2, 0, yaw, 3);
      k.put('timber_stack', Math.cos(yaw) * 2.4, -Math.sin(yaw) * 2.4, yaw + 1.57);
      sheds++;
    } else if (r < 0.34) casks(k, 0, 0, yaw, 3 + ((rng() * 4) | 0));
    else if (r < 0.58) for (const d of [0, 1.9]) k.put('timber_stack', Math.cos(yaw) * d, -Math.sin(yaw) * d, yaw);
    else if (r < 0.70) k.put('anchor', 0, 0, yaw).put('rope_coil', 1.4, 0.3, yaw).put('rope_coil', 2.1, 0.8, yaw);
    else if (r < 0.80) for (let i = 0; i < 4; i++) k.put('cannon', Math.cos(yaw) * i * 1.5, -Math.sin(yaw) * i * 1.5, yaw);
    else if (r < 0.90) k.put('crate_a', 0, 0, yaw).put('crate_b', 1.4, 0.2, yaw).put('crate_a', 0.6, 0.1, yaw + 0.4, { v: 0.52 }).put('sacks', -1.5, 0.5, yaw);
    else k.put('palm_c', 0, 0, yaw);
  }
}
