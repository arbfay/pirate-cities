/**
 * buildings module — procedural zoned buildings + growth.
 *
 *   world.buildings = { version, list, api }
 *   api.spawn(lot, { level, seed, state, progress })   → building record (emits building:added)
 *   api.remove(id)                                      (emits building:removed)
 *   api.fastForward(gameSeconds)                        grow instantly according to world.economy.demand
 *   + extras: get, at(x,z), levelUp, setLevel, refresh,
 *     setInfoView, stats, internals
 *
 * Records: { id, lotId, type, level, x, y, z, yaw, w, d, height, floors, residents, jobs, state, progress,
 *            seed, age, stacks:[{x,y,z,r}], owed: { timber, stone } | null }   (stacks in world coordinates — effects;
 *            owed: what a house going up still waits for)
 * Events out: building:added, building:removed, building:levelup, building:completed.
 * Events in:  zones:changed (lots removed / rezoned → buildings removed), entity:selected, infoview:changed.
 *
 * Rendering: renderer.js pools (InstancedMesh per geometry × material). Building masses are persistent
 * static instances; rooftop / street detail is streamed for the buildings around the camera target
 * (two LOD rings). Growth advances with the game clock (world.time.elapsedGameSeconds).
 */
import * as THREE from 'three';
import { Unopened } from '../../core/Save.js';
import { makeRng, hash2, hashString } from '../../shared/random.js';
import { createMaterials } from './materials.js';
import { makeGeometries } from './geometry.js';
import { BuildingRenderer } from './renderer.js';
import { constructionMass, constructionDetail } from './construction.js';
import { portArchitecture } from './port.js';
import { recipeFor } from './levelRecipe.js';
import { USES, USE_IDS, SERVES, zoneOf } from '../../shared/zoneCatalog.js';
import { gain } from '../../shared/palette.js';
import { houseNeeds, lessOf, times } from '../../shared/materials.js';
import { FACADE_UNIFORMS } from './facadeShader.js';
import { fromLocal, holds, inRect, rectPoly } from '../../shared/plots.js';

export const name = 'buildings';

const DAY = 86400;
/**
 * Growth pacing. The clock runs at `world.time.secondsPerHour` = 20 real seconds per game hour at
 * speed 1, so ONE GAME HOUR IS TWENTY REAL SECONDS — the only unit that matters for whether a
 * first-time player sees anything. Everything below is therefore expressed in game HOURS, not days:
 * a house has to go empty lot → scaffolding → finished inside a couple of game hours or the visitor
 * who opened a link closes the tab before the first roof goes on.
 *
 * Construction time per use is `hours` in shared/zoneCatalog.js (× level factor). Builders' yards shorten it by up to
 * BUILDERS. Kept around 1 h or more so a single bulk growth step (see LIVE_STEP / BULK_STEP) rarely takes a lot from
 * empty to finished — that is what leaves scaffolding standing in the demo port's last block.
 */
const BUILDERS = SERVES.builders;
/** Another use for a house that already stands takes this share of building it anew. */
const CONVERT = 0.6;
/** … and this share of its timber and stone. */
const REFIT = 0.3;
/** A house that waits for timber or stone gets as far as its frame; and with so many waiting nobody starts another. */
const FRAME = 0.3, WAITING = 6;
/** Mean time (game hours) an empty lot waits for a builder at demand 1. */
const MEAN_FILL_HOURS = 10;
/**
 * A brand-new city has no neighbours to attract anyone, so the steady-state wait above would leave
 * the first player staring at empty grass. While the city is young the arrival rate is aimed at the
 * CITY, not at each lot: about STARTER_RATE builders per game hour turn up whether the player
 * painted four lots or forty, so the opening beat does not depend on how big a marquee they dragged.
 * It is a multiplier ON the demand-driven probability, never a replacement for it — at zero demand
 * a boosted lot is still a boosted zero — and it fades to 1 by the time the city has
 * STARTER_BUILDINGS buildings of its own.
 */
const STARTER_RATE = 3.5;
const STARTER_BUILDINGS = 8;
/** Growth granularity in game seconds: fine while the player watches, coarse when fast-forwarding. */
const LIVE_STEP = 240;
const BULK_STEP = 3600;
/** Game seconds between level-up rolls (the roll's odds are scaled so the per-day rate is unchanged). */
const LEVELUP_PERIOD = 6 * 3600;
/** How old (game seconds) a finished building must be before it can level up. */
const MATURE_AGE = 14 * 3600;
const CONSTRUCTION_STEPS = 8;
const TYPES = USE_IDS;

let ctxRef = null;
let renderer = null;
let mats = null;
let rng = null;
let baseSeed = 0;
let nextId = 1;
/** The footing of a house on a slope. */
const FOOT = gain(0x95897a);
const entries = new Map(); // id → { b, lot, recipe, refs, detail, detailStep }
const byLot = new Map(); // lotId → entry
const grid = new Map(); // spatial hash "cx:cz" (64 m) → entries
const GRID = 64;
let offs = [];
let lastGameT = null;
let growthAcc = 0;
let dayAcc = 0;
let reconcileAcc = 0;
let lastZoneVersion = -1;
let detailDirty = true;
let bulk = false;
let infoView = null;
let infoOnBuildings = true;
let selectedId = null;
let growthRate = 1;
let constructionSpeed = 1;
const lastCam = new THREE.Vector3(Infinity, Infinity, Infinity);
const _v = new THREE.Vector3();
const _c = new THREE.Color();
let stats = { spawned: 0, completed: 0, levelUps: 0, removed: 0, detailInstances: 0, detailBuildings: 0 };

// ------------------------------------------------------------------------------------------------
// helpers

function gridKey(x, z) { return Math.floor(x / GRID) + ':' + Math.floor(z / GRID); }
function gridAdd(e) {
  const k = gridKey(e.b.x, e.b.z);
  let arr = grid.get(k);
  if (!arr) grid.set(k, (arr = []));
  arr.push(e);
  e.gridKey = k;
}
function gridRemove(e) {
  const arr = grid.get(e.gridKey);
  if (!arr) return;
  const i = arr.indexOf(e);
  if (i >= 0) arr.splice(i, 1);
  if (!arr.length) grid.delete(e.gridKey);
}

