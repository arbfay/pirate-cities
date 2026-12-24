/**
 * Economy, population and demand model.
 *
 *  - Land is zoned for one of eight uses (shared/zoneCatalog.js): four zones with a choice in each between a use that
 *    serves the town and one that earns more. What the first kind does is kept in `economy.needs`, all 0..1:
 *      supplied   share of the town the shops and taverns keep supplied       → happiness
 *      fed        share of the town the fishermen feed                        → counts as grain in every home
 *      builders   how busy the builders' yards can be kept                    → faster building, sooner improvements
 *      cargo      share of the export trade the warehouses can ship           → what trading houses and curing sheds earn
 *    Fields (farms module) come in here as well: food crops feed those the fishermen do not, tobacco sells for its full
 *    price only as far as curing sheds can dry it and warehouses ship it. `fed` counts fish and crops together.
 *    Woods and quarries (works module) bring timber and stone to the town's yard (yard.js), which hands them out to the
 *    houses, or dye-wood and copper for export.
 *  - Occupancy is per building and counted in **whole households**: every game hour each finished
 *    home draws for arrivals at a rate proportional to its *empty* homes, scaled by the
 *    demand for homes, happiness and local provisions. A finished house takes its first household within a game
 *    hour or two and is full in half a game day, so "the house is finished" and "someone lives there"
 *    are never far apart. Households leave again when the city is unhappy or jobless.
 *  - Vacancy (which drives the demand for homes down) is measured only over homes that have already had
 *    SETTLE_HOURS to fill. Without that, a street of freshly finished houses reads as 100 % oversupply,
 *    demand collapses to 0, the move-in rate collapses with it and the city never populates.
 *  - Jobs come from the market, workshops and waterfront plus service-building staff.
 *  - Happiness blends service coverage, shops, who lives here, parks, tax pressure, unemployment, traffic and
 *    pollution — what settlers expect of a new town until somebody lives there.
 *  - Demand is kept per use (`demandByUse`): how far the town is from having enough of it. A zone's own figure
 *    (`demand`) is the larger of its two.
 *  - Ships that call (trade.js) buy what the warehouses kept back for them. What that and the charters change is in
 *    `economy.perks`: plain factors, applied here where the figure they belong to is worked out.
 *  - Money flows continuously (per game minute); income / expenses are quoted **per game week**
 *    (`economy.period === 'week'`, ARCHITECTURE §4; the HUD labels flows from `economy.period`) and
 *    a budget report closes every Monday 00:00 from the same hourly loop that accumulates it.
 *
 * Everything here is O(buildings) once per game hour and O(1) per minute.
 */
import { clamp, clamp01, lerp, damp } from '../../shared/math.js';
import { LOCAL_IDS } from './services.js';
import { USES, USE_IDS, ZONES, ZONE_IDS, SERVES, zoneOf, capacityOf } from '../../shared/zoneCatalog.js';
import { FARM_USES, RAW_LEAF, CURES } from '../../shared/farmCatalog.js';
import { SAWS, houseNeeds, nothing } from '../../shared/materials.js';
import { SERVICE_TYPES } from '../../shared/portServices.js';
import { GOODS, PLAIN, SMOKES, noGoods } from '../../shared/trade.js';
import { takeOver } from '../../shared/pack.js';
import { Yard } from './yard.js';
import { MONTHS } from './clock.js';
import { roadUpkeep } from '../../shared/roadPrices.js';

/** What a building holds when its record does not say. */
const estimateCapacity = (b) => capacityOf(b.type, (b.w || 16) * (b.d || 16) / 64, b.level);

// a building's taxable base grows 5 % per level above 1 (level 5 → +20 %): better-off households,
// more productive businesses — and the one level-up reward that industry gets whatever its job count
export const LEVEL_TAX_BONUS = 0.05;
const levelTaxFactor = (level) => 1 + LEVEL_TAX_BONUS * (Math.max(1, Math.min(5, level || 1)) - 1);
// what a home right beside a fine park gains in land value and in cheer
const PARK_VALUE = 0.16, PARK_CHEER = 0.07;
const ADMIN_COST = 550; // city hall & administration per week
const HOURS_PER_WEEK = 24 * 7;
const WORKING_SHARE = 0.62; // share of residents in the labour force
const HOUSEHOLD_SIZE = 2.4; // average people per household (capacity → homes)
const HOURS_PER_DAY = 24;

// --- occupancy model -----------------------------------------------------------------------------
const FILL_PER_HOUR = 0.22;        // share of a building's EMPTY homes that fill in one game hour at full demand
const MAX_MOVE_IN_PER_HOUR = 2;    // households per building per hour (a tower fills over days, not seconds)
const SETTLE_HOURS = 18;           // a just-finished home counts as pipeline, not oversupply, for its first day
const TARGET_OCCUPANCY = 0.94;     // natural vacancy: a healthy city is never 100 % full
const HOUSEHOLD_SIZES = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 5]; // drawn per move-in, mean 2.38 ≈ HOUSEHOLD_SIZE
// A founding village is self-employed (shops, farms, trades). Without this floor a town of nothing but homes
// start is 100 % unemployed, happiness falls to the clamp and the first residents move straight out.
function informalJobs(pop) { return Math.min(40, 10 + pop * 0.1); }

/** What the tax rates do to happiness: 10 % is neutral, 15 % → −0.11, 5 % → +0.11. */
export function taxMood(rates) {
  return (0.10 - (rates.homes * 2 + rates.market + rates.workshops + rates.waterfront) / 5) * 2.2;
}

