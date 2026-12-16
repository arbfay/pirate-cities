import { clamp01, smoothstep } from '../../shared/math.js';
import { SERVICE_TYPES, SERVICE_IDS, LOCAL_IDS, PROVISIONS } from '../../shared/portServices.js';
export { SERVICE_TYPES, SERVICE_IDS, LOCAL_IDS, PROVISIONS };

// Accept old tool requests at the boundary. Live records use the port's own service names.
const LEGACY = { power: 'granary', water: 'well', police: 'watch', fire: 'pub',
  health: 'church', education: 'guild', sewage: 'customs', garbage: 'hide' };

/** Coverage falloff: full strength inside 70 % of the radius, fading to 0 at the radius. */
export function falloff(dist, radius) {
  return smoothstep(1.0, 0.7, dist / radius);
}

// Axis-aligned extents of the rotated courtyard, for conservative placement checks.
function bounds(def, yaw = 0) {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  return { hx: (def.w * c + def.d * s) / 2, hz: (def.d * c + def.w * s) / 2 };
}

export class ServicesModel {
  constructor(world, events, economyRef) {
    this.world = world;
    this.events = events;
    this.economy = economyRef; // world.economy (for cost deduction)
    this.res = 16; // coverage grid cell in metres
    this.n = Math.ceil(world.size / this.res);
    this.grids = {};
    this.strain = {};
    this.demandServed = {};
    this.capacity = {};
    this.counts = {};
    for (const id of SERVICE_IDS) {
      if (SERVICE_TYPES[id].radius) this.grids[id] = new Float32Array(this.n * this.n);
      this.strain[id] = 1;
      this.capacity[id] = 0;
      this.counts[id] = 0;
      this.demandServed[id] = 0;
    }
    this.funding = 1;
    this.list = [];
    this._byId = new Map();
    this._nextId = 1;
    this.version = 0;
    this.infoView = null;
    this._listeners = new Set();

    const self = this;
    this.api = {
      types: SERVICE_TYPES,
      ids: SERVICE_IDS,
      get list() { return self.list; },
      /** reason of the last failed place() */
      get lastError() { return self.lastError || null; },
      place: (type, x, z, opts) => self.place(type, x, z, opts),
      remove: (id) => self.remove(id),
      canPlace: (type, x, z, opts) => self.canPlace(type, x, z, opts),
      coverageAt: (x, z, type) => self.coverageAt(x, z, type),
      rawCoverageAt: (x, z, type) => self.rawCoverageAt(x, z, type),
      get: (id) => self._byId.get(id) || null,
      at: (x, z) => self.at(x, z),
      inRadius: (x, z, r) => self.list.filter((b) => (b.x - x) ** 2 + (b.z - z) ** 2 <= r * r),
      stats: () => self.stats(),
      /** Info-view overlay (visuals.js implements it): 'well' | … | 'all' | null */
      setInfoView: (type) => self.setInfoView(type),
      getInfoView: () => self.infoView,
      grid: (type) => self.grids[type] || null,
      gridInfo: () => ({ res: self.res, n: self.n, half: self.world.half }),
      onChange: (fn) => { self._listeners.add(fn); return () => self._listeners.delete(fn); },
    };
  }

  resolveType(type) {
    if (!type) return null;
    const t = String(type).trim().toLowerCase();
    if (Object.hasOwn(SERVICE_TYPES, t)) return t;
    if (Object.hasOwn(LEGACY, t)) return LEGACY[t];
    return SERVICE_IDS.find(id => SERVICE_TYPES[id].name.toLowerCase() === t) || null;
  }

  // A pub without a nearby well can sell drink but cannot run its kitchen.
  siteFactor(type, x, z) {
    return type === 'pub' ? 0.4 + 0.6 * this.rawCoverageAt(x, z, 'well') : 1;
  }

