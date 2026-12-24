/**
 * Areas — ground the player draws instead of building on: parks, fields, woods and quarries. What they have in common lives here: taking
 * and holding ground, growing into a neighbour of the same type, giving way to streets, undo. No rendering, so it
 * runs in node for the tests.
 *
 * Area: { id, kind, [key], name, seed, x, z, area, bounds, outline, region }
 *
 * A subclass says what it is through `is` and fills in the hooks:
 *   is = { kind, key, types, refund, min, max, noun, suits?, level?, pocket?, change? }   `key` names the field that holds an area's type; `types`
 *                                                               is the catalogue: { name, cost (per m²), … } by type
 *   _laid(area, change)   its ground is new or has changed: lay it out, draw it. change = 'added' | 'grown' | 'trimmed' | 'changed'
 *   _gone(area)           it is no more
 *   _spared(area)         a street changed somewhere, but took none of its ground
 *   _bump(type, entity)   tell the world
 *   _facts(area)          what else undo has to put back; _differs(facts), whether any of it has changed; and
 *                         _restore(area, facts, same) to put it back, `same` if the type stays what it is
 *   _keeps(area)          what a saved town has to know about it besides its ground, as plain data; _opened(area) once it is back
 */
import { fillBlock, joinRegions, packRegion, regionOf, sweepBrush, sweepRect, unpackRegion } from './region.js';
import { hash2, hashString } from './random.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);

export class Areas {
  constructor(world, events, is) {
    this.world = world;
    this.events = events;
    this.is = is;
    this.names = {};
    this.list = [];
    this.version = 0;
    this._byId = new Map();
    this._next = 1;
    /** index.js hooks in here to draw what changed: (area, 'laid' | 'gone' | …) */
    this.onArea = () => {};
  }

  get(id) { return this._byId.get(id) || null; }
  at(x, z) { const c = this.world.land.at(x, z); return c && c.kind === this.is.kind ? c.entity : null; }
  typeOf(area) { return this.is.types[area[this.is.key]]; }
  _facts() { return {}; }
  _differs() { return false; }
  _spared() {}
  _refuse(reason, opts = {}) {
    this.lastError = reason;
    if (!opts.silent) this.events.emit('notification', { kind: 'warning', title: `No ${this.is.noun} here`, text: cap(reason) + '.' });
    return null;
  }
  _pay(sum) { if (sum) { this.world.economy.money += sum; this.events.emit('economy:changed', this.world.economy); } }

  /** What an area of this type may lie on: `suits` can ask for the type as well. */
  _is(type) { const { suits } = this.is; return suits && suits.length > 2 ? { ...this.is, suits: (x, z) => suits(x, z, type) } : this.is; }

  // ------------------------------------------------------------------ taking ground
  /** The ground for one gesture: { a, b } a dragged rectangle, { points, r } a brush stroke, { x, z } fill the block. */
  region(shape, type) {
    const is = this._is(type);
    if (shape.region) return shape.region;
    if (shape.a) return sweepRect(this.world, shape.a, shape.b, is);
    if (shape.points) return sweepBrush(this.world, shape.points, shape.r || 7, is);
    return fillBlock(this.world, shape.x, shape.z, is);
  }

  /**
   * What would come of a gesture → { ok, reason, region, cost, area, joins, whole }. `joins` is an area of the same type
   * next door, which would simply grow, as far as one may, and `whole` what it would then hold. `area` is what is added.
   */
  survey(shape, type, { free = false } = {}) {
    const { min, max, types } = this.is, region = this.region(shape, type), big = region.area > max;
    let joins = region.cells && !big ? this._neighbour(region, type) : null, whole = joins && joinRegions(this.world, joins.region, region, { ...this._is(type), ignore: joins.id });
    if (!whole || (whole.area > max && !region.reason)) joins = whole = null;      // not really touching, or the neighbour is as large as it gets: a new one beside it
    const area = whole ? whole.area - joins.area : region.area || 0;
    const cost = Math.round(area * types[type].cost / 10) * 10, out = { ok: false, region, area, cost, joins, whole };
    if (region.reason && !(joins && area >= Math.min(12, min))) return { ...out, reason: region.reason };
    if (whole && whole.area > max) return { ...out, reason: `${joins.name} is as large as a ${this.is.noun} can be` };
    if (!free && this.world.economy.money < cost) return { ...out, reason: 'not enough money' };
    return { ...out, ok: true };
  }

  _neighbour(region, type) {
    const { land } = this.world, { kind, key } = this.is, seen = new Map();
    for (const loop of region.outline || []) for (const p of loop) for (const [dx, dz] of [[1.8, 0], [-1.8, 0], [0, 1.8], [0, -1.8]]) {
      const c = land.at(p.x + dx, p.z + dz);
      if (c && c.kind === kind && c.entity[key] === type) seen.set(c.entity, (seen.get(c.entity) || 0) + 1);
    }
    let best = null, most = 5;                                    // touching at a corner is not next door
    for (const [area, n] of seen) if (n > most) { most = n; best = area; }
    return best;
  }

  create(shape, type, opts = {}) {
    if (!this.is.types[type]) return this._refuse(`unknown ${this.is.noun} ${this.is.key}`, opts);
    const s = this.survey(shape, type, opts);
    if (!s.ok) return this._refuse(s.reason, opts);
    if (!opts.free) this.world.economy.money -= s.cost;
    let area = s.joins;
    if (area) this._settle(area, s.whole, 'grown');
    else {
      const id = `${this.is.kind}-${this._next++}`, seed = opts.seed != null ? opts.seed : hash2(this.world.seed, hashString(id));
      const all = this.names[type], fresh = all.filter((n) => !this.list.some((p) => p.name === n)), pool = fresh.length ? fresh : all;
      area = { id, kind: this.is.kind, [this.is.key]: type, name: opts.name || pool[hash2(seed, 5) % pool.length], seed, ...this._new(opts) };
      this.list.push(area);
      this._byId.set(id, area);
      this._settle(area, s.region, 'added');
    }
    if (s.cost && !opts.free) this.events.emit('economy:changed', this.world.economy);
    return area;
  }
  _new() { return {}; }

