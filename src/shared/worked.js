/**
 * Worked ground — areas that yield something to a crew: fields, woods, quarries (shared/areas.js holds the ground).
 *
 * What the work does to the ground is one number, 0..1, on the area while somebody works there: how worn the soil is, how
 * much of the wood stands, how much of the vein is left. It belongs to the ground, not to the area: it stays there when
 * the crew leaves, goes on changing by itself, and whoever comes next finds it. Extending, trimming, giving up, undoing
 * and redoing only move it about; none of them makes it better.
 *
 * On top of what an Area needs, a subclass gives in `is`:
 *   ground, fresh     the name of that number, and its value where nobody has worked yet (the best it can be)
 *   reach             metres of open ground the crew's carts cross to the nearest street
 * and the hooks
 *   measure(region, use)       what working this ground would be like → { reached, hands, upkeep, … }
 *   since(value, hours)        what becomes of the number while nobody works there
 */
import { Areas } from './areas.js';
import { GroundMemory } from './groundMemory.js';
import { clamp01 } from './math.js';

export const WEEK = 24 * 7;

export class Worked extends Areas {
  constructor(world, events, is) {
    super(world, events, is);
    this._left = new GroundMemory(world);
    this._hours = 0;
  }
  since(value) { return value; }

  // ------------------------------------------------------------------ the ground
  /** The average of fn(x, z) over a region, from every fifth sample. */
  _average({ cells, window: win }, fn) {
    let sum = 0, n = 0;
    for (let q = 0; q < cells.length; q += 5) { const i = cells[q] % win.N; sum += fn(i - win.h, (cells[q] - i) / win.N - win.h); n++; }
    return n ? sum / n : 0;
  }
  /** What earlier work has left of this ground, on average. */
  _known(region) { return this._left.read(region, (v, at) => this.since(v, this._hours - at), this.is.fresh); }
  /** Is this ground a crew has worked and left? */
  leftAt(x, z) { return !this.at(x, z) && !!this._left.at(x, z); }
  groundAt(x, z) {
    const area = this.at(x, z), left = area ? null : this._left.at(x, z);
    return area ? area[this.is.ground] : left ? this.since(left.value, this._hours - left.at) : this.is.fresh;
  }

  _settle(area, region, change) {
    const { ground, fresh } = this.is, old = area.held ? area.region : null;
    if (!old) area[ground] = this._known(region);
    else if (old !== region) {
      const now = new Set(region.cells), before = new Set(old.cells), only = (r, other) => ({ ...r, cells: r.cells.filter((k) => !other.has(k)) });
      const added = only(region, before), lost = only(old, now), kept = region.cells.length - added.cells.length;
      let own = area[ground], gone = own;
      if (area.was != null) {                                    // undone: the old ground as it was, the rest of it goes with the ground given back
        own = area.was;
        gone = clamp01((area[ground] * old.cells.length - own * kept) / Math.max(1, lost.cells.length));
      }
      if (lost.cells.length && Math.abs(gone - fresh) > 0.01) this._left.keep(lost, gone, this._hours);
      area[ground] = clamp01((own * kept + this._known(added) * added.cells.length) / Math.max(1, region.cells.length));
    }
    area.was = null;
    area.held = true;
    this._left.forget(region);
    super._settle(area, region, change);
  }
  _gone(area) {
    const { ground, fresh } = this.is;
    if (area.held && Math.abs(area[ground] - fresh) > 0.01) this._left.keep(area.region, area[ground], this._hours);
    area.held = false;
    this.onArea(area, 'gone');
  }

  // ------------------------------------------------------------------ the crew
  _near({ outline }) {
    for (const loop of outline) for (let q = 0; q < loop.length; q += 3) if (this.world.land.nearRoad(loop[q].x, loop[q].z, this.is.reach)) return true;
    return false;
  }
  _cutOff(area, reached) {
    if (area.reached && !reached) this.events.emit('notification', { kind: 'warning', title: `No way to ${area.name}`, text: 'Its street is gone, so nobody can work there. Lay another one beside it.' });
  }
  _spared(area) {
    const reached = this._near(area.region);
    if (reached !== area.reached) { this._cutOff(area, reached); area.reached = reached; this._bump('changed', area); }
  }
  _laid(area, change) {
    const now = this.measure(area.region, area.use);
    this._cutOff(area, now.reached);
    Object.assign(area, now);
    this.onArea(area, 'laid');
    const { api } = this.world.parks;
    if (api && api.tidy) api.tidy();                                  // what stood here for show makes way
    this._bump(change, area);
  }

  /** Work it for the other use. The ground is ready, so that costs little. */
  sow(id, use, opts = {}) {
    const area = this.get(id);
    if (!area || !this.is.types[use] || area.use === use || !this._retype(area, use, opts)) return false;
    this._turned(area);
    this._laid(area, 'changed');
    return true;
  }
  _turned() {}
  weeklyUpkeep() { return this.list.reduce((n, a) => n + (a.reached ? a.upkeep : 0), 0); }

  // ------------------------------------------------------------------ saved towns (see core/Save)
  save() { return { ...super.save(), hours: this._hours, left: this._left.save() }; }
  load({ hours, left, ...areas }) { this._hours = hours; this._left.load(left); super.load(areas); }
  _opened(area) {
    const now = this.measure(area.region, area.use);
    for (const k in now) if (!(k in area) || k === 'hands' || k === 'upkeep') area[k] = now[k];      // crew and cost go by today's catalogue
    this.onArea(area, 'opened');
  }

  // ------------------------------------------------------------------ undo (see core/History)
  _facts(area) { return { value: area[this.is.ground], size: area.area, at: this._hours }; }
  /** Ground added and given back takes what is left of its own with it (see _settle); the old ground is no better than it was then. */
  _restore(area, { value, size, at }, same) {
    const { ground, fresh } = this.is, worse = fresh ? Math.min : Math.max;
    if (area.held && area.area > size) area.was = worse(area[ground], same ? this.since(value, this._hours - at) : value);
  }
  keeper() { return { look: () => this._look(), diff: (before) => this._diffAreas(before), put: (diff) => this._putAreas(diff) }; }
}
