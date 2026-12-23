/**
 * Woodcutting as data: which woods a crew works, how much of them still stands, what they give. Holding ground is what
 * all areas do (shared/areas.js), and working it what fields and quarries do as well (shared/worked.js). No rendering
 * here, so it runs in node for the tests.
 *
 * Wood: { …area, kind: 'wood', use, thick 0..1 (how densely it was wooded, on average), stand 0..1, spare, reached, hands, upkeep }
 *   stand   the share of its trees still standing. It belongs to the ground: it stays when the crew leaves, and goes on
 *           growing back from what was left
 *   spare   stop at SPARED and take only what grows back; otherwise fell everything, after which nothing grows here again
 */
import { WOOD_USES, WOOD_IDS, WOOD_MIN, WOOD_MAX, WORK_REFUND, WORK_CHANGE, WOOD_REACH, THIN_WOODS, FELLING, REGROWTH, SPARED } from '../../shared/workCatalog.js';
import { Worked, WEEK } from '../../shared/worked.js';
import { clamp01 } from '../../shared/math.js';

const NAMES = [
  'Gallows Wood', 'The Long Stand', 'Parrot Wood', 'Old Growth', 'Cutlass Copse', 'Monkey Hollow', 'The Dark Mile', 'Sawyer’s Reach', 'Boar Wood', 'Captain’s Oaks',
  'The Tangle', 'Hangman’s Pines', 'Whistling Wood', 'Mosquito Stand', 'The Green Hold', 'Mast Wood', 'Deadfall', 'Cinnamon Hill', 'Owl Thicket', 'The Backwoods',
];
const WOOD = { kind: 'wood', key: 'use', noun: 'stretch of woods', types: WOOD_USES, refund: WORK_REFUND, change: WORK_CHANGE, min: WOOD_MIN, max: WOOD_MAX, reach: WOOD_REACH, ground: 'stand', fresh: 1 };
const EASE = 0.1;                // the last trees worth felling are the slowest to find

/** What stands after `hours` in which nobody fells anything. Bare ground stays bare. */
export const regrown = (stand, hours) => { if (stand <= 0) return 0; if (stand >= 1) return 1; const k = stand / (1 - stand) * Math.exp(4 * REGROWTH * hours / WEEK); return k / (1 + k); };
/** How freely a crew can fell, 0..1. */
export const easeOf = (stand, spare) => clamp01((stand - (spare ? SPARED : 0)) / EASE);

export class WoodsModel extends Worked {
  constructor(world, events) {
    super(world, events, { ...WOOD, suits: (x, z) => this.thickAt(x, z) >= THIN_WOODS && this.groundAt(x, z) > 0.03 });
    this.names = Object.fromEntries(WOOD_IDS.map((id) => [id, NAMES]));
  }

  /** How thickly a spot is wooded, 0..1; nothing where the trees made way for something. */
  thickAt(x, z) {
    const { api } = this.world.terrain;
    if (!api || !api.land) return this.plain ?? 0.8;              // a test world without a map
    return api.isCleared && api.isCleared(x, z) ? 0 : api.land.woods(x, z);
  }
  since(stand, hours) { return regrown(stand, hours); }

  measure(region, use) {
    const def = WOOD_USES[use];
    return { thick: this._average(region, (x, z) => this.thickAt(x, z)), reached: this._near(region), hands: Math.max(1, Math.round(region.area / 1000 * def.hands)), upkeep: Math.round(region.area / 1000 * def.upkeep) };
  }

  survey(shape, use, opts) {
    const s = super.survey(shape, use, opts);
    if (!s.region || !s.region.cells || !s.region.cells.length) return s;
    const m = this.measure(s.region, use), stand = this._known(s.region);
    return { ...s, ...m, stand, gives: this.yield(use, s.area, m.thick) * easeOf(stand, true), lasting: this.lasting(use, s.area, m.thick) };
  }
  /** Loads of timber, or florins for dye-wood, that a full crew takes from `area` m² in a week while trees are plenty. */
  yield(use, area, thick) { return this._all(use) * area / 1000 * thick * FELLING; }
  /** … and that the same ground gives for ever, if the crew leaves some standing. */
  lasting(use, area, thick) { return this._all(use) * area / 1000 * thick * REGROWTH; }
  _all(use) { const d = WOOD_USES[use]; return d.holds || d.worth; }

  /** Neighbours clear the edges of a wood, and undo gives them back: see how thickly each one is wooded now. */
  gauge() { for (const w of this.list) w.thick = this._average(w.region, (x, z) => this.thickAt(x, z)); }

  _bump(type, entity) {
    this.world.woods.version = ++this.version;
    this.events.emit('woods:changed', { type, entity, version: this.version });
  }
  _new({ from = null }) { return { spare: from ? from.spare : true }; }

  /** Leave some trees standing, or fell them all. */
  setSpare(id, spare) {
    const wood = this.get(id);
    if (!wood || wood.spare === !!spare) return false;
    wood.spare = !!spare;
    this._bump('changed', wood);
    return true;
  }

  // ------------------------------------------------------------------ what the woods give
  /** How many of its hands a wood has work for: few when they only take what grows back, none when it is bare. */
  wants(wood) { return wood.reached ? wood.hands * (wood.stand < 0.02 ? 0 : 0.3 + 0.7 * easeOf(wood.stand, wood.spare)) : 0; }
  /** What it gives this week with a full crew, in loads or florins. */
  givesNow(wood) { return wood.reached ? this.yield(wood.use, wood.area, wood.thick) * easeOf(wood.stand, wood.spare) : 0; }
  /** Per use: areas, 1,000 m², jobs, and what they give in a week with every hand there. */
  totals() {
    const out = Object.fromEntries(WOOD_IDS.map((id) => [id, { areas: 0, area: 0, hands: 0, gives: 0 }]));
    for (const w of this.list) { const t = out[w.use]; t.areas++; t.area += w.area / 1000; t.hands += this.wants(w); t.gives += this.givesNow(w); }
    return out;
  }

  /** An hour goes by. `worked` is the share of the hands who turned up, `room` whether the yard can take more timber (0..1). */
  hour(worked, room = 1) {
    this._hours++;
    this.gauge();
    for (const w of this.list) {
      const before = w.stand, felled = w.reached ? FELLING / WEEK * worked * easeOf(before, w.spare) * (w.use === 'timber' ? room : 1) : 0;
      w.stand = clamp01(regrown(before, 1) - felled);
      if (w.stand < 0.002) w.stand = 0;
      if (before > 0 && w.stand === 0) this.events.emit('notification', { kind: 'info', title: `${w.name} is bare`, text: 'Nothing is left to fell, and nothing will grow back. Give the ground up and use it for something else.' });
      else if (w.spare && before >= SPARED + EASE && w.stand < SPARED + EASE) this.events.emit('notification', { kind: 'info', title: `${w.name} is thinned out`, text: 'The rest of the trees stay, to seed new ones. From now on it gives what grows back.' });
    }
  }

  // ------------------------------------------------------------------ undo (see core/History)
  _facts(w) { return { ...super._facts(w), spare: w.spare }; }
  _differs({ area, spare }) { return area.spare !== spare; }
  _restore(w, facts, same) { super._restore(w, facts, same); w.spare = facts.spare; }
}
