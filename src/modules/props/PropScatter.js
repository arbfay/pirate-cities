/** Seeded decoration for streets, park footpaths and private courtyards. */
import * as THREE from 'three';
import { makeRng, hash2, hashString } from '../../shared/random.js';
import { clamp } from '../../shared/math.js';
import { inRect } from '../../shared/plots.js';
import { zoneOf } from '../../shared/zoneCatalog.js';
import { GroundCover } from './PropGround.js';

/** How often a plot of each use is fenced, and with what. */
const FENCED = { cottage: [0.74, 'fence_drift'], lodging: [0.3, 'fence_drift'], craft: [0.6, 'palisade'], curing: [0.45, 'palisade'] };

/**
 * Ground contact occlusion per kind: `r` = [half-width, half-depth] in metres of the darkening
 * ellipse, `rot` = turn it with the instance (carts, benches, fences), `every` = decal only every
 * Nth item where a kind comes in long runs. This is the AO the shadow cascades cannot resolve —
 * without it every prop reads as pasted onto the ground.
 */
const CONTACT = {
  tree_broad: { r: [1.55, 1.55] }, tree_broad_b: { r: [1.55, 1.55] }, tree_small: { r: [1.15, 1.15] },
  palm_a: { r: [0.85, 0.85] }, palm_b: { r: [0.85, 0.85] }, palm_c: { r: [0.80, 0.80] },
  bush_a: { r: [0.72, 0.72] }, bush_b: { r: [0.82, 0.82] },
  fence_drift: { r: [1.15, 0.26], rot: true, every: 3 }, fence_drift_b: { r: [1.15, 0.26], rot: true, every: 3 },
  palisade: { r: [1.15, 0.30], rot: true, every: 3 },
  barrel: { r: [0.62, 0.62] }, crate_a: { r: [0.80, 0.70], rot: true }, crate_b: { r: [0.80, 0.70], rot: true },
  basket: { r: [0.45, 0.45] }, bucket: { r: [0.34, 0.34] }, sacks: { r: [0.95, 0.80], rot: true },
  chest: { r: [0.72, 0.55], rot: true }, cannon: { r: [0.85, 1.45], rot: true },
  lantern_post: { r: [0.34, 0.34] }, torch: { r: [0.28, 0.28] },
  plank_bench: { r: [1.10, 0.46], rot: true }, handcart: { r: [1.00, 1.60], rot: true },
  stall: { r: [1.75, 1.25], rot: true }, coop: { r: [1.20, 0.95], rot: true },
  net_rack: { r: [2.00, 0.95], rot: true }, fish_rack: { r: [1.60, 0.85], rot: true },
  timber_stack: { r: [1.00, 2.40], rot: true }, rowboat: { r: [1.15, 2.60], rot: true },
  anchor: { r: [0.95, 0.75], rot: true }, rope_coil: { r: [0.52, 0.52] }, shot: { r: [0.42, 0.42] },
  log_pile: { r: [1.75, 2.70], rot: true }, saw_pit: { r: [1.20, 2.90], rot: true }, dye_pile: { r: [1.25, 0.75], rot: true },
  block_stack: { r: [2.10, 1.60], rot: true }, ore_heap: { r: [1.60, 1.60] }, mine_head: { r: [2.30, 1.80], rot: true },
  cookfire: { r: [0.95, 0.95] }, pillory: { r: [1.20, 1.05], rot: true }, rock_small: { r: [0.34, 0.34] },
};

/** Multipliers over the plank scan and the sailcloth: silver-grey, brown, tarred… and faded dyes. */
const TIMBER = [[1.12, 1.10, 1.06], [0.92, 0.86, 0.78], [0.72, 0.66, 0.60], [1.02, 0.92, 0.78]];
const SAILCLOTH = [[0.42, 0.33, 0.21], [0.30, 0.055, 0.035], [0.06, 0.12, 0.17], [0.38, 0.21, 0.05], [0.34, 0.29, 0.21]];
const HULLS = [[0.55, 0.62, 0.62], [0.72, 0.30, 0.20], [0.95, 0.88, 0.72], [0.34, 0.30, 0.28], [0.40, 0.58, 0.60]];

/** Paved-surface grid (see markPaved): 0.9 m cells, rasterised at 0.6 m so no cell is missed. */
const PAVE_CELL = 0.9;
const PAVE_STEP = 0.6;
const paveKey = (x, z) => ((Math.round(x / PAVE_CELL) + 8192) << 14) | (Math.round(z / PAVE_CELL) + 8192);

const _c = new THREE.Color();

export class PropScatter {
  constructor(ctx, assets) {
    this.ctx = ctx;
    this.assets = assets;
    this.world = ctx.world;
    this.density = 1;
    this.sources = [];
    this.counts = {};
    this.extras = [];                // set dressing placed by other modules, re-added after every scatter
    this.sets = new Map();           // owner → items: parks, yards and what the player put down (see placeSet)
    this.far = 0;                    // metres from which the prop being added is still drawn, if more than its kind's own
    this.owner = null;               // whose props `add` is adding, so a set can be taken away again
    this.paved = new Set();          // 0.9 m grid cells covered by boards this module laid
    this.buildings = [];             // { x, z, hw, hd, c, s } footprint rects for collision tests
    this.ground = new GroundCover(this);
  }

