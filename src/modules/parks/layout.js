/**
 * What goes where in a park: paths, beds and furniture for a region (shared/region.js) in a given style. Pure and
 * seeded, so the same park always comes out the same and "another layout" is just another seed.
 *
 *   layOut(world, region, { style, seed }) → { paths: [{ pts, w }], plaza: { x, z, r } | null, beds: [rect…],
 *                                              items: [{ kind, x, z, yaw, s? }…], gates: [{x, z}…], blind, yaw }
 *
 * `as` lays it out from the same gates and the same way round as an earlier layout: a saved town may have got more streets
 * since, and its parks should not look different for it.
 */
import { makeRng } from '../../shared/random.js';
import { fromLocal } from '../../shared/plots.js';

const TAU = Math.PI * 2;

export function layOut(world, region, { style, seed, as = null }) {
  const rng = makeRng(seed >>> 0), P = new Plan(world, region, rng);
  if (as) Object.assign(P, { gates: as.gates, blind: as.blind, yaw: as.yaw }); else P.findGates();
  STYLES[style](P);
  return { paths: P.paths, plaza: P.plaza, beds: P.beds, items: P.items, gates: P.gates, blind: !!P.blind, yaw: P.yaw };
}

class Plan {
  constructor(world, region, rng) {
    Object.assign(this, { world, region, rng, paths: [], beds: [], items: [], gates: [], plaza: null, taken: new Map() });
    const roads = world.roads && world.roads.api, hit = roads && roads.nearest ? roads.nearest(region.x, region.z, 140) : null;
    this.yaw = hit && hit.tangent ? Math.atan2(hit.tangent.x, hit.tangent.z) + Math.PI / 2 : 0;   // rows run along the nearest street
    this.centre = { x: region.x, z: region.z };
  }

