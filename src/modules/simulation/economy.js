/**
 * Economy, population and demand model.
 *
 *  - Occupancy is per building and counted in **whole households**: every game hour each finished
 *    home draws for arrivals at a rate proportional to its *empty* homes, scaled by residential
 *    demand, happiness and local provisions. A finished house takes its first household within a game
 *    hour or two and is full in half a game day, so "the house is finished" and "someone lives there"
 *    are never far apart. Households leave again when the city is unhappy or jobless.
 *  - Vacancy (which drives residential demand down) is measured only over homes that have already had
 *    SETTLE_HOURS to fill. Without that, a street of freshly finished houses reads as 100 % oversupply,
 *    demand collapses to 0, the move-in rate collapses with it and the city never populates.
 *  - Jobs come from commercial / industrial / office buildings plus service-building staff.
 *  - Happiness blends service coverage, parks, tax pressure, unemployment, traffic and pollution — held
 *    at its seed value until the first residents arrive.
 *  - RCI demand reacts to the balance of jobs vs. workers, customers vs. shops and education.
 *  - Money flows continuously (per game minute); income / expenses are quoted **per game week**
 *    (`economy.period === 'week'`, ARCHITECTURE §4; the HUD labels flows from `economy.period`) and
 *    a budget report closes every Monday 00:00 from the same hourly loop that accumulates it.
 *
 * Everything here is O(buildings) once per game hour and O(1) per minute.
 */
import { clamp, clamp01, lerp, damp } from '../../shared/math.js';
import { LOCAL_IDS } from './services.js';
import { MONTHS } from './clock.js';
import { roadUpkeep } from '../../shared/roadPrices.js';

export const ZONE_CLASSES = ['residential', 'commercial', 'industrial', 'office'];

/** Map a building / zone type id to its economic class. */
export function zoneClass(type) {
  if (!type) return null;
  const t = String(type).toLowerCase();
  if (t.startsWith('res')) return 'residential';
  if (t.startsWith('com')) return 'commercial';
  if (t.startsWith('ind')) return 'industrial';
  if (t.startsWith('off')) return 'office';
  return null;
}

/** Estimate capacity when the building record does not carry it. */
function estimateCapacity(b, cls) {
  const floors = b.floors || Math.max(1, Math.round((b.height || 10) / 3.4));
  const area = (b.w || 16) * (b.d || 16) * floors;
  switch (cls) {
    case 'residential': return Math.max(2, Math.round(area / (String(b.type).includes('high') ? 34 : 48)));
    case 'commercial': return Math.max(2, Math.round(area / 55));
    case 'industrial': return Math.max(3, Math.round(area / 80));
    case 'office': return Math.max(4, Math.round(area / 22));
    default: return 0;
  }
}

// weekly taxable base per capita / per job, in ƒ (at a 10 % rate → ƒ1.7 per resident per week)
const TAX_BASE = { residential: 19.1, commercial: 45.5, industrial: 38.1, office: 57.7 };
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
// A founding village is self-employed (shops, farms, trades). Without this floor a residential-only
// start is 100 % unemployed, happiness falls to the clamp and the first residents move straight out.
function informalJobs(pop) { return Math.min(45, 10 + pop * 0.08); }

/** What the tax rates do to happiness: 10 % is neutral, 15 % → −0.11, 5 % → +0.11. */
export function taxMood(rates) {
  return (0.10 - (rates.residential * 2 + rates.commercial + rates.industrial + rates.office) / 5) * 2.2;
}

const SLOT = Object.fromEntries(LOCAL_IDS.map((id, index) => [id, index]));

// A local parish can absorb half the pressure to leave during hard times.
export function departureRate(hardship, water, grain, relief) {
  const shortage = (1 - Math.min(water, grain)) * 0.035 / HOURS_PER_DAY;
  return (hardship + shortage) * (1 - 0.5 * relief);
}

