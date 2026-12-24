/**
 * LandRegister — who holds which piece of ground (`world.land`).
 *
 * Streets, public buildings, parks, fields, woods and quarries all enter their ground here, and everything
 * that wants ground asks here first. Zoning drops the cells a claim covers, so houses cannot grow through
 * a church; parks flow round whatever is already claimed; a public building is refused on taken land.
 * Zoned plots are not claims: they give way to whoever is.
 *
 * The register is a 1 m raster of the map, which makes every question a lookup whatever the shape of the
 * plot. Sample (i, j) is the ground at (-half + i, -half + j).
 *
 *   claim(id, { kind, poly | cells, entity })   enter land (replaces the previous claim of that id)
 *   release(id)
 *   at(x, z)                                    → claim | null
 *   isRoad(x, z) / nearRoad(x, z, pad)          street surface, kerb to kerb and round its corners
 *   survey(poly, { ignore })                    → what stands in the way of a plot
 *   onChange(fn)                                → unsubscribe
 */
import { inPoly, polyBounds } from '../shared/plots.js';

const EDGE = 0.7;        // plots that only touch along a boundary do not collide

export class LandRegister {
  constructor(world) {
    this.world = world;
    this.half = world.half;
    this.N = Math.ceil(world.half * 2) + 2;
    this.claims = new Map();
    this.version = 0;
    this._owner = null;      // Uint16 per sample: 0 free, else index into _refs
    this._refs = [null];
    this._road = null;
    this._roadVersion = -1;
    this._listeners = new Set();
  }

  onChange(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
  _changed(bounds) { this.version++; for (const fn of this._listeners) fn(bounds); }

  _index(x, z) {
    const i = Math.round(x + this.half), j = Math.round(z + this.half);
    return i < 0 || j < 0 || i >= this.N || j >= this.N ? -1 : j * this.N + i;
  }

  /** Every sample inside `poly`, as (raster index, x, z). */
  _each(poly, fn, inset = 0) {
    const b = polyBounds(poly, 1), h = this.half, N = this.N;
    const i0 = Math.max(0, Math.floor(b.x0 + h)), i1 = Math.min(N - 1, Math.ceil(b.x1 + h));
    const j0 = Math.max(0, Math.floor(b.z0 + h)), j1 = Math.min(N - 1, Math.ceil(b.z1 + h));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i - h, z = j - h;
      if (!inPoly(poly, x, z)) continue;
      if (inset && !(inPoly(poly, x + inset, z) && inPoly(poly, x - inset, z) && inPoly(poly, x, z + inset) && inPoly(poly, x, z - inset))) continue;
      fn(j * N + i, x, z);
    }
  }

  claim(id, { kind, poly = null, cells = null, entity = null }) {
    this.release(id, true);
    if (!this._owner) this._owner = new Uint16Array(this.N * this.N);
    let ref = this._refs.indexOf(undefined);
    if (ref < 1) ref = this._refs.length;
    const c = { id, kind, poly, entity, ref, samples: [] };
    // `cells` is a list of raster indices (what a park keeps); a polygon is filled in here
    if (cells) c.samples = Array.from(cells);
    else this._each(poly, (k) => c.samples.push(k));
    c.samples = c.samples.filter((k) => !this._owner[k]);
    for (const k of c.samples) this._owner[k] = ref;
    this._refs[ref] = c;
    this.claims.set(id, c);
    this._changed(this._boundsOf(c));
    return c;
  }

  release(id, quiet = false) {
    const c = this.claims.get(id);
    if (!c) return false;
    for (const k of c.samples) if (this._owner[k] === c.ref) this._owner[k] = 0;
    this._refs[c.ref] = undefined;
    this.claims.delete(id);
    if (!quiet) this._changed(this._boundsOf(c));
    return true;
  }

