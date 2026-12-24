/**
 * Quarries as data: which rock a crew works, and what comes out of it. See shared/areas.js for how ground is held and
 * shared/worked.js for how it is worked. No rendering here, so it runs in node for the tests.
 *
 * Quarry: { …area, kind: 'quarry', use, rock 0..1, ore 0..1 (on average under it), vein 0..1, reached, hands, upkeep }
 *   vein   the share of the copper still in the ground. Stone does not run out; a vein does
 */
import { QUARRY_USES, QUARRY_IDS, QUARRY_MIN, QUARRY_MAX, WORK_REFUND, WORK_CHANGE, QUARRY_REACH, THIN_ROCK, THIN_ORE, MINING } from '../../shared/workCatalog.js';
import { Worked, WEEK } from '../../shared/worked.js';
import { clamp01 } from '../../shared/math.js';

const NAMES = [
  'The Anvil', 'Broken Tooth', 'Goat Ledge', 'The White Face', 'Widowmaker', 'Echo Pit', 'Hammer Hill', 'The Steps', 'Raven Rock', 'Old Ribs',
  'Chapel Quarry', 'The Bite', 'Powder Ledge', 'Grindstone', 'Skull Bluff', 'Lookout Pit', 'The Cut', 'Iron Shoulder', 'Lizard Rock', 'Thunder Shelf',
];
const QUARRY = { kind: 'quarry', key: 'use', noun: 'quarry', types: QUARRY_USES, refund: WORK_REFUND, change: WORK_CHANGE, min: QUARRY_MIN, max: QUARRY_MAX, reach: QUARRY_REACH, ground: 'vein', fresh: 1, level: 0.45, pocket: 300 };

export class QuarriesModel extends Worked {
  constructor(world, events) {
    super(world, events, { ...QUARRY, suits: (x, z, use) => this.rockAt(x, z) >= THIN_ROCK && (use !== 'ore' || this.oreAt(x, z) >= THIN_ORE) });
    this.names = Object.fromEntries(QUARRY_IDS.map((id) => [id, NAMES]));
  }

  _land() { const { api } = this.world.terrain; return api && api.land; }
  rockAt(x, z) { const land = this._land(); return land ? land.stone(x, z) : this.plain ?? 0.9; }
  oreAt(x, z) { const land = this._land(); return land && land.ore ? land.ore(x, z) : this.veins ? this.veins(x, z) : 0; }

  measure(region, use) {
    const def = QUARRY_USES[use];
    return { rock: this._average(region, (x, z) => this.rockAt(x, z)), ore: this._average(region, (x, z) => this.oreAt(x, z)), reached: this._near(region), hands: Math.max(1, Math.round(region.area / 1000 * def.hands)), upkeep: Math.round(region.area / 1000 * def.upkeep) };
  }
  survey(shape, use, opts) {
    const s = super.survey(shape, use, opts);
    if (!s.region || !s.region.cells || !s.region.cells.length) return s;
    const m = this.measure(s.region, use), vein = this._known(s.region);
    return { ...s, ...m, vein, gives: vein > 0 || use === 'stone' ? this.yield(use, s.area, m) : 0 };
  }
  /** Loads of stone, or florins for ore, that a full crew takes from `area` m² in a week. */
  yield(use, area, { rock, ore }) { const d = QUARRY_USES[use]; return area / 1000 * (use === 'ore' ? d.earns * ore : d.gives * rock); }

  _bump(type, entity) {
    this.world.quarries.version = ++this.version;
    this.events.emit('quarries:changed', { type, entity, version: this.version });
  }
  /** Stone can be cut anywhere in it, copper only where there is any. */
  canChange(quarry, use) { return use !== 'ore' || (quarry.ore >= THIN_ORE && quarry.vein > 0); }
  sow(id, use, opts = {}) {
    const quarry = this.get(id);
    if (quarry && !this.canChange(quarry, use)) { this._refuse('there is no copper here', opts); return false; }
    return super.sow(id, use, opts);
  }

  _keeps(quarry) { const { before, ...own } = super._keeps(quarry); return own; }

  // ------------------------------------------------------------------ what comes out
  idle(quarry) { return !quarry.reached || (quarry.use === 'ore' && quarry.vein <= 0); }
  wants(quarry) { return this.idle(quarry) ? 0 : quarry.hands; }
  givesNow(quarry) { return this.idle(quarry) ? 0 : this.yield(quarry.use, quarry.area, quarry); }
  totals() {
    const out = Object.fromEntries(QUARRY_IDS.map((id) => [id, { areas: 0, area: 0, hands: 0, gives: 0 }]));
    for (const q of this.list) { const t = out[q.use]; t.areas++; t.area += q.area / 1000; t.hands += this.wants(q); t.gives += this.givesNow(q); }
    return out;
  }
  hour(worked) {
    this._hours++;
    for (const q of this.list) {
      if (q.use !== 'ore' || this.idle(q)) continue;
      const before = q.vein;
      q.vein = Math.max(0, before - MINING * worked / WEEK);
      if (q.vein < 1e-6) q.vein = 0;
      if (before >= 0.2 && q.vein < 0.2) this.events.emit('notification', { kind: 'info', title: `The vein in ${q.name} thins out`, text: 'A few more weeks and the copper is gone. The rock can still be quarried for stone.' });
      if (before > 0 && q.vein === 0) this.events.emit('notification', { kind: 'warning', title: `${q.name} is worked out`, text: 'No copper is left. Change it to stone, or give it up.' });
    }
  }
}