function terrainHeight(x, z) {
  const t = ctxRef.world.terrain;
  return t && typeof t.getHeight === 'function' ? t.getHeight(x, z) : 0;
}

/** Deterministic per-building noise in [0,1). */
function jitter(b, salt) { return makeRng(hash2(b.seed | 0, salt))(); }

function buildSeconds(type, level) { return USES[type].hours * (1 + 0.18 * (level - 1)) * 3600; }

function demandFor(type) {
  const eco = ctxRef.world.economy;
  const d = eco && eco.demandByUse ? eco.demandByUse[type] : eco && eco.demand ? eco.demand[zoneOf(type)] : null;
  const v = Number.isFinite(d) ? d : 0.5;
  // Floor, not a timer: with the demand meter on the floor a lot still fills eventually
  // (100 game hours) so a temporary economic dip cannot freeze the city for good, but that
  // is 12× slower than the same lot at full demand. Growth follows the demand bars.
  return Math.max(0.10, Math.min(1.25, v * 1.5));
}

function currentLots() {
  const { zones } = ctxRef.world;
  if (!zones.api) return [];
  try { return zones.api.lotsFor(); } catch (err) { return zones.lots || []; }      // zoning mid-rebuild
}

// ------------------------------------------------------------------------------------------------
// mounting (static tier) + record bookkeeping

function toWorld(b, p) {
  const q = fromLocal(b.x, b.z, b.yaw, p.x, p.z);
  return { x: q.x, y: b.y + p.y, z: q.z, r: p.r };
}

function staticParts(e) {
  const b = e.b;
  const parts = b.state === 'construction' ? constructionMass(e.recipe, b.progress) : e.recipe.mass;
  if (e.plinth) return parts.concat([e.plinth]);
  return parts;
}

function mount(e) {
  e.refs = [];
  for (const part of staticParts(e)) e.refs.push(renderer.addStatic(e.b, part));
  if (infoView && infoOnBuildings) applyTint(e);
}
function unmount(e) {
  for (const r of e.refs) renderer.removeStatic(r);
  e.refs = [];
}
function remount(e) { unmount(e); mount(e); e.detail = null; detailDirty = true; }

/**
 * (Re)build a building's recipe. `e.minCap` is the capacity it has already reached, so a building
 * never reports fewer homes or jobs than before it levelled up. It is always sized by the ground it was
 * first built on (`e.site`): the plot round it may gain or lose a side yard later.
 */
function applyRecipe(e) {
  const b = e.b;
  const r = portArchitecture(b, e.site, recipeFor(b, e.site), makeRng(hash2(b.seed, b.level)));
  e.recipe = r;
  b.height = Math.round(r.height * 100) / 100;
  b.floors = r.floors;
  b.residents = Math.max(r.residents, e.minCap ? e.minCap.residents : 0);
  b.jobs = Math.max(r.jobs, e.minCap ? e.minCap.jobs : 0);
  standOn(e);
}

/** Everything the building reports in world coordinates, once its ground level is known. */
function standOn(e) {
  const b = e.b, r = e.recipe;
  b.stacks = r.stacks.map((s) => toWorld(b, s));
  b.chimneys = b.stacks; // alias consumed by effects
  // the walls themselves, as opposed to the plot: what props and people have to walk round
  b.prints = r.prints.map((p) => ({ ...fromLocal(b.x, b.z, b.yaw, p.x, p.z), w: p.w, d: p.d, yaw: b.yaw }));
}

function detailParts(e) {
  const b = e.b;
  if (b.state !== 'construction') return e.recipe.detail;
  const step = Math.floor(b.progress * CONSTRUCTION_STEPS);
  if (!e.detail || e.detailStep !== step) {
    e.detail = constructionDetail(b, e.recipe, b.progress, makeRng(hash2(b.seed | 0, 991)));
    e.detailStep = step;
  }
  return e.detail;
}

/**
 * Ground level for a building: the walk in front of its door, or higher if the plot is. The plot is
 * levelled to it at whatever angle it stands (the street keeps its own height); on a hillside only the
 * ground under the front houses is, and the garden runs on up or down the slope. A rubble footing shows
 * where the ground still falls away underneath.
 */
function siteLevel(lot, main) {
  const { terrain, roads } = ctxRef.world;
  const plot = rectPoly(lot.x, lot.z, lot.w, lot.d, lot.yaw);
  const heights = (poly) => {
    const c = poly.reduce((o, p) => ({ x: o.x + p.x / poly.length, z: o.z + p.z / poly.length }), { x: 0, z: 0 });
    const h = [...poly, c].map((p) => terrainHeight(p.x, p.z));
    return { lo: Math.min(...h), hi: Math.max(...h) };
  };
  const at = fromLocal(lot.x, lot.z, lot.yaw, main.x, main.z);
  const under = rectPoly(at.x, at.z, main.w + 1.6, main.d + 1.6, lot.yaw);
  const whole = heights(plot), foot = heights(under);
  const f = lot.frontage;
  let fy = f ? (f.y != null ? f.y : terrainHeight(f.x, f.z)) : terrainHeight(lot.x, lot.z);
  if (f && roads && roads.api && typeof roads.api.surfaceHeight === 'function') {
    const sh = roads.api.surfaceHeight(f.x - f.nx, f.z - f.nz);         // walk level right in front of the lot
    if (Number.isFinite(sh)) fy = sh;
  }
  const water = terrain && terrain.waterLevel != null ? terrain.waterLevel : -Infinity;
  const y = Math.round(Math.max(fy, (foot.lo + foot.hi) * 0.5 - 0.2, water + 0.7) * 100) / 100;
  let plinth = null;
  if (whole.hi - whole.lo > 0.14 || y - whole.lo > 0.14) {
    const gentle = whole.hi - whole.lo < 2.2 && y - whole.lo < 1.6, level = terrain && terrain.api && terrain.api.levelPlot;
    if (level) level(gentle ? plot : under, y - 0.04, gentle ? 3 : 5);
    if (!level || y - foot.lo > 0.9) {
      const depth = Math.max(0.5, y - foot.lo + 0.6);
      plinth = { geo: 'box', mat: 'stone', x: main.x, y: -depth, z: main.z, w: main.w + 0.5, h: depth + 0.02, d: main.d + 0.5, p1: [3, 0, 0, 3], p2: [3, 0, 0, 2.6], color: FOOT };
    }
  }
  return { y, plinth };
}