  /** Somewhere to walk in from: spots on the edge that touch a street, well spread out. */
  findGates() {
    const { region, world } = this, { cells, window: win, area } = region, spots = [];
    for (let q = 0; q < cells.length; q += 3) {
      const i = cells[q] % win.N, x = i - win.h, z = (cells[q] - i) / win.N - win.h, e = region.edge(x, z);
      if (e < 1.6 && world.land.nearRoad(x, z, 3)) spots.push({ x, z });
    }
    const most = Math.max(1, Math.min(5, Math.round(Math.sqrt(area) / 20))), gap = Math.max(18, Math.sqrt(area) * 0.45);
    if (spots.length) {
      // start opposite the middle of the longest frontage: the spot closest to the centre
      let next = spots.reduce((a, b) => (this.far(a, this.centre) <= this.far(b, this.centre) ? a : b));
      while (next && this.gates.length < most) {
        this.gates.push(next);
        next = null;
        let best = gap;
        for (const s of spots) { const d = Math.min(...this.gates.map((g) => this.far(g, s))); if (d > best) { best = d; next = s; } }
      }
      return;
    }
    this.blind = true;                                            // the middle of a block: paths still cross it, end to end
    let a = this.centre;
    for (let n = 0; n < 2; n++) {
      let best = null, bd = -1;
      for (let q = 0; q < cells.length; q += 7) {
        const i = cells[q] % win.N, x = i - win.h, z = (cells[q] - i) / win.N - win.h;
        if (region.edge(x, z) < 1.4) continue;
        const d = Math.hypot(x - a.x, z - a.z);
        if (d > bd) { bd = d; best = { x, z }; }
      }
      if (best) { this.gates.push(best); a = best; }
    }
  }
  far(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

  /** Paths from the middle to every gate, keeping off the edges and sharing a trunk where they can. */
  walk(width, wander = 1) {
    const { region } = this, { window: win, keep } = region, { W, H } = win, N = W * H;
    const cost = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), start = win.at(this.centre.x, this.centre.z);
    // a little noise in the going makes the lines wander the way feet do
    const bias = new Float32Array(N), ph = this.rng() * 9;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) bias[j * W + i] = 1 + 0.55 * wander * (Math.sin(i * 0.23 + ph) * Math.cos(j * 0.19 - ph) + 1);
    const buckets = [[start]];
    cost[start] = 0;
    for (let b = 0; b < buckets.length; b++) for (const k of buckets[b] || []) {
      if (Math.floor(cost[k] * 2) !== b) continue;
      const i = k % W, j = Math.floor(k / W);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const a = i + di, c = j + dj, n = c * W + a;
        if ((!di && !dj) || a < 0 || c < 0 || a >= W || c >= H || !keep[n]) continue;
        const e = region.edge(win.x(a), win.z(c)), next = cost[k] + (di && dj ? 1.414 : 1) * (bias[n] + 7 / (Math.max(0, e) + 0.6));
        if (next < cost[n] - 1e-4) { cost[n] = next; from[n] = k; const q = Math.floor(next * 2); (buckets[q] || (buckets[q] = [])).push(n); }
      }
    }
    for (const g of this.gates) {
      const line = [];
      for (let k = win.at(g.x, g.z); k >= 0 && line.length < 4000; k = from[k]) line.push({ x: win.x(k % W), z: win.z(Math.floor(k / W)) });
      if (line.length < 3) continue;
      let pts = line.filter((_, q) => q % 4 === 0 || q === line.length - 1);
      for (let pass = 0; pass < 6; pass++) pts = pts.map((p, q) => (q && q < pts.length - 1 ? { x: (pts[q - 1].x + 2 * p.x + pts[q + 1].x) / 4, z: (pts[q - 1].z + 2 * p.z + pts[q + 1].z) / 4 } : p));
      if (!this.blind) {                                          // run on out to the street
        const a = pts[0], b = pts[1] || a, l = this.far(a, b) || 1;
        pts.unshift({ x: a.x + ((a.x - b.x) / l) * 2.5, z: a.z + ((a.z - b.z) / l) * 2.5 });
      }
      this.paths.push({ pts, w: width });
    }
  }

  pathDistance(x, z) {
    let best = Infinity;
    for (const { pts, w } of this.paths) for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], ax = b.x - a.x, az = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * ax + (z - a.z) * az) / (ax * ax + az * az || 1)));
      best = Math.min(best, Math.hypot(x - a.x - ax * t, z - a.z - az * t) - w / 2);
    }
    if (this.plaza) best = Math.min(best, this.far(this.plaza, { x, z }) - this.plaza.r);
    return best;
  }

  /** Is there room for something `r` metres round at (x, z)? */
  free(x, z, r, { edge = r + 0.4, path = r + 0.2 } = {}) {
    if (this.region.edge(x, z) < edge || (path != null && this.pathDistance(x, z) < path)) return false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of this.taken.get(this._key(x + i * 8, z + j * 8)) || []) if (Math.hypot(o.x - x, o.z - z) < o.r + r) return false;
    return true;
  }
  _key(x, z) { return Math.floor(x / 8) * 65536 + Math.floor(z / 8); }

  put(kind, x, z, yaw = this.rng() * TAU, r = 0.6, s = 1) {
    const k = this._key(x, z), a = this.taken.get(k), o = { x, z, r };
    if (a) a.push(o); else this.taken.set(k, [o]);
    this.items.push({ kind, x, z, yaw, s });
  }
  /** Put it only if it fits. */
  tryPut(kind, x, z, yaw, r, opts, s) { if (!this.free(x, z, r, opts)) return false; this.put(kind, x, z, yaw, r, s); return true; }

  pick(list) { return list[(this.rng() * list.length) | 0]; }

  /** Walk the paths: fn(point, unit direction, metres along) every `step` metres. */
  along(step, fn, first = step * 0.5) {
    for (const { pts } of this.paths) {
      let run = -first;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], l = this.far(a, b) || 1e-6, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
        for (let s = -run; s < l; s += step) if (s >= 0) fn({ x: a.x + dx * s, z: a.z + dz * s }, { x: dx, z: dz });
        run = ((run + l) % step + step) % step;
      }
    }
  }

  /** Random spots, thinned by `accept`. */
  scatter(perSquareMetre, fn) {
    const { cells, window: win, area } = this.region;
    for (let n = Math.round(area * perSquareMetre); n > 0; n--) {
      const k = cells[(this.rng() * cells.length) | 0], i = k % win.N;
      fn(i - win.h + this.rng() - 0.5, (k - i) / win.N - win.h + this.rng() - 0.5);
    }
  }

  /** Points `inset` metres inside the edge every `step` metres, with the outward direction. */
  rim(step, inset, fn) {
    for (const loop of this.region.outline) {
      let carry = 0;
      const sign = loop.reduce((s, p, i) => { const q = loop[(i + 1) % loop.length]; return s + p.x * q.z - q.x * p.z; }, 0) > 0 ? 1 : -1;
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i], b = loop[(i + 1) % loop.length], l = this.far(a, b);
        if (l < 1e-6) continue;
        const dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
        let nx = dz * sign, nz = -dx * sign;                      // outward; checked against the field below
        for (let s = carry; s < l; s += step) {
          const x = a.x + dx * s, z = a.z + dz * s;
          if (this.region.edge(x + nx, z + nz) > this.region.edge(x - nx, z - nz)) { nx = -nx; nz = -nz; }
          fn(x - nx * inset, z - nz * inset, { x: nx, z: nz }, { x: dx, z: dz });
        }
        carry = (carry - l) % step; if (carry < 0) carry += step;
      }
    }
  }
  nearGate(x, z, r) { return !this.blind && this.gates.some((g) => this.far(g, { x, z }) < r); }

  /** Benches facing the path, lanterns at the gates and along the way. */
  furnish(benchEvery, lampEvery) {
    if (!this.blind) for (const g of this.gates) for (const side of [-1, 1]) {
      const a = Math.atan2(this.centre.x - g.x, this.centre.z - g.z);
      const p = fromLocal(g.x, g.z, a, side * 2.1, 1.2);
      if (side > 0 || this.gates.length < 3) this.tryPut('lantern_post', p.x, p.z, a + (side > 0 ? -1 : 1) * Math.PI / 2, 0.4, { edge: 0.3, path: 0.1 });
    }
    let side = 1;
    this.along(benchEvery, (p, d) => {
      side = -side;
      const nx = -d.z * side, nz = d.x * side, off = (this.paths[0].w || 2) / 2 + 0.95;
      this.tryPut('plank_bench', p.x + nx * off, p.z + nz * off, Math.atan2(-nx, -nz), 0.9, { edge: 1.4, path: 0.3 });
    });
    this.along(lampEvery, (p, d) => {
      const nx = d.z, nz = -d.x, off = (this.paths[0].w || 2) / 2 + 0.6;
      this.tryPut('lantern_post', p.x + nx * off, p.z + nz * off, Math.atan2(-nx, -nz), 0.4, { edge: 1, path: 0.1 });
    }, lampEvery * 0.8);
  }

  /** Lattice squared to the nearest street, centred on the park. */
  lattice(du, dv, fn) {
    const R = 90;
    for (let a = -Math.ceil(R / du); a <= Math.ceil(R / du); a++) for (let b = -Math.ceil(R / dv); b <= Math.ceil(R / dv); b++) {
      const p = fromLocal(this.centre.x, this.centre.z, this.yaw, a * du, b * dv);
      if (this.region.inside(p.x, p.z)) fn(p.x, p.z, a, b);
    }
  }
}

