import { clamp01, smoothstep } from '../../shared/math.js';
import { SERVICE_TYPES, SERVICE_IDS, LOCAL_IDS, PROVISIONS } from '../../shared/portServices.js';
import { AREA_KINDS, isArea } from '../../shared/areaKinds.js';
import { bill, settle } from '../../shared/materials.js';
import { fromLocal, inPoly, inRect, rectPoly, sharedArea } from '../../shared/plots.js';
export { SERVICE_TYPES, SERVICE_IDS, LOCAL_IDS, PROVISIONS };

/** Coverage falloff: full strength inside 70 % of the radius, fading to 0 at the radius. */
export function falloff(dist, radius) {
  return smoothstep(1.0, 0.7, dist / radius);
}

const SETBACK = 2.5;      // metres of forecourt between the street and the front wall
const MAX_FALL = 8;       // metres the ground may drop across a plot before it counts as a cliff
const CELL = 8;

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
      /** Where a building would stand if placed at a point: canPlace plus the plot, even when it is refused. */
      siteFor: (type, x, z, opts) => self.canPlace(type, x, z, opts),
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
    return SERVICE_IDS.find(id => SERVICE_TYPES[id].name.toLowerCase() === t) || null;
  }

  // A pub without a nearby well can sell drink but cannot run its kitchen.
  siteFactor(type, x, z) {
    return type === 'pub' ? 0.4 + 0.6 * this.rawCoverageAt(x, z, 'well') : 1;
  }

  /**
   * The land a building would take. Normally that is a street plot of whole zoning cells, as near under
   * (x, z) as the grid allows, with the building set back from the walk and facing it. With `snap: false`
   * (or no street grid at all) the building stands exactly at (x, z), turned by `yaw`, and its plot is a
   * plain rectangle round it.
   */
  _plot(def, x, z, opts) {
    const [cols, depth] = def.plot, zones = this.world.zones && this.world.zones.api;
    if (opts.snap !== false && zones && typeof zones.plotAt === 'function') {
      let reason = null;
      for (let extra = 0; extra <= 2; extra++) {                 // on a bend it may take a wider frontage to fit
        const site = zones.plotAt(x, z, cols + extra, depth);
        if (site.reason) { reason = reason || site.reason; break; }
        if (site.w < def.w || site.d < def.d) { reason = 'the bend is too tight'; continue; }
        const forward = Math.max(def.d / 2 - site.d / 2, site.d / 2 - SETBACK - def.d / 2);
        return { ...site, ...fromLocal(site.x, site.z, site.yaw, 0, forward) };
      }
      return { reason };
    }
    const yaw = opts.yaw || 0, w = cols * CELL, d = depth * CELL;
    const c = fromLocal(x, z, yaw, 0, -Math.min(d / 2 - SETBACK - def.d / 2, (d - def.d) / 2 + SETBACK));
    const poly = rectPoly(c.x, c.z, w, d, yaw);
    return { x, z, yaw, w, d, cols, depth, poly, front: poly.slice(0, 2), back: [poly[3], poly[2]] };
  }

  /** Houses that would have to go: any with a wall on the plot, or whose own street front it takes. */
  _inTheWay(poly) {
    const out = [], zones = this.world.zones, lots = new Map(((zones && zones.lots) || []).map((l) => [l.id, l]));
    for (const b of (this.world.buildings && this.world.buildings.list) || []) {
      if (!b || typeof b.x !== 'number' || (b.x - poly[0].x) ** 2 + (b.z - poly[0].z) ** 2 > 90 * 90) continue;
      const lot = lots.get(b.lotId);
      if ((b.prints || [{ w: 16, d: 16, ...b }]).some((p) => sharedArea(poly, rectPoly(p.x, p.z, p.w, p.d, p.yaw)) > 0.5)
        || (lot && lot._cells && lot._cells.some((c) => c.k === 0 && inPoly(poly, c.x, c.z)))) out.push(b);
    }
    return out;
  }

  /**
   * Could `type` be built at (x, z)? → { ok, reason, type, def, siteFactor, site, clears }. `site` holds the
   * plot and where the building stands on it (null only when no street can be found); `clears` lists the
   * houses that would be pulled down to make room.
   */
  canPlace(type, x, z, opts = {}) {
    const id = this.resolveType(type);
    if (!id) return { ok: false, reason: `unknown service type "${type}"` };
    const def = SERVICE_TYPES[id], plot = this._plot(def, x, z, opts);
    const no = (reason, site = plot, clears = []) => ({ ok: false, reason, type: id, def, site: site.poly ? site : null, clears });
    if (plot.reason) return no(plot.reason);
    const land = this.world.land.survey(plot.poly);
    if (land.outside) return no('outside the map');
    if (land.water) return no('cannot build on water');
    if (land.claims.length) {
      const c = land.claims[0];
      return no((isArea(c.kind) && AREA_KINDS[c.kind].blocks) || `${c.entity && c.entity.name ? 'the ' + c.entity.name.toLowerCase() : 'another building'} stands here`);
    }
    if (land.road && !opts.ignoreRoads) return no('a street runs through it');
    if (land.hi - land.lo > MAX_FALL) return no('the ground is too steep');
    const clears = opts.ignoreBuildings ? [] : this._inTheWay(plot.poly);
    if (!opts.free && this.economy.money < def.cost + this.billFor(def).cost) return no('not enough money', plot, clears);
    return { ok: true, type: id, def, siteFactor: this.siteFactor(id, plot.x, plot.z), site: plot, clears };
  }

  /** What its timber and stone come to: from the yard, or bought. */
  billFor(def) { return bill(this.economy.stock, def, this.economy.perks ? this.economy.perks.freight : 1); }

  /**
   * Place a service building: takes its plot, pulls down the houses on it, levels the ground and deducts the
   * cost (unless opts.free). Returns the record or null.
   * opts: { yaw, snap, free, ignoreRoads, ignoreBuildings, name, silent }
   */
  place(type, x, z, opts = {}) {
    const check = this.canPlace(type, x, z, opts);
    if (!check.ok) {
      this.lastError = check.reason;
      if (!opts.silent) this.events.emit('notification', { kind: 'warning', title: 'Cannot build here', text: check.reason });
      return null;
    }
    const { def, site } = check, world = this.world;
    const rec = {
      id: 'svc-' + this._nextId++,
      type: def.id,
      name: opts.name || def.name,
      x: site.x, y: world.terrain.getHeight(site.x, site.z), z: site.z,
      yaw: site.yaw,
      w: def.w, d: def.d, height: def.height,
      plot: { w: site.w, d: site.d, cols: site.cols, depth: site.depth, front: site.front, back: site.back, poly: site.poly },
      radius: def.radius,
      capacity: def.capacity,
      upkeep: def.upkeep,
      workers: def.workers,
      state: 'built',
      builtDay: world.time.totalDays || 0,
      efficiency: 1,
      flattened: false,
    };
    for (const b of check.clears) if (world.buildings.api) world.buildings.api.remove(b.id);
    world.land.claim(rec.id, { kind: 'service', poly: site.poly, entity: rec });
    // the whole plot sits level with the walk in front of it, or with its own ground where that is higher
    const level = world.terrain.api && world.terrain.api.levelPlot;
    if (level) {
      const h = site.poly.map((p) => world.terrain.getHeight(p.x, p.z)), mean = h.reduce((a, v) => a + v, 0) / h.length;
      rec.y = level(site.poly, Math.max(Number.isFinite(site.y) ? site.y - 0.12 : -Infinity, mean - 0.6), 5);
      rec.flattened = true;
    }
    if (!opts.free) { const b = this.billFor(def); this.economy.money -= def.cost + b.cost; settle(this.economy, b); }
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
    this.world.land.release(id);
    this._refresh(rec.type);
    this._bump('service:removed', rec);
    return true;
  }

  /** The public buildings of a saved town (see core/Save), and how well they coped when it was saved. */
  save() {
    const { strain, demandServed, funding } = this;
    return { next: this._nextId, strain, demandServed, funding, list: this.list.map((b) => Object.fromEntries(Object.entries(b).filter(([k]) => k[0] !== '_'))) };
  }
  load({ next, strain, demandServed, funding, list }) {
    this._nextId = next;
    this.funding = funding;
    for (const rec of list) if (SERVICE_TYPES[rec.type]) {
      const { radius, capacity, upkeep, workers } = SERVICE_TYPES[rec.type];
      Object.assign(rec, { radius, capacity, upkeep, workers });     // what it does goes by today's catalogue
      this.world.land.claim(rec.id, { kind: 'service', poly: rec.plot.poly, entity: rec });
      this.list.push(rec);
      this._byId.set(rec.id, rec);
    }
    for (const id of ['well', ...SERVICE_IDS.filter((k) => k !== 'well')]) this._rasterise(id);        // pubs look for a well
    Object.assign(this.strain, strain);
    Object.assign(this.demandServed, demandServed);
    for (const rec of this.list) this._bump('service:added', rec);
  }

  /** Undo for public buildings (see core/History). */
  keeper() {
    return {
      look: () => new Map(this._byId),
      diff: (before) => {
        const added = this.list.filter((b) => !before.has(b.id)).map((b) => b.id), gone = [...before.values()].filter((b) => !this._byId.has(b.id));
        return added.length || gone.length ? { added, gone } : null;
      },
      put: ({ added, gone }) => {
        for (const id of added) this.remove(id);
        for (const rec of gone) {
          this.world.land.claim(rec.id, { kind: 'service', poly: rec.plot.poly, entity: rec });
          this.list.push(rec);
          this._byId.set(rec.id, rec);
          this._refresh(rec.type);
          this._bump('service:added', rec);
        }
      },
    };
  }

  at(x, z) {
    for (const b of this.list) if (inRect(b, x, z)) return b;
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
