/**
 * ZoneGrid — the zoning grid, derived from the street network.
 *
 * Every street owns two *frames*, one per side: columns of `cellSize` metres measured along the outer
 * edge of the walk, each up to DEPTH (4) cells deep, stepping outwards along the edge normal. Cells turn
 * with the street and follow a bend as trapezoids.
 *
 * Frames that carry on round a bend or past a side street on the far side are strung into one *strip*, so
 * a plot can span the join and the odd metres each street has left over at its end are put to use: 6 m or
 * more becomes a column of its own, less goes to the neighbouring plot as side yard.
 *
 * Cells that a street, water, a cliff or a land claim (public buildings, parks: see core/LandRegister)
 * covers are dropped, and so is anything behind them.
 *
 * Paint belongs to the cell itself. When the streets change, a new cell takes over what lay under its centre,
 * so zoning survives road splits. The public API also takes *world* cells (`{cx, cz}`), but on a street at an
 * angle two plots can share one of those: to mean one cell and no other, give its centre too (`{cx, cz, x, z}`).
 * Painted cells of one type are merged into lots 2 … 4 columns
 * wide and 2 … 4 cells deep that touch the street with their front row. A lot knows its true outline
 * (`front`, `back`, `poly`) and the rectangle a building can stand in (`x, z, w, d, yaw`); the two only
 * differ on a bend. Lots keep their id, and so their building, while their columns are unchanged.
 */
import * as THREE from 'three';
import { hash2, hashString, makeRng } from '../../shared/random.js';
import { ZONE_BY_INDEX, zoneIndexOf } from './ZoneTypes.js';
import { zoneOf } from '../../shared/zoneCatalog.js';
import { packMask, unpackMask } from '../../shared/pack.js';
import { buildable, polyArea, sharedArea } from '../../shared/plots.js';

export const DEPTH = 4;
const _bp = new THREE.Vector3(), _bt = new THREE.Vector3();
const EDGE_STEP = 2; // metres between road-edge samples
const MIN_AREA_FRAC = 0.42; // drop cells squashed below this fraction of a full cell (inner side of tight curves)
const OVERLAP = 2.5; // m² two cells of different strips may share before one of them has to go
const JOIN_TURN = 0.7; // radians a street may turn at a node and still count as carrying on
const JOIN_GAP = 4.5; // metres between two kerb ends that may still be joined
const MIN_COL = 6; // narrowest leftover worth a column of its own
const SAME = 0.75; // metres a column may shift between rebuilds and still be the same column
const MAX_SLOPE = 10.5; // metres of height spread across one cell before it counts as a cliff (unzonable)
const TAKES_OVER = 5.7; // metres from its centre a new cell looks for the old one it replaces: half a cell's diagonal
const NOT_ZONABLE = new Set(['path']);

function pointInQuad(c, x, z) {
  let pos = 0, neg = 0;
  for (let e = 0; e < 4; e++) {
    const ax = c[e * 2], az = c[e * 2 + 1];
    const bx = c[((e + 1) % 4) * 2], bz = c[((e + 1) % 4) * 2 + 1];
    const cr = (bx - ax) * (z - az) - (bz - az) * (x - ax);
    if (cr > 0) pos++; else if (cr < 0) neg++;
  }
  return pos === 0 || neg === 0;
}

/** Interpolate a kerb line [{x, y, z, nx, nz, t, s}…] at distance s. */
function edgeAt(line, s) {
  let i = 1;
  while (i < line.length - 1 && line[i].s < s) i++;
  const a = line[i - 1], b = line[i] || a, span = b.s - a.s, f = span > 1e-9 ? Math.max(0, Math.min(1, (s - a.s) / span)) : 0;
  const nx = a.nx + (b.nx - a.nx) * f, nz = a.nz + (b.nz - a.nz) * f, l = Math.hypot(nx, nz) || 1;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, nx: nx / l, nz: nz / l, t: a.t + (b.t - a.t) * f, s };
}
/** Across a join, swing the normal evenly from one frame's to the other's so columns fan out instead of splitting. */
function smoothNormal(p, a, b, f) {
  const nx = a.nx + (b.nx - a.nx) * f, nz = a.nz + (b.nz - a.nz) * f, l = Math.hypot(nx, nz) || 1;
  p.nx = nx / l; p.nz = nz / l;
}

export class ZoneGrid {
  constructor(world, events) {
    this.world = world;
    this.events = events;
    this.cell = world.cellSize || 8;
    this.cells = []; // kept oriented cells; cell.id === index
    this.frames = [];
    this.buckets = new Map(); // world-cell key → [cell]
    this.lots = [];
    this.lotByKey = new Map();
    this._nextLot = 1;
    this.dirty = true;
    this.now = 0;
    this._back = null; // lots undo is bringing back, while it does
    this.geometryVersion = 0; // bumps when the cell set changes
    this.lotVersion = 0; // bumps when types / lots change
    this.stats = { cells: 0, blocked: 0, blockedRoad: 0, blockedWater: 0, blockedSlope: 0, blockedClaim: 0, conflicts: 0, lots: 0, lotCells: 0, zonedCells: 0, coverage: 1, buildMs: 0, lotMs: 0 };
  }

  key(cx, cz) { return cz * 65536 + cx; }

  /** Rebuild cells if the road network changed since the last build. */
  ensure() { if (this.dirty) this.rebuild(); }

