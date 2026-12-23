/**
 * Parks and decorations as data: what there is, what may go where, what it costs and what it does for the
 * neighbours. No rendering here (see index.js), so it runs in node for the tests.
 *
 * Park:  { id, kind: 'park', style, name, seed, x, z, area, bounds, outline, region, layout, cleared, decor }
 * Decor: { id, kind: 'decor', type, prop, x, z, yaw, s, r, park }   park = id of the park it stands in, or null
 */
import { PARK_STYLES, PARK_REFUND, PARK_MIN, PARK_MAX, DECOR } from '../../shared/parkCatalog.js';
import { hash2, hashString } from '../../shared/random.js';
import { inPoly, inRect } from '../../shared/plots.js';
import { fillBlock, regionOf, sweepBrush, sweepRect } from './shape.js';
import { layOut } from './layout.js';

const NAMES = {
  grove: ['Dead Man’s Green', 'Parrot Grove', 'Widow’s Walk', 'Coconut Row', 'Lizard Green', 'The Long Shade', 'Marooners’ Rest', 'Old Tortuga Green', 'Whistling Palms', 'Goat’s Leap'],
  market: ['Fishwives’ Square', 'Silk Market', 'Rumseller’s Square', 'Plunder Row', 'The Threepenny', 'Turtle Market', 'Barter Square', 'Spice Steps'],
  garden: ['Surgeon’s Garden', 'Physic Garden', 'The Apothecary’s Beds', 'Feverfew Garden', 'Aloe Court', 'Madame’s Garden', 'The Lime Walk'],
  battery: ['King’s Teeth', 'The Half Moon', 'Black Battery', 'Gunner’s Rest', 'Old Thunder', 'The Watchdogs', 'Powder Point'],
};
const HOLDS = { service: 'a public building stands here', landmark: 'this ground is taken' };

export class ParksModel {
  constructor(world, events) {
    this.world = world;
    this.events = events;
    this.list = [];
    this.decor = [];
    this._byId = new Map();
    this._next = 1;
    this.version = 0;
    /** index.js hooks in here to draw what changed: (park, 'laid' | 'gone') and ('decor') */
    this.onPark = () => {};
    this.onDecor = () => {};
  }

  get(id) { return this._byId.get(id) || null; }
  at(x, z) { const c = this.world.land.at(x, z); return c && c.kind === 'park' ? c.entity : null; }
  _bump(type, entity) {
    this.version++;
    // what the player added makes a park a little finer, up to a point
    for (const p of this.list) p.extras = 0;
    for (const d of this.decor) { const p = d.park && this._byId.get(d.park); if (p) p.extras = Math.min(0.2, p.extras + 0.01); }
    this.world.parks.version = this.version;
    this.events.emit('parks:changed', { type, entity, version: this.version });
  }

  // ------------------------------------------------------------------ laying out
  /** The ground for one gesture: { a, b } a dragged rectangle, { points, r } a brush stroke, { x, z } fill the block. */
  region(shape) {
    if (shape.region) return shape.region;
    if (shape.a) return sweepRect(this.world, shape.a, shape.b);
    if (shape.points) return sweepBrush(this.world, shape.points, shape.r || 7);
    return fillBlock(this.world, shape.x, shape.z);
  }

  /**
   * What would come of a gesture → { ok, reason, region, cost, area, joins }. `joins` is a park of the same
   * style next door, which would simply grow.
   */
  survey(shape, style, { free = false } = {}) {
    const def = PARK_STYLES[style], region = this.region(shape);
    const joins = region.cells ? this._neighbour(region, style) : null;
    const cost = Math.round((region.area || 0) * def.cost / 10) * 10, out = { ok: false, region, area: region.area || 0, cost, joins };
    if (region.reason && !(joins && region.area >= 12 && region.area <= PARK_MAX)) return { ...out, reason: region.reason };
    if (joins && joins.area + region.area > PARK_MAX) return { ...out, reason: `${joins.name} is as large as a park can be` };
    if (!free && this.world.economy.money < cost) return { ...out, reason: 'not enough money' };
    return { ...out, ok: true };
  }

  _neighbour(region, style) {
    const { land } = this.world;
    const seen = new Map();
    for (const loop of region.outline || []) for (const p of loop) for (const [dx, dz] of [[1.8, 0], [-1.8, 0], [0, 1.8], [0, -1.8]]) {
      const c = land.at(p.x + dx, p.z + dz);
      if (c && c.kind === 'park' && c.entity.style === style) seen.set(c.entity, (seen.get(c.entity) || 0) + 1);
    }
    let best = null, most = 5;                                    // touching at a corner is not next door
    for (const [park, n] of seen) if (n > most) { most = n; best = park; }
    return best;
  }

