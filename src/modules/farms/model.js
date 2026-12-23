/**
 * Fields as data: which ground they take, what the soil under them yields, how worn it is and who works there.
 * Holding ground, growing and giving way to streets is what all areas do (shared/areas.js). No rendering here (see
 * index.js), so it runs in node for the tests.
 *
 * Field: { …area, kind: 'farm', use, soil 0..1 (average under it), worn 0..1, ripe 0..1, reached, hands, upkeep, yaw }
 *   ripe     how far the crop has come since it was sown; a new field or a new crop starts at 0
 *   worn     tobacco wears the soil out, food crops rest it. It stays with the field when its use changes
 *   reached  a street comes near enough for people to work there
 */
import { FARM_USES, FARM_IDS, FARM_MIN, FARM_MAX, FARM_REFUND, FARM_REACH, GROWING_DAYS, WORN_YIELD } from '../../shared/farmCatalog.js';
import { Areas } from '../../shared/areas.js';
import { clamp01 } from '../../shared/math.js';

const NAMES = [
  'Long Acre', 'Widow’s Field', 'The Bottoms', 'Heron Field', 'Deadwood Clearing', 'Crow Acre', 'Marsh End', 'Old Diego’s Field', 'The Ferryman’s Piece', 'Turtle Bend',
  'Nine Rows', 'Governor’s Folly', 'Saint Lucy’s Glebe', 'The Stumps', 'Barefoot Field', 'Lizard Acre', 'Quarter Mile', 'The Overflow', 'Half Share', 'Rooster Hill',
];
const FARM = { kind: 'farm', key: 'use', noun: 'field', types: FARM_USES, refund: FARM_REFUND, min: FARM_MIN, max: FARM_MAX };
const POOR = 0.12;               // terrain/Land.js POOR_SOIL: not worth the plough
const STEP = 4;                  // the soil is looked up on a grid this fine
const HOURS = 24 * 7;

export class FarmsModel extends Areas {
  constructor(world, events) {
    super(world, events, { ...FARM, suits: (x, z) => this.soilAt(x, z) >= POOR });
    this.names = Object.fromEntries(FARM_IDS.map((id) => [id, NAMES]));
    this._soil = null;
  }

  /** The soil at a spot, 0..1. Remembered: a field asks for thousands of spots while it is being drawn. */
  soilAt(x, z) {
    const land = this.world.terrain.api && this.world.terrain.api.land;
    if (!land) return this.plain ?? 0.7;                          // a test world without a map
    const half = this.world.half, n = Math.ceil(2 * half / STEP) + 1, i = Math.round((x + half) / STEP), j = Math.round((z + half) / STEP);
    if (i < 0 || j < 0 || i >= n || j >= n) return 0;
    if (!this._soil) this._soil = new Float32Array(n * n).fill(-1);
    const k = j * n + i;
    if (this._soil[k] < 0) this._soil[k] = land.soil(i * STEP - half, j * STEP - half);
    return this._soil[k];
  }

  /** What a field on this ground would be like → { soil, reached, hands, upkeep } */
  measure(region, use) {
    const { cells, window: win } = region, def = FARM_USES[use];
    let soil = 0, n = 0;
    for (let q = 0; q < cells.length; q += 5) { const i = cells[q] % win.N; soil += this.soilAt(i - win.h, (cells[q] - i) / win.N - win.h); n++; }
    return { soil: n ? soil / n : 0, reached: this._reached(region), hands: Math.max(1, Math.round(region.area / 1000 * def.hands)), upkeep: Math.round(region.area / 1000 * def.upkeep) };
  }
  _reached({ outline }) {
    for (const loop of outline) for (let q = 0; q < loop.length; q += 3) if (this.world.land.nearRoad(loop[q].x, loop[q].z, FARM_REACH)) return true;
    return false;
  }