  // ------------------------------------------------------------------ cells
  /** Type of the cell nearest to a point, 0 if there is none within `reach`. */
  _typeAt(buckets, x, z, reach) {
    const { cx, cz } = this.world.toCell(x, z);
    let best = reach * reach, type = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const o of buckets.get(this.key(cx + dx, cz + dz)) || []) {
      const d = (o.x - x) ** 2 + (o.z - z) ** 2;
      if (d < best) { best = d; type = o.type; }
    }
    return type;
  }

  /**
   * `from`: the painted ground to take over, by world cell; undo brings its own, which is exact.
   * `stood`: which cells there were, one after the other, for a saved town. Houses have levelled ground and taken corners since
   * the grid was last cut, so cutting it now could come out a little different.
   */
  rebuild(from = this.buckets, reach = TAKES_OVER, stood = null) {
    const t0 = performance.now();
    const world = this.world;
    const roads = world.roads;
    const api = roads && roads.api;
    this.cells = [];
    this.frames = [];
    this.buckets = new Map();
    this.stats.blocked = 0; this.stats.blockedRoad = 0; this.stats.blockedWater = 0; this.stats.blockedSlope = 0; this.stats.blockedClaim = 0;
    this.stats.conflicts = 0;
    if (api && roads.segments && roads.segments.size && typeof api.sampleEdge === 'function') {
      const frames = new Map();                                  // 'segment:side' → frame
      for (const seg of roads.segments.values()) {
        if (NOT_ZONABLE.has(seg.type)) continue;
        for (const side of [-1, 1]) {
          const fr = this._buildFrame(seg, side, api);
          if (fr) frames.set(seg.id + ':' + side, fr);
        }
      }
      this.frames = this._joinFrames(frames, roads);
      this._stripsFor = roads.version;
      const candidates = [];
      for (const st of this.frames) for (const c of st.cells) if (c) candidates.push(c);
      if (stood && stood.length === candidates.length) candidates.forEach((c, n) => { c.dropped = !stood[n]; });
      else {
        this._markHeld(candidates);
        for (const c of candidates) if (this._blocked(c)) { c.blocked = true; this.stats.blocked++; }
        this._resolveConflicts(candidates);
      }
      // A cell only counts as zonable when the whole strip in front of it survived: a cell that
      // cannot reach its own road through its own frame would be zoned land no building could ever
      // face, and it is what turns a blocked junction corner into a hole instead of a clean notch.
      for (const st of this.frames) {
        for (let i = 0; i < st.count; i++) {
          let run = 0;                                           // how far the column survives, from the kerb out
          while (run < DEPTH) {
            const c = st.cells[i * DEPTH + run];
            if (!c || c.blocked || c.dropped) break;
            run++;
          }
          // A single 8 m cell can never hold a lot (2×2 minimum) — the land belongs to whichever road
          // won the corner. Dropping those slivers squares the block off instead of fringing it.
          if (run < 2) run = 0;
          for (let k = 0; k < DEPTH; k++) {
            const j = i * DEPTH + k;
            const c = st.cells[j];
            if (!c) continue;
            if (k >= run) { st.cells[j] = null; continue; }
            c.id = this.cells.length;
            this.cells.push(c);
            let b = this.buckets.get(c.key);
            if (!b) this.buckets.set(c.key, (b = []));
            b.push(c);
          }
        }
      }
      // a cell that did not move keeps its paint; one that is new here takes over that of the nearest cell it replaces
      for (const c of this.cells) c.type = this._typeAt(from, c.x, c.z, reach);
      this._computeAdjacency();
    }
    this.dirty = false;
    this.geometryVersion++;
    this.stats.cells = this.cells.length;
    this.stats.buildMs = Math.round((performance.now() - t0) * 10) / 10;
    this.rebuildLots();
  }

  /**
   * One side of one street as columns, in the order that keeps the land on the right hand: along the
   * street for side +1, against it for side -1. Every strip therefore winds the same way.
   */
  _buildFrame(seg, side, api) {
    const CELL = this.cell, L = seg.length;
    if (!(L > 4)) return null;
    const n = Math.max(2, Math.ceil(L / EDGE_STEP) + 1);
    const edge = [];
    for (let j = 0; j < n; j++) {
      const t = side > 0 ? j / (n - 1) : 1 - j / (n - 1);
      const e = api.sampleEdge(seg.id, t, side);
      if (!e) return null;
      const p = edge[j - 1];
      edge.push({ x: e.x, y: e.y || 0, z: e.z, nx: e.nx, nz: e.nz, t, s: p ? p.s + Math.hypot(e.x - p.x, e.z - p.z) : 0 });
    }
    const length = edge[n - 1].s;
    // Cells continue the grid of the road this segment was cut from: a side street or crossing splits
    // a road into pieces of one shared base curve, and restarting the 8 m grid at the cut would shift
    // every cell (and every lot and building) beyond it by up to 8 m. The phase is measured from the
    // segment's own start, so for side -1 it becomes the leftover at the far end.
    const phase = this._gridPhase(seg, side), count = Math.max(0, Math.floor((length - phase) / CELL + 1e-6));
    const s0 = side > 0 ? phase : length - phase - count * CELL;
    const at = (s) => edgeAt(edge, s);
    const cols = [];
    for (let i = 0; i < count; i++) cols.push({ seg, side, a: at(s0 + i * CELL), b: at(s0 + (i + 1) * CELL), y: 0 });
    return { seg, side, length, at, cols, head: count ? Math.max(0, s0) : length, tail: count ? Math.max(0, length - s0 - count * CELL) : 0 };
  }

  /**
   * String frames together where the kerb simply carries on, and cut the strips into cells. Two frames
   * join at a node when, walking with the land on the right, the next street to the right is also the
   * way ahead: a bend, a change of street type, or a junction whose side street leaves to the left.
   */
  _joinFrames(frames, roads) {
    const next = new Map(), prev = new Map();
    const out = (seg, node) => {                                  // unit heading of a street leaving a node
      const p = seg.points, a = seg.a === node.id ? p[0] : p[p.length - 1], b = seg.a === node.id ? p[Math.min(2, p.length - 1)] : p[Math.max(0, p.length - 3)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
    };
    for (const fr of frames.values()) {
      const node = roads.nodes && roads.nodes.get(fr.side > 0 ? fr.seg.b : fr.seg.a);
      if (!node || !node.segments || node.segments.length < 2) continue;
      const h = out(fr.seg, node), dx = -h.x, dz = -h.z;          // direction of arrival; right hand = (-dz, dx)
      let best = null, bestTurn = -Infinity;
      for (const id of node.segments) {
        const s = roads.segments.get(id);
        if (!s || s === fr.seg || !(s.points && s.points.length > 1)) continue;
        const o = out(s, node), turn = Math.atan2(o.x * -dz + o.z * dx, o.x * dx + o.z * dz);
        if (turn > bestTurn) { bestTurn = turn; best = s; }
      }
      if (!best || Math.abs(bestTurn) > JOIN_TURN) continue;
      const to = frames.get(best.id + ':' + (best.a === node.id ? 1 : -1));
      if (!to || to === fr || prev.has(to)) continue;
      const e = fr.at(fr.length), f = to.at(0), gap = Math.hypot(f.x - e.x, f.z - e.z);
      if (gap > JOIN_GAP || (gap > 0.5 && (f.x - e.x) * dx + (f.z - e.z) * dz < 0)) continue;   // kerbs cross on the inside of a kink
      next.set(fr, to); prev.set(to, fr);
    }
    const strips = [], done = new Set();
    const walk = (first) => {
      const chain = [];
      for (let fr = first; fr && !done.has(fr); fr = next.get(fr)) { done.add(fr); chain.push(fr); }
      strips.push(this._buildStrip(chain, next.get(chain[chain.length - 1]) === first));
    };
    for (const fr of frames.values()) if (!prev.has(fr)) walk(fr);
    for (const fr of frames.values()) if (!done.has(fr)) walk(fr);         // closed loops
    return strips.filter((st) => st.count > 0);
  }

  _buildStrip(chain, loop) {
    const cols = [];
    // the ground between the last column of one frame and the first of the next
    const fill = (from, to) => {
      const pts = [];
      if (from) for (let s = from.length - from.tail; s < from.length; s += EDGE_STEP) pts.push(from.at(s));
      if (from) pts.push(from.at(from.length));
      if (to) for (let s = 0; s < to.head; s += EDGE_STEP) pts.push(to.at(s));
      if (to) pts.push(to.at(to.head));
      const line = pts.filter((p, i) => !i || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 1e-3);
      line.forEach((p, i) => { p.s = i ? line[i - 1].s + Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z) : 0; });
      const len = line.length ? line[line.length - 1].s : 0, src = from || to;
      if (len < 0.3) return;
      const own = (s) => { const p = edgeAt(line, s); if (from && to) smoothNormal(p, from.at(from.length - from.tail), to.at(to.head), s / len); return p; };
      if (len < MIN_COL) { const last = cols[cols.length - 1]; if (last) last.spare = own(len); return; }
      const m = Math.max(1, Math.round(len / this.cell));
      for (let q = 0; q < m; q++) cols.push({ seg: src.seg, side: src.side, a: own((len * q) / m), b: own((len * (q + 1)) / m) });
    };
    if (!loop) fill(null, chain[0]);
    chain.forEach((fr, i) => {
      for (const c of fr.cols) cols.push(c);
      const to = chain[i + 1] || (loop ? chain[0] : null);
      fill(fr, to);
    });
    const strip = { cols, count: cols.length, cells: new Array(cols.length * DEPTH).fill(null), segs: new Set(chain.map((f) => f.seg.id)) };
    for (let i = 0; i < cols.length; i++) this._cutColumn(strip, i);
    return strip;
  }

  _cutColumn(strip, i) {
    const { a, b, seg, side } = strip.cols[i], CELL = this.cell, world = this.world;
    strip.cols[i].depth = 0;                                     // cells deep before squashing, whatever stands there
    const width = Math.hypot(b.x - a.x, b.z - a.z);
    for (let k = 0; k < DEPTH; k++) {
      const d0 = k * CELL, d1 = d0 + CELL;
      const x0 = a.x + a.nx * d0, z0 = a.z + a.nz * d0, x1 = b.x + b.nx * d0, z1 = b.z + b.nz * d0;
      const x2 = b.x + b.nx * d1, z2 = b.z + b.nz * d1, x3 = a.x + a.nx * d1, z3 = a.z + a.nz * d1;
      const area = 0.5 * ((x0 * z1 - x1 * z0) + (x1 * z2 - x2 * z1) + (x2 * z3 - x3 * z2) + (x3 * z0 - x0 * z3));
      if (area < MIN_AREA_FRAC * CELL * Math.max(MIN_COL, Math.min(CELL, width))) break;   // squashed or flipped inside a tight bend
      const cx = (x0 + x1 + x2 + x3) * 0.25, cz = (z0 + z1 + z2 + z3) * 0.25;
      if (!world.inBounds(cx, cz)) break;
      const wc = world.toCell(cx, cz);
      strip.cols[i].depth = k + 1;
      strip.cells[i * DEPTH + k] = {
        id: -1, seg: seg.id, side, i, k, x: cx, z: cz, cx: wc.cx, cz: wc.cz, key: this.key(wc.cx, wc.cz),
        yaw: Math.atan2(-(a.nx + b.nx), -(a.nz + b.nz)),          // local +Z faces the road
        corners: [x0, z0, x1, z1, x2, z2, x3, z3], type: 0, lot: -1, edges: 0, zbr: 15, nbr: 0, nb: null, stamp: 0,
        blocked: false, dropped: false, width: seg.width, frame: strip,
      };
    }
  }

  /**
   * Where along this segment's edge the first cell starts (0 … CELL). A segment that is a piece of a
   * longer road (split by a junction) measures the edge from the start of the shared base curve, so
   * its cells land exactly where the unsplit road had them. A road of its own starts at 0.
   */
  _gridPhase(seg, side) {
    const c = seg.curve;
    if (!c || !c.isRoadCurve || !c.base || !(c.u0 > 1e-6)) return 0;
    const base = c.base;
    const lat = Math.sign(side || 1) * seg.width * 0.5;
    const pre = c.u0 * base.getLength();
    const m = Math.max(1, Math.ceil(pre / EDGE_STEP));
    let len = 0, px = 0, pz = 0;
    for (let j = 0; j <= m; j++) {
      const u = (j / m) * c.u0;
      base.getPointAt(u, _bp);
      base.getTangentAt(u, _bt);
      const l = Math.hypot(_bt.x, _bt.z) || 1;
      const x = _bp.x - (_bt.z / l) * lat, z = _bp.z + (_bt.x / l) * lat;
      if (j) len += Math.hypot(x - px, z - pz);
      px = x; pz = z;
    }
    const r = len % this.cell;
    const s0 = r < 1e-6 ? 0 : this.cell - r;
    return s0 > this.cell - 1e-6 ? 0 : s0;
  }

  _blocked(c) {
    const terrain = this.world.terrain;
    const st = this.stats;
    if (terrain && terrain.isWater && terrain.isWater(c.x, c.z)) { st.blockedWater++; return true; }
    const q = c.corners, land = this.world.land;
    {
      if (land.at(c.x, c.z)) { st.blockedClaim++; return true; }
      if (land.isRoad(c.x, c.z)) { st.blockedRoad++; return true; }
      // Probe points pulled ~0.8 m in from each edge of a full 8 m cell. At 0.93 they sat only 0.28 m outside the
      // kerb, inside the raster's 0.6 m stamp margin, so on any road that isn't axis-aligned (or on
      // a curve) kerb cells were falsely flagged as road and their whole column was dropped.
      const S = 0.8;
      for (let e = 0; e < 4; e++) {
        const ax = q[e * 2], az = q[e * 2 + 1];
        const bx = q[((e + 1) % 4) * 2], bz = q[((e + 1) % 4) * 2 + 1];
        if (land.isRoad(c.x + (ax - c.x) * S, c.z + (az - c.z) * S)) { st.blockedRoad++; return true; }
        if (land.at(c.x + (ax - c.x) * S, c.z + (az - c.z) * S)) { st.blockedClaim++; return true; }
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        if (land.isRoad(c.x + (mx - c.x) * S, c.z + (mz - c.z) * S)) { st.blockedRoad++; return true; }
      }
    }
    if (terrain && terrain.getHeight) {
      let lo = Infinity, hi = -Infinity;
      for (let e = 0; e < 4; e++) {
        const h = terrain.getHeight(q[e * 2], q[e * 2 + 1]);
        if (h < lo) lo = h; if (h > hi) hi = h;
        if (terrain.isWater && terrain.isWater(q[e * 2], q[e * 2 + 1])) { st.blockedWater++; return true; }
      }
      c.slope = hi - lo;
      // a house on a hillside has cut its own terrace: that is no reason to take the plot away again
      if (hi - lo > MAX_SLOPE && !c.held) { st.blockedSlope++; return true; }
    }
    return false;
  }

  _better(a, b) { // does cell a win over cell b?
    if (a.held !== b.held) return a.held > b.held;                // a house already stands on it
    if (a.k !== b.k) return a.k < b.k;
    if (a.width !== b.width) return a.width > b.width;
    if (a.seg !== b.seg) return a.seg < b.seg;
    if (a.side !== b.side) return a.side < b.side;
    return a.i < b.i;
  }

  /** Flag the cells that belong to a plot somebody has built on, so a new street cannot take the ground from under a house. */
  _markHeld(cells) {
    const held = new Map(), spot = (x, z) => Math.round(x) * 100003 + Math.round(z);
    for (const l of this.lots) if (l.buildingId != null) for (const c of l._cells) { const k = spot(c.x, c.z), a = held.get(k), o = { c, rank: this._back && (this._back.has(l) || l.buildingId < this._since) ? 2 : 1 }; if (a) a.push(o); else held.set(k, [o]); }
    for (const c of cells) {
      c.held = 0;                                                  // 1 = a house stands here, 2 = one that stood here before what is being undone
      if (!held.size) continue;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const { c: o, rank } of held.get(spot(c.x + i, c.z + j)) || []) {
        if (rank > c.held && o.k === c.k && Math.abs(o.x - c.x) < SAME && Math.abs(o.z - c.z) < SAME && Math.cos(o.yaw - c.yaw) > 0.97) c.held = rank;
      }
    }
  }

  /**
   * Greedy priority-ordered independent set: shallower / wider-road cells win overlaps at junctions
   * and inner curves. A second-chance pass re-admits cells that lost to a rival which was itself
   * dropped later — without it a block ends up with holes in the middle instead of a clean edge.
   */
  _resolveConflicts(cands) {
    const alive = cands.filter((c) => !c.blocked);
    alive.sort((a, b) => (this._better(a, b) ? -1 : 1));
    const buckets = new Map();
    const quad = (c) => c.quad || (c.quad = [0, 2, 4, 6].map((i) => ({ x: c.corners[i], z: c.corners[i + 1] })));
    const fits = (c) => {
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        const list = buckets.get(this.key(c.cx + dx, c.cz + dz));
        if (!list) continue;
        for (const o of list) {
          if (o.frame === c.frame && Math.abs(o.i - c.i) <= 1) continue; // neighbours along the strip never conflict
          const d2 = (o.x - c.x) ** 2 + (o.z - c.z) ** 2;
          if (d2 > 170) continue;
          if (d2 < 25 || sharedArea(quad(c), quad(o)) > OVERLAP) return false;
        }
      }
      return true;
    };
    const keep = (c) => { let b = buckets.get(c.key); if (!b) buckets.set(c.key, (b = [])); b.push(c); };
    const dropped = [];
    for (const c of alive) {
      if (fits(c)) keep(c);
      else { c.dropped = true; dropped.push(c); }
    }
    for (let pass = 0; pass < 3 && dropped.length; pass++) {
      let again = 0;
      for (const c of dropped) {
        if (!c.dropped || !fits(c)) continue;
        c.dropped = false; keep(c); again++;
      }
      if (!again) break;
    }
    let n = 0;
    for (const c of dropped) if (c.dropped) n++;
    this.stats.conflicts = n;
  }

  /**
   * Neighbour bookkeeping. `c.nb = [-i, +i, k-1, k+1]` and `c.nbr` is the matching bitmask
   * (1, 2, 4, 8). Neighbours inside the same frame are direct index lookups; where a frame ends
   * (or a cell was removed) a probe just outside the shared edge finds a cell of another frame, so
   * strips of parallel roads that meet still read as one continuous grid.
   */
  _computeAdjacency() {
    const CELL = this.cell;
    for (const fr of this.frames) {
      for (let i = 0; i < fr.count; i++) {
        for (let k = 0; k < DEPTH; k++) {
          const c = fr.cells[i * DEPTH + k];
          if (!c) continue;
          const nb = [
            i > 0 ? fr.cells[(i - 1) * DEPTH + k] : null,
            i + 1 < fr.count ? fr.cells[(i + 1) * DEPTH + k] : null,
            k > 0 ? fr.cells[i * DEPTH + k - 1] : null,
            k + 1 < DEPTH ? fr.cells[i * DEPTH + k + 1] : null,
          ];
          const q = c.corners;
          // edge midpoints: [-i] = c0..c3, [+i] = c1..c2, [k-1] = c0..c1, [k+1] = c2..c3
          const mid = [[0, 3], [1, 2], [0, 1], [2, 3]];
          for (let e = 0; e < 4; e++) {
            if (nb[e]) continue;
            if (e === 2 && k === 0) continue; // the road itself is never a neighbour
            const a = mid[e][0], b = mid[e][1];
            const mx = (q[a * 2] + q[b * 2]) * 0.5, mz = (q[a * 2 + 1] + q[b * 2 + 1]) * 0.5;
            let dx = mx - c.x, dz = mz - c.z;
            const l = Math.hypot(dx, dz) || 1;
            const px = mx + (dx / l) * CELL * 0.34, pz = mz + (dz / l) * CELL * 0.34;
            nb[e] = this._cellContaining(px, pz, c);
          }
          c.nb = nb;
          c.nbr = (nb[0] ? 1 : 0) | (nb[1] ? 2 : 0) | (nb[2] ? 4 : 0) | (nb[3] ? 8 : 0);
        }
      }
    }
  }

  /** Kept cell whose quad contains (x, z), ignoring `skip`; null when the grid has a hole there. */
  _cellContaining(x, z, skip) {
    const wc = this.world.toCell(x, z);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const list = this.buckets.get(this.key(wc.cx + dx, wc.cz + dz));
      if (!list) continue;
      for (const c of list) if (c !== skip && pointInQuad(c.corners, x, z)) return c;
    }
    return null;
  }

  /** Per-cell mask of the sides where the zone type changes (or the grid ends) — drives the overlay outline. */
  _computeZoneEdges() {
    for (const c of this.cells) {
      const nb = c.nb;
      let m = 0;
      if (!nb) { c.zbr = 15; continue; }
      for (let e = 0; e < 4; e++) {
        const o = nb[e];
        if (!o || o.type !== c.type) m |= 1 << e;
      }
      c.zbr = m;
    }
  }

  // ------------------------------------------------------------------ undo (see core/History)
  /** The painted cells, and every built plot with what a later rebuild may change about it. */
  look() {
    this.ensure();
    const lots = [];
    for (const lot of this.lots) if (lot.buildingId != null) lots.push({ lot, posts: lot.posts, depth: lot.depth, type: lot.type, _cells: lot._cells, buildingId: lot.buildingId });
    return { cells: this.cells, types: Uint8Array.from(this.cells, (c) => c.type), lots, geometry: this.geometryVersion };
  }
  diff({ cells, types, lots, geometry }) {
    this.ensure();
    const now = new Set(this.lots), same = (p, q) => p === q || (p.length === q.length && p.every((a, i) => Math.abs(a.x - q[i].x) + Math.abs(a.z - q[i].z) < 0.01));
    if (geometry === this.geometryVersion && this.cells.every((c, i) => c.type === types[i])
      && lots.every((was) => now.has(was.lot) && was.buildingId === was.lot.buildingId)) return null;
    // a cell knows its neighbours, so holding on to one would keep a whole old grid in memory
    const bare = (cells) => cells.map(({ x, z, k, yaw, key }) => ({ x, z, k, yaw, key }));
    const changed = lots.filter((was) => !now.has(was.lot) || was.depth !== was.lot.depth || was.type !== was.lot.type || was.buildingId !== was.lot.buildingId || !same(was.posts, was.lot.posts));
    return { paint: cells.flatMap((c, i) => (types[i] ? [{ x: c.x, z: c.z, key: c.key, type: types[i] }] : [])), lots: changed.map((was) => {
      const _cells = bare(was._cells);
      if (!now.has(was.lot)) was.lot._cells = _cells;
      return { ...was, _cells };
    }) };
  }
  /**
   * `since`: houses with a lower id stood here before what is being undone, and come first where plots meet;
   * `leaving`: houses about to go with it, which hold no ground any more.
   */
  put({ paint, lots }, since, leaving = [], stood = null) {
    const painted = new Map();
    for (const p of paint) { const b = painted.get(p.key); if (b) b.push(p); else painted.set(p.key, [p]); }
    this._back = new Set(lots.map(({ lot, ...was }) => Object.assign(lot, was)));
    this._since = since;
    this.lots = [...this._back, ...this.lots.filter((l) => !this._back.has(l) && !leaving.includes(l.buildingId) && l._cells.every((c) => this._typeAt(painted, c.x, c.z, SAME) === zoneIndexOf(l.type)))];
    this.rebuild(painted, SAME, stood);
    this._back = null;
  }

  /**
   * The paint and the plots of a saved town (see core/Save). The grid follows from the streets; a plot stays the one it was
   * even where today's streets would cut it another way, because somebody lives on it. Plots nobody has built on keep their names too.
   */
  save() {
    this.ensure();
    const stood = this.frames.flatMap((st) => st.cols.flatMap((col, i) => Array.from({ length: col.depth }, (_, k) => (st.cells[i * DEPTH + k] ? 1 : 0))));
    return {
      next: this._nextLot, stood: [stood.length, packMask(stood)],
      paint: this.cells.filter((c) => c.type).map((c) => [c.x, c.z, ZONE_BY_INDEX[c.type].id]),
      lots: this.lots.map((l) => [l.id, l.type, l.depth, l.posts.flatMap((p) => [p.x, p.z]), l._cells.flatMap((c) => [c.x, c.z, c.k, c.yaw]), l.buildingId]),
    };
  }
  load({ next, stood: [n, mask] = [0, ''], paint, lots }) {
    const key = (x, z) => { const { cx, cz } = this.world.toCell(x, z); return this.key(cx, cz); };
    const split = (list, n, make) => Array.from({ length: list.length / n }, (_, i) => make(...list.slice(i * n, i * n + n)));
    this._nextLot = next;
    this.put({
      paint: paint.map(([x, z, type]) => ({ x, z, key: key(x, z), type: zoneIndexOf(type) })).filter((p) => p.type > 0),
      lots: lots.map(([id, type, depth, posts, cells, buildingId]) => ({
        lot: { id }, type, depth, buildingId, posts: split(posts, 2, (x, z) => ({ x, z })), _cells: split(cells, 4, (x, z, k, yaw) => ({ x, z, k, yaw, key: key(x, z) })),
      })),
    }, Infinity, [], unpackMask(mask, new Uint8Array(n)));
  }

  // ------------------------------------------------------------------ queries
  /** Oriented cell under a world point, or null. */
  cellAt(x, z) {
    this.ensure();
    const wc = this.world.toCell(x, z);
    let best = null, bestD = 5.7 * 5.7;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const list = this.buckets.get(this.key(wc.cx + dx, wc.cz + dz));
      if (!list) continue;
      for (const c of list) {
        if (pointInQuad(c.corners, x, z)) return c;
        const d = (c.x - x) ** 2 + (c.z - z) ** 2;
        if (d < bestD) { bestD = d; best = c; }
      }
    }
    return best;
  }

  /** Oriented cells whose centre lies inside the axis-aligned world rectangle. */
  cellsInRect(x0, z0, x1, z1) {
    this.ensure();
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    const a = this.world.toCell(x0, z0), b = this.world.toCell(x1, z1);
    const out = [];
    for (let cz = a.cz; cz <= b.cz; cz++) for (let cx = a.cx; cx <= b.cx; cx++) {
      const list = this.buckets.get(this.key(cx, cz));
      if (!list) continue;
      for (const c of list) if (c.x >= x0 && c.x <= x1 && c.z >= z0 && c.z <= z1) out.push(c);
    }
    return out;
  }

  // ------------------------------------------------------------------ painting
  /**
   * Paint cells: `{cx, cz}` for a whole world cell, or with `x, z` for the one cell centred there. `at`: where
   * the middle of the brush is, see `survey`. Returns the oriented cells whose type changed.
   */
  paintCells(list, type, { at = null } = {}) {
    const ti = zoneIndexOf(type), changed = [];
    if (ti < 0) { console.warn(`[zoning] unknown zone type "${type}"`); return []; }
    for (const c of this.survey(list, type, at).cells) if (c.type !== ti) { c.type = ti; c.stamp = this.now; changed.push(c); }
    if (changed.length) this.rebuildLots();
    return changed;
  }
  /** Paint every cell whose centre lies in a world rectangle. */
  paintRect(x0, z0, x1, z1, type) { return this.paintCells(this.cellsInRect(x0, z0, x1, z1), type, { at: { x: (x0 + x1) / 2, z: (z0 + z1) / 2 } }); }

  /**
   * What a brush really paints: { cells, refused }. Waterfront only sticks close to open water. Where people
   * already live or work, another use of the same zone takes a plot whole or leaves it alone, so that a change
   * of use converts houses instead of cutting plots in two: whole if the brush covers half of it, or if its
   * middle is on it, so that pointing at a house is always enough.
   */
  survey(list, type, at = null) {
    this.ensure();
    const rec = ZONE_BY_INDEX[Math.max(0, zoneIndexOf(type))], cells = new Set(), refused = [], hit = new Map();
    for (const wc of list) for (const c of (wc && this.buckets.get(this.key(wc.cx | 0, wc.cz | 0))) || []) {
      if (wc.x != null && Math.abs(c.x - wc.x) + Math.abs(c.z - wc.z) > 0.01) continue;
      if (rec && rec.quay && !this.isQuay(c)) { refused.push(c); continue; }
      cells.add(c);
    }
    if (rec) {
      const turns = (c) => { const lot = c && c.lot >= 0 ? this.lots[c.lot] : null; return lot && lot.buildingId != null && lot.type !== rec.id && zoneOf(lot.type) === rec.zone ? lot : null; };
      for (const c of cells) { const lot = turns(c); if (lot) hit.set(lot, (hit.get(lot) || 0) + 1); }
      const under = turns(at && this.cellAt(at.x, at.z));
      if (hit.has(under)) hit.set(under, Infinity);
      for (const [lot, n] of hit) for (const c of lot._cells) if (n * 2 >= lot._cells.length) cells.add(c); else cells.delete(c);
    }
    return { cells: [...cells], refused };
  }

  /** Waterfront ground: a cell of a plot whose front or back comes close enough to open water. */
  isQuay(cell) {
    for (let k = 0; k < DEPTH; k++) { const c = cell.frame.cells[cell.i * DEPTH + k]; if (c && this.world.coast.isQuay(c.x, c.z)) return true; }
    return false;
  }

  clear() {
    const changed = [];
    for (const c of this.cells) if (c.type) { c.type = 0; c.stamp = this.now; changed.push(c); }
    if (changed.length) this.rebuildLots();
    return changed;
  }

  // ------------------------------------------------------------------ lots
  rebuildLots() {
    const t0 = performance.now();
    // previous lots by where their first column stood (1 m buckets, matched to within SAME metres)
    const prevAt = new Map(), spot = (x, z) => Math.round(x) * 100003 + Math.round(z);
    for (const l of this.lots) if (l.posts) { const k = spot(l.posts[0].x, l.posts[0].z), a = prevAt.get(k); if (a) a.push(l); else prevAt.set(k, [l]); }
    const same = (p, q) => Math.abs(p.x - q.x) < SAME && Math.abs(p.z - q.z) < SAME;
    const prevFrom = (p, among) => {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const l of prevAt.get(spot(p.x + i, p.z + j)) || []) if (same(l.posts[0], p) && (!among || among.has(l))) return l;
      return null;
    };
    this._wings = [];
    const lots = [], byKey = new Map();
    for (const c of this.cells) { c.lot = -1; c.edges = 0; }
    for (const fr of this.frames) {
      const n = fr.count;
      if (!n) continue;
      const colDepth = new Uint8Array(n), colType = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const front = fr.cells[i * DEPTH];
        if (!front || !front.type) continue;
        const T = front.type;
        let d = 1;
        while (d < DEPTH) { const c = fr.cells[i * DEPTH + d]; if (!c || c.type !== T) break; d++; }
        colDepth[i] = d; colType[i] = T;
      }
      // Where a column starts on the kerb identifies it across rebuilds (the cell grid is anchored to the
      // road, see _gridPhase), so a lot that still fits where it was can be kept as it is. One that is built on may even
      // lose the bottom of its garden: whether the house still fits is for buildings to decide.
      let i = 0;
      while (i < n) {
        if (colDepth[i] < 2) { i++; continue; }
        const T = colType[i];
        let end = i + 1;
        while (end < n && colType[end] === T && colDepth[end] >= 2) end++;
        const rec = ZONE_BY_INDEX[T];
        const L = end - i;
        const posts = [];
        for (let p = 0; p < L; p++) posts.push(fr.cols[i + p].a);
        // 1. keep previous lots whose columns are all still here, same type, deep enough. Re-packing
        //    the whole run instead would move lots far from any change (packing runs end to end) and
        //    every moved lot loses its building.
        //    Lots that undo brings back take their columns before any other.
        const keep = [], used = new Uint8Array(L);
        for (const among of this._back ? [this._back, null] : [null]) for (let p = 0; p < L;) {
          const old = used[p] ? null : prevFrom(posts[p], among);
          let ok = old && zoneOf(old.type) === rec.zone && p + old.posts.length <= L;
          if (ok) for (let q = 0; q < old.posts.length; q++) if (used[p + q] || !same(posts[p + q], old.posts[q]) || (colDepth[i + p + q] < old.depth && old.buildingId == null)) { ok = false; break; }
          if (ok) { keep.push({ p, w: old.posts.length, d: Math.min(old.depth, ...old.posts.map((_, q) => colDepth[i + p + q])), old }); used.fill(1, p, p + old.posts.length); p += old.posts.length; } else p++;
        }
        keep.sort((a, b) => a.p - b.p);
        // 2. pack the columns between kept lots
        const placed = [];
        let from = 0;
        for (const k of [...keep, { p: L, w: 0 }]) {
          if (k.p > from) for (const q of this._packRun(fr, i, from, k.p, colDepth, rec)) placed.push(q);
          if (k.w) placed.push(k);
          from = k.p + k.w;
        }
        for (const q of placed) {
          const lot = this._makeLot(fr, i + q.p, q.w, q.d, T, byKey, q.old);
          lot.posts = posts.slice(q.p, q.p + q.w).map((e) => ({ x: e.x, z: e.z }));
          lot.index = lots.length;
          lots.push(lot);
          byKey.set(lot.key, lot);
        }
        i = end;
      }
    }
    // stable ordering (frames iterate in Map order; segments Map keeps insertion order)
    for (const lot of lots) {
      for (const c of lot._cells) {
        c.lot = lot.index;
        let e = 4; // front (road side) — always a lot boundary
        if (c.i === lot.i0) e |= 1;
        if (c.i === lot.i0 + lot.width - 1) e |= 2;
        if (c.k === lot.depth - 1) e |= 8;
        c.edges = e;
      }
    }
    this.lots = lots;
    this.lotByKey = byKey;
    this._computeZoneEdges();
    this.lotVersion++;
    this.stats.lots = lots.length;
    let lc = 0, zc = 0;
    const uk = [0, 0, 0, 0];
    for (const c of this.cells) {
      if (c.type) { zc++; if (c.lot < 0) uk[Math.min(3, c.k)]++; }
      if (c.lot >= 0) lc++;
    }
    this.stats.unlotByK = uk;
    this.stats.lotCells = lc; this.stats.zonedCells = zc;
    this.stats.coverage = zc ? Math.round((lc / zc) * 1000) / 1000 : 1;
    this.stats.lotMs = Math.round((performance.now() - t0) * 10) / 10;
  }

  /**
   * Exact left-to-right packing of run columns [a, b) (run starts at frame column i0): a lot is a
   * rectangle, so its depth is the shallowest column it spans. Dynamic programming over widths 2…4
   * maximises the number of painted cells that become buildable parcels, while the seeded width
   * preference keeps the type's character. Returns [{ p, w, d }] (p relative to the run).
   */
  _packRun(fr, i0, a, b, colDepth, rec) {
    const L = b - a;
    if (L < 2) return [];
    const depthAt = (p, w) => { let dd = DEPTH; for (let j = p; j < p + w; j++) dd = Math.min(dd, colDepth[i0 + a + j]); return dd; };
    const wantAt = (p) => {
      const c0 = fr.cells[(i0 + a + p) * DEPTH].corners;
      const rng = makeRng(hash2(hashString(`${Math.round(c0[0])},${Math.round(c0[1])},${rec.index}`), this.world.seed | 0));
      return rec.width[0] + Math.floor(rng() * (rec.width[1] - rec.width[0] + 1));
    };
    const best = new Float64Array(L + 1);
    const choice = new Int8Array(L + 1);
    for (let p = L - 1; p >= 0; p--) {
      if (L - p < 2) { best[p] = -1.5; continue; } // a single leftover column can never be a lot
      const want = wantAt(p);
      let bs = -1e9, bw = 0;
      for (let w = 2; w <= Math.min(DEPTH, L - p); w++) {
        const dd = depthAt(p, w);
        let sc = w * dd + best[p + w];
        if (w < rec.width[0] || w > rec.width[1]) sc -= 1.2;
        if (w === want) sc += 0.6;
        if (sc > bs) { bs = sc; bw = w; }
      }
      best[p] = bs; choice[p] = bw;
    }
    const out = [];
    for (let p = 0; p < L && choice[p];) {
      const w = choice[p];
      out.push({ p: a + p, w, d: Math.max(2, Math.min(depthAt(p, w), DEPTH)) });
      p += w;
    }
    return out;
  }

  _makeLot(fr, i0, w, d, T, byKey, old) {
    const oriented = [];
    for (let i = i0; i < i0 + w; i++) for (let k = 0; k < d; k++) oriented.push(fr.cells[i * DEPTH + k]);
    // true outline: one point per column boundary along the kerb and along the rear, plus whatever open
    // ground is left between the end columns and the next obstacle
    const front = [], back = [], DM = d * this.cell;
    const push = (e) => { front.push({ x: e.x, z: e.z }); back.push({ x: e.x + e.nx * DM, z: e.z + e.nz * DM }); };
    const cols = fr.cols.slice(i0, i0 + w);
    const left = this._wing(fr, i0, -1, DM), right = this._wing(fr, i0 + w - 1, 1, DM);
    push(cols[0].a);
    for (const c of cols) push(c.b);
    // side yards come and go with the neighbours, so a building's size must not depend on them
    const env = buildable(front, back) || { x: oriented[0].x, z: oriented[0].z, w: 8, d: 8, yaw: oriented[0].yaw };
    for (const [e, add] of [[left, 'unshift'], [right, 'push']]) if (e) { front[add]({ x: e.x, z: e.z }); back[add]({ x: e.x + e.nx * DM, z: e.z + e.nz * DM }); }
    const n = front.length - 1;
    const fx = (front[0].x + front[n].x) * 0.5, fz = (front[0].z + front[n].z) * 0.5;
    const nx = -Math.sin(env.yaw), nz = -Math.cos(env.yaw);
    let key = `${Math.round(fx * 2)}:${Math.round(fz * 2)}:${Math.round(nx * 4)}:${Math.round(nz * 4)}:${w}:${d}:${T}`;
    const mid = cols[w >> 1];
    if (byKey.has(key)) key += ':' + mid.seg.id + ':' + mid.side;
    const terrain = this.world.terrain;
    const lot = old || { id: 'lot' + this._nextLot++, buildingId: null };
    lot.key = key;
    lot.cells = oriented.map(({ cx, cz, x, z }) => ({ cx, cz, x, z }));
    lot._cells = oriented;
    lot.x = env.x; lot.z = env.z; lot.y = terrain && terrain.getHeight ? terrain.getHeight(env.x, env.z) : 0;
    lot.w = Math.round(env.w * 100) / 100; lot.d = Math.round(env.d * 100) / 100;
    lot.yaw = env.yaw;
    lot.width = w; lot.depth = d; lot.i0 = i0;
    lot.type = ZONE_BY_INDEX[T].id;
    lot.roadSegmentId = mid.seg.id;
    lot.side = mid.side;
    lot.front = front; lot.back = back; lot.poly = front.concat(back.slice().reverse());
    lot.area = Math.round(polyArea(lot.poly));
    const length = front.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - front[i - 1].x, p.z - front[i - 1].z) : 0), 0);
    lot.frontage = { x: fx, y: (cols[0].a.y + cols[w - 1].b.y) * 0.5, z: fz, nx, nz, t: (cols[0].a.t + cols[w - 1].b.t) * 0.5, length };
    lot.corners = [front[0].x, front[0].z, front[n].x, front[n].z, back[n].x, back[n].z, back[0].x, back[0].z];
    lot.cellSize = this.cell;
    return lot;
  }

  /**
   * A lot at the end of a run takes the odd metres beside it (up to a column's width) as side yard, as far
   * as they are open over its whole depth. Returns the new corner post, or null.
   */
  _wing(fr, i, dir, depth) {
    const post = dir > 0 ? fr.cols[i].b : fr.cols[i].a, nextCol = fr.cols[i + dir];
    if (nextCol && fr.cells[(i + dir) * DEPTH]) return null;      // the neighbouring column is alive and takes care of itself
    const far = nextCol ? (dir > 0 ? nextCol.b : nextCol.a) : dir > 0 ? fr.cols[i].spare : null;
    if (!far) return null;
    const len = Math.hypot(far.x - post.x, far.z - post.z), land = this.world.land, terrain = this.world.terrain;
    const at = (s) => {
      const f = s / len, nx = post.nx + (far.nx - post.nx) * f, nz = post.nz + (far.nz - post.nz) * f, l = Math.hypot(nx, nz) || 1;
      return { x: post.x + (far.x - post.x) * f, y: post.y, z: post.z + (far.z - post.z) * f, nx: nx / l, nz: nz / l };
    };
    let reach = 0;
    for (let s = 0.75; s <= len + 1e-6; s += 0.75) {
      const e = at(s);
      let open = true;
      for (let v = 0.9; open && v < depth; v += 2.4) {
        const x = e.x + e.nx * v, z = e.z + e.nz * v;
        open = !(land.isRoad(x, z) || land.at(x, z) || (terrain.isWater && terrain.isWater(x, z)) || this._cellContaining(x, z, null));
      }
      if (!open) break;
      reach = s;
    }
    if (reach < 1) return null;
    const e = at(reach);
    const quad = [post, e].map((p) => ({ x: p.x, z: p.z })).concat([e, post].map((p) => ({ x: p.x + p.nx * depth, z: p.z + p.nz * depth })));
    if (this._wings.some((w) => sharedArea(w, quad) > 1)) return null;    // the lot round the corner had it first
    this._wings.push(quad);
    return e;
  }

  // ------------------------------------------------------------------ plots for public buildings
  /**
   * The plot of `cols` columns by `depth` cells on the street nearest to (x, z), as close under the point
   * as the grid allows: { front, back, poly, x, z, w, d, yaw, cols } or { reason }. Works on the uncut
   * grid, so ground that is zoned, built on or claimed still gets an answer; what is in the way is for
   * the caller to find out.
   */
  plotAt(x, z, cols, depth, { reach = 56 } = {}) {
    if (this._stripsFor !== this.world.roads.version) this.ensure();       // the strips only follow the streets, not who holds the land
    let best = null, bestD = Infinity;
    for (const st of this.frames) for (let i = 0; i < st.count; i++) {
      const { a, b } = st.cols[i], mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      const rx = x - mx, rz = z - mz, into = rx * (a.nx + b.nx) / 2 + rz * (a.nz + b.nz) / 2;
      if (into < -14 || into > reach) continue;                  // the far side of the street is another strip's business
      const dist = Math.abs(rx * (b.nz + a.nz) / 2 - rz * (b.nx + a.nx) / 2) + Math.max(0, into) * 0.35 + Math.max(0, -into) * 2;
      if (dist < bestD) { bestD = dist; best = { st, i }; }
    }
    if (!best || bestD > 60) return { reason: 'needs a street to face' };
    const { st, i } = best;
    if (st.count < cols) return { reason: 'the street is too short here' };
    const c = st.cols[i], along = ((x - c.a.x) * (c.b.x - c.a.x) + (z - c.a.z) * (c.b.z - c.a.z)) / (Math.hypot(c.b.x - c.a.x, c.b.z - c.a.z) ** 2 || 1);
    const start = Math.max(0, Math.min(st.count - cols, Math.round(i + Math.max(0, Math.min(1, along)) - cols / 2)));
    const pick = st.cols.slice(start, start + cols), DM = depth * this.cell, front = [], back = [];
    const push = (e) => { front.push({ x: e.x, z: e.z }); back.push({ x: e.x + e.nx * DM, z: e.z + e.nz * DM }); };
    push(pick[0].a);
    for (const p of pick) push(p.b);
    const env = pick.every((p) => p.depth >= depth) ? buildable(front, back) : null;
    if (!env) return { reason: 'the bend is too tight' };
    return { ...env, front, back, poly: front.concat(back.slice().reverse()), cols, depth, y: (pick[0].a.y + pick[cols - 1].b.y) / 2, segmentId: pick[cols >> 1].seg.id };
  }

  lotById(id) { for (const l of this.lots) if (l.id === id) return l; return null; }
}