  create(shape, style, opts = {}) {
    if (!PARK_STYLES[style]) return this._refuse('unknown park style', opts);
    const s = this.survey(shape, style, opts);
    if (!s.ok) return this._refuse(s.reason, opts);
    if (!opts.free) this.world.economy.money -= s.cost;
    let park = s.joins;
    if (park) this._settle(park, regionOf(this.world, [...park.region.cells, ...s.region.cells], { ignore: park.id }), 'grown');
    else {
      const id = 'park-' + this._next++, seed = opts.seed != null ? opts.seed : hash2(this.world.seed, hashString(id));
      const names = NAMES[style].filter((n) => !this.list.some((p) => p.name === n)), pool = names.length ? names : NAMES[style];
      park = { id, kind: 'park', style, name: opts.name || pool[hash2(seed, 5) % pool.length], seed, cleared: [] };
      this.list.push(park);
      this._byId.set(id, park);
      this._settle(park, s.region, 'added');
    }
    if (s.cost && !opts.free) this.events.emit('economy:changed', this.world.economy);
    return park;
  }
  _refuse(reason, opts) {
    this.lastError = reason;
    if (!opts.silent) this.events.emit('notification', { kind: 'warning', title: 'No park here', text: reason[0].toUpperCase() + reason.slice(1) + '.' });
    return null;
  }

  /** Give a park its ground (new, grown or trimmed) and lay it out. */
  _settle(park, region, change) {
    Object.assign(park, { region, area: region.area, x: region.x, z: region.z, bounds: region.bounds, outline: region.outline });
    this.world.land.claim(park.id, { kind: 'park', cells: region.cells, entity: park });
    this._layOut(park, change);
  }
  _layOut(park, change) {
    park.layout = layOut(this.world, park.region, { style: park.style, seed: park.seed });
    park.upkeep = Math.round(park.area / 100 * PARK_STYLES[park.style].upkeep);
    for (const d of this.decor) if (this.at(d.x, d.z) === park) d.park = park.id; else if (d.park === park.id) d.park = null;
    this.onPark(park, 'laid');
    this._bump(change, park);
  }

  /** What still stands of the layout after the player cleared or decorated over parts of it. */
  itemsOf(park) {
    const gone = [...park.cleared, ...this.decor.filter((d) => d.park === park.id)];
    return park.layout.items.filter((it) => !gone.some((g) => (g.x - it.x) ** 2 + (g.z - it.z) ** 2 < g.r * g.r));
  }

  /** Change the style (paid like a new park, less half of the old one) or draw another layout (free). */
  restyle(id, style, opts = {}) {
    const park = this.get(id), def = PARK_STYLES[style];
    if (!park || !def) return false;
    const cost = style === park.style ? 0 : Math.max(0, Math.round(park.area * (def.cost - PARK_STYLES[park.style].cost * PARK_REFUND) / 10) * 10);
    if (!opts.free && this.world.economy.money < cost) { this._refuse('not enough money', opts); return false; }
    if (!opts.free && cost) { this.world.economy.money -= cost; this.events.emit('economy:changed', this.world.economy); }
    if (NAMES[park.style].includes(park.name) && style !== park.style) park.name = NAMES[style][hash2(park.seed, 9) % NAMES[style].length];
    park.style = style;
    park.seed = hash2(park.seed, 77);
    park.cleared = [];
    this._layOut(park, 'changed');
    return true;
  }

  remove(id, { refund = false } = {}) {
    const park = this.get(id);
    if (!park) return false;
    if (refund) this._pay(this.refundFor(park));
    for (const d of this.decor.filter((x) => x.park === id)) this._drop(d);
    this.onDecor();
    this.list.splice(this.list.indexOf(park), 1);
    this._byId.delete(id);
    this.world.land.release(id);
    this.onPark(park, 'gone');
    this._bump('removed', park);
    return true;
  }
  refundFor(e) {
    if (e.kind === 'decor') return Math.round(DECOR[e.type].cost * PARK_REFUND);
    return Math.round((e.area * PARK_STYLES[e.style].cost + this.decor.reduce((a, d) => a + (d.park === e.id ? DECOR[d.type].cost : 0), 0)) * PARK_REFUND);
  }
  _pay(sum) { if (sum) { this.world.economy.money += sum; this.events.emit('economy:changed', this.world.economy); } }