/** The town's timber and stone (simulation/yard.js); null where nobody keeps count. */
const yard = () => { const s = ctxRef.world.simulation && ctxRef.world.simulation.api; return (s && s.yard) || null; };
const needsOf = (b, level = b.level) => houseNeeds((b.w * b.d) / 64, level);
const owing = (owed) => (owed.timber || owed.stone ? owed : null);

function emit(ev, b) { ctxRef.events.emit(ev, b); }
function bump() { ctxRef.world.buildings.version++; }

// ------------------------------------------------------------------------------------------------
// public operations

/** A plot as it is now, without its cells: they know their neighbours, and would keep the whole grid of that day in memory. */
function groundOf({ _cells, ...lot }) { return lot; }

function spawn(lot, opts = {}) {
  if (!lot || !Number.isFinite(lot.x) || !Number.isFinite(lot.z) || !lot.w || !lot.d) return null;
  const existing = byLot.get(lot.id);
  if (existing) return existing.b;
  if (lot.buildingId != null && entries.has(lot.buildingId)) return entries.get(lot.buildingId).b;
  const type = TYPES.includes(lot.type) ? lot.type : 'cottage';
  const id = nextId++;
  const seed = Number.isFinite(opts.seed) ? opts.seed | 0 : hash2(baseSeed, id);
  const level = Math.max(1, Math.min(5, Math.round(opts.level || 1)));
  const state = opts.state === 'construction' || (opts.state == null && opts.built !== true) ? 'construction' : 'built';
  const progress = state === 'built' ? 1 : Math.max(0, Math.min(0.999, opts.progress || 0));
  const b = {
    id, lotId: lot.id, type, level, x: lot.x, y: 0, z: lot.z, yaw: lot.yaw || 0, w: lot.w, d: lot.d,
    height: 0, floors: 0, residents: 0, jobs: 0, state, progress, seed, age: 0, builtAt: null,
    roadSegmentId: lot.roadSegmentId != null ? lot.roadSegmentId : null, stacks: [],
  };
  const e = { b, lot, site: groundOf(lot), recipe: null, refs: [], detail: null, detailStep: -1, plinth: null, duration: buildSeconds(type, level) };
  applyRecipe(e);
  const ground = siteLevel(lot, e.recipe.main);
  b.y = ground.y;
  e.plinth = ground.plinth;
  standOn(e);
  entries.set(id, e);
  byLot.set(lot.id, e);
  lot.buildingId = id;
  ctxRef.world.buildings.list.push(b);
  gridAdd(e);
  mount(e);
  detailDirty = true;
  stats.spawned++;
  bump();
  emit('building:added', b);
  return b;
}

function remove(id) {
  const e = entries.get(id);
  if (!e) return false;
  unmount(e);
  entries.delete(id);
  if (byLot.get(e.b.lotId) === e) byLot.delete(e.b.lotId);
  if (e.lot && e.lot.buildingId === id) e.lot.buildingId = null;
  gridRemove(e);
  const list = ctxRef.world.buildings.list;
  const i = list.indexOf(e.b);
  if (i >= 0) list.splice(i, 1);
  if (selectedId === id) { selectedId = null; renderer.setSelection(null); }
  e.b.state = 'removed';
  detailDirty = true;
  stats.removed++;
  bump();
  emit('building:removed', e.b);
  return true;
}

/** Does a plot still hold all the ground a house was laid out on? It may have lost a side yard since. */
const standsOn = (lot, site) => !lot.poly || holds(lot.poly, site.poly || rectPoly(site.x, site.z, site.w, site.d, site.yaw), 0.8);

function setLevel(id, level) {
  const e = entries.get(id);
  if (!e) return null;
  level = Math.max(1, Math.min(5, Math.round(level)));
  if (level === e.b.level) return e.b;
  const b = e.b;
  const up = level > b.level;
  if (e.lot && !standsOn(e.lot, e.site)) resite(e, e.lot);   // a side yard went since it was built
  if (up) {
    // nobody has to move out for an improvement
    e.minCap = { residents: b.residents || 0, jobs: b.jobs || 0 };
  } else e.minCap = null;
  b.level = level;
  applyRecipe(e);
  // still on scaffolding: the remaining build time follows the new level, progress is kept
  if (b.state === 'construction') e.duration = buildSeconds(b.type, level);
  remount(e);
  bump();
  if (up) { stats.levelUps++; emit('building:levelup', e.b); }
  return e.b;
}

// A house that has something to celebrate stretches: up, back a little too far, and still. Only its walls and roofs do; what
// hangs on them is drawn anew as the camera moves and too small to miss at the distance from which one sees a whole house.
const STRETCH = 0.55, stretching = [];
function stretch(id) {
  const e = entries.get(id);
  if (!e || !e.refs.length || stretching.some((s) => s.e === e)) return false;
  stretching.push({ e, refs: e.refs, was: e.refs.map((r) => renderer.matrixOf(r)), t: 0 });
  return true;
}
function stretchOn(dt) {
  for (let i = stretching.length - 1; i >= 0; i--) {
    const s = stretching[i], { b } = s.e;
    s.t += dt / STRETCH;
    if (s.e.refs !== s.refs) { stretching.splice(i, 1); continue; }          // rebuilt or pulled down meanwhile
    const t = Math.min(1, s.t), up = t < 1 ? Math.sin(t * Math.PI * 3) * (1 - t) ** 1.6 * 0.16 : 0;
    s.refs.forEach((r, k) => renderer.scaled(r, s.was[k], b, 1 + up, 1 - up * 0.45));
    if (t >= 1) stretching.splice(i, 1);
  }
}