// --- what the uses of land do for the town ---------------------------------------------------------
const FED_AT_MOST = 0.6;           // nobody lives on fish alone
/** Jobs of each use a balanced town wants per inhabitant (they add up to nearly everybody who works). */
const WANTED = { shop: 1 / SERVES.shop, trade: 0.09, craft: 0.08, curing: 0.13, fishing: FED_AT_MOST / SERVES.fishing };
const DOCKHANDS = 0.4;             // warehouse workers it takes to ship what one merchant or curer turns over
const EXPORTS = ['trade', 'curing'];
const TAUGHT = 0.15;               // what old sailors add to the training of the crews while they go round with them
const BRAWLS = 0.06;               // happiness lost while crews ashore turn the town upside down
const COMPANY = 0.08;              // settled families lift the mood by this much, a town of lodgers lowers it
const SUPPLIES = 0.25;             // happiness between a town without shops and one that lacks nothing
const GRAIN = 2;                 // ƒ a week for the grain one person eats: it comes by ship, fish and garden greens do not
const GRAIN_FLEET = 3000;          // feeding this many from abroad doubles the price: the ships have to come from further away
const NEW_TOWN = 0.72;             // how settlers picture a town nobody lives in (World starts it there too)
const JOBLESS_TAX = 0.2;           // what somebody without work still pays of the tax on homes
/** How readily they pack up when life turns sour: a family has more to lose than a lodger. */
const RESTLESS = { cottage: 0.7, lodging: 1.5 };
const THIRST = { cottage: 0.7, lodging: 1.7 };   // what they drink, and the trouble it makes, against the average

/** What the books hold between one hour and the next, besides `world.economy`. */
const BOOKS = ['_hourlyNet', '_minuteInHour', '_period', '_weekKey', '_weekStart', '_lastReport', '_prevReport', '_demandTarget', '_happinessTarget', 'hourCount', '_newCityBonus', '_lv'];

const SLOT = Object.fromEntries(LOCAL_IDS.map((id, index) => [id, index]));

// A local parish can absorb half the pressure to leave during hard times.
export function departureRate(hardship, water, grain, relief) {
  const shortage = (1 - Math.min(water, grain)) * 0.035 / HOURS_PER_DAY;
  return (hardship + shortage) * (1 - 0.5 * relief);
}

/**
 * What a use earns against its full worth. An exporter sells half when no warehouse can ship the rest; shops, builders,
 * fishermen and warehouses live off what the town needs of them (`economy.busy`), and stand idle once it has enough.
 */
export const worth = (e, use) => (EXPORTS.includes(use) ? (0.5 + 0.5 * e.needs.cargo) * (e.perks || PLAIN).exports : use in e.busy ? 0.4 + 0.6 * e.busy[use] : 1);
/** ƒ a week for one person's grain, when so many live on it. */
export const grainPrice = (mouths) => GRAIN * (1 + Math.min(1, mouths / GRAIN_FLEET));
/** What a harvest of leaf fetches of its best price: a third raw, the rest as far as it is cured and shipped. */
export const leafWorth = (cured, cargo) => RAW_LEAF + (1 - RAW_LEAF) * cured * cargo;
/** Dye-wood and ore need no work in town, only a ship: half their price without a warehouse, all of it with enough. */
export const rawWorth = (cargo) => 0.5 + 0.5 * cargo;
const NO_WORKS = { hands: 0, gives: 0 };
const NO_FIELDS = { crops: { fields: 0, area: 0, hands: 0, good: 0 }, tobacco: { fields: 0, area: 0, hands: 0, good: 0 } };
/** What people pay and get done, by how content they are: all of it from 70 % up, little more than half of it below 25 %. */
export const spirit = (happiness) => 0.55 + 0.45 * clamp01((happiness - 0.25) / 0.45);
/** Do strangers want to settle here? Not in a miserable town, nor in one where every third man has no work. */
export const welcome = (happiness, unemployment) => clamp01((happiness - 0.25) / 0.3) * (1 - clamp01((unemployment - 0.12) / 0.2));
const perUse = (make) => Object.fromEntries(USE_IDS.map((u) => [u, make(u)]));
const perZone = (make) => Object.fromEntries(ZONE_IDS.map((z) => [z, make(z)]));

// Weekly rates. Gold in a hide remains available to spend. The watch deters theft
// of the exposed balance, and the rate scales up as the settlement grows.
export function portAccounts(e, storage) {
  const gold = Math.max(0, e.money);
  const protectedGold = Math.min(gold, storage);
  const exposed = gold - protectedGold;
  const perks = e.perks || PLAIN, trouble = e.trade ? e.trade.trouble : 0;      // crews ashore drink, and help themselves
  const theft = exposed * 0.005 * Math.min(1, e.population / 100) * (1 - 0.8 * e.coverage.watch) * perks.theft * (1 + 1.5 * trouble) * (e.trade && e.trade.robbedFor > 0 ? 3 : 1);
  const excise = e.population * e.thirst * e.coverage.pub * 1.3 * perks.excise * (1 + 0.5 * trouble);
  const goods = USE_IDS.reduce((sum, u) => sum + (e.uses[u] ? e.uses[u].jobs * USES[u].duty * worth(e, u) : 0), 0) * e.jobFill * e.spirit;
  const duties = goods * e.coverage.customs * (0.65 + e.education * 0.55) * perks.duties;
  return { protectedGold, storage, exposed, theft, excise, duties };
}