  /**
   * A street went in or came out: parks give up the ground under it and close up. One cut in two becomes
   * two parks; one with too little left goes, and half of its price comes back.
   */
  reshape() {
    const road = this.world.land.syncRoads();
    for (const park of [...this.list]) {
      const cut = park.region.cells.some((k) => road[k]);
      if (!cut && !(park.layout.gates.length < 2)) continue;
      if (!cut) { this._layOut(park, 'changed'); continue; }
      const old = park.region.cells, next = regionOf(this.world, old, { ignore: park.id });
      if (next.reason) {
        this.events.emit('notification', { kind: 'info', title: `${park.name} is gone`, text: 'The new street left too little of it. Half of what it cost was paid back.' });
        this.remove(park.id, { refund: true });
        continue;
      }
      this._settle(park, next, 'trimmed');
      for (let kept = new Set(next.cells), rest = old; ;) {
        rest = rest.filter((k) => !kept.has(k));
        const other = rest.length > PARK_MIN ? regionOf(this.world, rest) : { reason: 'nothing left' };
        if (other.reason || !this.create({ region: other }, park.style, { free: true, silent: true })) break;
        kept = new Set(other.cells);
      }
    }
    this.tidy();
  }

  // ------------------------------------------------------------------ decorations
  /** May `type` stand at (x, z)? → { ok, reason } */
  canDecorate(type, x, z, { free = false } = {}) {
    const def = DECOR[type], w = this.world, no = (reason) => ({ ok: false, reason });
    if (!def) return no('unknown decoration');
    if (!w.inBounds(x, z)) return no('outside the map');
    if (w.terrain.isWater(x, z)) return no('not in the water');
    if (w.land.isRoad(x, z) || (def.r > 0.8 && w.land.isRoad(x + def.r * 0.6, z) && w.land.isRoad(x, z + def.r * 0.6))) return no('keep the street clear');
    if (this._walls(x, z, def.r * 0.5)) return no('a building is in the way');
    const c = w.land.at(x, z);
    if (c && c.kind === 'landmark') return no(HOLDS.landmark);
    if (this.decor.some((d) => Math.hypot(d.x - x, d.z - z) < Math.min((d.r + def.r) * 0.62, Math.max(d.r, def.r)))) return no('something stands here already');
    if (!free && w.economy.money < def.cost) return no('not enough money');
    return { ok: true };
  }
  _walls(x, z, pad) {
    for (const s of (this.world.services && this.world.services.list) || []) if (Math.abs(s.x - x) < 40 && Math.abs(s.z - z) < 40 && inRect(s, x, z, pad)) return true;
    for (const b of (this.world.buildings && this.world.buildings.list) || []) {
      if (Math.abs(b.x - x) > 40 || Math.abs(b.z - z) > 40) continue;
      if ((b.prints || [b]).some((p) => inRect(p, x, z, pad))) return true;
    }
    return false;
  }

  /** Which way it faces when nobody has turned it: benches to the path or street, cannon away from it. */
  facing(type, x, z) {
    const def = DECOR[type];
    if (def.free) return (hash2(Math.round(x * 4), Math.round(z * 4)) % 6283) / 1000;
    const park = this.at(x, z);
    let to = null, near = 9;
    if (park && !def.away) {
      for (const { pts } of park.layout.paths) for (const p of pts) { const d = Math.hypot(p.x - x, p.z - z); if (d < near && d > 0.3) { near = d; to = p; } }
      if (!to && park.layout.plaza) to = park.layout.plaza;
    }
    if (!to) { const r = this.world.roads.api, hit = r && r.nearest ? r.nearest(x, z, 120) : null; to = hit && hit.point; }
    if (!to) return 0;
    return Math.atan2(to.x - x, to.z - z) + (def.away ? Math.PI : 0);
  }

  decorate(type, x, z, { yaw = null, free = false, silent = false, s = null } = {}) {
    const ok = this.canDecorate(type, x, z, { free });
    if (!ok.ok) { this.lastError = ok.reason; if (!silent) this._refuse(ok.reason, {}); return null; }
    const def = DECOR[type], n = hash2(Math.round(x * 16), Math.round(z * 16) ^ this._next);
    const park = this.at(x, z);
    const d = { id: 'decor-' + this._next++, kind: 'decor', type, prop: def.kinds[n % def.kinds.length], name: def.name, x, z, yaw: yaw == null ? this.facing(type, x, z) : yaw, s: s || (def.free ? 0.88 + (n >>> 8) % 100 / 400 : 1), r: def.r, park: park ? park.id : null };
    this.decor.push(d);
    this._byId.set(d.id, d);
    if (!free) { this.world.economy.money -= def.cost; this.events.emit('economy:changed', this.world.economy); }
    this.onDecor(d);
    if (park) this.onPark(park, 'dressed');
    this._bump('decor', d);
    return d;
  }