  canPlace(type, x, z, opts = {}) {
    const id = this.resolveType(type);
    if (!id) return { ok: false, reason: `unknown service type "${type}"` };
    const def = SERVICE_TYPES[id];
    const world = this.world;
    const { hx, hz } = bounds(def, opts.yaw);
    const hw = hx + 2, hd = hz + 2;
    if (!world.inBounds(x - hw, z - hd) || !world.inBounds(x + hw, z + hd)) return { ok: false, reason: 'outside the map' };
    const terrain = world.terrain;
    if (terrain.isWater(x, z) || terrain.isWater(x - hw, z - hd) || terrain.isWater(x + hw, z + hd) || terrain.isWater(x - hw, z + hd) || terrain.isWater(x + hw, z - hd)) {
      return { ok: false, reason: 'cannot build on water' };
    }
    if (!opts.free && this.economy.money < def.cost) return { ok: false, reason: 'not enough money' };
    // overlap with other service buildings (axis-aligned bounds, footprints are compact)
    for (const b of this.list) {
      const other = bounds(b, b.yaw);
      if (Math.abs(b.x - x) < other.hx + hx + 3 && Math.abs(b.z - z) < other.hz + hz + 3) return { ok: false, reason: 'overlaps another service building' };
    }
    // overlap with zoned buildings
    const buildings = world.buildings && world.buildings.list;
    if (Array.isArray(buildings) && !opts.ignoreBuildings) {
      for (const b of buildings) {
        if (!b || typeof b.x !== 'number') continue;
        const bw = (b.w || 16) / 2, bd = (b.d || 16) / 2;
        if (Math.abs(b.x - x) < bw + hw && Math.abs(b.z - z) < bd + hd) return { ok: false, reason: 'overlaps a building' };
      }
    }
    // overlap with roads (centre-line distance)
    const roads = world.roads && world.roads.api;
    if (roads && typeof roads.nearest === 'function' && !opts.ignoreRoads) {
      try {
        const hit = roads.nearest(x, z, Math.max(hw, hd) + 14);
        if (hit?.segment) {
          const angle = hit.point ? Math.atan2(hit.point.x - x, hit.point.z - z) - (opts.yaw || 0) : 0;
          const reach = Math.abs(Math.sin(angle)) * def.w / 2 + Math.abs(Math.cos(angle)) * def.d / 2;
          if (hit.distance < reach + 2 + (hit.segment.width || 12) / 2) return { ok: false, reason: 'too close to a road' };
        }
      } catch (_) { /* roads api not ready */ }
    }
    return { ok: true, type: id, def, siteFactor: this.siteFactor(id, x, z) };
  }

  /**
   * Place a service building. Deducts the building cost (unless opts.free). Returns the record or null.
   * opts: { yaw, free, ignoreRoads, ignoreBuildings, name }
   */
  place(type, x, z, opts = {}) {
    const check = this.canPlace(type, x, z, opts);
    if (!check.ok) {
      this.lastError = check.reason;
      if (!opts.silent) this.events.emit('notification', { kind: 'warning', title: 'Cannot build here', text: check.reason });
      return null;
    }
    const def = check.def;
    const world = this.world;
    const y = world.terrain.getHeight(x, z);
    const rec = {
      id: 'svc-' + this._nextId++,
      type: def.id,
      name: opts.name || def.name,
      x, y, z,
      yaw: opts.yaw || 0,
      w: def.w, d: def.d, height: def.height,
      radius: def.radius,
      capacity: def.capacity,
      upkeep: def.upkeep,
      workers: def.workers,
      state: 'built',
      builtDay: world.time.totalDays || 0,
      efficiency: 1,
      flattened: false,
    };
    // terrace the whole lot (building + lawn + kerb) if the terrain module offers it: the pad then
    // sits flush on level ground and the visuals need no retaining wall
    const tapi = world.terrain.api;
    if (tapi) {
      try {
        const yaw = rec.yaw, c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
        const hw = (def.w + 15) / 2, hd = (def.d + 15) / 2;
        const ex = hw * c + hd * s, ez = hw * s + hd * c;
        if (typeof tapi.flattenRect === 'function') {
          const level = tapi.flattenRect(x - ex, z - ez, x + ex, z + ez, undefined, 10);
          if (Number.isFinite(level)) { rec.y = level; rec.flattened = true; }
        } else if (typeof tapi.flatten === 'function') {
          const cell = world.toCell(x - ex, z - ez);
          const level = tapi.flatten(cell.cx, cell.cz, Math.ceil(ex * 2 / world.cellSize), Math.ceil(ez * 2 / world.cellSize), undefined);
          if (Number.isFinite(level)) { rec.y = level; rec.flattened = true; }
        }
      } catch (_) { /* optional */ }
    }
    if (!opts.free) this.economy.money -= def.cost;
    this.list.push(rec);
    this._byId.set(rec.id, rec);
    this._refresh(def.id);
    this._bump('service:added', rec);
    return rec;
  }

  remove(id) {
    const rec = this._byId.get(id);
    if (!rec) return false;
    this.list.splice(this.list.indexOf(rec), 1);
    this._byId.delete(id);
    this._refresh(rec.type);
    this._bump('service:removed', rec);
    return true;
  }

  at(x, z) {
    for (const b of this.list) {
      const dx = x - b.x, dz = z - b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      if (Math.abs(dx * c - dz * s) <= b.w / 2 && Math.abs(dx * s + dz * c) <= b.d / 2) return b;
    }
    return null;
  }

  _bump(evt, rec) {
    this.version++;
    this.world.services.version = this.version;
    this.events.emit(evt, rec);
    this.events.emit('services:changed', { version: this.version });
    for (const fn of this._listeners) fn(evt, rec);
  }