  survey(shape, use, opts) {
    const s = super.survey(shape, use, opts);
    if (!s.region || !s.region.cells || !s.region.cells.length) return s;
    const m = this.measure(s.region, use);
    return { ...s, ...m, gives: this.harvest(use, s.area, m.soil) };
  }
  /** People fed, or florins a week for cured leaf, from `area` m² with a full crew. */
  harvest(use, area, soil, worn = 0) { const d = FARM_USES[use]; return (d.feeds || d.earns) * area / 1000 * soil * (1 - (1 - WORN_YIELD) * worn); }

  _bump(type, entity) {
    this.world.farms.version = ++this.version;
    this.events.emit('farms:changed', { type, entity, version: this.version });
  }
  _new({ from = null }) { return { worn: from ? from.worn : 0, ripe: from ? from.ripe : 0, yaw: from ? from.yaw : null }; }
  _laid(farm, change) {
    const roads = this.world.roads.api, hit = roads && roads.nearest ? roads.nearest(farm.x, farm.z, 140) : null;
    if (farm.yaw == null) farm.yaw = hit && hit.tangent ? Math.atan2(hit.tangent.x, hit.tangent.z) : 0;    // furrows run along the street
    Object.assign(farm, this.measure(farm.region, farm.use));
    this.onArea(farm, 'laid');
    this._bump(change, farm);
  }
  _settle(farm, region, change) {
    if (change === 'grown') farm.ripe *= farm.area / region.area;      // the new ground has yet to be sown
    super._settle(farm, region, change);
  }
  _gone(farm) { this.onArea(farm, 'gone'); }
  _spared(farm) {
    const reached = this._reached(farm.region);
    if (reached !== farm.reached) { farm.reached = reached; this._bump('changed', farm); }
  }

  /** Sow the other crop: paid like a new field, less half of the old one. It has to grow first. */
  sow(id, use, opts = {}) {
    const farm = this.get(id);
    if (!farm || !FARM_USES[use] || farm.use === use || !this._retype(farm, use, opts)) return false;
    farm.ripe = 0;
    this._laid(farm, 'changed');
    return true;
  }

  // ------------------------------------------------------------------ what the fields give
  /** 0..1 of what the best soil would give, before counting how many hands turned up. */
  yieldOf(farm) { return farm.reached ? farm.soil * farm.ripe * (1 - (1 - WORN_YIELD) * farm.worn) : 0; }
  /** Per use: fields, hectares × 10, jobs, and the 1,000 m² of best soil they are worth now. */
  totals() {
    const out = Object.fromEntries(FARM_IDS.map((id) => [id, { fields: 0, area: 0, hands: 0, good: 0 }]));
    for (const f of this.list) {
      const t = out[f.use];
      t.fields++; t.area += f.area / 1000;
      if (f.reached) { t.hands += f.hands; t.good += f.area / 1000 * this.yieldOf(f); }
    }
    return out;
  }
  weeklyUpkeep() { return this.list.reduce((n, f) => n + (f.reached ? f.upkeep : 0), 0); }

  /** An hour goes by. `worked` is the share of the hands who turned up: nothing grows and no soil wears without them. */
  hour(worked) {
    for (const f of this.list) {
      const def = FARM_USES[f.use], busy = f.reached ? worked : 0, before = f.worn;
      f.ripe = clamp01(f.ripe + busy / (GROWING_DAYS * 24));
      f.worn = clamp01(f.worn + (def.wear > 0 ? def.wear * busy * f.ripe : def.wear) / HOURS);
      if (before < 0.6 && f.worn >= 0.6) this.events.emit('notification', { kind: 'info', title: `${f.name} is tired`, text: 'Tobacco has worn the soil out, and the harvest shrinks. A few weeks of food crops would rest it.' });
    }
  }

  // ------------------------------------------------------------------ undo (see core/History)
  _facts(f) { return { ripe: f.ripe, yaw: f.yaw }; }
  /** Another crop stands as high as it did; the same one has only grown since. */
  _restore(f, { ripe, yaw }, same) { f.ripe = same ? Math.max(ripe, f.ripe) : ripe; f.yaw = yaw; }
  keeper() { return { look: () => this._look(), diff: (before) => this._diffAreas(before), put: (diff) => this._putAreas(diff) }; }
}