  /** Give an area its ground (new, grown or trimmed) and lay it out. */
  _settle(area, region, change) {
    Object.assign(area, { region, area: region.area, x: region.x, z: region.z, bounds: region.bounds, outline: region.outline });
    this.world.land.claim(area.id, { kind: this.is.kind, cells: region.cells, entity: area });
    this._laid(area, change);
  }

  // ------------------------------------------------------------------ changing it
  /** What another type would cost: `change` per m² if the ground can be used as it is, else a new area less what comes back for the old one. */
  changeCost(area, type) {
    const { key, types, refund, change } = this.is;
    return type === area[key] ? 0 : Math.max(0, Math.round(area.area * (change ?? types[type].cost - this.typeOf(area).cost * refund) / 10) * 10);
  }
  _retype(area, type, opts) {
    const cost = this.changeCost(area, type), names = this.names[area[this.is.key]];
    if (!opts.free && this.world.economy.money < cost) { this._refuse('not enough money', opts); return false; }
    if (!opts.free) this._pay(-cost);
    if (names.includes(area.name) && type !== area[this.is.key] && names !== this.names[type]) area.name = this.names[type][hash2(area.seed, 9) % this.names[type].length];
    area[this.is.key] = type;
    return true;
  }

  refundFor(area) { return Math.round(area.area * this.typeOf(area).cost * this.is.refund); }
  remove(id, { refund = false } = {}) {
    const area = this.get(id);
    if (!area) return false;
    if (refund) this._pay(this.refundFor(area));
    this._drop(area);
    this.world.land.release(id);
    this._gone(area);
    this._bump('removed', area);
    return true;
  }
  _drop(area) { this.list.splice(this.list.indexOf(area), 1); this._byId.delete(area.id); }

  /**
   * A street went in or came out: areas give up the ground under it and close up. One cut in two becomes two; one
   * with too little left goes, and part of its price comes back.
   */
  reshape() {
    const road = this.world.land.syncRoads();
    for (const area of [...this.list]) {
      if (!area.region.cells.some((k) => road[k])) { this._spared(area); continue; }
      const old = area.region.cells, next = regionOf(this.world, old, { ...this._is(area[this.is.key]), ignore: area.id });
      if (next.reason) {
        this.events.emit('notification', { kind: 'info', title: `${area.name} is gone`, text: 'The new street left too little of it. Half of what it cost was paid back.' });
        this.remove(area.id, { refund: true });
        continue;
      }
      this._settle(area, next, 'trimmed');
      for (let kept = new Set(next.cells), rest = old; ;) {
        rest = rest.filter((k) => !kept.has(k));
        const other = rest.length > this.is.min ? regionOf(this.world, rest, this._is(area[this.is.key])) : { reason: 'nothing left' };
        if (other.reason || !this.create({ region: other }, area[this.is.key], { free: true, silent: true, from: area })) break;
        kept = new Set(other.cells);
      }
    }
  }

  // ------------------------------------------------------------------ saved towns (see core/Save)
  _keeps({ kind, region, area, x, z, bounds, outline, ...own }) { return own; }
  _opened() {}
  save() { return { next: this._next, list: this.list.map((a) => ({ ...this._keeps(a), ground: packRegion(a.region) })) }; }
  /** The ground is taken as it was: nobody pays, nothing is measured again, and no tree falls for it. */
  load({ next, list }) {
    const { kind, key, types } = this.is;
    this._next = next;
    for (const { ground, ...own } of list) if (types[own[key]]) {
      const region = unpackRegion(this.world, ground), area = { ...this._new({}), ...own, kind, region, area: region.area, x: region.x, z: region.z, bounds: region.bounds, outline: region.outline };
      this.list.push(area);
      this._byId.set(area.id, area);
      this.world.land.claim(area.id, { kind, cells: region.cells, entity: area });
      this._opened(area);
    }
    this._bump('opened', null);
  }

  // ------------------------------------------------------------------ undo (see core/History)
  _look() { const { key } = this.is; return this.list.map((p) => ({ area: p, region: p.region, type: p[key], name: p.name, ...this._facts(p) })); }
  _diffAreas(before) {
    const { key } = this.is, had = new Set(before.map((w) => w.area)), added = this.list.filter((p) => !had.has(p));
    const changed = before.filter((w) => this.get(w.area.id) !== w.area || w.region !== w.area.region || w.type !== w.area[key] || this._differs(w));
    return added.length || changed.length ? { added, changed } : null;
  }
  _putAreas({ added, changed }) {
    const { key } = this.is;
    for (const p of added) { this._drop(p); this._gone(p); }
    for (const p of [...added, ...changed.map((w) => w.area)]) this.world.land.release(p.id);
    for (const { area, region, type, name, ...facts } of changed) {
      if (!this.get(area.id)) { this.list.push(area); this._byId.set(area.id, area); }
      const same = type === area[key];
      if (!same) area.name = name;
      area[key] = type;
      this._restore(area, facts, same);
      this._settle(area, region, 'changed');
    }
  }
  _restore(area, facts) { Object.assign(area, facts); }
}