function complete(e) {
  const b = e.b;
  b.state = 'built';
  b.progress = 1;
  b.builtAt = ctxRef.world.time ? ctxRef.world.time.totalDays || 0 : 0;
  remount(e);
  stats.completed++;
  bump();
  emit('building:completed', b);
}

/** Rebuild a house on what is left of its plot, sheds and all. Nobody has to move out. */
function resite(e, lot, minCap = { residents: e.b.residents, jobs: e.b.jobs }) {
  const b = e.b;
  e.site = groundOf(lot);
  e.minCap = minCap;
  gridRemove(e);
  Object.assign(b, { x: lot.x, z: lot.z, w: lot.w, d: lot.d, yaw: lot.yaw });
  gridAdd(e);
  applyRecipe(e);
  remount(e);
  bump();
}

/** Another use of the same zone: the house stays, and is rebuilt inside its walls while everybody is out. */
function convert(e, lot) {
  const b = e.b, standing = b.state === 'construction' ? b.progress : 1;
  Object.assign(b, { type: lot.type, state: 'construction', progress: Math.min(standing, 1 - CONVERT), builtAt: null });
  e.minCap = null;
  e.duration = buildSeconds(b.type, b.level);
  if (yard() && !b.owed) b.owed = owing(yard().take(times(needsOf(b), REFIT)));
  if (standsOn(lot, e.site)) { applyRecipe(e); remount(e); bump(); } else resite(e, lot, null);
}

/** Drop buildings whose lot vanished, went to another zone or no longer holds them; re-link lot objects after a zoning rebuild. */
function reconcile(lots) {
  if (!entries.size) return;
  const map = new Map();
  for (const l of lots) map.set(l.id, l);
  const dead = [];
  for (const e of entries.values()) {
    const lot = map.get(e.b.lotId);
    if (!lot) { dead.push(e.b.id); continue; }
    const b = e.b;
    if (lot.type !== b.type) {
      if (zoneOf(lot.type) !== zoneOf(b.type)) { dead.push(b.id); continue; }
      convert(e, lot);
    }
    if (e.lot === lot && e.heldBy === lot.poly && e.held === b.prints) { lot.buildingId = b.id; continue; }   // nothing moved since the last look
    // the plot may have changed shape round the house; the house stays as long as it still fits on it
    const fits = lot.poly ? b.prints.every((p) => holds(lot.poly, rectPoly(p.x, p.z, p.w, p.d, p.yaw), 0.8))
      : Math.abs(lot.w - b.w) <= 0.6 && Math.abs(lot.d - b.d) <= 0.6 && Math.hypot(lot.x - b.x, lot.z - b.z) <= 0.8;
    if (lot.poly && lot.d < e.site.d - 1 && Math.abs(lot.w - e.site.w) < 2) resite(e, lot);   // lost the bottom of the garden
    else if (!fits) { dead.push(b.id); continue; }
    if (e.lot !== lot) { e.lot = lot; byLot.set(lot.id, e); }
    e.heldBy = lot.poly; e.held = b.prints;
    lot.buildingId = e.b.id;
  }
  for (const id of dead) remove(id);
}

/**
 * Undo for houses (see core/History). Only what an action pulled down, cut back or converted is remembered: a house that
 * went up since is the town's own doing, and goes only if the ground it stands on does. The same house comes
 * back, with the people who lived in it; `back` lists those, for the entry that redoes the demolition.
 */
const homes = () => (ctxRef.world.simulation && ctxRef.world.simulation.api) || null;
const keeper = {
  nextId: () => nextId,
  look: () => { const was = new Map(); was.next = nextId; for (const [id, e] of entries) was.set(id, { e, site: e.site, state: e.b.state, type: e.b.type, progress: e.b.progress, owed: e.b.owed, duration: e.duration, level: e.b.level, minCap: e.minCap }); return was; },
  diff(before, last) {
    const known = new Map(((last && last.gone) || []).map((w) => [w.e.b.id, w])), gone = [], moved = [], turned = [];
    const knownTurn = new Map(((last && last.turned) || []).map((w) => [w.e.b.id, w]));
    for (const [id, was] of before) {
      if (!entries.has(id)) gone.push(known.get(id) || { ...was, home: homes() ? homes().household(id) : null });
      else if (was.e.site !== was.site) moved.push(was);
      if (entries.has(id) && was.e.b.type !== was.type) turned.push(knownTurn.get(id) || { ...was, home: homes() ? homes().household(id) : null });
    }
    const back = [...entries.keys()].filter((id) => id < before.next && !before.has(id));
    return gone.length || moved.length || turned.length || back.length ? { gone, moved, turned, back } : null;
  },
  settle: () => reconcile(currentLots()),
  put({ gone, moved, turned, back }) {
    for (const id of back) remove(id);
    const lots = new Map(currentLots().map((l) => [l.id, l]));
    for (const { e, state, type, progress, home } of gone) {
      const b = e.b, lot = lots.get(b.lotId);
      if (!lot || lot.type !== type || entries.has(b.id)) continue;
      const tenant = byLot.get(lot.id);
      if (tenant) remove(tenant.b.id);
      Object.assign(b, { state, progress });
      entries.set(b.id, e);
      byLot.set(lot.id, e);
      lot.buildingId = b.id;
      e.lot = lot; e.heldBy = null; e.detail = null;
      ctxRef.world.buildings.list.push(b);
      gridAdd(e);
      mount(e);
      if (home) homes().household(b.id, home);
      bump();
      emit('building:added', b);
    }
    for (const was of moved) if (entries.get(was.e.b.id) === was.e) resite(was.e, was.site, was.e.b.level === was.level ? was.minCap : undefined);
    for (const { e, type, state, progress, owed, duration, minCap, level, home } of turned) {
      if (entries.get(e.b.id) !== e) continue;
      Object.assign(e.b, { type, state, progress, owed });
      Object.assign(e, { duration, minCap: e.b.level === level ? minCap : null });
      applyRecipe(e);
      remount(e);
      if (home) homes().household(e.b.id, home);
      bump();
    }
    for (const lot of lots.values()) if (lot.buildingId != null && !entries.has(lot.buildingId)) lot.buildingId = null;
    detailDirty = true;
  },
};