  _refresh(type) {
    this._rasterise(type);
    if (type === 'well') this._rasterise('pub');
    this.updateStrain(this.demandServed, this.funding);
  }

  /** Re-rasterise the coverage grid of one service type. */
  _rasterise(type) {
    const g = this.grids[type];
    if (g) g.fill(0);
    const { n, res } = this;
    const half = this.world.half;
    let count = 0, cap = 0;
    for (const b of this.list) {
      if (b.type !== type) continue;
      count++;
      b.siteFactor = this.siteFactor(type, b.x, b.z);
      cap += b.capacity * b.siteFactor;
      if (!g) continue; // Hides pool storage across the whole treasury.
      const r = b.radius;
      const i0 = Math.max(0, Math.floor((b.x - r + half) / res)), i1 = Math.min(n - 1, Math.ceil((b.x + r + half) / res));
      const j0 = Math.max(0, Math.floor((b.z - r + half) / res)), j1 = Math.min(n - 1, Math.ceil((b.z + r + half) / res));
      for (let j = j0; j <= j1; j++) {
        const cz = -half + (j + 0.5) * res;
        const dz = cz - b.z;
        for (let i = i0; i <= i1; i++) {
          const cx = -half + (i + 0.5) * res;
          const dx = cx - b.x;
          const d = Math.sqrt(dx * dx + dz * dz);
          if (d >= r) continue;
          const k = j * n + i;
          const v = g[k] + b.siteFactor * falloff(d, r);
          g[k] = v > 1 ? 1 : v;
        }
      }
    }
    this.counts[type] = count;
    this.capacity[type] = cap;
  }

  /** Coverage before capacity strain, bilinear-sampled. */
  rawCoverageAt(x, z, type) {
    const g = this.grids[type];
    if (!g) return 0;
    const { n, res } = this;
    const half = this.world.half;
    const fx = (x + half) / res - 0.5, fz = (z + half) / res - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = fx - i, tz = fz - j;
    const s = (ii, jj) => (ii < 0 || jj < 0 || ii >= n || jj >= n ? 0 : g[jj * n + ii]);
    const a = s(i, j) * (1 - tx) + s(i + 1, j) * tx;
    const b = s(i, j + 1) * (1 - tx) + s(i + 1, j + 1) * tx;
    return a * (1 - tz) + b * tz;
  }

  /** Effective coverage 0..1 (raw × strain). With no type → object of all types. */
  coverageAt(x, z, type) {
    if (type) {
      const id = this.resolveType(type);
      if (!id) return 0;
      return clamp01(this.rawCoverageAt(x, z, id) * this.strain[id]);
    }
    const out = {};
    for (const id of LOCAL_IDS) out[id] = clamp01(this.rawCoverageAt(x, z, id) * this.strain[id]);
    return out;
  }

  /**
   * Capacity strain: called by the economy each hour with the number of people each service
   * must serve. A service serving 150 % of its capacity works at ~67 %.
   */
  updateStrain(demandByType, efficiency = 1) {
    this.funding = efficiency;
    for (const id of SERVICE_IDS) {
      const demand = id === 'hide' ? Math.max(0, this.economy.money) : demandByType[id] || 0;
      const cap = this.capacity[id];
      this.demandServed[id] = demand;
      const funding = id === 'hide' ? 1 : efficiency;
      this.strain[id] = cap <= 0 ? 0 : funding * Math.min(1, cap / Math.max(1, demand));
    }
    for (const b of this.list) b.efficiency = b.type === 'hide' ? 1 : b.siteFactor * this.strain[b.type];
  }

  /** Total upkeep of all service buildings per game week (matches economy.period). */
  weeklyUpkeep() {
    let sum = 0;
    for (const b of this.list) sum += b.upkeep;
    return sum;
  }
  monthlyUpkeep() { return this.weeklyUpkeep() * 52 / 12; }
  totalWorkers() {
    let sum = 0;
    for (const b of this.list) sum += b.workers;
    return sum;
  }

  setInfoView(type) {
    const id = type === 'all' || type === 'utilities' || type == null ? type ?? null : this.resolveType(type);
    if (type && (!id || id === 'hide')) return this.infoView;
    this.infoView = id;
    this.world.services.infoView = id;
    this.events.emit('services:infoview', id);
    return id;
  }

  stats() {
    const out = {};
    for (const id of SERVICE_IDS) {
      out[id] = {
        count: this.counts[id],
        capacity: Math.round(this.capacity[id]),
        demand: Math.round(this.demandServed[id]),
        strain: +this.strain[id].toFixed(3),
        upkeep: this.counts[id] * SERVICE_TYPES[id].upkeep,
      };
    }
    return out;
  }
}