export class Economy {
  constructor(world, events, services, rng) {
    this.world = world;
    this.events = events;
    this.services = services;
    this.rng = rng;
    const e = world.economy;
    Object.assign(e, {
      employed: 0,
      unemployment: 0,
      jobFill: 0,
      net: 0,
      education: 0.1, disorder: 0,
      pollution: 0,
      congestion: 0,
      landValue: 0.3,
      amenity: 0,
      residentialCapacity: 0,
      /** Per use: buildings, people living there, jobs, both weighted by level for the taxman, share of its full tax it pays, ƒ a week. */
      uses: perUse(() => ({ built: 0, residents: 0, jobs: 0, taxed: 0, worth: 1, pays: 0 })),
      needs: { supplied: 0, fed: 0, fish: 0, crops: 0, builders: 0, cargo: 0 },
      /** Fields: hands wanted, share of the food harvest that is eaten, leaf in 1,000 m² of best soil, share of it cured, ƒ a week for it. */
      farms: { hands: 0, eaten: 1, leaf: 0, cured: 0, sold: 0 },
      /** Woods and quarries: hands wanted, ƒ a week for dye-wood and for ore. */
      works: { hands: 0, dyewood: 0, ore: 0, sold: 0 },
      busy: { shop: 1, craft: 1, fishing: 1, wharf: 1 },
      food: 0,                   // grain, fish or greens on the table, 0..1
      grain: 0,                  // ƒ a week for the grain that has to be bought
      grainPrice: GRAIN,         // ƒ a week per mouth
      demandByUse: perUse(() => 0),
      thirst: 1,
      spirit: 1,                 // what a town in this mood pays and gets done, 0.55..1
      coverage: Object.fromEntries(LOCAL_IDS.map((id) => [id, 0])),
      /** What charters and standing change (shared/trade.js), and all there is to know about ships (trade.js). */
      perks: { ...PLAIN }, trade: null,
      budget: null,
      milestone: null,
      alerts: [],
    });
    this.yard = new Yard(e);
    this.trade = null;         // trade.js puts itself here
    if (!e.taxRate) e.taxRate = perZone(() => 0.1);
    for (const u of USE_IDS) e.demandByUse[u] = e.demand[zoneOf(u)] || 0;
    this._occ = new Map(); // building id → { occ, cls, cap, cov: Float32Array(LOCAL_IDS.length), covVersion, seen }
    this._hourlyNet = 0;
    this._minuteInHour = 0;
    this._period = this._emptyPeriod();
    this._weekKey = null;
    this._weekStart = null;
    this._lastReport = null;
    this._prevReport = null;
    this._demandTarget = { ...e.demandByUse };
    this._happinessTarget = e.happiness;
    this._lastBuildingsVersion = -1;
    this._lastServicesVersion = -1;
    this._sumCov = new Float64Array(LOCAL_IDS.length);
    this._sumCovCap = new Float64Array(LOCAL_IDS.length); // capacity-weighted fallback while pop === 0
    this.hourCount = 0;
    this._newCityBonus = 1;
    this.quiet = false; // set while fast-forwarding: no per-week notifications
    e.period = 'week'; // income / expenses / net are per game week (§4)
  }

  _emptyPeriod() {
    return { income: 0, expenses: 0, taxes: perZone(() => 0), services: 0, parks: 0, farms: 0, works: 0, grain: 0, materials: 0, roads: 0, admin: 0, excise: 0, duties: 0, leaf: 0, wares: 0, ships: 0, theft: 0, hours: 0 };
  }
  hoursInPeriod() { return HOURS_PER_WEEK; }

  buildings() { return this.world.buildings.list || []; }

  /** Who lives in a building; given what this returned earlier, moves them back in. */
  household(id, back) {
    if (back) this._occ.set(id, back);
    return this._occ.get(id) || null;
  }

  /** The books of a saved town (see core/Save), and who lives where. */
  save() {
    return {
      town: this.world.economy, rng: this.rng.state, due: this.yard._due, handed: this.yard._handed, books: Object.fromEntries(BOOKS.map((k) => [k, this[k]])),
      homes: [...this._occ].map(([id, { occ, hh, homes, cls, cap, seen, since, x, z }]) => [id, { occ, hh, homes, cls, cap, seen, since, x, z }]),
    };
  }
  load({ town, rng, due, handed, books, homes }) {
    takeOver(this.world.economy, town);
    takeOver(this, books);
    this.rng.state = rng;
    this.yard._due = due; takeOver(this.yard._handed, handed);
    this._occ = new Map(homes.map(([id, home]) => [id, { ...home, cov: Float32Array.from(LOCAL_IDS, (k) => this.services.rawCoverageAt(home.x, home.z, k)), covVersion: this.services.version }]));
  }

  /** Places in finished homes that newcomers can take: families of three at most, where they would fill the last rooms. */
  _beds(st) { return st.cls === 'homes' ? Math.max(0, Math.min(Math.floor(st.cap - st.occ), (st.homes - st.hh) * 3)) : 0; }
  freeBeds() { let n = 0; for (const st of this._occ.values()) n += this._beds(st); return n; }
  /** Put `n` newcomers in empty homes, family by family → how many found a place: all of them, up to freeBeds(). */
  settle(n) {
    let left = n;
    for (const st of this._occ.values()) for (let room = this._beds(st); room > 0 && left > 0;) {
      const size = Math.min(left, room, Math.max(Math.ceil(room / (st.homes - st.hh)), HOUSEHOLD_SIZES[(this.rng() * HOUSEHOLD_SIZES.length) | 0]));
      st.hh++; st.occ += size; left -= size; room -= size;
    }
    this.world.economy.population += n - left;
    return n - left;
  }
  /** Gold that changes hands at once: a deal with a ship, a charter. */
  deal(pay) { this.world.economy.money += pay; this._period.ships += pay; }

  setTax(type, rate) {
    const cls = ZONES[type] ? type : zoneOf(type);
    if (!cls) return false;
    const r = clamp(Number(rate) || 0, 0, 0.3);
    this.world.economy.taxRate[cls] = r;
    this.recomputeRates();
    this.events.emit('player:acted');
    this.events.emit('economy:changed', this.world.economy);
    return true;
  }

  /** Called once per game minute: continuous cash flow. */
  minute() {
    const e = this.world.economy;
    e.money += this._hourlyNet / 60;
    if (++this._minuteInHour >= 60) {
      this._minuteInHour = 0;
      this.hour();
      return true;
    }
    return false;
  }