const same = (p, q) => p === q || (!!p && !!q && p.length === q.length && p.every((a, i) => a.x === q[i].x && a.z === q[i].z));
/**
 * The houses of a saved town (see core/Save), in the order they stand in. What a house looks like and holds follows from its seed,
 * its level and the plot it was laid out on, `poly` where that has changed since. The ground under it is as it was.
 */
let homeless = 0;
const saved = {
  save: () => ({
    next: nextId, rng: rng.state, clock: { lastGameT, growthAcc, dayAcc, reconcileAcc },
    list: ctxRef.world.buildings.list.map((b) => {
      const { height, floors, residents, jobs, stacks, chimneys, prints, ...own } = b, { lot, site, duration, minCap, plinth } = entries.get(b.id);
      return { ...own, extra: { duration, minCap, plinth, site: { w: site.w, d: site.d }, poly: lot && same(site.poly, lot.poly) ? null : site.poly } };
    }),
  }),
  load({ next, rng: state, clock, list }) {
    const lots = new Map(currentLots().map((l) => [l.id, l]));
    homeless = 0;
    nextId = next;
    rng.state = state;
    ({ lastGameT, growthAcc, dayAcc, reconcileAcc } = clock);
    for (const { extra: { duration, minCap, plinth, site, poly }, ...b } of list) {
      const lot = lots.get(b.lotId);
      if (!lot || !TYPES.includes(b.type)) { homeless++; continue; }
      const e = { b, lot, site: { ...site, x: b.x, z: b.z, yaw: b.yaw, poly: poly || lot.poly }, recipe: null, refs: [], detail: null, detailStep: -1, plinth: plinth && { ...plinth, color: FOOT }, duration, minCap };
      applyRecipe(e);
      entries.set(b.id, e);
      byLot.set(lot.id, e);
      lot.buildingId = b.id;
      ctxRef.world.buildings.list.push(b);
      gridAdd(e);
      mount(e);
    }
    for (const lot of lots.values()) if (lot.buildingId != null && !entries.has(lot.buildingId)) lot.buildingId = null;
    if (homeless > Math.max(2, list.length / 20)) throw new Unopened('Its houses no longer fit on their plots.');       // better closed than empty
    detailDirty = true;
    bump();
    emit('buildings:changed');
  },
  start() { if (homeless) ctxRef.events.emit('notification', { kind: 'warning', title: homeless > 1 ? `${homeless} houses are gone` : 'A house is gone', text: 'It no longer fitted on its plot when the town was opened. The plot is free to build on.' }); },
};

/**
 * How much faster than steady state the next lot fills, given how small the city still is and how
 * few lots are competing for the same first builder. 1 once the city stands on its own feet — this
 * is an opening grace, not a permanent speed-up.
 */
function starterBoost(emptyLots) {
  const n = entries.size;
  if (n >= STARTER_BUILDINGS) return 1;
  const raw = Math.max(1, (STARTER_RATE * MEAN_FILL_HOURS) / Math.max(1, emptyLots));
  return 1 + (raw - 1) * (1 - n / STARTER_BUILDINGS);
}

/** One growth step of `dt` game seconds. */
function growthStep(dt) {
  const hours = dt / 3600;
  const lots = currentLots();
  // Live growth steps run ~15× more often than the old hourly one, and reconcile() is O(lots).
  // zones:changed already reconciles on edit; this is only the safety net for a silent mutation.
  const zv = ctxRef.world.zones ? ctxRef.world.zones.version : 0;
  reconcileAcc += dt;
  if (zv !== lastZoneVersion || reconcileAcc >= 3600) { lastZoneVersion = zv; reconcileAcc = 0; reconcile(lots); }
  const eco = ctxRef.world.economy || {};
  const landValue = Number.isFinite(eco.landValue) ? eco.landValue : 0.4;
  const happiness = Number.isFinite(eco.happiness) ? eco.happiness : 0.6;
  // builders' yards get round to a plot sooner, put the roof on faster and are back sooner with improvements
  const builders = 1 + BUILDERS * ((eco.needs && eco.needs.builders) || 0);
  // land value where it matters: at the lot / building (simulation), else the city-wide figure
  const sim = ctxRef.world.simulation && ctxRef.world.simulation.api;
  const landValueAt = (x, z) => {
    const v = sim && typeof sim.landValueAt === 'function' ? sim.landValueAt(x, z) : NaN;
    return Number.isFinite(v) ? v : landValue;
  };
  // new buildings on empty lots
  const boost = starterBoost(lots.length - entries.size), store = yard();
  let waiting = 0;
  if (store) for (const e of entries.values()) if (e.b.owed) waiting++;
  for (const lot of lots) {
    if (waiting >= WAITING) break;
    if (lot.buildingId != null || byLot.has(lot.id)) continue;
    if (!TYPES.includes(lot.type)) continue;
    const p = (hours / MEAN_FILL_HOURS) * demandFor(lot.type) * growthRate * boost * builders;
    if (rng() >= p) continue;
    const t = ctxRef.world.terrain;
    if (t && typeof t.isWater === 'function' && t.isWater(lot.x, lot.z)) continue;
    const lv = landValueAt(lot.x, lot.z);
    let level = 1;
    if (rng() < lv * 0.9) level++;
    if (rng() < lv * 0.35) level++;
    const b = spawn(lot, { level });
    if (b && store && b.state === 'construction' && (b.owed = owing(store.take(needsOf(b))))) waiting++;
  }
  // construction progress and ageing (age counts from completion: MATURE_AGE is "finished for 14 h")
  for (const e of entries.values()) {
    const b = e.b;
    if (b.state === 'built') b.age += dt;
    if (b.state === 'construction') {
      if (b.owed && (!store || store.deliver(b.owed))) b.owed = null;
      const before = Math.floor(b.progress * CONSTRUCTION_STEPS), most = b.owed ? Math.max(FRAME, b.progress) : 1;
      b.progress = Math.min(most, b.progress + (dt * constructionSpeed * builders) / e.duration);
      if (b.progress >= 1) complete(e);
      else if (Math.floor(b.progress * CONSTRUCTION_STEPS) !== before) remount(e);
    }
  }
  // level-ups: mature buildings in happy, valuable neighbourhoods. Rolled every LEVELUP_PERIOD
  // (6 game hours = 2 real minutes at speed 1) rather than once per game day, with the odds scaled
  // by the same fraction — the per-day rate is unchanged, a player just does not have to sit
  // through eight real minutes to see the first one.
  dayAcc += dt;
  if (dayAcc >= LEVELUP_PERIOD) {
    const periods = Math.floor(dayAcc / LEVELUP_PERIOD);
    dayAcc -= periods * LEVELUP_PERIOD;
    const days = (periods * LEVELUP_PERIOD) / DAY;
    const chance = 0.06 * days * (0.35 + 0.65 * happiness) * builders;
    for (const e of entries.values()) {
      const b = e.b;
      if (b.state !== 'built' || b.level >= 5 || b.age < MATURE_AGE) continue;
      const lv = Number.isFinite(b.landValue) ? b.landValue : landValueAt(b.x, b.z);
      const q = (chance * (0.4 + 0.6 * lv)) / (1 + 0.8 * (b.level - 1));
      if (rng() >= q) continue;
      if (store) { const more = lessOf(needsOf(b, b.level + 1), needsOf(b)); if (!store.spare(more)) continue; store.take(more); }
      setLevel(b.id, b.level + 1);
    }
  }
}

