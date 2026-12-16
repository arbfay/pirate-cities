/** Seeded decoration for streets, park footpaths and private courtyards. */
import * as THREE from 'three';
import { makeRng, hash2, hashString } from '../../shared/random.js';
import { clamp } from '../../shared/math.js';
import { GroundCover } from './PropGround.js';

/** Share of the lot a built mass actually covers, per zone type (see indexBuildings). */
const FOOTPRINT = {
  'res-low': [0.58, 0.52], 'res-high': [0.80, 0.72], 'com-low': [0.86, 0.80],
  'com-high': [0.90, 0.86], office: [0.88, 0.84], ind: [0.90, 0.86], default: [0.82, 0.78],
};
/**
 * Ground contact occlusion per kind: `r` = [half-width, half-depth] in metres of the darkening
 * ellipse, `rot` = turn it with the instance (cars, benches, hedges), `every` = decal only every
 * Nth item where a kind comes in long runs. This is the AO the shadow cascades cannot resolve —
 * without it every prop reads as pasted onto the ground.
 */
const CONTACT = {
  tree_broad: { r: [1.55, 1.55] }, tree_broad_b: { r: [1.55, 1.55] },
  tree_upright: { r: [1.30, 1.30] }, tree_upright_b: { r: [1.30, 1.30] }, tree_small: { r: [1.15, 1.15] },
  tree_conifer: { r: [1.25, 1.25] },
  bush_a: { r: [0.72, 0.72] }, bush_b: { r: [0.82, 0.82] },
  hedge: { r: [0.95, 0.60], rot: true, every: 2 },
  fence_picket: { r: [1.15, 0.26], rot: true, every: 3 },
  fence_chain: { r: [1.15, 0.24], rot: true, every: 3 },
  bench: { r: [1.15, 0.60], rot: true },
  bin: { r: [0.42, 0.42] }, bin_rust: { r: [0.42, 0.42] },
  hydrant: { r: [0.36, 0.36] }, hydrant_aged: { r: [0.36, 0.36] },
  planter: { r: [0.88, 0.60], rot: true },
  news_box: { r: [0.46, 0.40], rot: true },
  cycle_stand: { r: [0.34, 0.28], rot: true },
  bollard: { r: [0.26, 0.26] },
  sign_post: { r: [0.30, 0.30] },
  traffic_light: { r: [0.42, 0.42] }, traffic_light_mast: { r: [0.56, 0.56] },
  lamp_classic: { r: [0.48, 0.48] },
  bus_shelter: { r: [2.35, 1.05], rot: true },
  mailbox: { r: [0.28, 0.28] },
  wheelie_bin: { r: [0.44, 0.40], rot: true },
  utility_box: { r: [0.58, 0.38], rot: true },
  a_board: { r: [0.44, 0.40], rot: true },
  garden_shed: { r: [1.30, 1.05], rot: true },
  rock_small: { r: [0.34, 0.34] },
};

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
    this.paved = new Set();          // 0.9 m grid cells covered by a slab / driveway apron
    this.buildings = [];             // { x, z, hw, hd, c, s } footprint rects for collision tests
    this.ground = new GroundCover(this);
  }

  add(kindId, item) {
    const kind = this.assets.kinds.get(kindId);
    if (!kind) return;
    if (item.s === undefined) item.s = 1;
    kind.items.push(item);
    this.counts[kindId] = (this.counts[kindId] || 0) + 1;
  }

  /** A warm luminaire the renderer may put a real PointLight on. */
  addSource(x, y, z, color, intensity, range) {
    this.sources.push({ x, y, z, color, intensity, range });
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
  crownSpecies(id) { return id === 'tree_conifer' ? 'conifer' : id === 'tree_small' ? 'blossom' : 'broad'; }

  /** Yaw whose local +Z points at the carriageway. */
  faceRoad(e) { return Math.atan2(-e.nx, -e.nz); }
  /** Yaw whose local +Z runs along the road (in the direction of travel on this side). */
  alongRoad(e) { return Math.atan2(e.tx, e.tz); }

  /**
   * Rebuild the building footprint index used to keep hedges, shrubs and driveways out of walls.
   * `world.buildings.list` reports the *lot* extent in `w`/`d`, not the built mass, so the mass is
   * approximated per zone type (houses cover about half their plot, towers nearly all of it).
   */
  indexBuildings() {
    this.buildings.length = 0;
    const list = (this.world.buildings && this.world.buildings.list) || [];
    for (const b of list) {
      if (!b || b.w == null) continue;
      const f = FOOTPRINT[b.type] || FOOTPRINT.default;
      const yaw = b.yaw || 0;
      this.buildings.push({
        x: b.x, z: b.z, hw: b.w * 0.5 * f[0], hd: b.d * 0.5 * f[1],
        c: Math.cos(yaw), s: -Math.sin(yaw), lotId: b.lotId,
        lotHw: b.w * 0.5, lotHd: b.d * 0.5, frac: f,
      });
    }
    this.byLot = new Map();
    for (const b of this.buildings) if (b.lotId != null) this.byLot.set(b.lotId, b);
  }

  /** True when (x,z) falls inside any building footprint grown by `pad` metres. */
  inBuilding(x, z, pad = 0.35) {
    for (const b of this.buildings) {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) + Math.abs(dz) > b.hw + b.hd + pad + 2) continue;
      const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      if (Math.abs(lx) <= b.hw + pad && Math.abs(lz) <= b.hd + pad) return true;
    }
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
    this.ground.run(density);
    this.contacts();
    return this.counts;
  }

  /**
   * Mark an oriented rectangle of hard paving so ground cover never sprouts through it. The p4
   * critic found shrub clumps standing mid-apron on grey paving with no bed and no soil; the yard
   * scatter only tested `roads.api.isOnRoad`, which knows nothing about the slabs and driveway
   * aprons this file lays itself. Rasterised into a 0.9 m grid so the lookup is O(1) per clump.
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

  /** Is (x,z) on a slab, front path or driveway apron this module laid? */
  isPaved(x, z) { return this.paved.has(paveKey(x, z)); }

  /**
   * One ground-occlusion decal under every prop that stands on the ground. Runs last so it sees the
   * final placement list — a prop added anywhere in this file is grounded automatically.
   */
  contacts() {
    for (const id in CONTACT) {
      const kind = this.assets.kinds.get(id);
      if (!kind || !kind.items.length) continue;
      const spec = CONTACT[id];
      const every = spec.every || 1;
      for (let i = 0; i < kind.items.length; i += every) {
        const it = kind.items[i];
        const sc = it.s || 1;
        const stretch = spec.rot ? (it.sx || 1) : 1;      // a stretched hedge piece gets a stretched shadow
        this.add('contact', {
          x: it.x, y: it.y + 0.03, z: it.z, yaw: spec.rot ? it.yaw : 0, s: 1,
          sx: spec.r[0] * 2 * sc * stretch, sy: 1, sz: spec.r[1] * 2 * sc,
        });
      }
    }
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

  /** Street furniture along one segment. */
  segment(seg, def) {
    if (!def) return;
    const rng = makeRng(hash2(this.world.seed, hashString('props:' + seg.id)));
    const L = seg.length;
    const s0 = Math.min(seg.trimA || 0, L), s1 = Math.max(s0, L - (seg.trimB || 0));
    const usable = s1 - s0;
    if (usable < 6) return;
    if (seg.type === 'path') { this.pathSegment(seg, def, rng); return; }

    // Leave the carriageway open. A few lanterns and benches sit on the outer footway.
    const lampH = this.assets.modelSizes.lamp_classic?.[1] || 4.2;
    let side = rng() < 0.5 ? -1 : 1;
    for (let s = s0 + 8 + rng() * 10; s < s1 - 5; s += 31 + rng() * 12) {
      side *= -1;
      const e = this.edge(seg, s, side);
      if (!e) continue;
      const p = this.inset(e, 0.68);
      this.add('lamp_classic', { ...p, y: e.y, yaw: this.faceRoad(e), s: 0.83 });
      this.luminaire(p.x, e.y + lampH * 0.77, p.z, e.y, _c.setHex(0xffb85b).clone(), 7, 14, 9, 0.85);
      if (rng() < 0.45 * this.density) {
        const b = this.edge(seg, s + 3, side);
        if (b) this.add('bench', { ...this.inset(b, 0.8), y: b.y, yaw: this.faceRoad(b), s: 1 });
      }
    }
  }

  /** Park paths: classic lamps, benches, bins and shrubs along the verge. */
  pathSegment(seg, def, rng) {
    const L = seg.length;
    const s0 = Math.min(seg.trimA || 0, L), s1 = Math.max(s0, L - (seg.trimB || 0));
    if (s1 - s0 < 10) return;
    const lampH = (this.assets.modelSizes.lamp_classic && this.assets.modelSizes.lamp_classic[1]) || 4.2;
    let i = 0;
    for (let s = s0 + 6 + rng() * 6; s < s1 - 5; s += 21, i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const e = this.edge(seg, s, side);
      if (!e) continue;
      const p = this.inset(e, -0.6);
      if (this.isWater(p.x, p.z)) continue;
      const y = Math.min(e.y + 0.25, Math.max(e.y - 0.5, this.groundY(p.x, p.z)));
      this.add('lamp_classic', { x: p.x, y, z: p.z, yaw: rng() * 6.28, s: 1 });
      this.luminaire(p.x, y + lampH * 0.93, p.z, y, _c.setHex(0xffc98a).clone(), 10, 21, 13, 1.3);
      if (rng() < 0.55) {
        const b = this.edge(seg, s + 4, -side);
        if (b) {
          const q = this.inset(b, -0.85);
          this.add('bench', { x: q.x, y: this.groundY(q.x, q.z), z: q.z, yaw: this.faceRoad(b), s: 1 });
          if (rng() < 0.5) {
            const r2 = this.edge(seg, s + 6.2, -side);
            if (r2) {
              const q2 = this.inset(r2, -0.8);
              this.add(rng() < 0.7 ? 'bin' : 'bin_rust', { x: q2.x, y: this.groundY(q2.x, q2.z), z: q2.z, yaw: rng() * 6.28, s: 1 });
            }
          }
        }
      }
      // shade trees set back from the path, then shrubs filling the verge
      if (rng() < 0.62) {
        const b = this.edge(seg, s + (rng() - 0.5) * 12, rng() < 0.5 ? 1 : -1);
        if (b) {
          const q = this.inset(b, -2.4 - rng() * 3.4);
          if (!this.isWater(q.x, q.z) && !this.inBuilding(q.x, q.z, 2)) {
            const r = rng();
            const id = r < 0.30 ? 'tree_broad' : r < 0.52 ? 'tree_broad_b' : r < 0.66 ? 'tree_upright'
              : r < 0.78 ? 'tree_small' : 'tree_conifer';
            this.add(id, {
              x: q.x, y: this.groundY(q.x, q.z) - 0.05, z: q.z, yaw: rng() * 6.28, s: 0.9 + rng() * 0.45,
              tint: this.crownTint(rng, this.crownSpecies(id)),
            });
          }
        }
      }
      for (let k = 0; k < 4; k++) {
        if (rng() > 0.62) continue;
        const b = this.edge(seg, s + (rng() - 0.5) * 16, rng() < 0.5 ? 1 : -1);
        if (!b) continue;
        const q = this.inset(b, -1.3 - rng() * 2.6);
        if (this.isWater(q.x, q.z) || this.inBuilding(q.x, q.z, 1)) continue;
        this.add(rng() < 0.5 ? 'bush_a' : 'bush_b', { x: q.x, y: this.groundY(q.x, q.z) - 0.05, z: q.z, yaw: rng() * 6.28, s: 0.85 + rng() * 0.55, tint: this.leafTint(rng) });
      }
    }
  }

  /* ----------------------------------------------------------------- lots */

  /** Hedges, fences, garden shrubs on the lots that carry a building. */
  lots() {
    const zones = this.world.zones;
    const lots = zones && zones.api && typeof zones.api.lotsFor === 'function' ? zones.api.lotsFor() : (zones && zones.lots) || [];
    if (!lots || !lots.length) return;
    const seen = new Set();
    const STEP = 2.6;      // hedge/fence piece length (the geometry is 2 m and is stretched to fit)
    for (const lot of lots) {
      if (!lot.corners || !lot.buildingId) continue;
      const rng = makeRng(hash2(this.world.seed, hashString('propsl:' + lot.id)));
      const style = lot.type === 'ind' ? 'fence_chain'
        : lot.type === 'res-low' ? (Math.abs(hashString(lot.id)) % 3 === 0 ? 'fence_picket' : 'hedge')
          : lot.type === 'res-high' ? 'hedge' : null;
      if (style && (style === 'fence_chain' || rng() < 0.66)) {
        const c = lot.corners;                       // [f0 f1 b1 b0] going around the lot
        const edges = [[2, 3], [3, 0], [1, 2]];      // rear + the two sides (never the frontage)
        for (const [i, j] of edges) {
          const x0 = c[i * 2], z0 = c[i * 2 + 1], x1 = c[j * 2], z1 = c[j * 2 + 1];
          const len = Math.hypot(x1 - x0, z1 - z0);
          if (len < 1.2) continue;
          const n = Math.max(1, Math.round(len / STEP));
          const yaw = Math.atan2(x1 - x0, z1 - z0) - Math.PI / 2;  // local +X runs along the edge
          for (let k = 0; k < n; k++) {
            const t = (k + 0.5) / n;
            const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
            const key = `${Math.round(x * 0.7)}:${Math.round(z * 0.7)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (this.isWater(x, z) || this.inBuilding(x, z, 0.55)) continue;
            const y = this.groundY(x, z);
            const sx = (len / n) / 2.0;
            this.add(style, {
              x, y: y - 0.05, z, yaw, s: 1, sx, sz: 1,
              sy: style === 'hedge' ? 0.92 + rng() * 0.26 : 1,
              tint: style === 'hedge' ? this.leafTint(rng) : undefined,
            });
            // weeds bank up along a boundary — the detail that stops a fence line reading as a decal
            if (k % 2 === 0 && rng() < 0.55) {
              const ox = Math.cos(yaw) * 0.55, oz = -Math.sin(yaw) * 0.55;
              this.ground.clump(x + ox, z + oz, 1 + ((rng() * 2.2) | 0), 0.4, rng, {});
            }
          }
        }
      }
      this.lotDressing(lot, rng, style);
      // a couple of shrubs in the front garden
      if ((lot.type === 'res-low' || lot.type === 'res-high') && lot.frontage && rng() < 0.8) {
        const f = lot.frontage;
        for (let k = 0; k < 3; k++) {
          const along = (rng() - 0.5) * (lot.w - 2.4);
          const depth = 2.0 + rng() * 2.6;
          const x = f.x + (-f.nz) * along + f.nx * depth;
          const z = f.z + f.nx * along + f.nz * depth;
          if (this.isWater(x, z) || this.inBuilding(x, z, 0.6)) continue;
          this.add(rng() < 0.5 ? 'bush_a' : 'bush_b', { x, y: this.groundY(x, z) - 0.04, z, yaw: rng() * 6.28, s: 0.8 + rng() * 0.45, tint: this.leafTint(rng) });
        }
      }
    }
  }

  /**
   * Lot dressing — the difference between a house on a lawn and a house someone lives in:
   * a paved front path to the door, a planting bed against the facade, a mailbox at the boundary,
   * wheelie bins down the side, a shed in the back garden, and a clipped front hedge with a gap
   * where the path crosses it. Commercial frontages get an A-board and planters instead.
   */
  lotDressing(lot, rng, style) {
    const f = lot.frontage;
    if (!f) return;
    const b = this.byLot && this.byLot.get(lot.id);
    const res = lot.type === 'res-low' || lot.type === 'res-high';
    const com = lot.type === 'com-low' || lot.type === 'com-high' || lot.type === 'office';
    const yawIn = Math.atan2(f.nx, f.nz);
    // lot-local frame: `along` runs across the frontage, `depth` runs into the plot
    const at = (along, depth) => ({
      x: f.x + (-f.nz) * along + f.nx * depth,
      z: f.z + (f.nx) * along + f.nz * depth,
    });
    const free = (p, pad = 0.4) => !this.isWater(p.x, p.z) && !this.inBuilding(p.x, p.z, pad);

    if (com) {
      // shopfront clutter, right where a pedestrian would meet it
      if (rng() < 0.55) {
        const p = at((rng() - 0.5) * Math.max(1.5, lot.w - 3.0), 0.45);
        if (free(p, 0.2)) this.add('a_board', { x: p.x, y: this.groundY(p.x, p.z), z: p.z, yaw: yawIn + (rng() - 0.5) * 0.6, s: 1 });
      }
      for (let k = 0; k < 2; k++) {
        if (rng() > 0.5) continue;
        const p = at((k ? 1 : -1) * (lot.w * 0.5 - 1.1), 0.7 + rng() * 0.5);
        if (!free(p, 0.2)) continue;
        const y = this.groundY(p.x, p.z);
        this.add('planter', { x: p.x, y, z: p.z, yaw: yawIn, s: 1 });
      }
      return;
    }
    if (!res || !b) return;

    // where the house sits in the plot, measured from the frontage
    const dc = (b.x - f.x) * f.nx + (b.z - f.z) * f.nz;
    const ac = (b.x - f.x) * (-f.nz) + (b.z - f.z) * (f.nx);
    const stop = dc - b.hd - 0.15;
    let lat = ac + (rng() - 0.5) * Math.min(2.0, b.hw * 1.2);

    // --- front path: slabs from the boundary to the front door
    if (stop > 1.4) {
      const n = Math.max(2, Math.round(stop / 1.15));
      for (let i = 0; i < n; i++) {
        const depth = 0.3 + (stop - 0.3) * ((i + 0.5) / n);
        const p = at(lat, depth);
        if (this.isWater(p.x, p.z)) continue;
        const sz = (stop - 0.3) / n + 0.06;
        this.add('slab', {
          x: p.x, y: this.groundY(p.x, p.z) + 0.035, z: p.z, yaw: yawIn, s: 1,
          sx: 1.18, sy: 1, sz,
        });
        this.markPaved(p.x, p.z, 0.59, sz * 0.5, yawIn);
      }
      // mailbox at the boundary, beside the path
      if (rng() < 0.72) {
        const p = at(lat + (rng() < 0.5 ? -1 : 1) * (0.85 + rng() * 0.4), 0.45);
        if (free(p, 0.3)) this.add('mailbox', { x: p.x, y: this.groundY(p.x, p.z), z: p.z, yaw: yawIn + (rng() - 0.5) * 0.3, s: 0.9 + rng() * 0.2 });
      }
    } else lat = ac;

    // --- planting bed against the facade, on the wider side of the path
    if (stop > 0.9 && rng() < 0.8) {
      const sgn = lat > ac ? -1 : 1;
      const along = ac + sgn * (b.hw * 0.55 + 0.3);
      const depth = Math.max(0.7, stop - 0.55);
      const p = at(along, depth);
      if (free(p, 0.05)) {
        const w = clamp(b.hw * 1.1, 1.2, 3.2);
        this.add('bed', { x: p.x, y: this.groundY(p.x, p.z) + 0.035, z: p.z, yaw: yawIn, s: 1, sx: w * 2, sy: 1, sz: 1.25 });
        for (let k = 0; k < 5; k++) {
          const q = at(along + (rng() - 0.5) * w * 1.7, depth + (rng() - 0.5) * 0.85);
          if (!free(q, 0.05)) continue;
          const t = 0.66 + rng() * 0.4;
          this.add(rng() < 0.62 ? 'tuft_flower' : 'tuft_a', {
            x: q.x, y: this.groundY(q.x, q.z) - 0.02, z: q.z, yaw: rng() * 6.28,
            s: 0.8 + rng() * 0.5, tint: [t * 1.04, t, t * 0.94],
          });
        }
        if (rng() < 0.5) {
          const q = at(along + (rng() - 0.5) * w, depth - 0.1);
          if (free(q, 0.05)) this.add(rng() < 0.5 ? 'bush_a' : 'bush_b', { x: q.x, y: this.groundY(q.x, q.z) - 0.04, z: q.z, yaw: rng() * 6.28, s: 0.7 + rng() * 0.4, tint: this.leafTint(rng) });
        }
      }
    }

    // --- wheelie bins down the side of the house
    const binSide = rng() < 0.5 ? -1 : 1;
    if (rng() < 0.68 && lot.w * 0.5 - b.hw > 1.1) {
      const nb = 1 + (rng() < 0.45 ? 1 : 0);
      for (let k = 0; k < nb; k++) {
        const p = at(ac + binSide * (b.hw + 0.55 + k * 0.7), Math.max(0.9, dc - b.hd * 0.4));
        if (!free(p, 0.25)) continue;
        this.add('wheelie_bin', { x: p.x, y: this.groundY(p.x, p.z), z: p.z, yaw: yawIn + (rng() - 0.5) * 0.5, s: 1 });
      }
    }

    // --- garden shed at the back
    if (lot.type === 'res-low' && lot.d > 19 && lot.w > 12 && rng() < 0.3) {
      const p = at(ac - binSide * (lot.w * 0.5 - 1.5), lot.d - 2.4);
      if (free(p, 0.6)) this.add('garden_shed', { x: p.x, y: this.groundY(p.x, p.z), z: p.z, yaw: yawIn + (rng() - 0.5) * 0.4, s: 0.9 + rng() * 0.2 });
    }

    // --- clipped front hedge with a gap for the path
    if (style === 'hedge' && lot.corners && rng() < 0.62) {
      const c = lot.corners;
      const x0 = c[0], z0 = c[1], x1 = c[2], z1 = c[3];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len > 3.0) {
        const n = Math.max(2, Math.round(len / 2.6));
        const yaw = Math.atan2(x1 - x0, z1 - z0) - Math.PI / 2;
        const gap = at(lat, 0);
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
          if (Math.hypot(x - gap.x, z - gap.z) < 1.35) continue;
          if (this.isWater(x, z) || this.inBuilding(x, z, 0.55)) continue;
          this.add('hedge', {
            x, y: this.groundY(x, z) - 0.05, z, yaw, s: 1,
            sx: (len / n) / 2.0, sy: 0.74 + rng() * 0.2, sz: 0.9, tint: this.leafTint(rng),
          });
        }
      }
    }
  }
}