  /** Heavy update once per game hour. */
  hour() {
    const world = this.world;
    const e = world.economy;
    const t = world.time;
    const svc = this.services;
    this.hourCount++;
    if (this.trade) this.trade.hour();
    const { perks } = e;

    // ---------- 0. week bookkeeping (same loop that accumulates → a week always sums its own hours) ----------
    const wkey = Math.floor((t.totalDays || 0) / 7);
    if (this._weekKey == null) { this._weekKey = wkey; this._weekStart = { day: t.day, month: t.month, year: t.year }; }
    else if (wkey !== this._weekKey) { this.closeWeek(this._weekKey); this._weekKey = wkey; this._weekStart = { day: t.day, month: t.month, year: t.year }; }

    const buildings = this.buildings();
    const bVersion = world.buildings.version;
    const sVersion = svc.version;
    const servicesDirty = sVersion !== this._lastServicesVersion;

    // ---------- 1. sync buildings & occupancy ----------
    let resCap = 0, pop = 0, households = 0;
    let settledCap = 0, settledPop = 0; // only homes older than SETTLE_HOURS count towards vacancy
    const uses = perUse(() => ({ built: 0, residents: 0, jobs: 0, taxed: 0, worth: 1, pays: 0 }));   // `taxed` counts heads by level, see LEVEL_TAX_BONUS
    const pollutionSources = [];
    const seenTag = this.hourCount;
    const sumCov = this._sumCov; sumCov.fill(0);
    const sumCovCap = this._sumCovCap; sumCovCap.fill(0);
    let covWeight = 0, capWeight = 0;
    let smokeNearHomes = 0, customsJobs = 0, unpatrolled = 0;
    const houses = nothing(), owed = nothing();              // what all of them are made of, and what those going up still wait for

    // what the boats bring in stands in for part of the grain everywhere in town, and cottages have their gardens
    const larder = (grain, use) => 1 - (1 - grain) * (1 - e.needs.fed) * (use === 'cottage' ? 1 - SERVES.garden : 1);

    // move-in / move-out rates for this hour (per empty home / per resident household)
    const happy = e.happiness;
    const provisions = this._provisionFactor(e);
    const moveIn = (use) => FILL_PER_HOUR * (0.25 + 0.75 * e.demandByUse[use]) * lerp(0.55, 1, happy) * welcome(happy, e.unemployment) * provisions * this._newCityBonus * perks.settle;
    const moveInRate = { cottage: moveIn('cottage'), lodging: moveIn('lodging') * 1.4 };    // a room is quickly let
    const moveOutRate = Math.max(0, 0.45 - happy) * 0.35 / HOURS_PER_DAY;
    const unemploymentOut = Math.max(0, e.unemployment - 0.15) * 0.4 / HOURS_PER_DAY;
    const leaveRate = moveOutRate + unemploymentOut;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b && b.owed) { owed.timber += b.owed.timber; owed.stone += b.owed.stone; }
      if (!b || b.state === 'construction' || b.state === 'abandoned') continue;
      const cls = zoneOf(b.type), use = uses[b.type];
      if (!cls) continue;
      use.built++;
      const made = houseNeeds((b.w || 16) * (b.d || 16) / 64, b.level);
      houses.timber += made.timber; houses.stone += made.stone;
      let st = this._occ.get(b.id);
      if (!st) {
        st = { occ: 0, hh: 0, homes: 0, cls, cap: 0, cov: new Float32Array(LOCAL_IDS.length), covVersion: -1, seen: 0, since: seenTag, x: b.x, z: b.z };
        this._occ.set(b.id, st);
      }
      st.seen = seenTag;
      st.cls = cls;
      if (st.covVersion !== sVersion || st.x !== b.x || st.z !== b.z) {
        st.x = b.x; st.z = b.z; st.covVersion = sVersion;
        for (let k = 0; k < LOCAL_IDS.length; k++) st.cov[k] = svc.rawCoverageAt(b.x, b.z, LOCAL_IDS[k]);
      }
      if (cls === 'homes') {
        const cap = Number.isFinite(b.residents) && b.residents > 0 ? b.residents : estimateCapacity(b);
        st.cap = cap;
        resCap += cap;
        // how many households the building holds, and how many of them a healthy market fills
        const homes = Math.max(1, Math.round(cap / HOUSEHOLD_SIZE));
        st.homes = homes;
        const wanted = homes <= 2 ? homes : Math.max(2, Math.round(homes * TARGET_OCCUPANCY));
        if (st.hh > homes) { st.occ *= homes / st.hh; st.hh = homes; } // capacity shrank (level change)
        const water = st.cov[SLOT.well] * svc.strain.well;
        const grain = larder(st.cov[SLOT.granary] * svc.strain.granary, b.type);
        const relief = st.cov[SLOT.church] * svc.strain.church;
        const localUtil = 0.36 + 0.32 * (water + grain);
        const free = wanted - st.hh;
        if (free > 0) {
          // expected arrivals this hour, resolved into WHOLE households
          const expected = free * moveInRate[b.type] * localUtil;
          let n = Math.floor(expected);
          if (this.rng() < expected - n) n++;
          if (n > MAX_MOVE_IN_PER_HOUR) n = MAX_MOVE_IN_PER_HOUR;
          if (n > free) n = free;
          for (let k = 0; k < n; k++) {
            // a household never spills past the building's stated capacity (§5: `residents`)
            const size = Math.min(HOUSEHOLD_SIZES[(this.rng() * HOUSEHOLD_SIZES.length) | 0], Math.max(1, cap - st.occ));
            st.hh++;
            st.occ += size;
          }
        }
        const departures = departureRate(leaveRate, water, grain, relief) * RESTLESS[b.type];
        if (departures > 0 && st.hh > 0) {
          const expected = st.hh * departures;
          let n = Math.floor(expected);
          if (this.rng() < expected - n) n++;
          if (n > st.hh) n = st.hh;
          for (let k = 0; k < n; k++) {
            const avg = st.occ / st.hh;
            st.hh--;
            st.occ = st.hh > 0 ? Math.max(0, st.occ - avg) : 0;
          }
        }
        pop += st.occ;
        use.residents += st.occ;
        use.taxed += st.occ * levelTaxFactor(b.level);
        households += st.hh;
        if (seenTag - st.since >= SETTLE_HOURS) { settledCap += cap; settledPop += st.occ; }
        const w = st.occ;
        if (w > 0) {
          covWeight += w;
          unpatrolled += w * THIRST[b.type] * st.cov[SLOT.pub] * (1 - st.cov[SLOT.watch] * svc.strain.watch);
          for (let k = 0; k < LOCAL_IDS.length; k++) sumCov[k] += st.cov[k] * w;
        }
        if (cap > 0) {
          capWeight += cap;
          for (let k = 0; k < LOCAL_IDS.length; k++) sumCovCap[k] += st.cov[k] * cap;
        }
      } else {
        const cap = Number.isFinite(b.jobs) && b.jobs > 0 ? b.jobs : estimateCapacity(b);
        st.cap = cap;
        use.jobs += cap;
        use.taxed += cap * levelTaxFactor(b.level);
        customsJobs += cap * st.cov[SLOT.customs];
        if (USES[b.type].smoke) pollutionSources.push(b);
      }
    }
    if (bVersion !== this._lastBuildingsVersion) {
      for (const [id, st] of this._occ) if (st.seen !== seenTag) this._occ.delete(id);
      this._lastBuildingsVersion = bVersion;
    }

    // ---------- 2. population, jobs, employment ----------
    const tradeJobs = USE_IDS.reduce((sum, u) => sum + uses[u].jobs, 0);
    const { farms } = this.world, fields = farms && farms.api ? farms.api.totals() : NO_FIELDS, farmhands = fields.crops.hands + fields.tobacco.hands;
    const woods = this._worked('woods'), quarries = this._worked('quarries'), { timber = NO_WORKS, dyewood = NO_WORKS } = woods, { stone = NO_WORKS, ore = NO_WORKS } = quarries;
    const crews = timber.hands + dyewood.hands + stone.hands + ore.hands, totalJobs = tradeJobs + svc.totalWorkers() + farmhands + crews;
    const workers = pop * WORKING_SHARE;
    // informal work keeps a founding village from reading as 100 % unemployed (see informalJobs)
    const employed = Math.min(workers, totalJobs + informalJobs(pop)) * 0.98;
    e.population = Math.round(pop);
    e.households = households;
    e.residentialCapacity = resCap;
    e.jobs = totalJobs;
    e.uses = uses;
    e.workers = Math.round(workers);
    e.employed = Math.round(employed);
    e.unemployment = workers > 1 ? clamp01(1 - employed / workers) : 0;
    e.jobFill = totalJobs > 0 ? clamp01(employed / totalJobs) : 0;
    // pioneers settle a brand-new city fast, then the market normalises
    this._newCityBonus = pop < 40 ? 2.6 : pop < 150 ? 1.6 : pop < 500 ? 1.25 : 1;
    const inhabited = pop >= 1;
    const share = (use) => (pop > 0 ? uses[use].residents / pop : 0), crew = (use) => uses[use].jobs * e.jobFill;
    e.thirst = inhabited ? share('cottage') * THIRST.cottage + share('lodging') * THIRST.lodging : 1;
    const exporting = EXPORTS.reduce((sum, u) => sum + crew(u), 0) + (fields.tobacco.hands + dyewood.hands + ore.hands) * e.jobFill;
    const logs = timber.gives * e.jobFill, blocks = stone.gives * e.jobFill;       // loads a week, before anybody saws them
    const enough = (needed, have) => (have > 0 ? clamp01(needed / have) : 1);
    const customers = crew('shop') * SERVES.shop, catches = crew('fishing') * SERVES.fishing;     // what charters add to it is a gift, nobody stands idle for that
    e.busy = { shop: enough(pop, customers), craft: enough(WANTED.craft * pop + 4 + (logs + blocks) / SAWS, crew('craft')), fishing: enough(FED_AT_MOST * pop, catches), wharf: enough(exporting * DOCKHANDS, crew('wharf')) };
    // the catch is eaten first, it does not keep; the fields fill what is left
    const harvest = fields.crops.good * FARM_USES.crops.feeds * e.jobFill * perks.harvest, leaf = fields.tobacco.good * e.jobFill;
    const fish = inhabited ? Math.min(FED_AT_MOST, catches * perks.harvest / pop) : 0, crops = inhabited ? Math.min(1 - fish, harvest / pop) : 0;
    e.needs = {
      supplied: inhabited ? clamp01(customers * perks.shops / pop) : 0,
      fed: fish + crops, fish, crops,
      builders: clamp01(crew('craft') * perks.builders / (WANTED.craft * pop + 4)),
      cargo: exporting > 0 ? clamp01(crew('wharf') / (exporting * DOCKHANDS)) : 0,
    };

    // part of what goes abroad waits in the warehouses for a ship with a better offer; passing merchants buy the rest
    const cured = leaf > 0 ? clamp01(crew('curing') * CURES / leaf) : 0, shipped = rawWorth(e.needs.cargo) * e.jobFill, { exports } = perks, best = FARM_USES.tobacco.earns;
    const made = { ...noGoods(), provisions: crew('curing') * SMOKES, tobacco: leaf * cured * best / GOODS.tobacco.price, dyewood: dyewood.gives * e.jobFill / GOODS.dyewood.price, copper: ore.gives * e.jobFill / GOODS.copper.price };
    const kept = this.trade ? this.trade.fill(made, crew('wharf')) : noGoods(), sold = (good, all) => (made[good] > 0 ? 1 - kept[good] / made[good] : 1) * all * exports;
    const raw = leaf * best * leafWorth(0, 0), dry = leaf * best * leafWorth(cured, e.needs.cargo) - raw;
    e.farms = { hands: farmhands, eaten: enough((1 - fish) * pop, harvest), leaf, cured, sold: raw * exports * (1 - cured) + sold('tobacco', raw * cured + dry) };
    if (farms && farms.api) farms.api.hour(e.jobFill);
    e.works = { hands: crews, dyewood: sold('dyewood', dyewood.gives * shipped), ore: sold('copper', ore.gives * shipped) };
    e.works.sold = e.works.dyewood + e.works.ore;
    if (this.world.woods && this.world.woods.api) this.world.woods.api.hour(e.jobFill, this.yard.space('timber'));
    if (this.world.quarries && this.world.quarries.api) this.world.quarries.api.hour(e.jobFill);
    const built = nothing();
    for (const s of svc.list) { const def = SERVICE_TYPES[s.type]; if (def) { built.timber += def.timber || 0; built.stone += def.stone || 0; } }
    this.yard.hour({ logs, blocks, sawyers: crew('craft'), dockers: crew('wharf'), houses, services: built, owed, builders: e.needs.builders, freight: perks.freight });

    // ---------- 3. service coverage & strain ----------
    const hungry = pop * (1 - e.needs.fed) * (1 - SERVES.garden * share('cottage'));      // those who live on bought grain, counted whole
    const cov = e.coverage;
    const demandByType = {};
    // weighted by residents; before anyone has moved in, by the capacity that is waiting for them —
    // otherwise a brand-new city reads coverage 0 everywhere and the move-in rate is throttled by the
    // very provisions the player already built.
    const covOf = k => LOCAL_IDS[k] === 'customs' ? (tradeJobs ? customsJobs / tradeJobs : 0)
      : covWeight > 0 ? sumCov[k] / covWeight : capWeight > 0 ? sumCovCap[k] / capWeight : 0;
    for (let k = 0; k < LOCAL_IDS.length; k++) {
      const id = LOCAL_IDS[k];
      const eligible = id === 'guild' ? pop * 0.15 : id === 'customs' ? tradeJobs * e.jobFill : id === 'granary' ? hungry : id === 'pub' ? pop * e.thirst : pop;
      demandByType[id] = covOf(k) * eligible;
    }
    const efficiency = e.money < 0 ? 0.6 : 1;
    svc.updateStrain(demandByType, efficiency);
    for (let k = 0; k < LOCAL_IDS.length; k++) {
      const id = LOCAL_IDS[k];
      cov[id] = clamp01(covOf(k) * svc.strain[id]);
    }
    e.food = pop > 0 ? 1 - (1 - cov.granary) * hungry / pop : cov.granary;
    e.grainPrice = grainPrice(hungry * cov.granary) * perks.grain;
    e.grain = this.trade && this.trade.state.grainFor > 0 ? 0 : hungry * cov.granary * e.grainPrice;      // a grain ship has filled the granaries

    // ---------- 4. pollution, congestion, education, land value ----------
    const smoky = USE_IDS.reduce((sum, u) => sum + uses[u].jobs * USES[u].smoke, 0), smokeShare = pop > 0 ? smoky / (pop + smoky) : 0;
    if (pollutionSources.length && pop > 0) {
      let hit = 0, n = 0;
      for (const st of this._occ.values()) {
        if (st.cls !== 'homes' || st.occ < 1) continue;
        n++;
        let worst = 0;
        for (let i = 0; i < pollutionSources.length; i++) {
          const s = pollutionSources[i];
          const dx = s.x - st.x, dz = s.z - st.z;
          if (dx * dx + dz * dz < 120 * 120 && USES[s.type].smoke > worst) worst = USES[s.type].smoke;
        }
        hit += st.occ * worst;
      }
      smokeNearHomes = n ? hit / pop : 0;
    }
    // city-wide part of the pollution index; the "smoke next door" part depends on where you stand
    const pollutionBase = smokeShare * 0.5;
    e.pollution = clamp01(pollutionBase + smokeNearHomes * 0.6);
    const traffic = this.world.traffic;
    if (traffic && typeof traffic.congestion === 'number') e.congestion = clamp01(traffic.congestion);
    else {
      const segs = this.world.roads.segments ? this.world.roads.segments.size : 0;
      const veh = traffic ? traffic.vehicles || 0 : 0;
      e.congestion = segs > 0 ? clamp01(veh / (segs * 14)) : 0;
    }
    e.amenity = this._averageAmenity(pop);
    if (inhabited) {
      e.education = damp(e.education, Math.min(1, 0.1 + perks.school + (this.trade && this.trade.state.taughtFor > 0 ? TAUGHT : 0) + 0.85 * cov.guild), 0.08, 1);
      e.landValue = clamp01(0.25 + 0.3 * e.happiness + 0.25 * (cov.watch * 0.5 + cov.church * 0.3 + cov.guild * 0.2) + PARK_VALUE * e.amenity - 0.35 * e.pollution);
    }
    // Local land value: the city formula above evaluated with the coverage and industry found at one
    // spot. Its resident-weighted average is the city value, so the two never disagree on balance.
    this._lv = inhabited ? { happiness: e.happiness, pollutionBase, sources: pollutionSources.map((s) => ({ x: s.x, z: s.z, smoke: USES[s.type].smoke })) } : null;
    for (const b of buildings) {
      if (!b) continue;
      const st = this._occ.get(b.id);
      b.landValue = this.landValueAt(b.x, b.z, st && st.covVersion === sVersion ? st.cov : null, st ? this._amenityOf(st) : null);
    }

    // ---------- 5. happiness (what people expect of the place, until someone lives here) ----------
    const tr = e.taxRate, taxPressure = -taxMood(tr);
    e.disorder = 0;
    if (inhabited) {
      const util = (cov.well + e.food) / 2, town = clamp01(pop / 60);      // nobody expects shops of a landing place
      const care = (cov.watch + cov.church + cov.guild + cov.pub) / 4;
      e.disorder = clamp01(unpatrolled * svc.strain.pub / pop + 0.5 * (e.trade ? e.trade.trouble : 0));
      const target = clamp(
        0.42 + 0.28 * util + 0.18 * care - 0.035 * e.disorder - taxPressure - 0.5 * e.unemployment - 0.15 * e.congestion - 0.22 * e.pollution + 0.08 * (e.landValue - 0.3) + PARK_CHEER * e.amenity + perks.mood - BRAWLS * (e.trade ? e.trade.trouble : 0)
          + town * (SUPPLIES * (e.needs.supplied - 0.5) + COMPANY * (share('cottage') - share('lodging'))),
        0.05, 0.98,
      );
      this._happinessTarget = target;
      e.happiness = damp(e.happiness, target, 0.12, 1);
    } else e.happiness = damp(e.happiness, NEW_TOWN, 0.02, 1);         // nobody is left to give it a bad name

    // ---------- 6. demand ----------
    // vacancy only counts homes that have HAD time to fill: a street of houses finished this morning
    // is a pipeline, not oversupply (measuring it raw collapsed demand to 0 and starved the loop).
    const vacancy = settledCap > 0 ? clamp01(1 - settledPop / settledCap) : 0;
    const openJobs = Math.max(0, totalJobs - employed);
    const bootstrap = pop < 200 ? 0.18 : 0;
    const target = this._demandTarget;
    const homes = 0.18 + bootstrap + 0.65 * clamp01(openJobs / (totalJobs * 0.6 + 15)) - 0.9 * Math.max(0, vacancy - 0.12) - taxPressure * 0.5;
    // a full city reads "demand high", never "100 % forever"
    const most = settledCap > 0 && vacancy < 0.03 ? 0.85 : 0.92;
    // families go where life is good, lodgers where there is work
    target.cottage = clamp01(Math.min(most, homes + 0.5 * (e.happiness - 0.5)));
    target.lodging = clamp01(Math.min(most, homes + 0.2 * (e.happiness - 0.5) + 0.1 * clamp01(openJobs / (totalJobs * 0.3 + 10))));
    const reach = worth(e, 'curing'), skilled = 0.35 + 0.65 * Math.min(1, e.education / 0.5);
    const wanted = {
      shop: WANTED.shop * pop + 4,
      trade: WANTED.trade * pop * skilled * reach + 2,
      craft: WANTED.craft * pop + 4 + (logs + blocks) / SAWS,
      curing: WANTED.curing * pop * reach + 4 + Math.min(0.1 * pop, leaf / CURES),
      fishing: WANTED.fishing * pop + 3,
      wharf: DOCKHANDS * (uses.trade.jobs + uses.curing.jobs + fields.tobacco.hands + dyewood.hands + ore.hands) + 2,
    };
    for (const u in wanted) {
      const idle = 0.35 * e.unemployment * (u === 'trade' ? e.education : 1);
      target[u] = clamp01(Math.min(0.92, 0.08 + bootstrap * 0.5 + 0.9 * clamp01((wanted[u] - uses[u].jobs) / (wanted[u] + 8)) * (u === 'fishing' ? 1 - 0.4 * e.food : 1) + idle - (tr[zoneOf(u)] - 0.1) * 2));
    }
    for (const u of USE_IDS) e.demandByUse[u] = damp(e.demandByUse[u], target[u], 0.25, 1);
    for (const z of ZONE_IDS) e.demand[z] = Math.max(...ZONES[z].uses.map((u) => e.demandByUse[u]));

    // ---------- 7. money ----------
    this.recomputeRates();
    const hpm = this.hoursInPeriod();
    const p = this._period;
    p.income += e.income / hpm; p.expenses += e.expenses / hpm; p.hours++;
    for (const k of ZONE_IDS) p.taxes[k] += this._taxes[k] / hpm;
    p.excise += e.port.excise / hpm;
    p.duties += e.port.duties / hpm;
    p.theft += e.port.theft / hpm;
    p.services += this._serviceCost / hpm; p.parks += this._parkCost / hpm; p.farms += this._farmCost / hpm; p.works += this._workCost / hpm; p.materials += e.materials.due / hpm; p.wares += e.works.sold / hpm; p.leaf += e.farms.sold / hpm; p.roads += this._roadCost / hpm; p.admin += ADMIN_COST / hpm; p.grain += e.grain / hpm;
    if (servicesDirty) this._lastServicesVersion = sVersion;

    this.events.emit('economy:changed', e);
  }

  /**
   * Land value 0..1 at one spot: city happiness, the watch / church / guild coverage there and
   * smoke within 120 m. Same weights as the city-wide `economy.landValue`. Until someone lives in
   * the city that value is still its seed, so this returns it unchanged.
   * `rawCov` (optional) is a cached per-service raw coverage array in LOCAL_IDS order.
   */
  landValueAt(x, z, rawCov = null, amenity = null) {
    const e = this.world.economy;
    const lv = this._lv;
    if (!lv) return e.landValue;
    const svc = this.services;
    const covAt = (id) => {
      const raw = rawCov ? rawCov[SLOT[id]] : svc.rawCoverageAt(x, z, id);
      return clamp01(raw * svc.strain[id]);
    };
    let near = 0;
    for (const s of lv.sources) {
      const dx = s.x - x, dz = s.z - z;
      if (s.smoke > near && dx * dx + dz * dz < 120 * 120) near = s.smoke;
    }
    const pollution = clamp01(lv.pollutionBase + near * 0.6);
    return clamp01(0.25 + 0.3 * lv.happiness + 0.25 * (covAt('watch') * 0.5 + covAt('church') * 0.3 + covAt('guild') * 0.2) + PARK_VALUE * (amenity != null ? amenity : this._amenityAt(x, z)) - 0.35 * pollution);
  }

  /** What the crews in the woods or the quarries want and give, by use. */
  _worked(name) { const w = this.world[name]; return w && w.api ? w.api.totals() : {}; }

  /** How pleasant parks make a spot, 0..1 (parks module). */
  _amenityAt(x, z) {
    const parks = this.world.parks;
    return parks && parks.api && parks.list.length ? parks.api.amenityAt(x, z) : 0;
  }
  /** The same for one building's record, measured again only when it is new or a park changed. */
  _amenityOf(st) {
    const v = this.world.parks ? this.world.parks.version : 0;
    if (st.parks !== v) { st.parks = v; st.amenity = this._amenityAt(st.x, st.z); }
    return st.amenity;
  }
  /** The average over everybody's front door. */
  _averageAmenity(pop) {
    const parks = this.world.parks;
    if (!parks || !parks.api || !parks.list.length || !(pop > 0)) return 0;
    let sum = 0;
    for (const st of this._occ.values()) {
      if (st.cls !== 'homes' || st.occ < 1) continue;
      sum += this._amenityOf(st) * st.occ;
    }
    return clamp01(sum / pop);
  }

  _provisionFactor(e) {
    const c = e.coverage;
    // cities without provisions still grow, just slowly (no building is ever completely dead)
    return 0.3 + 0.7 * clamp01((Math.max(e.food, c.granary) + c.well) * 0.5 + 0.1);
  }

  /** Weekly income / expense rates from the current state (cheap; called hourly and on setTax). */
  recomputeRates() {
    const e = this.world.economy;
    const tr = e.taxRate;
    const fill = e.jobFill || 0;
    // high taxes shrink the taxable base a little (evasion / businesses leaving)
    const elasticity = (r) => 1 - clamp01((r - 0.12) / 0.18) * 0.45;
    e.spirit = e.population > 0 ? spirit(e.happiness) : 1;
    this._taxes = perZone(() => 0);
    for (const u of USE_IDS) {
      const def = USES[u], use = e.uses[u], rate = tr[def.zone];
      use.worth = e.spirit * worth(e, u) * (def.zone === 'homes' ? 1 - (1 - JOBLESS_TAX) * e.unemployment : 1);     // of what the catalogue says
      use.pays = use.taxed * def.tax * rate * elasticity(rate) * e.perks.taxes * use.worth * (def.zone === 'homes' ? 1 : fill);
      this._taxes[def.zone] += use.pays;
    }
    let roadCost = 0;
    const segs = this.world.roads.segments;
    if (segs && segs.size) for (const s of segs.values()) roadCost += (s.length || 0) * roadUpkeep(s.type); // ƒ/m/week, shared/roadPrices.js
    // builders' yards keep streets and public buildings in repair for less
    const repair = 1 - SERVES.repairs * e.needs.builders;
    roadCost *= repair;
    this._roadCost = roadCost;
    this._serviceCost = this.services.weeklyUpkeep() * repair * e.perks.upkeep;
    e.port = portAccounts(e, this.services.capacity.hide);
    const income = e.port.duties + e.port.excise + e.farms.sold + e.works.sold + ZONE_IDS.reduce((sum, z) => sum + this._taxes[z], 0);
    this._parkCost = e.parkUpkeep = this.world.parks && this.world.parks.api ? this.world.parks.api.weeklyUpkeep() : 0;
    this._farmCost = this.world.farms && this.world.farms.api ? this.world.farms.api.weeklyUpkeep() : 0;
    this._workCost = ['woods', 'quarries'].reduce((sum, w) => sum + (this.world[w] && this.world[w].api ? this.world[w].api.weeklyUpkeep() : 0), 0);
    const expenses = this._serviceCost + this._parkCost + this._farmCost + this._workCost + e.materials.due + roadCost + ADMIN_COST + e.port.theft + e.grain;
    e.income = Math.round(income);
    e.expenses = Math.round(expenses);
    e.net = e.income - e.expenses;
    e.taxes = this._taxes;
    e.taxMood = taxMood(tr);
    e.costs = { services: this._serviceCost, parks: this._parkCost, farms: this._farmCost, works: this._workCost, materials: e.materials.due, roads: roadCost, admin: ADMIN_COST, grain: e.grain };
    this._hourlyNet = (income - expenses) / this.hoursInPeriod();
  }

  /** Close the books for week `key` (totalDays / 7) and emit the budget report. */
  closeWeek(key) {
    const e = this.world.economy;
    const p = this._period;
    const st = this._weekStart || { day: 1, month: 1, year: 1680 };
    const label = `Week ${key + 1} (${st.day} ${MONTHS[st.month - 1]} ${st.year})`;
    const prev = this._lastReport;
    const report = {
      week: key + 1, start: st, label,
      income: Math.round(p.income + Math.max(0, p.ships)),
      expenses: Math.round(p.expenses + Math.max(0, -p.ships)),
      net: Math.round(p.income - p.expenses + p.ships),
      taxes: Object.fromEntries(ZONE_IDS.map((k) => [k, Math.round(p.taxes[k])])),
      services: Math.round(p.services), parks: Math.round(p.parks), farms: Math.round(p.farms), works: Math.round(p.works), materials: Math.round(p.materials), grain: Math.round(p.grain),
      excise: Math.round(p.excise), duties: Math.round(p.duties), leaf: Math.round(p.leaf), wares: Math.round(p.wares), ships: Math.round(p.ships), theft: Math.round(p.theft),
      roads: Math.round(p.roads),
      admin: Math.round(p.admin),
      hours: p.hours,
      money: Math.round(e.money),
      population: e.population,
      happiness: +e.happiness.toFixed(3),
    };
    report.delta = prev ? report.net - prev.net : null;
    e.budget = report;
    this._prevReport = prev;
    this._lastReport = report;
    this._period = this._emptyPeriod();
    this.events.emit('economy:budget', report);
    if (!this.quiet) this.notifyBudget(report);
    return report;
  }

  notifyBudget(report) {
    const sign = report.net >= 0 ? '+' : '−';
    const d = report.delta;
    const delta = d == null ? '' : d === 0 ? ' · unchanged vs last week' : ` · ${d > 0 ? '▲' : '▼'} ƒ${fmt(Math.abs(d))} vs last week`;
    this.events.emit('notification', {
      kind: report.net >= 0 ? 'budget' : 'warning',
      title: `${report.label} budget`,
      text: `Income ƒ${fmt(report.income)}, expenses ƒ${fmt(report.expenses)} → ${sign}ƒ${fmt(Math.abs(report.net))} / week${delta}`,
    });
  }

  lastBudget() { return this._lastReport; }
}

export function fmt(n) {
  n = Math.round(n);
  return n.toLocaleString('en-US');
}