function advance(gameSeconds) {
  growthAcc += gameSeconds;
  // Live: 4 game minutes per step (1.3 real seconds at speed 1) so scaffolding creeps up smoothly
  // and the first builder can turn up seconds after the zone is painted, instead of the whole city
  // lurching once every 20 real seconds. Bulk (fastForward) keeps the cheap hourly step.
  const step = bulk ? BULK_STEP : LIVE_STEP;
  let guard = bulk ? 24 * 365 : 400;
  while (growthAcc >= step && guard-- > 0) { growthStep(step); growthAcc -= step; }
  if (guard <= 0) growthAcc = 0; // a monstrous dt (backgrounded tab) must not stall the next frames
}

function fastForward(gameSeconds) {
  if (!Number.isFinite(gameSeconds) || gameSeconds <= 0) return;
  bulk = true;
  try { advance(Math.min(gameSeconds, 400 * DAY)); } finally { bulk = false; }
  refreshDetail(true);
  // Warm up the programs for every pool that a whole city just created, so the first frames the
  // player (or a screenshot) sees are not one long shader-compile stall.
  try { ctxRef.renderer.compile(ctxRef.scene, ctxRef.camera); } catch (err) { /* non-fatal */ }
}

// ------------------------------------------------------------------------------------------------
// detail streaming (LOD)

function lodCentre(out) {
  const cc = ctxRef.cameraController;
  if (cc && cc.target) return out.copy(cc.target);
  return out.copy(ctxRef.camera.position);
}

function refreshDetail(force) {
  if (!renderer) return;
  const centre = lodCentre(_v);
  const moveEps = Math.max(6, ctxRef.camera.position.distanceTo(centre) * 0.05);
  if (!force && !detailDirty && centre.distanceToSquared(lastCam) < moveEps * moveEps) return;
  lastCam.copy(centre);
  detailDirty = false;
  const q = ctxRef.engine.quality || {};
  const density = Number.isFinite(q.density) ? q.density : 1;
  const camDist = ctxRef.camera.position.distanceTo(centre);
  // detail shrinks as the camera pulls back — at hero altitude it is sub-pixel anyway, and the
  // rebuild cost is what used to spike the frame time.
  const zoom = Math.max(0.30, Math.min(1, 190 / Math.max(camDist, 1)));
  const rFull = 130 * (0.7 + 0.3 * density) * zoom;
  const rBig = 250 * (0.6 + 0.4 * density) * zoom;
  const budget = Math.round(22000 * (0.5 + 0.5 * density));
  const r2f = rFull * rFull, r2b = rBig * rBig;
  const near = [];
  const cx0 = Math.floor((centre.x - rBig) / GRID), cx1 = Math.floor((centre.x + rBig) / GRID);
  const cz0 = Math.floor((centre.z - rBig) / GRID), cz1 = Math.floor((centre.z + rBig) / GRID);
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
    const arr = grid.get(cx + ':' + cz);
    if (!arr) continue;
    for (const e of arr) {
      const dx = e.b.x - centre.x, dz = e.b.z - centre.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= r2b) near.push({ e, d2 });
    }
  }
  near.sort((a, b) => a.d2 - b.d2);
  renderer.beginDynamic();
  let n = 0, nb = 0;
  for (const { e, d2 } of near) {
    const parts = detailParts(e);
    const full = d2 <= r2f || e.b.state === 'construction';
    nb++;
    for (const p of parts) {
      if (!full && (p.t != null ? p.t < 1 : Math.max(p.w, p.h, p.d) < 2.2)) continue;
      renderer.pushDynamic(e.b, p);
      n++;
    }
    if (n > budget) break;
  }
  renderer.endDynamic();
  stats.detailInstances = n;
  stats.detailBuildings = nb;
}

// ------------------------------------------------------------------------------------------------
// info views + selection