  add(kindId, item) {
    const kind = this.assets.kinds.get(kindId);
    if (!kind) return;
    if (item.s === undefined) item.s = 1;
    if (this.owner != null) item.own = this.owner;
    if (this.far) item.far = this.far;
    kind.items.push(item);
    this.counts[kindId] = (this.counts[kindId] || 0) + 1;
  }

  /** A warm luminaire the renderer may put a real PointLight on. */
  addSource(x, y, z, color, intensity, range) {
    this.sources.push({ x, y, z, color, intensity, range, own: this.owner });
  }

  /**
   * Put down (or replace) everything one owner has standing about, without scattering the town again.
   * Items are { kind, x, z, yaw, y?, s?, far? }, on the ground unless `y` says otherwise; lanterns and torches come with their light.
   */
  placeSet(id, items) {
    this.dropSet(id);
    this.sets.set(id, items);
    this.standAll(id, items);
    this.contacts(id);
  }
  standAll(id, items) {
    this.owner = id;
    for (const it of items) { this.far = it.far || 0; this.standing(it); }
    this.owner = null;
    this.far = 0;
  }
  removeSet(id) { this.dropSet(id); return this.sets.delete(id); }
  dropSet(id) {
    if (!this.sets.has(id)) return;
    for (const kind of this.assets.kinds.values()) if (kind.items.some((it) => it.own === id)) {
      const n = kind.items.length;
      kind.items = kind.items.filter((it) => it.own !== id);
      this.counts[kind.id] = (this.counts[kind.id] || 0) - (n - kind.items.length);
    }
    for (let i = this.sources.length - 1; i >= 0; i--) if (this.sources[i].own === id) this.sources.splice(i, 1);
  }

  /** One prop from a set, with the looks its kind gets anywhere else. Seeded by where it stands. */
  standing({ kind, x, z, y: on = null, yaw = 0, s = 1, sx }) {
    const rng = makeRng(hash2(this.world.seed ^ 0x9a7c, (Math.round(x * 8) << 14) ^ Math.round(z * 8))), y = on != null ? on : this.groundY(x, z);
    if (kind === 'lantern_post') { this.lantern(x, y, z, yaw, rng); return; }
    if (kind === 'torch') { this.torch(x, y, z, rng); return; }
    const t = 0.80 + rng() * 0.34;
    if (kind.startsWith('palm_')) this.add(kind, { x, y: y - 0.05, z, yaw, s, tint: [t * (0.95 + rng() * 0.18), t, t * (0.82 + rng() * 0.2)] });
    else if (kind.startsWith('tree_')) this.add(kind, { x, y: y - 0.05, z, yaw, s, tint: this.crownTint(rng, this.crownSpecies(kind)) });
    else if (kind.startsWith('bush_')) this.add(kind, { x, y: y - 0.05, z, yaw, s, tint: this.leafTint(rng) });
    else if (kind.startsWith('tuft_')) this.add(kind, { x, y: y - 0.02, z, yaw, s, tint: [t * 1.04, t, t * 0.94] });
    else if (kind.startsWith('fence_') || kind === 'palisade') this.add(kind, { x, y: y - 0.05, z, yaw, s, sx: sx || 1.04, sy: 0.9 + rng() * 0.2, tint: this.boards(rng) });
    else this.put(kind, x, z, yaw, rng, { y, s });
  }

  /* ------------------------------------------------------------- helpers */

  groundY(x, z) {
    const t = this.world.terrain;
    return t && t.getHeight ? t.getHeight(x, z) : 0;
  }

  /** Height of the paved surface at (x,z), or `fallback` when the point is off the network. */
  paveY(x, z, fallback) {
    const api = this.world.roads.api;
    const y = api && api.surfaceHeight ? api.surfaceHeight(x, z) : null;
    return y == null ? fallback : y;
  }

  isWater(x, z) {
    const t = this.world.terrain;
    return !!(t && t.isWater && t.isWater(x, z));
  }

  /** Sidewalk edge sample with the tangent worked out from the outward normal. */
  edge(seg, s, side) {
    const api = this.world.roads.api;
    const t = clamp(s / Math.max(1e-3, seg.length), 0, 1);
    const e = api.sampleEdge(seg.id, t, side);
    if (!e) return null;
    e.tx = e.nz * side;
    e.tz = -e.nx * side;
    return e;
  }

  /** Point `d` metres inside the road from an edge sample (negative = beyond the edge). */
  inset(e, d) {
    return { x: e.x - e.nx * d, z: e.z - e.nz * d };
  }

  /** Per-instance foliage albedo: no two shrubs or hedges the same green. */
  leafTint(rng) {
    const t = 0.62 + rng() * 0.46;
    return [t * (0.94 + rng() * 0.2), t * (1.0 + rng() * 0.08), t * (0.86 + rng() * 0.2)];
  }

