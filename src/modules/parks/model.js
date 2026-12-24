/**
 * Parks and decorations as data: what there is, what may go where, what it costs and what it does for the
 * neighbours. Holding ground, growing and giving way is what all areas do (shared/areas.js). No rendering here (see
 * index.js), so it runs in node for the tests.
 *
 * Park:  { id, kind: 'park', style, name, seed, x, z, area, bounds, outline, region, layout, cleared, decor }
 * Decor: { id, kind: 'decor', type, prop, x, z, yaw, s, r, park }   park = id of the park it stands in, or null
 */
import { AREA_KINDS, isArea } from '../../shared/areaKinds.js';
import { PARK_STYLES, PARK_REFUND, PARK_MIN, PARK_MAX, DECOR } from '../../shared/parkCatalog.js';
import { Areas } from '../../shared/areas.js';
import { hash2 } from '../../shared/random.js';
import { inPoly, inRect } from '../../shared/plots.js';
import { layOut } from './layout.js';

const NAMES = {
  grove: ['Dead Man’s Green', 'Parrot Grove', 'Widow’s Walk', 'Coconut Row', 'Lizard Green', 'The Long Shade', 'Marooners’ Rest', 'Old Tortuga Green', 'Whistling Palms', 'Goat’s Leap'],
  market: ['Fishwives’ Square', 'Silk Market', 'Rumseller’s Square', 'Plunder Row', 'The Threepenny', 'Turtle Market', 'Barter Square', 'Spice Steps'],
  garden: ['Surgeon’s Garden', 'Physic Garden', 'The Apothecary’s Beds', 'Feverfew Garden', 'Aloe Court', 'Madame’s Garden', 'The Lime Walk'],
  battery: ['King’s Teeth', 'The Half Moon', 'Black Battery', 'Gunner’s Rest', 'Old Thunder', 'The Watchdogs', 'Powder Point'],
};
/** Decorations stand anywhere else: in parks, in yards, on open ground. */
const HOLDS = Object.fromEntries(['farm', 'wood', 'quarry'].map((k) => [k, AREA_KINDS[k].blocks]));

const PARK = { kind: 'park', key: 'style', noun: 'park', types: PARK_STYLES, refund: PARK_REFUND, min: PARK_MIN, max: PARK_MAX };

export class ParksModel extends Areas {
  constructor(world, events) {
    super(world, events, PARK);
    this.names = NAMES;
    this.decor = [];
    /** index.js hooks in here to draw what changed: onArea(park, 'laid' | 'dressed' | 'gone') and onDecor() */
    this.onDecor = () => {};
  }
  _new() { return { cleared: [] }; }

  _bump(type, entity) {
    this.version++;
    // what the player added makes a park a little finer, up to a point
    for (const p of this.list) p.extras = 0;
    for (const d of this.decor) { const p = d.park && this._byId.get(d.park); if (p) p.extras = Math.min(0.2, p.extras + 0.01); }
    this.world.parks.version = this.version;
    this.events.emit('parks:changed', { type, entity, version: this.version });
  }

  // ------------------------------------------------------------------ laying out
  _laid(park, change) {
    park.layout = layOut(this.world, park.region, { style: park.style, seed: park.seed });
    park.upkeep = this._upkeep(park);
    for (const d of this.decor) if (this.at(d.x, d.z) === park) d.park = park.id; else if (d.park === park.id) d.park = null;
    this.onArea(park, 'laid');
    this._bump(change, park);
  }
  _upkeep({ area, style }) { return Math.round(area / 100 * PARK_STYLES[style].upkeep); }
  _gone(park) { this.onArea(park, 'gone'); }
  _spared(park) { if (park.layout.gates.length < 2) this._laid(park, 'changed'); }       // a new street may be a new way in

  /** What still stands of the layout after the player cleared or decorated over parts of it. */
  itemsOf(park) {
    const gone = [...park.cleared, ...this.decor.filter((d) => d.park === park.id)];
    return park.layout.items.filter((it) => !gone.some((g) => (g.x - it.x) ** 2 + (g.z - it.z) ** 2 < g.r * g.r));
  }

  /** Change the style (paid like a new park, less half of the old one) or draw another layout (free). */
  restyle(id, style, opts = {}) {
    const park = this.get(id);
    if (!park || !PARK_STYLES[style] || !this._retype(park, style, opts)) return false;
    park.seed = hash2(park.seed, 77);
    park.cleared = [];
    this._laid(park, 'changed');
    return true;
  }

  remove(id, opts = {}) {
    const park = this.get(id);
    if (!park) return false;
    if (opts.refund) this._pay(this.refundFor(park));
    for (const d of this.decor.filter((x) => x.park === id)) this._dropDecor(d);
    this.onDecor();
    return super.remove(id);
  }
  refundFor(e) {
    if (e.kind === 'decor') return Math.round(DECOR[e.type].cost * PARK_REFUND);
    return Math.round((e.area * PARK_STYLES[e.style].cost + this.decor.reduce((a, d) => a + (d.park === e.id ? DECOR[d.type].cost : 0), 0)) * PARK_REFUND);
  }