function gradient(v, out) {
  v = Math.max(0, Math.min(1, v));
  if (v < 0.5) return out.setRGB(0.85, 0.2 + 1.1 * v, 0.15).convertSRGBToLinear();
  return out.setRGB(0.95 - 1.4 * (v - 0.5), 0.75 + 0.1 * (v - 0.5), 0.2 + 0.3 * (v - 0.5)).convertSRGBToLinear();
}

function infoValue(b) {
  const w = ctxRef.world, eco = w.economy || {};
  const j = jitter(b, 17) - 0.5;
  switch (infoView) {
    case 'zoning': return null;
    case 'happiness': return (Number.isFinite(b.happiness) ? b.happiness : Number.isFinite(eco.happiness) ? eco.happiness : 0.6) + j * 0.2;
    // the simulation's own per-building value (the same number growth and level-ups use)
    case 'landvalue': return Number.isFinite(b.landValue) ? b.landValue : Number.isFinite(eco.landValue) ? eco.landValue : 0.4;
    default: {
      const svc = w.services && w.services.api;
      if (svc && typeof svc.coverageAt === 'function') {
        try { const c = svc.coverageAt(b.x, b.z, infoView); if (Number.isFinite(c)) return c; } catch (err) { /* view not a service */ }
      }
      return null;
    }
  }
}

function applyTint(e) {
  const b = e.b;
  let col = null;
  if (infoView === 'zoning') {
    col = _c.set(USES[b.type] ? USES[b.type].color : '#ffffff');
  } else {
    const v = infoValue(b);
    if (v != null) col = gradient(v, _c);
  }
  if (!col) { for (const r of e.refs) r.pool.setTint(r, 1, 1, 1); return; }
  for (const r of e.refs) r.pool.setTint(r, col.r, col.g, col.b);
}

function refreshInfo() {
  const on = !!(infoView && infoOnBuildings && infoView !== 'land');      // that chart is about the ground
  FACADE_UNIFORMS.uInfo.value = on ? 1 : 0;
  if (!on) return;
  for (const e of entries.values()) applyTint(e);
}

function setInfoView(view, onBuildings = true) {
  infoView = view || null;
  infoOnBuildings = onBuildings !== false;
  refreshInfo();
}

function buildingAt(x, z) {
  const k0x = Math.floor(x / GRID), k0z = Math.floor(z / GRID);
  for (let cx = k0x - 1; cx <= k0x + 1; cx++) for (let cz = k0z - 1; cz <= k0z + 1; cz++) {
    const arr = grid.get(cx + ':' + cz);
    if (!arr) continue;
    for (const e of arr) {
      if (inRect(e.b, x, z)) return e.b;
    }
  }
  return null;
}

// ------------------------------------------------------------------------------------------------
// module interface

export async function init(ctx) {
  ctxRef = ctx;
  const { engine, scene, world, events, config } = ctx;
  baseSeed = hash2(config.seed | 0, hashString('buildings'));
  rng = world.rng.fork(hashString('buildings-growth'));
  FACADE_UNIFORMS.uSunDir.value = new THREE.Vector3(-0.4, -0.85, -0.35).normalize();
  FACADE_UNIFORMS.uSunStrength.value = 1;
  // analytic sky dome for the glazing specular + the warm ground bounce (see updateSkyProbe)
  FACADE_UNIFORMS.uSkyUp.value = new THREE.Vector3(0.65, 0.93, 1.75);
  FACADE_UNIFORMS.uSkyHz.value = new THREE.Vector3(0.62, 0.66, 0.74);
  FACADE_UNIFORMS.uSkyDn.value = new THREE.Vector3(0.42, 0.42, 0.44);
  FACADE_UNIFORMS.uGndBounce.value = new THREE.Vector3(0.03, 0.026, 0.022);
  const created = await createMaterials(ctx);
  mats = created.mats;
  renderer = new BuildingRenderer({ scene, geometries: makeGeometries(), mats, layerReflected: engine.LAYER_REFLECTED, layerNoAo: engine.LAYER_NO_AO });

  world.buildings.version = world.buildings.version || 0;
  world.buildings.list = world.buildings.list || [];
  world.buildings.list.length = 0;
  const api = {
    types: TYPES,
    spawn,
    remove,
    fastForward,
    get: (id) => (entries.has(id) ? entries.get(id).b : null),
    at: buildingAt,
    levelUp: (id) => { const e = entries.get(id); return e ? setLevel(id, e.b.level + 1) : null; },
    setLevel,
    stretch,
    refresh: () => { detailDirty = true; refreshDetail(true); },
    setInfoView,
    setGrowthRate: (m) => { growthRate = Math.max(0, m); },
    setConstructionSpeed: (m) => { constructionSpeed = Math.max(0, m); },
    /** Live counts for HUD / critics. */
    stats: () => {
      const byType = {}, byState = { construction: 0, built: 0 };
      let residents = 0, jobs = 0;
      for (const e of entries.values()) {
        const b = e.b;
        byType[b.type] = (byType[b.type] || 0) + 1;
        byState[b.state] = (byState[b.state] || 0) + 1;
        if (b.state === 'built') { residents += b.residents; jobs += b.jobs; }
      }
      let pools = 0, instances = 0;
      for (const p of renderer.pools.values()) { pools++; instances += p.count; }
      return { buildings: entries.size, byType, ...byState, residents, jobs, pools, instances, ...stats, version: world.buildings.version };
    },
    internals: () => ({ entries, renderer, mats, grid }),
  };
  world.buildings.api = api;
  if (world.history) world.history.keep('buildings', keeper);
  if (world.saves) world.saves.keep('buildings', saved);

  offs.push(events.on('zones:changed', () => { detailDirty = true; reconcile(currentLots()); }));
  offs.push(events.on('entity:selected', (p) => {
    const id = p && p.kind === 'building' ? p.id : null;
    selectedId = id;
    renderer.setSelection(id != null && entries.has(id) ? entries.get(id).b : null);
  }));
  offs.push(events.on('infoview:changed', (p) => setInfoView(p && p.view ? p.view : null, !p || p.buildings !== false)));
  offs.push(events.on('terrain:ready', () => {
    // terrain (re)built after us: re-seat every building on the new ground
    for (const e of entries.values()) {
      const site = siteLevel(e.site, e.recipe.main);
      if (Math.abs(site.y - e.b.y) > 0.05 || !!site.plinth !== !!e.plinth) { e.b.y = site.y; e.plinth = site.plinth; applyRecipe(e); remount(e); }
    }
  }));
  if (config.debug) console.log('[buildings] ready', Object.keys(mats).length, 'materials');
}