  _drop(d) { this.decor.splice(this.decor.indexOf(d), 1); this._byId.delete(d.id); }
  /** Take away one decoration, or one thing a park came with. */
  removeDecor(id, { refund = false } = {}) {
    const d = this.get(id);
    if (!d || d.kind !== 'decor') return false;
    if (refund) this._pay(this.refundFor(d));
    this._drop(d);
    this.onDecor(d);
    if (d.park && this.get(d.park)) this.onPark(this.get(d.park), 'dressed');
    this._bump('decor', d);
    return true;
  }
  clearItem(park, item) {
    park.cleared.push({ x: item.x, z: item.z, r: 0.5 });
    this.onPark(park, 'dressed');
    this._bump('decor', park);
    return true;
  }

  /** The decoration, or the thing a park came with, nearest a point → { decor } | { park, item } | null */
  thingAt(x, z, reach = 1.6) {
    let best = null, bd = reach;
    for (const d of this.decor) { const l = Math.hypot(d.x - x, d.z - z) - Math.min(0.6, d.r * 0.4); if (l < bd) { bd = l; best = { decor: d }; } }
    const park = this.at(x, z);
    if (park) for (const item of this.itemsOf(park)) { if (item.kind.startsWith('tuft_')) continue; const l = Math.hypot(item.x - x, item.z - z); if (l < bd) { bd = l; best = { park, item }; } }
    return best;
  }

  /** Decorations give way to whatever was built over them since. */
  tidy(where = null) {
    const { land } = this.world;
    const lost = this.decor.filter((d) => (!where || (Math.abs(d.x - where.x) < 60 && Math.abs(d.z - where.z) < 60))
      && (land.isRoad(d.x, d.z) || this._walls(d.x, d.z, 0) || (!d.park && this._plotted(d))));
    if (!lost.length) return;
    for (const d of lost) this._drop(d);
    this.onDecor();
    this._bump('decor', null);
  }
  _plotted(d) { return ((this.world.services && this.world.services.list) || []).some((s) => s.plot && inPoly(s.plot.poly, d.x, d.z) && inRect(s, d.x, d.z, 0.5)); }

  // ------------------------------------------------------------------ undo (see core/History)
  keeper() {
    const facts = (p) => ({ park: p, region: p.region, style: p.style, seed: p.seed, name: p.name, cleared: p.cleared.slice() });
    return {
      look: () => ({ parks: this.list.map(facts), decor: this.decor.slice() }),
      diff: (before) => {
        const had = new Set(before.parks.map((w) => w.park)), stood = new Set(before.decor);
        const added = this.list.filter((p) => !had.has(p)), decorAdded = this.decor.filter((d) => !stood.has(d)), decorGone = before.decor.filter((d) => this.get(d.id) !== d);
        const changed = before.parks.filter((w) => this.get(w.park.id) !== w.park || w.region !== w.park.region || w.style !== w.park.style || w.seed !== w.park.seed || w.cleared.length !== w.park.cleared.length);
        return added.length || changed.length || decorAdded.length || decorGone.length ? { added, changed, decorAdded, decorGone } : null;
      },
      put: ({ added, changed, decorAdded, decorGone }) => {
        for (const d of decorAdded) if (this.get(d.id) === d) this._drop(d);
        for (const p of added) {                                   // what stood there before the park did stays
          this.list.splice(this.list.indexOf(p), 1);
          this._byId.delete(p.id);
          for (const d of this.decor) if (d.park === p.id) d.park = null;
          this.onPark(p, 'gone');
        }
        for (const p of [...added, ...changed.map((w) => w.park)]) this.world.land.release(p.id);
        for (const d of decorGone) if (!this.get(d.id)) { this.decor.push(d); this._byId.set(d.id, d); }
        for (const { park, region, style, seed, name, cleared } of changed) {
          if (!this.get(park.id)) { this.list.push(park); this._byId.set(park.id, park); }
          Object.assign(park, { style, seed, cleared: cleared.slice(), name: style === park.style ? park.name : name });
          this._settle(park, region, 'changed');
        }
        for (const d of [...decorAdded, ...decorGone]) { const p = this.at(d.x, d.z); d.park = p ? p.id : null; if (p) this.onPark(p, 'dressed'); }
        this.onDecor();
        this._bump('decor', null);
      },
    };
  }

  // ------------------------------------------------------------------ what a park is worth
  /** 0..1: how pleasant parks make a spot. Nearby parks add up, never past 1. */
  amenityAt(x, z) {
    let dull = 1;
    for (const p of this.list) {
      const root = Math.sqrt(p.area), reach = Math.min(260, 60 + 2.4 * root), d = Math.max(0, Math.hypot(p.x - x, p.z - z) - root * 0.45);
      if (d >= reach) continue;
      const t = 1 - d / reach;
      dull *= 1 - Math.min(1, PARK_STYLES[p.style].charm * Math.min(1, 0.35 + p.area / 2600) + p.extras) * Math.min(1, t * 1.6);
    }
    return 1 - dull;
  }
  weeklyUpkeep() { return this.list.reduce((n, p) => n + p.upkeep, 0); }
}