// Weekly rates. Gold in a hide remains available to spend. The watch deters theft
// of the exposed balance, and the rate scales up as the settlement grows.
export function portAccounts(e, storage) {
  const gold = Math.max(0, e.money);
  const protectedGold = Math.min(gold, storage);
  const exposed = gold - protectedGold;
  const theft = exposed * 0.005 * Math.min(1, e.population / 400) * (1 - 0.8 * e.coverage.watch);
  const excise = e.population * e.coverage.pub * 0.32;
  const tradeJobs = (e.jobsByClass.commercial + e.jobsByClass.industrial) * e.jobFill;
  const duties = tradeJobs * e.coverage.customs * (0.65 + e.education * 0.55);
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
      jobsByClass: { commercial: 0, industrial: 0, office: 0, services: 0 },
      coverage: Object.fromEntries(LOCAL_IDS.map((id) => [id, 0])),
      budget: null,
      milestone: null,
      alerts: [],
    });
    if (!e.taxRate) e.taxRate = { residential: 0.1, commercial: 0.1, industrial: 0.1, office: 0.1 };
    this._occ = new Map(); // building id → { occ, cls, cap, cov: Float32Array(LOCAL_IDS.length), covVersion, seen }
    this._hourlyNet = 0;
    this._minuteInHour = 0;
    this._period = this._emptyPeriod();
    this._weekKey = null;
    this._weekStart = null;
    this._lastReport = null;
    this._prevReport = null;
    this._demandTarget = { ...e.demand };
    this._happinessTarget = e.happiness;
    this._buildingSource = null;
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
    return { income: 0, expenses: 0, taxes: { residential: 0, commercial: 0, industrial: 0, office: 0 }, services: 0, parks: 0, roads: 0, admin: 0, excise: 0, duties: 0, theft: 0, hours: 0 };
  }
  hoursInPeriod() { return HOURS_PER_WEEK; }

  /** Override where buildings come from (showcase fallback). fn() → array of building records. */
  setBuildingSource(fn) { this._buildingSource = fn; }
  buildings() {
    if (this._buildingSource) { const l = this._buildingSource(); if (l && l.length) return l; }
    return this.world.buildings.list || [];
  }

  /** Who lives in a building; given what this returned earlier, moves them back in. */
  household(id, back) {
    if (back) this._occ.set(id, back);
    return this._occ.get(id) || null;
  }

  setTax(type, rate) {
    const cls = ZONE_CLASSES.includes(type) ? type : zoneClass(type);
    if (!cls) return false;
    const r = clamp(Number(rate) || 0, 0, 0.3);
    this.world.economy.taxRate[cls] = r;
    this.recomputeRates();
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
    const jobs = { commercial: 0, industrial: 0, office: 0, services: svc.totalWorkers() };
    // the same totals weighted by each building's level tax factor (see LEVEL_TAX_BONUS)
    let taxPop = 0;
    const taxJobs = { commercial: 0, industrial: 0, office: 0 };
    const pollutionSources = [];
    const seenTag = this.hourCount;
    const sumCov = this._sumCov; sumCov.fill(0);
    const sumCovCap = this._sumCovCap; sumCovCap.fill(0);
    let covWeight = 0, capWeight = 0;
    let industrialNearHomes = 0, customsJobs = 0, unpatrolled = 0;

    // move-in / move-out rates for this hour (per empty home / per resident household)
    const happy = e.happiness;
    const demandRes = e.demand.residential;
    const provisions = this._provisionFactor(e);
    const moveInRate = FILL_PER_HOUR * (0.25 + 0.75 * demandRes) * lerp(0.55, 1, happy) * provisions * this._newCityBonus;
    const moveOutRate = (happy < 0.35 ? (0.35 - happy) * 0.3 : 0) / HOURS_PER_DAY;
    const unemploymentOut = (e.unemployment > 0.18 ? (e.unemployment - 0.18) * 0.15 : 0) / HOURS_PER_DAY;
    const leaveRate = moveOutRate + unemploymentOut;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.state === 'construction' || b.state === 'abandoned') continue;
      const cls = zoneClass(b.type);
      if (!cls) continue;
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
      if (cls === 'residential') {
        const cap = Number.isFinite(b.residents) && b.residents > 0 ? b.residents : estimateCapacity(b, cls);
        st.cap = cap;
        resCap += cap;
        // how many households the building holds, and how many of them a healthy market fills
        const homes = Math.max(1, Math.round(cap / HOUSEHOLD_SIZE));
        st.homes = homes;
        const wanted = homes <= 2 ? homes : Math.max(2, Math.round(homes * TARGET_OCCUPANCY));
        if (st.hh > homes) { st.occ *= homes / st.hh; st.hh = homes; } // capacity shrank (level change)
        const water = st.cov[SLOT.well] * svc.strain.well;
        const grain = st.cov[SLOT.granary] * svc.strain.granary;
        const relief = st.cov[SLOT.church] * svc.strain.church;
        const localUtil = 0.36 + 0.32 * (water + grain);
        const free = wanted - st.hh;
        if (free > 0) {
          // expected arrivals this hour, resolved into WHOLE households
          const expected = free * moveInRate * localUtil;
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
        const departures = departureRate(leaveRate, water, grain, relief);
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
        taxPop += st.occ * levelTaxFactor(b.level);
        households += st.hh;
        if (seenTag - st.since >= SETTLE_HOURS) { settledCap += cap; settledPop += st.occ; }
        const w = st.occ;
        if (w > 0) {
          covWeight += w;
          unpatrolled += w * st.cov[SLOT.pub] * (1 - st.cov[SLOT.watch] * svc.strain.watch);
          for (let k = 0; k < LOCAL_IDS.length; k++) sumCov[k] += st.cov[k] * w;
        }
        if (cap > 0) {
          capWeight += cap;
          for (let k = 0; k < LOCAL_IDS.length; k++) sumCovCap[k] += st.cov[k] * cap;
        }
      } else {
        const cap = Number.isFinite(b.jobs) && b.jobs > 0 ? b.jobs : estimateCapacity(b, cls);
        st.cap = cap;
        jobs[cls] += cap;
        if (cls !== 'office') customsJobs += cap * st.cov[SLOT.customs];
        taxJobs[cls] += cap * levelTaxFactor(b.level);
        if (cls === 'industrial') pollutionSources.push(b);
      }
    }
    if (bVersion !== this._lastBuildingsVersion || this._buildingSource) {
      for (const [id, st] of this._occ) if (st.seen !== seenTag) this._occ.delete(id);
      this._lastBuildingsVersion = bVersion;
    }

    // ---------- 2. population, jobs, employment ----------
    const totalJobs = jobs.commercial + jobs.industrial + jobs.office + jobs.services;
    const workers = pop * WORKING_SHARE;
    // informal work keeps a founding village from reading as 100 % unemployed (see informalJobs)
    const employed = Math.min(workers, totalJobs + informalJobs(pop)) * 0.98;
    e.population = Math.round(pop);
    e.households = households;
    e.residentialCapacity = resCap;
    e.jobs = totalJobs;
    e.jobsByClass = jobs;
    // average level tax factor per class (1 = everything at level 1)
    const avgFactor = (weighted, plain) => (plain > 0 ? weighted / plain : 1);
    e.levelTaxFactor = {
      residential: avgFactor(taxPop, pop),
      commercial: avgFactor(taxJobs.commercial, jobs.commercial),
      industrial: avgFactor(taxJobs.industrial, jobs.industrial),
      office: avgFactor(taxJobs.office, jobs.office),
    };
    e.workers = Math.round(workers);
    e.employed = Math.round(employed);
    e.unemployment = workers > 1 ? clamp01(1 - employed / workers) : 0;
    e.jobFill = totalJobs > 0 ? clamp01(employed / totalJobs) : 0;
    // pioneers settle a brand-new city fast, then the market normalises
    this._newCityBonus = pop < 60 ? 2.6 : pop < 400 ? 1.6 : pop < 1500 ? 1.25 : 1;
    const inhabited = pop >= 1;

    // ---------- 3. service coverage & strain ----------
    const cov = e.coverage;
    const demandByType = {};
    // weighted by residents; before anyone has moved in, by the capacity that is waiting for them —
    // otherwise a brand-new city reads coverage 0 everywhere and the move-in rate is throttled by the
    // very provisions the player already built.
    const tradeJobs = jobs.commercial + jobs.industrial;
    const covOf = k => LOCAL_IDS[k] === 'customs' ? (tradeJobs ? customsJobs / tradeJobs : 0)
      : covWeight > 0 ? sumCov[k] / covWeight : capWeight > 0 ? sumCovCap[k] / capWeight : 0;
    for (let k = 0; k < LOCAL_IDS.length; k++) {
      const id = LOCAL_IDS[k];
      const eligible = id === 'guild' ? pop * 0.15 : id === 'customs' ? tradeJobs * e.jobFill : pop;
      demandByType[id] = covOf(k) * eligible;
    }
    const efficiency = e.money < 0 ? 0.6 : 1;
    svc.updateStrain(demandByType, efficiency);
    for (let k = 0; k < LOCAL_IDS.length; k++) {
      const id = LOCAL_IDS[k];
      cov[id] = clamp01(covOf(k) * svc.strain[id]);
    }

    // ---------- 4. pollution, congestion, education, land value ----------
    const indShare = pop > 0 ? jobs.industrial / (pop + jobs.industrial) : 0;
    if (pollutionSources.length && pop > 0) {
      let hit = 0, n = 0;
      for (const st of this._occ.values()) {
        if (st.cls !== 'residential' || st.occ < 1) continue;
        n++;
        for (let i = 0; i < pollutionSources.length; i++) {
          const s = pollutionSources[i];
          const dx = s.x - st.x, dz = s.z - st.z;
          if (dx * dx + dz * dz < 120 * 120) { hit += st.occ; break; }
        }
      }
      industrialNearHomes = n ? hit / pop : 0;
    }
    // city-wide part of the pollution index; the "industry next door" part depends on where you stand
    const pollutionBase = indShare * 0.35;
    e.pollution = clamp01(pollutionBase + industrialNearHomes * 0.6);
    const traffic = this.world.traffic;
    if (traffic && typeof traffic.congestion === 'number') e.congestion = clamp01(traffic.congestion);
    else {
      const segs = this.world.roads.segments ? this.world.roads.segments.size : 0;
      const veh = traffic ? traffic.vehicles || 0 : 0;
      e.congestion = segs > 0 ? clamp01(veh / (segs * 14)) : 0;
    }
    e.amenity = this._averageAmenity(pop);
    if (inhabited) {
      e.education = damp(e.education, 0.1 + 0.85 * cov.guild, 0.08, 1);
      e.landValue = clamp01(0.25 + 0.3 * e.happiness + 0.25 * (cov.watch * 0.5 + cov.church * 0.3 + cov.guild * 0.2) + PARK_VALUE * e.amenity - 0.35 * e.pollution);
    }
    // Local land value: the city formula above evaluated with the coverage and industry found at one
    // spot. Its resident-weighted average is the city value, so the two never disagree on balance.
    this._lv = inhabited ? { happiness: e.happiness, pollutionBase, sources: pollutionSources.map((s) => ({ x: s.x, z: s.z })) } : null;
    for (const b of buildings) {
      if (!b) continue;
      const st = this._occ.get(b.id);
      b.landValue = this.landValueAt(b.x, b.z, st && st.covVersion === sVersion ? st.cov : null, st ? this._amenityOf(st) : null);
    }

    // ---------- 5. happiness (held at its seed value until someone lives here) ----------
    const tr = e.taxRate, taxPressure = -taxMood(tr);
    e.disorder = 0;
    if (inhabited) {
      const util = (cov.well + cov.granary) / 2;
      const care = (cov.watch + cov.church + cov.guild + cov.pub) / 4;
      e.disorder = clamp01(unpatrolled * svc.strain.pub / pop);
      const target = clamp(
        0.42 + 0.28 * util + 0.18 * care - 0.035 * e.disorder - taxPressure - 0.5 * e.unemployment - 0.15 * e.congestion - 0.22 * e.pollution + 0.08 * (e.landValue - 0.3) + PARK_CHEER * e.amenity,
        0.05, 0.98,
      );
      this._happinessTarget = target;
      e.happiness = damp(e.happiness, target, 0.12, 1);
    }

    // ---------- 6. demand ----------
    // vacancy only counts homes that have HAD time to fill: a street of houses finished this morning
    // is a pipeline, not oversupply (measuring it raw collapsed demand to 0 and starved the loop).
    const vacancy = settledCap > 0 ? clamp01(1 - settledPop / settledCap) : 0;
    const openJobs = Math.max(0, totalJobs - employed);
    const idealCom = 0.13 * pop + 20;
    const idealInd = 0.16 * pop * (1 - 0.5 * e.education) + 15;
    const idealOff = 0.10 * pop * (0.3 + e.education) + 5;
    const bootstrap = pop < 600 ? 0.18 : 0;
    const dT = this._demandTarget;
    let res = 0.18 + bootstrap + 0.65 * clamp01(openJobs / (totalJobs * 0.6 + 40)) + 0.35 * (e.happiness - 0.5) - 0.9 * Math.max(0, vacancy - 0.12) - taxPressure * 0.5;
    // a full city reads "demand high", never "100 % forever"
    res = Math.min(res, settledCap > 0 && vacancy < 0.03 ? 0.85 : 0.92);
    dT.residential = clamp01(res);
    dT.commercial = clamp01(Math.min(0.92, 0.1 + bootstrap * 0.5 + 0.9 * clamp01((idealCom - jobs.commercial) / (idealCom + 40)) + 0.35 * e.unemployment - (tr.commercial - 0.1) * 2));
    dT.industrial = clamp01(Math.min(0.92, 0.08 + bootstrap * 0.6 + 0.9 * clamp01((idealInd - jobs.industrial) / (idealInd + 40)) + 0.45 * e.unemployment * (1 - e.education) - (tr.industrial - 0.1) * 2));
    dT.office = clamp01(Math.min(0.92, 0.04 + bootstrap * 0.2 + 0.9 * clamp01((idealOff - jobs.office) / (idealOff + 40)) + 0.35 * e.unemployment * e.education - (tr.office - 0.1) * 2));
    const d = e.demand;
    for (const k of ZONE_CLASSES) d[k] = damp(d[k], dT[k], 0.25, 1);

    // ---------- 7. money ----------
    this.recomputeRates();
    const hpm = this.hoursInPeriod();
    const p = this._period;
    p.income += e.income / hpm; p.expenses += e.expenses / hpm; p.hours++;
    for (const k of ZONE_CLASSES) p.taxes[k] += this._taxes[k] / hpm;
    p.excise += e.port.excise / hpm;
    p.duties += e.port.duties / hpm;
    p.theft += e.port.theft / hpm;
    p.services += this._serviceCost / hpm; p.parks += this._parkCost / hpm; p.roads += this._roadCost / hpm; p.admin += ADMIN_COST / hpm;
    if (servicesDirty) this._lastServicesVersion = sVersion;

    this.events.emit('economy:changed', e);
  }

  /**
   * Land value 0..1 at one spot: city happiness, the watch / church / guild coverage there and
   * industry within 120 m. Same weights as the city-wide `economy.landValue`. Until someone lives in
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
      if (dx * dx + dz * dz < 120 * 120) { near = 1; break; }
    }
    const pollution = clamp01(lv.pollutionBase + near * 0.6);
    return clamp01(0.25 + 0.3 * lv.happiness + 0.25 * (covAt('watch') * 0.5 + covAt('church') * 0.3 + covAt('guild') * 0.2) + PARK_VALUE * (amenity != null ? amenity : this._amenityAt(x, z)) - 0.35 * pollution);
  }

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
      if (st.cls !== 'residential' || st.occ < 1) continue;
      sum += this._amenityOf(st) * st.occ;
    }
    return clamp01(sum / pop);
  }

  _provisionFactor(e) {
    const c = e.coverage;
    // cities without provisions still grow, just slowly (no building is ever completely dead)
    return 0.3 + 0.7 * clamp01((c.granary + c.well) * 0.5 + 0.1);
  }

  /** Weekly income / expense rates from the current state (cheap; called hourly and on setTax). */
  recomputeRates() {
    const e = this.world.economy;
    const tr = e.taxRate;
    const jb = e.jobsByClass;
    const fill = e.jobFill || 0;
    const lf = e.levelTaxFactor || {};
    const lvl = (k) => (Number.isFinite(lf[k]) ? lf[k] : 1);
    // high taxes shrink the taxable base a little (evasion / businesses leaving)
    const elasticity = (r) => 1 - clamp01((r - 0.12) / 0.18) * 0.45;
    this._taxes = {
      residential: e.population * lvl('residential') * TAX_BASE.residential * tr.residential * elasticity(tr.residential),
      commercial: jb.commercial * fill * lvl('commercial') * TAX_BASE.commercial * tr.commercial * elasticity(tr.commercial),
      industrial: jb.industrial * fill * lvl('industrial') * TAX_BASE.industrial * tr.industrial * elasticity(tr.industrial),
      office: jb.office * fill * lvl('office') * TAX_BASE.office * tr.office * elasticity(tr.office),
    };
    let roadCost = 0;
    const segs = this.world.roads.segments;
    if (segs && segs.size) for (const s of segs.values()) roadCost += (s.length || 0) * roadUpkeep(s.type); // ƒ/m/week, shared/roadPrices.js
    this._roadCost = roadCost;
    this._serviceCost = this.services.weeklyUpkeep();
    e.port = portAccounts(e, this.services.capacity.hide);
    const income = e.port.duties + e.port.excise + this._taxes.residential + this._taxes.commercial + this._taxes.industrial + this._taxes.office;
    this._parkCost = e.parkUpkeep = this.world.parks && this.world.parks.api ? this.world.parks.api.weeklyUpkeep() : 0;
    const expenses = this._serviceCost + this._parkCost + roadCost + ADMIN_COST + e.port.theft;
    e.income = Math.round(income);
    e.expenses = Math.round(expenses);
    e.net = e.income - e.expenses;
    e.taxes = this._taxes;
    e.taxMood = taxMood(tr);
    e.costs = { services: this._serviceCost, parks: this._parkCost, roads: roadCost, admin: ADMIN_COST };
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
      income: Math.round(p.income),
      expenses: Math.round(p.expenses),
      net: Math.round(p.income - p.expenses),
      taxes: Object.fromEntries(ZONE_CLASSES.map((k) => [k, Math.round(p.taxes[k])])),
      services: Math.round(p.services), parks: Math.round(p.parks),
      excise: Math.round(p.excise), duties: Math.round(p.duties), theft: Math.round(p.theft),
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