/**
 * Radiances for the glazing's analytic sky dome (facadeShader SKY_PARS_GLSL).
 *
 * `world.env.skyColor` is a hemisphere-light COLOUR (an irradiance-ish quantity); the sky's actual
 * radiance — what a mirror pointed at it returns — is ~2.7x that, which is the constant below. The
 * downward lobe is what a vertical pane sees from any camera above street level, so it is floored at
 * ~52 % of the sky's luminance: that is the "8-15 % of sky luminance" specular floor the material
 * target asks for once the fresnel ramp (0.115 at normal incidence) is applied on top.
 */
const SKY_RADIANCE = 2.70;
const _sv = new THREE.Vector3();
/** Pull a radiance `k` of the way towards neutral, keeping its luminance. */
function desaturate(v, k) {
  const y = 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;
  v.set(v.x + (y - v.x) * k, v.y + (y - v.y) * k, v.z + (y - v.z) * k);
}
function updateSkyProbe(env, night) {
  const U = FACADE_UNIFORMS;
  if (!env || !U.uSkyUp.value) return;
  const sky = env.skyColor, hz = env.horizonColor, gnd = env.groundColor;
  if (!sky) return;
  // Night: the dome dims, and its chromaticity is pulled a quarter of the way to neutral. A pure
  // hemisphere-blue reflection on every unlit pane turns a downtown into one saturated blue block.
  const dim = SKY_RADIANCE * (1 - 0.34 * night);
  U.uSkyUp.value.set(sky.r, sky.g, sky.b).multiplyScalar(dim);
  desaturate(U.uSkyUp.value, 0.17 + 0.20 * night);
  const skyY = 0.2126 * U.uSkyUp.value.x + 0.7152 * U.uSkyUp.value.y + 0.0722 * U.uSkyUp.value.z;
  // horizon: the fog/haze band, warmed by the low sun and never darker than 45 % of the zenith
  if (hz) U.uSkyHz.value.set(hz.r, hz.g, hz.b).multiplyScalar(dim * 1.15);
  else U.uSkyHz.value.copy(U.uSkyUp.value).multiplyScalar(0.7);
  const hzY = Math.max(1e-4, 0.2126 * U.uSkyHz.value.x + 0.7152 * U.uSkyHz.value.y + 0.0722 * U.uSkyHz.value.z);
  if (hzY < skyY * 0.45) U.uSkyHz.value.multiplyScalar((skyY * 0.45) / hzY);
  // downward lobe: ground + the city's own bounce. Warm, and floored well above black — a pane that
  // reflects the street must not go to zero, which is exactly what the sky-only PMREM probe did.
  if (gnd) _sv.set(gnd.r, gnd.g, gnd.b); else _sv.set(0.09, 0.08, 0.07);
  _sv.multiplyScalar(4.2 * (1 - 0.30 * night));
  const gY = Math.max(1e-4, 0.2126 * _sv.x + 0.7152 * _sv.y + 0.0722 * _sv.z);
  const floorY = skyY * 0.62;
  if (gY < floorY) _sv.multiplyScalar(floorY / gY);
  desaturate(_sv, 0.30);
  U.uSkyDn.value.copy(_sv);
  // warm bounce added to facade indirect diffuse, so a shadowed wall keeps its own hue
  const b = 0.42 * (1 - 0.65 * night);
  U.uGndBounce.value.set(_sv.x * 0.052 * b, _sv.y * 0.046 * b, _sv.z * 0.038 * b);
}

export function update(dt) {
  if (!ctxRef || !renderer) return;
  const world = ctxRef.world;
  // night lights + sign glow
  const night = world.env && Number.isFinite(world.env.nightFactor) ? world.env.nightFactor : 0;
  FACADE_UNIFORMS.uNight.value = night;
  FACADE_UNIFORMS.uTime.value = ctxRef.engine.elapsed || 0;
  // real sun vector drives the shadow the window reveal casts onto its own glass
  const sd = world.env && world.env.sunDirection;
  if (sd && FACADE_UNIFORMS.uSunDir.value) FACADE_UNIFORMS.uSunDir.value.copy(sd);
  FACADE_UNIFORMS.uSunStrength.value = Math.max(0, 1 - night * 1.35);
  updateSkyProbe(world.env, night);
  if (mats.sign) mats.sign.emissiveIntensity = 0.03 + 0.85 * night;
  if (mats.lamp) mats.lamp.emissiveIntensity = 0.02 + 2.4 * night;
  // game clock → growth
  const t = world.time || {};
  let gameDt;
  if (Number.isFinite(t.elapsedGameSeconds)) {
    if (lastGameT == null) lastGameT = t.elapsedGameSeconds;
    gameDt = t.elapsedGameSeconds - lastGameT;
    lastGameT = t.elapsedGameSeconds;
  } else {
    const mult = t.paused ? 0 : [0, 1, 2, 4][t.speed | 0] || 1;
    gameDt = dt * mult * (3600 / (t.secondsPerHour || 20));
  }
  if (gameDt > 0) advance(Math.min(gameDt, 120 * DAY));
  if (stretching.length) stretchOn(dt);
  refreshDetail(false);
}

export function dispose() {
  for (const off of offs) if (typeof off === 'function') off();
  offs = [];
  if (renderer) renderer.dispose();
  renderer = null;
  entries.clear(); byLot.clear(); grid.clear();
  if (ctxRef) { ctxRef.world.buildings.list.length = 0; ctxRef.world.buildings.api = null; }
  ctxRef = null;
  lastGameT = null;
}