  reshape() { super.reshape(); this.tidy(); }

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
    if (c && HOLDS[c.kind]) return no(HOLDS[c.kind]);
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

  decorate(type, x, z, { yaw = null, free = false, silent = false, s = null, far = 0 } = {}) {
    const ok = this.canDecorate(type, x, z, { free });
    if (!ok.ok) { this.lastError = ok.reason; if (!silent) this._refuse(ok.reason, {}); return null; }
    const def = DECOR[type], n = hash2(Math.round(x * 16), Math.round(z * 16) ^ this._next);
    const park = this.at(x, z);
    const d = { id: 'decor-' + this._next++, kind: 'decor', type, prop: def.kinds[n % def.kinds.length], name: def.name, x, z, yaw: yaw == null ? this.facing(type, x, z) : yaw, s: s || (def.free ? 0.88 + (n >>> 8) % 100 / 400 : 1), r: def.r, park: park ? park.id : null, far };
    this.decor.push(d);
    this._byId.set(d.id, d);
    if (!free) { this.world.economy.money -= def.cost; this.events.emit('economy:changed', this.world.economy); }
    this.onDecor(d);
    if (park) this.onArea(park, 'dressed');
    this._bump('decor', d);
    return d;
  }

  _dropDecor(d) { this.decor.splice(this.decor.indexOf(d), 1); this._byId.delete(d.id); }
  /** Take away one decoration, or one thing a park came with. */
  removeDecor(id, { refund = false } = {}) {
    const d = this.get(id);
    if (!d || d.kind !== 'decor') return false;
    if (refund) this._pay(this.refundFor(d));
    this._dropDecor(d);
    this.onDecor(d);
    if (d.park && this.get(d.park)) this.onArea(this.get(d.park), 'dressed');
    this._bump('decor', d);
    return true;
  }
  clearItem(park, item) {
    park.cleared.push({ x: item.x, z: item.z, r: 0.5 });
    this.onArea(park, 'dressed');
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
      && (land.isRoad(d.x, d.z) || this._walls(d.x, d.z, 0) || (!d.park && (this._plotted(d) || this._sown(d)))));
    if (!lost.length) return;
    for (const d of lost) this._dropDecor(d);
    this.onDecor();
    this._bump('decor', null);
  }
  _sown(d) { const c = this.world.land.at(d.x, d.z); return !!c && c.kind !== 'park' && isArea(c.kind); }
  _plotted(d) { return ((this.world.services && this.world.services.list) || []).some((s) => s.plot && inPoly(s.plot.poly, d.x, d.z) && inRect(s, d.x, d.z, 0.5)); }

  // ------------------------------------------------------------------ saved towns (see core/Save)
  _keeps(park) { const { layout: { gates, blind, yaw }, extras, ...own } = super._keeps(park); return { ...own, as: { gates, blind, yaw } }; }
  _opened(park) {
    const { style, seed, as } = park;
    delete park.as;
    park.layout = layOut(this.world, park.region, { style, seed, as });
    park.upkeep = this._upkeep(park);
    this.onArea(park, 'opened');
  }
  save() { return { ...super.save(), decor: this.decor }; }
  load({ decor, ...areas }) {
    for (const d of decor) if (DECOR[d.type]) { this.decor.push(d); this._byId.set(d.id, d); }
    super.load(areas);
    this.onDecor();
  }

  // ------------------------------------------------------------------ undo (see core/History)
  _facts(p) { return { seed: p.seed, cleared: p.cleared.slice() }; }
  _differs(w) { return w.seed !== w.area.seed || w.cleared.length !== w.area.cleared.length; }
  _restore(park, { seed, cleared }) { Object.assign(park, { seed, cleared: cleared.slice() }); }
  keeper() {
    return {
      look: () => ({ parks: this._look(), decor: this.decor.slice() }),
      diff: (before) => {
        const stood = new Set(before.decor), parks = this._diffAreas(before.parks);
        const decorAdded = this.decor.filter((d) => !stood.has(d)), decorGone = before.decor.filter((d) => this.get(d.id) !== d);
        return parks || decorAdded.length || decorGone.length ? { parks, decorAdded, decorGone } : null;
      },
      put: ({ parks, decorAdded, decorGone }) => {
        for (const d of decorAdded) if (this.get(d.id) === d) this._dropDecor(d);
        // what stood there before the park did stays
        for (const p of (parks && parks.added) || []) for (const d of this.decor) if (d.park === p.id) d.park = null;
        for (const d of decorGone) if (!this.get(d.id)) { this.decor.push(d); this._byId.set(d.id, d); }
        if (parks) this._putAreas(parks);
        for (const d of [...decorAdded, ...decorGone]) { const p = this.at(d.x, d.z); d.park = p ? p.id : null; if (p) this.onArea(p, 'dressed'); }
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