const PALMS = ['palm_a', 'palm_b', 'palm_c'], SHADE = ['tree_broad', 'tree_broad_b', 'tree_small'], BUSH = ['bush_a', 'bush_b'];

/** One thing in the middle, with seats round it. */
function centrepiece(P, kinds, seats) {
  const kind = P.pick(kinds), { x, z } = P.centre, r = P.plaza ? P.plaza.r : 3;
  P.put(kind, x, z, P.yaw + P.rng() * 0.6, 1.2);
  const n = r > 3.4 ? seats : Math.min(2, seats), turn = P.rng() * TAU;
  for (let i = 0; i < n; i++) { const a = turn + (i / n) * TAU; P.put('plank_bench', x + Math.sin(a) * (r - 0.6), z + Math.cos(a) * (r - 0.6), a + Math.PI, 0.9); }
  return kind;
}

const STYLES = {
  grove(P) {
    const { room, area } = P.region;
    P.plaza = { ...P.centre, r: Math.min(4.6, Math.max(2.2, room * 0.38)) };
    P.walk(1.9);
    if (room > 5) centrepiece(P, ['anchor', 'cookfire', 'black_flag', 'fingerpost', 'palm_b'], 3);
    P.furnish(15, 24);
    P.scatter(0.10, (x, z) => { const r = P.rng(); P.tryPut(P.pick(r < 0.72 ? PALMS : SHADE), x, z, undefined, r < 0.72 ? 2.1 : 3.0, { edge: 1.6, path: 1.1 }, 0.88 + P.rng() * 0.3); });
    P.scatter(0.03, (x, z) => { if (P.region.edge(x, z) < 4 || P.rng() < 0.3) P.tryPut(P.pick(BUSH), x, z, undefined, 0.8, { edge: 0.9, path: 0.9 }, 0.8 + P.rng() * 0.5); });
    P.scatter(0.05, (x, z) => P.tryPut('tuft_flower', x, z, undefined, 0.3, { edge: 0.6, path: 0.4 }, 0.8 + P.rng() * 0.6));
    if (area > 900) P.scatter(0.0016, (x, z) => P.tryPut('rock_small', x, z, undefined, 0.6, { edge: 1, path: 0.8 }));
  },

  market(P) {
    const { room } = P.region;
    P.plaza = null;
    if (room > 6) centrepiece(P, ['black_flag', 'pillory', 'anchor', 'palm_b'], room > 9 ? 4 : 2);
    // rows of stalls back to back, with aisles a cart can get down
    P.lattice(6.4, 4.6, (x, z, a, b) => {
      const row = ((b % 3) + 3) % 3;
      if (row === 2 || P.far(P.centre, { x, z }) < (room > 6 ? 7.2 : 0) || P.rng() < 0.16) return;
      const back = row === 0 ? 1 : -1, p = fromLocal(x, z, P.yaw, (P.rng() - 0.5) * 0.7, back * 0.9), yaw = P.yaw + (back > 0 ? Math.PI : 0) + (P.rng() - 0.5) * 0.14;
      if (!P.tryPut('stall', p.x, p.z, yaw, 1.35, { edge: 2.3, path: null })) return;
      const side = P.rng() < 0.5 ? -1 : 1, g = fromLocal(p.x, p.z, yaw, side * 2.35, (P.rng() - 0.5) * 0.8);
      P.tryPut(P.pick(['barrel', 'crate_a', 'sacks', 'basket', 'crate_b']), g.x, g.z, undefined, 0.55, { edge: 0.9, path: null });
      if (P.rng() < 0.4) { const q = fromLocal(p.x, p.z, yaw, side * 2.3, 1.1); P.tryPut(P.pick(['basket', 'bucket', 'barrel']), q.x, q.z, undefined, 0.45, { edge: 0.9, path: null }); }
    });
    P.rim(13, 2.6, (x, z) => { if (!P.nearGate(x, z, 5)) P.tryPut(P.rng() < 0.55 ? P.pick(PALMS) : 'torch', x, z, undefined, 0.9, { edge: 1.4, path: null }, 0.9); });
    P.rim(9, 1.6, (x, z, n) => { if (!P.nearGate(x, z, 4) && P.rng() < 0.6) P.tryPut(P.pick(['plank_bench', 'handcart', 'barrel', 'crate_a']), x, z, Math.atan2(-n.x, -n.z), 1.0, { edge: 0.9, path: null }); });
  },

  garden(P) {
    const { room } = P.region;
    P.plaza = { ...P.centre, r: Math.min(4, Math.max(2, room * 0.34)) };
    P.walk(1.8, 0.35);
    if (room > 4.5) centrepiece(P, ['palm_b', 'tree_small', 'fingerpost'], 4);
    // herb beds in rows; planted thick, a different crop to each
    // near the walks; further out an orchard takes over
    P.lattice(6.6, 3.7, (x, z, a, b) => {
      const w = 5.0, d = 2.0, off = P.pathDistance(x, z);
      if (off > 13) {
        if (((b % 2) + 2) % 2 === 0) P.tryPut(P.rng() < 0.75 ? 'tree_small' : P.pick(PALMS), x + (P.rng() - 0.5) * 1.2, z + (P.rng() - 0.5) * 1.2, undefined, 2.0, { edge: 2.6, path: 1.4 }, 1.15 + P.rng() * 0.35);
        return;
      }
      for (const [u, v] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [0, 0]]) { const c = fromLocal(x, z, P.yaw, u, v); if (P.region.edge(c.x, c.z) < 1.9 || P.pathDistance(c.x, c.z) < 0.5) return; }
      P.beds.push({ x, z, w, d, yaw: P.yaw });
      const crop = P.rng();
      for (let i = 0; i < 7; i++) for (let j = 0; j < 2; j++) {
        const c = fromLocal(x, z, P.yaw, (i / 6 - 0.5) * (w - 0.8) + (P.rng() - 0.5) * 0.2, (j - 0.5) * 0.95 + (P.rng() - 0.5) * 0.2);
        if (crop < 0.55) P.put('tuft_flower', c.x, c.z, undefined, 0.2, 0.9 + P.rng() * 0.5);
        else if (crop < 0.8) P.put('tuft_b', c.x, c.z, undefined, 0.2, 1.1 + P.rng() * 0.5);
        else if (j === 0 && i % 2 === 0) P.put(P.pick(BUSH), c.x, c.z, undefined, 0.3, 0.55 + P.rng() * 0.2);
      }
    });
    P.furnish(13, 22);
    P.rim(2.0, 0.45, (x, z, n, d) => { if (!P.nearGate(x, z, 2.6)) P.items.push({ kind: P.rng() < 0.5 ? 'fence_drift' : 'fence_drift_b', x, z, yaw: Math.atan2(d.x, d.z) - Math.PI / 2, s: 1 }); });
    P.rim(8, 2.2, (x, z) => P.tryPut(P.rng() < 0.4 ? P.pick(PALMS) : P.pick(BUSH), x, z, undefined, 1.0, { edge: 1.5, path: 0.9 }));
  },

  battery(P) {
    const { room } = P.region, sea = seaward(P);
    P.plaza = { ...P.centre, r: Math.min(5, Math.max(2.4, room * 0.4)) };
    P.walk(2.2, 0.6);
    P.put('black_flag', P.centre.x, P.centre.z, P.yaw, 0.8);
    // guns along the seaward edge, muzzles out, shot stacked between them
    let n = 0;
    P.rim(4.6, 2.4, (x, z, out) => {
      if (out.x * sea.x + out.z * sea.z < 0.35) return;
      const yaw = Math.atan2(out.x, out.z);
      if (!P.tryPut('cannon', x, z, yaw, 1.2, { edge: 1.7, path: 0.8 })) return;
      const g = fromLocal(x, z, yaw, 1.75, -1.1);
      P.tryPut(n++ % 2 ? 'shot' : 'barrel', g.x, g.z, undefined, 0.45, { edge: 0.8, path: 0.3 });
    });
    P.rim(2.0, 0.6, (x, z, out, d) => { if (out.x * sea.x + out.z * sea.z < -0.15 && !P.nearGate(x, z, 3)) P.items.push({ kind: 'palisade', x, z, yaw: Math.atan2(d.x, d.z) - Math.PI / 2, s: 1 }); });
    for (let i = 0; i < 3 && room > 6; i++) { const a = P.rng() * TAU, x = P.centre.x + Math.sin(a) * P.plaza.r * 0.95, z = P.centre.z + Math.cos(a) * P.plaza.r * 0.95; if (P.free(x, z, 1, { path: null })) P.put(i ? 'plank_bench' : 'cookfire', x, z, a + Math.PI, 1.0); }
    P.scatter(0.006, (x, z) => P.tryPut(P.pick(['crate_a', 'crate_b', 'barrel', 'timber_stack', 'rope_coil', 'anchor', 'sacks']), x, z, undefined, 1.3, { edge: 2.4, path: 0.8 }));
    P.rim(17, 3.2, (x, z) => P.tryPut(P.rng() < 0.5 ? 'torch' : P.pick(PALMS), x, z, undefined, 0.7, { edge: 1.6, path: 0.6 }));
  },
};

/** Which way the water lies, or away from town if there is none about. */
function seaward(P) {
  const { x, z } = P.centre, { terrain } = P.world;
  let sx = 0, sz = 0;
  for (let r = 20; r <= 240; r += 20) for (let k = 0; k < 24; k++) { const a = (k / 24) * TAU, c = Math.sin(a), s = Math.cos(a); if (terrain.isWater(x + c * r, z + s * r)) { sx += c / r; sz += s / r; } }
  let l = Math.hypot(sx, sz);
  if (l < 1e-4) { const g = P.gates[0] || { x: x + 1, z }; sx = x - g.x; sz = z - g.z; l = Math.hypot(sx, sz) || 1; }
  return { x: sx / l, z: sz / l };
}