  /**
   * Crown tint for a street tree. cs2_04 shows six distinguishable species on one street; ours
   * varied only in brightness, so every crown read as the same green blob at a different exposure.
   * Picking a hue class per instance — deep green, mid green, olive, gold, blue-green — spreads a
   * planting across the same range without a second set of leaf textures.
   */
  crownTint(rng, species = 'broad') {
    const t = 0.74 + rng() * 0.40;
    const r = rng();
    // the flowering ornamental already carries a pink card, so it never takes the gold class —
    // gold x pink read as magenta, which is the one hue a street planting never contains
    const h = species === 'conifer' ? (r < 0.55 ? [0.70, 0.94, 0.84] : [0.80, 1.00, 0.72])
      : species === 'blossom' ? (r < 0.5 ? [0.96, 0.98, 0.90] : [0.88, 0.96, 0.84])
        : r < 0.38 ? [0.90, 1.02, 0.74]                     // mid green
          : r < 0.62 ? [0.74, 1.02, 0.66]                   // deep green
            : r < 0.84 ? [1.10, 0.98, 0.56]                 // olive
              : r < 0.94 ? [1.20, 1.00, 0.50]               // gold / turning
                : [0.70, 0.96, 0.86];                       // blue-green
    return [t * h[0] * (0.93 + rng() * 0.14), t * h[1] * (0.95 + rng() * 0.10), t * h[2] * (0.93 + rng() * 0.14)];
  }

  /** Which crown palette a kind takes. */
  crownSpecies(id) { return id === 'tree_small' ? 'blossom' : 'broad'; }

  /** Weathering for one timber object. */
  boards(rng) {
    const t = TIMBER[(rng() * TIMBER.length) | 0], k = 0.88 + rng() * 0.24;
    return [t[0] * k, t[1] * k, t[2] * k];
  }

  /** One prop standing on the ground (or on `y`). */
  put(id, x, z, yaw, rng, o = {}) {
    const palette = id === 'stall' ? SAILCLOTH : id === 'rowboat' ? HULLS : null;
    this.add(id, {
      x, y: o.y != null ? o.y : this.groundY(x, z), z, yaw, s: (o.s || 1) * (0.94 + rng() * 0.12),
      tint: palette ? palette[(rng() * palette.length) | 0] : this.boards(rng), ...(o.sx ? { sx: o.sx } : {}),
    });
  }

  palm(x, z, rng, y = this.groundY(x, z)) {
    const r = rng(), t = 0.80 + rng() * 0.34;
    this.add(r < 0.42 ? 'palm_a' : r < 0.72 ? 'palm_b' : 'palm_c', {
      x, y: y - 0.05, z, yaw: rng() * 6.283, s: 0.86 + rng() * 0.30, tint: [t * (0.95 + rng() * 0.18), t, t * (0.82 + rng() * 0.2)],
    });
  }