  _boundsOf(c) {
    let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
    for (const k of c.samples) { const i = k % this.N, j = (k - i) / this.N; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    return c.samples.length ? { x0: i0 - this.half, x1: i1 - this.half, z0: j0 - this.half, z1: j1 - this.half } : null;
  }

  at(x, z) {
    if (!this._owner) return null;
    const k = this._index(x, z);
    return k < 0 ? null : this._refs[this._owner[k]] || null;
  }

  // ------------------------------------------------------------------ streets
  /** Rebuild the street raster if the network has changed since. */
  syncRoads() {
    const roads = this.world.roads;
    if (this._road && this._roadVersion === roads.version) return this._road;
    const N = this.N, half = this.half, occ = this._road || new Uint8Array(N * N);
    occ.fill(0);
    const stamp = (x, z, r) => {
      const r2 = r * r, i0 = Math.max(0, Math.floor(x - r + half)), i1 = Math.min(N - 1, Math.ceil(x + r + half));
      const j0 = Math.max(0, Math.floor(z - r + half)), j1 = Math.min(N - 1, Math.ceil(z + r + half));
      for (let j = j0; j <= j1; j++) {
        const dz = j - half - z;
        for (let i = i0; i <= i1; i++) { const dx = i - half - x; if (dx * dx + dz * dz <= r2) occ[j * N + i] = 1; }
      }
    };
    for (const seg of roads.segments.values()) {
      const pts = seg.points;
      if (!pts || pts.length < 2) continue;
      const r = seg.width * 0.5 + 0.6, step = Math.max(0.5, r * 0.5);
      for (let j = 1; j < pts.length; j++) {
        const a = pts[j - 1], b = pts[j], m = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
        for (let q = 0; q < m; q++) stamp(a.x + ((b.x - a.x) * q) / m, a.z + ((b.z - a.z) * q) / m, r);
      }
      stamp(pts[pts.length - 1].x, pts[pts.length - 1].z, r);
    }
    for (const node of (roads.nodes || new Map()).values()) this._stampCorners(node, roads, stamp);
    this._road = occ;
    this._roadVersion = roads.version;
    return occ;
  }

  /** The rounded corners between neighbouring arms of a junction. A side with no corner loses nothing. */
  _stampCorners(node, roads, stamp) {
    if (!node.segments || node.segments.length < 3) return;
    const arms = [];
    for (const id of node.segments) {
      const s = roads.segments.get(id), p = s && s.points;
      if (!p || p.length < 2) continue;
      const a = s.a === node.id ? p[0] : p[p.length - 1], b = s.a === node.id ? p[Math.min(3, p.length - 1)] : p[Math.max(0, p.length - 4)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      arms.push({ x: (b.x - a.x) / l, z: (b.z - a.z) / l, half: s.width / 2 });
    }
    arms.sort((p, q) => Math.atan2(p.z, p.x) - Math.atan2(q.z, q.x));
    arms.forEach((p, i) => {
      const q = arms[(i + 1) % arms.length], sin = p.x * q.z - p.z * q.x;
      if (sin < 0.26) return;                                     // straight on, or so sharp that the two streets already meet
      stamp(node.x + (p.x * q.half + q.x * p.half) / sin, node.z + (p.z * q.half + q.z * p.half) / sin, 2.6);
    });
  }

  /**
   * On a street? True only when all four samples round the point are, i.e. it lies at least ~0.1 m inside
   * (the stamps reach 0.6 m past the kerb to make up for the 1 m raster). Off the map counts as taken.
   */
  isRoad(x, z) {
    const o = this.syncRoads(), N = this.N, i = Math.floor(x + this.half), j = Math.floor(z + this.half);
    if (i < 0 || j < 0 || i + 1 >= N || j + 1 >= N) return true;
    const k = j * N + i;
    return o[k] === 1 && o[k + 1] === 1 && o[k + N] === 1 && o[k + N + 1] === 1;
  }

  /** Any street within `pad` metres (square neighbourhood, cheap enough to ask per terrain sample). */
  nearRoad(x, z, pad = 1.5) {
    const o = this.syncRoads(), N = this.N, r = Math.max(1, Math.round(pad));
    const i = Math.round(x + this.half), j = Math.round(z + this.half);
    for (let b = Math.max(0, j - r); b <= Math.min(N - 1, j + r); b++) for (let a = Math.max(0, i - r); a <= Math.min(N - 1, i + r); a++) if (o[b * N + a]) return true;
    return false;
  }

  // ------------------------------------------------------------------ surveying
  /**
   * What a plot would run into: { road, water, outside, claims:[…], lo, hi }. `lo`/`hi` bound the ground
   * height. A strip along the plot's own boundary is left out, so neighbours may share a fence.
   */
  survey(poly, { ignore = null } = {}) {
    const { terrain } = this.world, road = this.syncRoads(), owner = this._owner;
    const out = { road: false, water: false, outside: false, claims: [], lo: Infinity, hi: -Infinity };
    const seen = new Set();
    for (const p of poly) if (!this.world.inBounds(p.x, p.z)) out.outside = true;
    this._each(poly, (k, x, z) => {
      if (road[k] && this.isRoad(x, z)) out.road = true;
      if (owner && owner[k]) seen.add(owner[k]);
      if (((x + z) & 1) === 0) {
        if (terrain.isWater(x, z)) out.water = true;
        const h = terrain.getHeight(x, z);
        if (h < out.lo) out.lo = h;
        if (h > out.hi) out.hi = h;
      }
    }, EDGE);
    for (const ref of seen) { const c = this._refs[ref]; if (c && c.id !== ignore) out.claims.push(c); }
    return out;
  }
}