  /**
   * A heap of cargo, the way porters leave it: casks shoulder to shoulder, a crate on a crate, a sack or a
   * coil thrown on the end. `yaw` faces the open side; the heap grows sideways from (x,z).
   */
  cargo(x, z, yaw, rng, { n = 3, y = null, ok = null } = {}) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let u = -n * 0.42;
    for (let i = 0; i < n; i++) {
      const v = (rng() - 0.5) * 0.35, r = rng();
      const id = r < 0.46 ? 'barrel' : r < 0.62 ? 'crate_a' : r < 0.78 ? 'crate_b' : r < 0.88 ? 'sacks' : r < 0.94 ? 'rope_coil' : 'basket';
      const wide = id === 'barrel' ? 0.80 : id === 'sacks' ? 1.15 : 0.98;
      u += wide * 0.5;
      const px = x + c * u + s * v, pz = z - s * u + c * v;
      u += wide * 0.5;
      if (ok && !ok(px, pz)) continue;
      const gy = y != null ? y : this.groundY(px, pz);
      this.put(id, px, pz, yaw + (rng() - 0.5) * (id === 'barrel' ? 6.28 : 0.5), rng, { y: gy });
      const size = this.assets.modelSizes[id];
      if (size && id !== 'basket' && rng() < 0.30) {
        const top = id === 'barrel' ? 'bucket' : rng() < 0.6 ? 'crate_b' : 'barrel';
        this.put(top, px, pz, yaw + (rng() - 0.5) * 0.9, rng, { y: gy + size[1] * 0.94, s: 0.84 });
      }
    }
  }

  /** Yaw whose local +Z points at the carriageway. */
  faceRoad(e) { return Math.atan2(-e.nx, -e.nz); }
  /** Yaw whose local +Z runs along the road (in the direction of travel on this side). */
  alongRoad(e) { return Math.atan2(e.tx, e.tz); }

  /**
   * Index the walls that stand on the ground, so nothing grows or is stacked inside a house: every house
   * and shed of every building (`b.prints`), and the public buildings.
   */
  indexBuildings() {
    this.buildings.length = 0;
    this.byLot = new Map();
    this.cells = new Map();                                 // 32 m buckets: scattering asks inBuilding tens of thousands of times
    const add = (r, lotId = null) => {
      const b = { x: r.x, z: r.z, w: r.w, d: r.d, yaw: r.yaw || 0, hw: r.w / 2, hd: r.d / 2, lotId };
      this.buildings.push(b);
      const reach = b.hw + b.hd + 3;
      for (let i = Math.floor((b.x - reach) / 32); i <= Math.floor((b.x + reach) / 32); i++) for (let j = Math.floor((b.z - reach) / 32); j <= Math.floor((b.z + reach) / 32); j++) {
        const key = i * 4096 + j, list = this.cells.get(key);
        if (list) list.push(b); else this.cells.set(key, [b]);
      }
      return b;
    };
    for (const b of (this.world.buildings && this.world.buildings.list) || []) {
      if (!b || b.w == null) continue;
      // the first print is the house on the street, the one a front path leads to
      (b.prints && b.prints.length ? b.prints : [b]).forEach((p, i) => { const e = add(p, b.lotId); if (!i && b.lotId != null) this.byLot.set(b.lotId, e); });
    }
    for (const s of (this.world.services && this.world.services.list) || []) add(s);
  }

  /** True when (x,z) falls inside any wall grown by `pad` metres. */
  inBuilding(x, z, pad = 0.35) {
    for (const b of this.cells.get(Math.floor(x / 32) * 4096 + Math.floor(z / 32)) || []) if (inRect(b, x, z, pad)) return true;
    return false;
  }

  /* -------------------------------------------------------------- scatter */

  scatter(density = 1) {
    this.density = density;
    this.sources.length = 0;
    this.counts = {};
    this.paved.clear();
    for (const kind of this.assets.kinds.values()) kind.items.length = 0;
    this.indexBuildings();

    const world = this.world;
    const roads = world.roads;
    if (!roads || !roads.api || !roads.segments) return this.counts;
    const types = roads.api.types || {};

    for (const seg of roads.segments.values()) {
      const def = (types[seg.type] && types[seg.type].definition) || null;
      this.segment(seg, def);
    }
    this.lots();
    this.foreshore();
    for (const { kind, item } of this.extras) this.add(kind, { ...item });
    for (const [id, items] of this.sets) this.standAll(id, items);
    this.ground.run(density);
    this.contacts();
    return this.counts;
  }

  /**
   * Mark an oriented rectangle of boarding so ground cover never sprouts through it. Rasterised into a
   * 0.9 m grid so the lookup is O(1) per clump.
   * `hw` is the half-width across the frontage, `hd` the half-depth into the lot.
   */
  markPaved(x, z, hw, hd, yaw, pad = 0.35) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const HW = hw + pad, HD = hd + pad;
    for (let u = -HW; u <= HW + 1e-6; u += PAVE_STEP) {
      for (let v = -HD; v <= HD + 1e-6; v += PAVE_STEP) {
        this.paved.add(paveKey(x + c * u + s * v, z - s * u + c * v));
      }
    }
  }

  /** Is (x,z) on boards this module laid? */
  isPaved(x, z) { return this.paved.has(paveKey(x, z)); }

  /**
   * One ground-occlusion decal under every prop that stands on the ground. Runs last so it sees the
   * final placement list — a prop added anywhere in this file is grounded automatically.
   */
  contacts(owner = null) {
    for (const id in CONTACT) {
      const kind = this.assets.kinds.get(id);
      if (!kind || !kind.items.length) continue;
      const spec = CONTACT[id];
      const every = spec.every || 1;
      const items = owner == null ? kind.items : kind.items.filter((it) => it.own === owner);
      for (let i = 0; i < items.length; i += every) {
        const it = items[i];
        const sc = it.s || 1;
        const stretch = spec.rot ? (it.sx || 1) : 1;      // a stretched hedge piece gets a stretched shadow
        if (owner == null) this.owner = it.own != null ? it.own : null;
        this.add('contact', {
          x: it.x, y: it.y + 0.03, z: it.z, yaw: spec.rot ? it.yaw : 0, s: 1,
          sx: spec.r[0] * 2 * sc * stretch, sy: 1, sz: spec.r[1] * 2 * sc,
        });
      }
    }
    if (owner == null) this.owner = null;
  }

  /** Warm pool a luminaire lays on the pavement, and the halo around the head itself. */
  luminaire(x, y, z, gy, color, intensity, range, dia, halo = 1.8, dir = null, base = null) {
    this.addSource(x, y, z, color, intensity, range);
    this.add('halo', { x, y, z, yaw: 0, s: halo });
    // The pool is laid as three overlapping discs strung along the road rather than one big quad:
    // a single 24 m quad is flat, so on any crest or dip it sinks under the carriageway and the
    // depth test slices it off in a hard straight line across the street.
    const n = dir ? 3 : 1;
    const d = dia * (dir ? 0.66 : 1);
    const step = dia * 0.30;
    for (let i = 0; i < n; i++) {
      const k = n === 1 ? 0 : i - 1;
      const px = x + (dir ? dir.x * k * step : 0);
      const pz = z + (dir ? dir.z * k * step : 0);
      this.add('lightpool', {
        x: px, y: this.paveY(px, pz, gy) + 0.09, z: pz, yaw: 0, s: 1, sx: d, sy: 1, sz: d,
      });
    }
    // and one on the footway at the pole base: the sidewalk stands ~20 cm proud of the carriageway,
    // so a pool laid at road height is depth-clipped exactly where pedestrians walk
    if (base) {
      const d2 = dia * 0.62;
      this.add('lightpool', {
        x: base.x, y: this.paveY(base.x, base.z, gy + 0.2) + 0.07, z: base.z,
        yaw: 0, s: 1, sx: d2, sy: 1, sz: d2,
      });
    }
  }

  /** A lantern on its post, facing `yaw`, with the light it throws. */
  lantern(x, y, z, yaw, rng, { reach = 20, power = 15 } = {}) {
    this.put('lantern_post', x, z, yaw, rng, { y });
    const lx = x + Math.sin(yaw) * 0.62, lz = z + Math.cos(yaw) * 0.62;
    this.luminaire(lx, y + this.assets.lampHeight, lz, y, _c.setHex(0xffa347).clone(), power, reach, 11, 0.9);
  }
  torch(x, y, z, rng) {
    this.put('torch', x, z, rng() * 6.283, rng, { y });
    this.luminaire(x, y + 2.35, z, y, _c.setHex(0xff7a2a).clone(), 18, 22, 12, 1.2);
  }

  /** Lanterns, stalls and cargo along one street. The middle of the road stays clear for hooves. */
  segment(seg, def) {
    if (!def) return;
    const rng = makeRng(hash2(this.world.seed, hashString('props:' + seg.id)));
    const L = seg.length;
    const s0 = Math.min(seg.trimA || 0, L), s1 = Math.max(s0, L - (seg.trimB || 0));
    if (s1 - s0 < 6) return;
    if (seg.type === 'path') { this.pathSegment(seg, def, rng); return; }

    const market = seg.type === 'avenue';
    let side = rng() < 0.5 ? -1 : 1;
    for (let s = s0 + 8 + rng() * 10; s < s1 - 5; s += 27 + rng() * 12) {
      side *= -1;
      const e = this.edge(seg, s, side);
      if (!e) continue;
      const p = this.inset(e, 0.35);
      this.lantern(p.x, e.y, p.z, this.faceRoad(e), rng);
    }
    if (s1 - s0 > 14 && rng() < 0.22) {
      const e = this.edge(seg, s0 + 1.2, side);
      if (e) { const p = this.inset(e, 0.4); this.put('fingerpost', p.x, p.z, rng() * 6.283, rng, { y: e.y }); }
    }
    for (const sd of [-1, 1]) {
      for (let s = s0 + 3 + rng() * 9; s < s1 - 3; s += (market ? 9 : 15) + rng() * (market ? 9 : 17)) {
        if (rng() > 0.85 * this.density) continue;
        const e = this.edge(seg, s, sd);
        if (!e) continue;
        const yaw = this.faceRoad(e), r = rng();
        const spot = (d) => this.inset(e, d);
        if (market && r < 0.42) {
          const p = spot(1.05);
          this.put('stall', p.x, p.z, yaw + (rng() - 0.5) * 0.12, rng, { y: e.y });
        } else if (r < 0.74) {
          const p = spot(0.42);
          this.cargo(p.x, p.z, yaw, rng, { n: 1 + ((rng() * (market ? 4 : 3)) | 0), y: e.y });
        } else if (r < 0.86) {
          const p = spot(0.50);
          this.put('plank_bench', p.x, p.z, yaw, rng, { y: e.y });
        } else if (r < 0.95) {
          const p = spot(0.80);
          this.put('handcart', p.x, p.z, this.alongRoad(e) + (rng() < 0.5 ? Math.PI : 0), rng, { y: e.y });
        } else {
          const p = spot(0.45);
          this.put('bucket', p.x, p.z, rng() * 6.283, rng, { y: e.y });
          this.put('rope_coil', p.x + e.tx * 0.8, p.z + e.tz * 0.8, rng() * 6.283, rng, { y: e.y });
        }
      }
    }
  }

  /** Boardwalks: lanterns, a bench to look at the sea from, palms and scrub on the verge. */
  pathSegment(seg, def, rng) {
    const L = seg.length;
    const s0 = Math.min(seg.trimA || 0, L), s1 = Math.max(s0, L - (seg.trimB || 0));
    if (s1 - s0 < 10) return;
    let i = 0;
    for (let s = s0 + 6 + rng() * 6; s < s1 - 5; s += 21, i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const e = this.edge(seg, s, side);
      if (!e) continue;
      const p = this.inset(e, -0.35);
      if (this.isWater(p.x, p.z)) continue;
      const y = Math.min(e.y + 0.25, Math.max(e.y - 0.5, this.groundY(p.x, p.z)));
      this.lantern(p.x, y, p.z, this.faceRoad(e), rng, { reach: 20, power: 12 });
      const near = (ds, sd, d) => {
        const b = this.edge(seg, s + ds, sd);
        if (!b) return null;
        const q = this.inset(b, -d);
        return this.isWater(q.x, q.z) || this.inBuilding(q.x, q.z, 1) ? null : { ...q, yaw: this.faceRoad(b) };
      };
      let q = rng() < 0.5 ? near(4, -side, 0.7) : null;
      if (q) this.put('plank_bench', q.x, q.z, q.yaw, rng);
      q = rng() < 0.4 ? near(8, -side, 0.9) : null;
      if (q) this.cargo(q.x, q.z, q.yaw, rng, { n: 1 + ((rng() * 3) | 0) });
      for (let k = 0; k < 2; k++) {
        q = rng() < 0.55 ? near((rng() - 0.5) * 14, rng() < 0.5 ? 1 : -1, 2.0 + rng() * 3.6) : null;
        if (!q) continue;
        if (rng() < 0.72) this.palm(q.x, q.z, rng);
        else {
          const id = rng() < 0.45 ? 'tree_small' : rng() < 0.5 ? 'tree_broad' : 'tree_broad_b';
          this.add(id, { x: q.x, y: this.groundY(q.x, q.z) - 0.05, z: q.z, yaw: rng() * 6.28, s: 0.85 + rng() * 0.4, tint: this.crownTint(rng, this.crownSpecies(id)) });
        }
      }
      for (let k = 0; k < 4; k++) {
        q = rng() < 0.6 ? near((rng() - 0.5) * 16, rng() < 0.5 ? 1 : -1, 1.3 + rng() * 2.6) : null;
        if (q) this.shrub(q.x, q.z, rng);
      }
    }
  }

  shrub(x, z, rng, s = 0.85 + rng() * 0.5) {
    this.add(rng() < 0.5 ? 'bush_a' : 'bush_b', { x, y: this.groundY(x, z) - 0.05, z, yaw: rng() * 6.28, s, tint: this.leafTint(rng) });
  }

  /* ----------------------------------------------------------------- lots */

  /** Driftwood fences, sheds and clutter on the lots that carry a building. */
  lots() {
    const zones = this.world.zones;
    const lots = zones && zones.api && typeof zones.api.lotsFor === 'function' ? zones.api.lotsFor() : (zones && zones.lots) || [];
    if (!lots || !lots.length) return;
    const seen = new Set();
    const STEP = 2.2;      // fence piece length (the geometry is 2 m and is stretched to fit)
    for (const lot of lots) {
      if (!lot.front || !lot.buildingId) continue;
      const rng = makeRng(hash2(this.world.seed, hashString('propsl:' + lot.id)));
      const fence = FENCED[lot.type], roll = rng(), style = fence && roll < fence[0] ? fence[1] : null;
      if (style) {
        // the two sides and the rear, bend and all (never the frontage)
        const { front, back } = lot, n1 = back.length - 1;
        const runs = [[front[0], back[0]], [front[n1], back[n1]], ...back.slice(1).map((p, i) => [back[i], p])];
        for (const [p0, p1] of runs) {
          const x0 = p0.x, z0 = p0.z, x1 = p1.x, z1 = p1.z;
          const len = Math.hypot(x1 - x0, z1 - z0);
          if (len < 1.2) continue;
          const n = Math.max(1, Math.round(len / STEP));
          const yaw = Math.atan2(x1 - x0, z1 - z0) - Math.PI / 2;  // local +X runs along the edge
          const wood = this.boards(rng);
          for (let k = 0; k < n; k++) {
            const t = (k + 0.5) / n;
            const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
            const key = `${Math.round(x * 0.7)}:${Math.round(z * 0.7)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (rng() < 0.06 || this.isWater(x, z) || this.inBuilding(x, z, 0.55)) continue;    // a gap where it fell down
            this.add(style === 'fence_drift' && rng() < 0.5 ? 'fence_drift_b' : style, {
              x, y: this.groundY(x, z) - 0.05, z, yaw, s: 1, sx: (len / n) / 2.0, sy: 0.88 + rng() * 0.24, tint: wood,
            });
            // weeds bank up along a boundary
            if (k % 2 === 0 && rng() < 0.55) {
              this.ground.clump(x + Math.cos(yaw) * 0.55, z - Math.sin(yaw) * 0.55, 1 + ((rng() * 2.2) | 0), 0.4, rng, {});
            }
          }
        }
      }
      this.lotDressing(lot, rng);
    }
  }

  /**
   * What the people of the plot leave outside: boards to the front door and a rain butt by the wall for a
   * cottage, casks and a barrow for a tavern or shop, spars, anchors and cordage for a yard.
   */
  lotDressing(lot, rng) {
    const f = lot.frontage;
    if (!f) return;
    const b = this.byLot && this.byLot.get(lot.id);
    const yawOut = Math.atan2(-f.nx, -f.nz);                  // back to the wall, facing the street
    // lot-local frame: `along` runs across the frontage, `depth` runs into the plot
    const at = (along, depth) => ({
      x: f.x + (-f.nz) * along + f.nx * depth,
      z: f.z + (f.nx) * along + f.nz * depth,
    });
    const free = (p, pad = 0.4) => !this.isWater(p.x, p.z) && !this.inBuilding(p.x, p.z, pad);
    const ok = (x, z) => free({ x, z }, 0.35);
    const try_ = (id, along, depth, yaw, pad = 0.6, opts) => {
      const p = at(along, depth);
      if (free(p, pad)) this.put(id, p.x, p.z, yaw, rng, opts);
    };
    const edgeX = lot.w * 0.5 - 1.3;

    if (lot.type === 'fishing') {
      const side = rng() < 0.5 ? -1 : 1;
      try_('rope_coil', side * edgeX * 0.8, 1.2 + rng() * 2, rng() * 6.28, 0.4);
      if (rng() < 0.7) try_('barrel', -side * edgeX, 0.9, rng() * 6.28, 0.3);
      if (rng() < 0.6) try_('basket', -side * (edgeX - 0.8), 1.1, rng() * 6.28, 0.3);
      if (rng() < 0.3) try_('anchor', side * edgeX, lot.d * 0.6, yawOut);
      return;
    }
    const zone = zoneOf(lot.type);
    if (zone === 'workshops' || zone === 'waterfront') {
      const timber = lot.type === 'craft' ? 1 : lot.type === 'wharf' ? 0.5 : 0.15, casks = lot.type === 'craft' ? 2 : 4;
      for (let k = 0; k < casks; k++) {
        const p = at((rng() - 0.5) * 2 * edgeX, 0.9 + rng() * (lot.d - 2.2));
        if (free(p, 0.8)) this.cargo(p.x, p.z, yawOut, rng, { n: 2 + ((rng() * 3) | 0), ok });
      }
      const side = rng() < 0.5 ? -1 : 1;
      if (rng() < timber) try_('timber_stack', side * edgeX, lot.d * (0.3 + rng() * 0.5), yawOut, 1.1);
      if (rng() < (lot.type === 'wharf' ? 0.6 : 0.15)) try_('anchor', -side * edgeX, 1.4 + rng() * 2, yawOut);
      if (rng() < 0.5) try_('rope_coil', -side * (edgeX - 0.6), 1.0, rng() * 6.28);
      return;
    }
    if (zone !== 'homes') {
      const side = rng() < 0.5 ? -1 : 1;
      if (rng() < 0.70) { const p = at(side * (lot.w * 0.5 - 1.8), 0.55); if (free(p, 0.2)) this.cargo(p.x, p.z, yawOut, rng, { n: 2 + ((rng() * 3) | 0), ok: (x, z) => free({ x, z }, 0.1) }); }
      if (rng() < 0.40) try_('plank_bench', -side * (lot.w * 0.5 - 2.0), 0.45, yawOut, 0.2);
      if (rng() < 0.25) try_('handcart', side * edgeX, lot.d - 2.2, yawOut + rng(), 1.0);
      if (rng() < 0.06) try_('chest', -side * edgeX * 0.6, 0.7, yawOut, 0.2);
      if (rng() < 0.5) { const p = at(-side * edgeX, lot.d - 1.4); if (free(p, 0.5)) this.cargo(p.x, p.z, yawOut, rng, { n: 3, ok }); }
      return;
    }
    if (!b) return;

    // where the house sits in the plot, measured from the frontage
    const dc = (b.x - f.x) * f.nx + (b.z - f.z) * f.nz;
    const ac = (b.x - f.x) * (-f.nz) + (b.z - f.z) * (f.nx);
    const stop = dc - b.hd - 0.15;
    const lat = stop > 1.4 ? ac + (rng() - 0.5) * Math.min(2.0, b.hw * 1.2) : ac;

    // --- duckboards from the lane to the front door
    if (stop > 1.4) {
      const n = Math.max(2, Math.round(stop / 1.05)), wood = this.boards(rng);
      for (let i = 0; i < n; i++) {
        const p = at(lat + (rng() - 0.5) * 0.16, 0.3 + (stop - 0.3) * ((i + 0.5) / n));
        if (this.isWater(p.x, p.z)) continue;
        this.add('duckboard', { x: p.x, y: this.groundY(p.x, p.z) + 0.01, z: p.z, yaw: yawOut + (rng() - 0.5) * 0.12, s: 1, sx: 1.1, sz: (stop - 0.3) / n, tint: wood });
        this.markPaved(p.x, p.z, 0.59, (stop - 0.3) / n * 0.5, yawOut);
      }
    }

    // --- a dug bed against the wall, on the wider side of the boards
    if (stop > 0.9 && rng() < 0.45) {
      const sgn = lat > ac ? -1 : 1;
      const along = ac + sgn * (b.hw * 0.55 + 0.3), depth = Math.max(0.7, stop - 0.55);
      const p = at(along, depth);
      if (free(p, 0.05)) {
        const w = clamp(b.hw * 1.1, 1.2, 3.2);
        this.add('bed', { x: p.x, y: this.groundY(p.x, p.z) + 0.035, z: p.z, yaw: yawOut, s: 1, sx: w * 2, sy: 1, sz: 1.25 });
        for (let k = 0; k < 5; k++) {
          const q = at(along + (rng() - 0.5) * w * 1.7, depth + (rng() - 0.5) * 0.85);
          if (!free(q, 0.05)) continue;
          const t = 0.66 + rng() * 0.4;
          this.add(rng() < 0.4 ? 'tuft_flower' : 'tuft_b', {
            x: q.x, y: this.groundY(q.x, q.z) - 0.02, z: q.z, yaw: rng() * 6.28,
            s: 0.8 + rng() * 0.5, tint: [t * 1.04, t, t * 0.94],
          });
        }
      }
    }

    // --- rain butt and bucket at the corner of the house
    const side = rng() < 0.5 ? -1 : 1;
    if (rng() < 0.7) {
      try_('barrel', ac + side * (b.hw - 0.4), stop - 0.35, rng() * 6.28, 0.05);
      if (rng() < 0.6) try_('bucket', ac + side * (b.hw - 1.15), stop - 0.30, rng() * 6.28, 0.05);
    }
    if (rng() < 0.30) try_('plank_bench', lat - side * 1.9, stop - 0.35, yawOut, 0.05);

    // --- the yard behind: hens, nets, firewood, a palm for shade
    const rear = dc + b.hd, deep = lot.depth * lot.cellSize - rear;
    if (deep > 2.6) {
      const yard = () => rear + 1.2 + rng() * (deep - 2.2);
      if (rng() < 0.34) try_('coop', ac - side * edgeX * 0.7, yard(), yawOut + Math.PI + (rng() - 0.5) * 0.6, 1.0, { s: 0.92 });
      if (rng() < 0.18) try_('net_rack', ac + side * edgeX * 0.3, yard(), yawOut + (rng() - 0.5), 1.2);
      if (rng() < 0.40) { const p = at(ac + side * edgeX * 0.8, yard()); if (free(p, 0.7)) this.cargo(p.x, p.z, yawOut, rng, { n: 2, ok }); }
      if (rng() < 0.46) { const p = at(ac + (rng() - 0.5) * 2 * edgeX, yard()); if (free(p, 1.2)) this.palm(p.x, p.z, rng); }
    }
    for (let k = 0; k < 2; k++) {
      if (rng() > 0.45) continue;
      const p = at((rng() - 0.5) * (lot.w - 2.4), 1.6 + rng() * Math.max(0.5, lot.d - 3));
      if (free(p, 0.6)) this.shrub(p.x, p.z, rng, 0.7 + rng() * 0.4);
    }
  }

  /* ------------------------------------------------------------- foreshore */

  /**
   * The strip of sand and shingle the town backs onto: boats hauled up, nets and fish drying, torches,
   * a pot over a fire, and now and then a pair of guns looking out to sea under the black flag.
   */
  foreshore() {
    const T = this.world.terrain, roads = this.world.roads;
    if (!T || !T.isWater || T.waterLevel == null || !roads.segments.size) return;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const seg of roads.segments.values()) for (const t of [0, 0.5, 1]) {
      const e = roads.api.sampleEdge(seg.id, t, 1);
      if (!e) continue;
      x0 = Math.min(x0, e.x); x1 = Math.max(x1, e.x); z0 = Math.min(z0, e.z); z1 = Math.max(z1, e.z);
    }
    const CELL = 8.5, REACH = 130, lim = (T.size || 2048) / 2 - 10;
    const lo = (v) => Math.floor(Math.max(-lim, v - REACH) / CELL), hi = (v) => Math.ceil(Math.min(lim, v + REACH) / CELL);
    const onRoad = roads.api.isOnRoad || (() => false);
    const wl = T.waterLevel;
    for (let i = lo(x0); i <= hi(x1); i++) for (let j = lo(z0); j <= hi(z1); j++) {
      const rng = makeRng(hash2(this.world.seed ^ 0x5ea, ((i + 4096) << 13) | (j + 4096)));
      const x = (i + 0.2 + rng() * 0.6) * CELL, z = (j + 0.2 + rng() * 0.6) * CELL;
      const h = this.groundY(x, z);
      if (h < wl + 0.45 || h > wl + 3.4 || rng() > 0.46 * this.density) continue;
      const gx = this.groundY(x + 5, z) - this.groundY(x - 5, z), gz = this.groundY(x, z + 5) - this.groundY(x, z - 5);
      const g = Math.hypot(gx, gz);
      if (g < 0.35 || g > 3.6) continue;                                  // flat inland ground, or a cliff
      const sx = -gx / g, sz = -gz / g;
      if (!this.isWater(x + sx * 26, z + sz * 26)) continue;              // downhill has to end in the sea
      if (onRoad(x, z) || onRoad(x + 2, z + 2) || onRoad(x - 2, z - 2) || this.inBuilding(x, z, 2.2) || this.world.land.at(x, z)) continue;
      const sea = Math.atan2(sx, sz), r = rng();
      if (r < 0.30) this.put('rowboat', x, z, sea + (rng() - 0.5) * 0.9 + (rng() < 0.2 ? Math.PI : 0), rng);
      else if (r < 0.42) this.put('net_rack', x, z, sea + (rng() - 0.5) * 0.8, rng);
      else if (r < 0.50) this.put('fish_rack', x, z, sea + (rng() - 0.5) * 0.8, rng);
      else if (r < 0.62) this.cargo(x, z, sea, rng, { n: 2 + ((rng() * 3) | 0) });
      else if (r < 0.71) this.torch(x, h, z, rng);
      else if (r < 0.75) this.put('cookfire', x, z, 0, rng);
      else if (r < 0.80) this.put('timber_stack', x, z, sea + 1.57, rng);
      else if (r < 0.85) this.put('anchor', x, z, sea, rng);
      else if (r < 0.88 && h > wl + 1.2) {
        for (const k of [-1.6, 1.6]) this.put('cannon', x + sz * k, z - sx * k, sea + (rng() - 0.5) * 0.08, rng);
        this.put('shot', x - sx * 1.6, z - sz * 1.6, sea, rng);
        this.put('black_flag', x - sx * 3.0, z - sz * 3.0, sea + 1.2, rng);
      } else if (r < 0.96) this.palm(x, z, rng);
      else this.add('rock_small', { x, y: h - 0.03, z, yaw: rng() * 6.28, s: 1.2 + rng() * 1.6 });
    }
  }
}
