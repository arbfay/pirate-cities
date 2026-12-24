// Saved towns (core/Save): what comes back is the same town to the last digit, and it lives on the way it would have. Real
// streets, plots, public buildings, drawn land and economy; houses and trees are stand-ins that remember no less.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { EventBus } from '../src/core/EventBus.js';
import { Saves, Unopened, VERSION } from '../src/core/Save.js';
import { fileName, fromFile, toFile } from '../src/core/TownStore.js';
import * as simulation from '../src/modules/simulation/index.js';
import { savedGround } from '../src/modules/terrain/saved.js';
import { landOf } from '../src/modules/terrain/Land.js';
import { layOut } from '../src/modules/parks/layout.js';
import { pack, packMask, packRuns, takeOver, unpack, unpackMask, unpackRuns } from '../src/shared/pack.js';
import { FARM_USES } from '../src/shared/farmCatalog.js';
import { SERVICE_TYPES } from '../src/shared/portServices.js';
import { makeRng } from '../src/shared/random.js';
import { capacityOf, isHome } from '../src/shared/zoneCatalog.js';
import { town, CURVE } from './town.mjs';

const HOUR = 60;
/** An empty map with everything on it that keeps a part of a town, and houses that go up by themselves. */
async function place() {
  const bus = new EventBus(), t = town(bus), { world, grid, net, parks, farms, woods, quarries } = t;
  Object.assign(world.terrain, { getHeight: (x, z) => (z > 300 ? -4 : 9 + 3 * Math.sin(x / 70) * Math.cos(z / 90)), isWater: (x, z) => z > 300 });
  world.terrain.api = { land: { soil: (x) => 0.55 + 0.4 * Math.sin(x / 200), woods: (x) => (x > 200 ? 0.9 : 0.1), stone: (x) => (x < -200 ? 0.95 : 0), ore: (x, z) => (x < -200 && z > 0 ? 0.7 : 0) } };
  world.saves = new Saves(world, bus);
  world.economy.money = 350000;
  await simulation.init({ world, events: bus, config: { get: () => '0' } });
  const rng = makeRng(99), houses = { next: 1 }, sync = () => {
    if (grid.dirty) grid.ensure();
    world.zones.lots = grid.lots;
    const stays = (b) => { const l = grid.lotById(b.lotId); return l && l.buildingId === b.id && l.type === b.type; };
    if (!world.buildings.list.every(stays)) { world.buildings.list = world.buildings.list.filter(stays); world.buildings.version++; }
  };
  const raise = (b) => { const l = grid.lotById(b.lotId); l.buildingId = b.id; world.buildings.list.push(b); };
  const parts = { roads: net, parks, farms, woods, quarries, zones: { save: () => { sync(); return grid.save(); }, load: (z) => { grid.load(z); world.zones.lots = grid.lots; } }, buildings: {
    save: () => ({ rng: rng.state, next: houses.next, list: world.buildings.list }),
    load: (was) => { rng.state = was.rng; houses.next = was.next; was.list.forEach(raise); world.buildings.version++; },
  } };
  for (const [k, p] of Object.entries(parts)) world.saves.keep(k, p);
  world.buildings.list = [];
  const build = () => {
    sync();
    for (const l of grid.lots) if (l.buildingId == null && rng() < 0.02) {
      const cells = l.width * l.depth, level = 1 + Math.floor(rng() * 3), n = capacityOf(l.type, cells, level), home = isHome(l.type);
      raise({ id: houses.next++, lotId: l.id, type: l.type, level, state: 'built', x: l.x, z: l.z, w: l.w, d: l.d, yaw: l.yaw, residents: home ? n : 0, jobs: home ? 0 : n, prints: [{ x: l.x, z: l.z, w: l.w, d: l.d, yaw: l.yaw }] });
      world.buildings.version++;
    }
  };
  const live = (hours) => { for (let i = 0; i < hours; i++) { build(); simulation.api.tick(HOUR); } };
  const run = (a, b, type = 'local', o) => t.roads.build([a, b].flat().map(([x, z]) => ({ x, z })), type, o);
  return { ...t, bus, live, run, services: world.services.api, saves: world.saves };
}

/** A town with some of everything, and a past: streets laid across others and pulled down, plots given up, ground sold. */
async function port() {
  const t = await place(), { run, net, grid, parks, farms, woods, quarries, services, world } = t, silent = { silent: true };
  run([[-260, 0], [0, 12]], [[260, -8]], 'avenue', CURVE);
  run([[-150, -170]], [[-150, 190]]);
  run([[-60, 5], [-60, 90]], [[40, 170]], 'local', CURVE);
  run([[90, -180], [60, -60], [90, 40]], [[70, 150], [130, 230]], 'local', { curve: 'catmull' });
  run([[-200, 100]], [[180, 120]]);
  run([[-200, -110]], [[180, -90]]);
  run([[-150, 190], [-60, 235]], [[130, 230]], 'local', CURVE);
  run([[-135, -218]], [[125, -200]]);                            // out to the fields
  run([[-260, 0]], [[-208, 110]]);                               // … and between the quarries
  const doomed = run([[10, -140]], [[10, 60]]).segments;
  grid.dirty = true; grid.ensure();
  for (const [x0, z0, x1, z1, use] of [[-300, -200, -100, 0, 'cottage'], [-100, -200, 100, -60, 'lodging'], [-100, -60, 100, 60, 'shop'], [100, -200, 300, 0, 'craft'], [-300, 0, -60, 150, 'cottage'], [0, 60, 160, 200, 'trade'], [-160, 200, 160, 270, 'wharf']]) grid.paintRect(x0, z0, x1, z1, use);
  world.zones.lots = grid.lots;
  for (const [type, x, z] of [['well', -120, -60], ['granary', -120, 60], ['pub', 60, 30], ['church', -170, -40], ['watch', 0, -50]]) assert.ok(services.place(type, x, z, silent), services.lastError);
  assert.ok(parks.create({ x: -100, z: 50 }, 'grove', silent), parks.lastError);
  assert.ok(parks.create({ a: { x: 110, z: -80 }, b: { x: 170, z: -40 } }, 'market', silent), parks.lastError);
  parks.clearItem(parks.list[0], parks.itemsOf(parks.list[0])[3]);
  for (const [x, z] of [[-100, 50], [-95, 56], [150, -60], [280, 60]]) parks.decorate('bench', x, z, silent);
  assert.ok(farms.create({ a: { x: -120, z: -300 }, b: { x: 0, z: -230 } }, 'crops', silent), farms.lastError);
  assert.ok(farms.create({ a: { x: 20, z: -300 }, b: { x: 110, z: -210 } }, 'tobacco', silent), farms.lastError);
  assert.ok(woods.create({ a: { x: 215, z: 40 }, b: { x: 300, z: 130 } }, 'timber', silent), woods.lastError);
  assert.ok(quarries.create({ a: { x: -300, z: -90 }, b: { x: -215, z: -30 } }, 'stone', silent), quarries.lastError);
  assert.ok(quarries.create({ a: { x: -300, z: 30 }, b: { x: -215, z: 90 } }, 'ore', silent), quarries.lastError);
  t.live(200);
  assert.ok(farms.list.every((f) => f.reached) && quarries.list.every((q) => q.reached) && woods.list[0].reached, 'everybody can get to work');
  const undo = net.keeper(), before = undo.look();               // a street goes and comes back, and is now the last to join at its corners
  t.roads.remove([...net.segments.keys()][0]);
  undo.put(undo.diff(before));
  t.roads.remove(doomed[1]);
  run([[-20, -300]], [[-30, 5]]);                                // through a field, across two streets
  run([[179, -100], [180, -60]], [[176, 0]], 'local', CURVE);    // past the market, whose stalls stand in line with another street
  for (const m of [parks, farms, woods, quarries]) m.reshape();
  farms.remove(farms.list[1].id, { refund: true });
  farms.sow(farms.list[0].id, 'tobacco', { free: true });
  woods.setSpare(woods.list[0].id, false);
  simulation.api.setTax('market', 0.14);
  world.economy.cityName = 'Puerto “Ñandú” 🏴‍☠️';
  t.live(500);
  const [ship] = world.economy.trade.ships.filter((s) => s.state === 'anchored');
  if (ship) simulation.api.trade.accept(ship.id, (simulation.api.trade.answers(ship).find((a) => a.ok) || {}).id);
  if (world.economy.trade.charters.pending.length) simulation.api.trade.sign('fishery') || simulation.api.trade.sign('market');
  grid.ensure();
  grid.paintRect(-130, -200, 120, -150, 'cottage');              // nobody has built here yet
  simulation.api.tick(17);
  simulation.update(0.37);                                       // some way into a minute
  return t;
}
/** A few weeks after landing, while newcomers still come running. */
async function village() {
  const t = await place(), { run, grid, services, world } = t;
  run([[-90, 0]], [[90, 0]], 'avenue');
  run([[-40, 0], [-40, 60]], [[20, 90]], 'local', CURVE);
  grid.dirty = true; grid.ensure();
  for (const [x0, z0, x1, z1, use] of [[-100, -60, 30, 100, 'cottage'], [30, -90, 100, 0, 'lodging'], [30, 0, 100, 90, 'craft']]) grid.paintRect(x0, z0, x1, z1, use);
  world.zones.lots = grid.lots;
  assert.ok(services.place('well', -60, -20, { silent: true }), services.lastError);
  t.live(30);
  return t;
}
/** The same town seen from outside: nothing in here asks what gets saved. */
const lookOf = ({ net, grid, parks, farms, woods, quarries, world }) => ({
  streets: [...net.segments.values()].map((s) => [s.id, s.length, s.trimA, s.trimB, s.phase, Array.from(s.heights), s.points.map((p) => [p.x, p.y, p.z]), s.lanes.map((l) => l.points.length)]),
  corners: [...net.nodes.values()].map((n) => [n.id, n.y, n.segments, n.grad, n.junction && n.junction.padRadius]),
  plots: grid.lots.map(({ id, type, x, z, w, d, yaw, width, depth, buildingId, poly, roadSegmentId }) => [id, type, x, z, w, d, yaw, width, depth, buildingId, poly, roadSegmentId]),
  parks: parks.list.map((p) => [p.id, p.layout, p.extras, p.bounds, p.outline]), items: parks.list.map((p) => parks.itemsOf(p).length), amenity: parks.amenityAt(-80, 20),
  worked: [...farms.list, ...woods.list, ...quarries.list].map(({ region, ...own }) => own), memory: [farms, woods, quarries].map((m) => [m._hours, m.groundAt(60, -240), m._left.size]),
  money: structuredClone(world.economy), books: Object.entries(simulation.api.internals().economy).filter(([k, v]) => typeof v === 'number' && !/Version|Cost/.test(k)), time: { ...world.time, speed: 0, paused: 0 }, houses: structuredClone(world.buildings.list), staff: world.services.api.list.map((s) => [s.id, s.efficiency, s.siteFactor, s.name]),
  fields: farms.list.map((f) => [f.id, f.region.edge(f.x + 3, f.z - 2), f.region.room, f.region.inside(f.x, f.z)]),
  ground: [...world.land.claims.values()].map((c) => [c.id, c.kind, c.samples.length, c.entity.id]).sort(),
  coverage: world.services.api.coverageAt(-80, -30), value: simulation.api.landValueAt(-80, -30),
});

/** Where two pieces of plain data part, the first few places. */
function differences(a, b, path = '', out = []) {
  if (out.length > 5 || Object.is(a, b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], `${path}.${k}`, out); return out; }
  if (a !== b) out.push(`${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`.slice(0, 200));
  return out;
}

for (const [name, make, people] of [['a town', port, 300], ['a village', village, 40]]) test(`${name} comes back the same to the last digit, and lives on the way it would have`, async () => {
  const t = await make(), { world } = t;
  const text = t.saves.write(), look = lookOf(t);
  assert.ok(world.economy.population > people && world.buildings.list.length > people / 6, `${world.economy.population} people in ${world.buildings.list.length} houses`);
  if (make === port) {
    assert.ok(world.economy.trade.calls > 2 && world.economy.budget, 'ships have called and a week has been booked');
    assert.ok(t.farms._left.size && t.quarries.list.some((q) => q.vein < 0.99) && t.woods.list[0].stand < 0.9 && t.grid.lots.some((l) => l.buildingId == null), 'the land shows that people have worked it');
    const [, m] = t.parks.list, anew = layOut(world, m.region, m);
    assert.notDeepEqual(anew.items, m.layout.items, 'the market would be laid out another way today');
  }
  t.live(400);
  const later = t.saves.write(), then = lookOf(t);

  const back = await place();
  back.saves.read(text);
  assert.equal(back.world.time.paused, true, 'the clock stands still until the town is on show');
  back.saves.start();
  assert.deepEqual(differences(look, lookOf(back)), []);
  assert.deepEqual(differences(JSON.parse(text), JSON.parse(back.saves.write())), []);
  assert.equal(back.notes.length, 0, 'nobody announces what is old news');
  back.live(400);
  assert.deepEqual(differences(JSON.parse(later), JSON.parse(back.saves.write())), []);
  assert.deepEqual(differences(then, lookOf(back)), []);
});

test('parts come back in their order, get a last word when everything stands, and start together', () => {
  const bus = new EventBus(), said = [], heard = [], world = { size: 1, seed: 1, landing: null, env: { weather: 'rain' } }, saves = new Saves(world, bus);
  bus.on('notification', () => heard.push('news'));
  for (const n of ['simulation', 'roads', 'ground']) saves.keep(n, { save: () => n, ...Object.fromEntries(['load', 'finish', 'start'].map((k) => [k, (v) => { said.push(`${k} ${v}`); bus.emit('notification', {}); }])) });
  const text = saves.write();
  world.env.weather = 'clear'; world.landing = { x: 1 };
  saves.read(text);
  assert.deepEqual(said, ['load ground', 'load roads', 'load simulation', 'finish ground', 'finish roads', 'finish simulation']);
  assert.deepEqual([heard, world.env.weather, world.landing], [[], 'rain', null]);
  said.length = 0;
  saves.start(); saves.start();
  assert.deepEqual(said, ['start ground', 'start roads', 'start simulation']);
  assert.equal(heard.length, 3, 'from here on there is news again');
});

test('an older town goes through every step up to today, one after the other', () => {
  const world = { size: 1, seed: 1, landing: null, env: { weather: 'clear' } }, got = [], was = JSON.stringify({ version: 1, seed: 1, size: 1, landing: null, weather: 'clear', parts: { roads: ['a'] } });
  const updates = { 1: (t) => ({ ...t, parts: { roads: [...t.parts.roads, 'b'] } }), 2: (t) => { t.parts.roads.push('c'); return t; } };
  const saves = new Saves(world, new EventBus(), { version: 3, updates });
  saves.keep('roads', { save: () => 0, load: (r) => got.push(r) });
  saves.read(was);
  assert.deepEqual(got, [['a', 'b', 'c']]);
  assert.equal(JSON.parse(saves.write()).version, 3);
  assert.throws(() => saves.read({ ...JSON.parse(was), version: 4 }), Unopened);
  assert.throws(() => saves.keep('casino', {}), /ORDER/);
});

test('what the game has got since a town was saved starts out there as in a new town', async () => {
  const t = await village(), saved = JSON.parse(t.saves.write()), { town, books } = saved.parts.simulation.economy;
  // as if all of this had only come later: a perk, a use, a line in the books, something ships do, and how fields are measured
  delete town.perks.upkeep; delete town.taxRate.waterfront; delete town.trade.taughtFor; delete books._period.ships;
  for (const table of [town.uses, town.demandByUse, books._demandTarget]) delete table.curing;
  const back = await place();
  back.saves.read(saved);
  back.saves.start();
  back.live(24 * 9);
  const e = back.world.economy, bad = [];
  const scan = (o, path) => { for (const [k, v] of Object.entries(o)) if (typeof v === 'number' ? !Number.isFinite(v) : v === undefined) bad.push(path + k); else if (v && typeof v === 'object') scan(v, `${path}${k}.`); };
  scan(e, '');
  assert.deepEqual(bad, []);
  assert.deepEqual([e.taxRate.waterfront, e.trade.taughtFor, Number.isFinite(e.budget.ships)], [0.1, 0, true]);
});

test('prices and powers go by the catalogue of today, also for what stands already', async () => {
  const t = await port(), saved = t.saves.write(), { hands, upkeep } = FARM_USES.tobacco, well = { ...SERVICE_TYPES.well };
  Object.assign(FARM_USES.tobacco, { hands: hands * 2, upkeep: upkeep * 3 });
  Object.assign(SERVICE_TYPES.well, { capacity: well.capacity * 2, upkeep: well.upkeep + 7 });
  try {
    const back = await place(), was = t.farms.list[0];
    back.saves.read(saved);
    const field = back.farms.get(was.id), dug = back.services.list.find((s) => s.type === 'well');
    assert.deepEqual([field.upkeep, field.soil, field.worn], [Math.round(was.area / 1000 * upkeep * 3), was.soil, was.worn], 'but the soil is what it was');
    assert.ok(field.hands >= was.hands * 2 - 1 && field.hands > was.hands);
    assert.deepEqual([dug.capacity, dug.upkeep], [well.capacity * 2, well.upkeep + 7]);
  } finally { Object.assign(FARM_USES.tobacco, { hands, upkeep }); Object.assign(SERVICE_TYPES.well, well); }
});

test('a town saved long ago still opens', async () => {
  // Never write these files anew. When what a part holds changes its meaning, raise VERSION, teach UPDATES in core/Save.js to
  // read the old way, and put a town of the version you leave behind next to them, if there is none yet.
  const at = new URL('./', import.meta.url), kept = readdirSync(at).map((f) => /^saved-town\.v(\d+)\.json$/.exec(f)).filter(Boolean).map((m) => +m[1]);
  for (let v = 1; v < VERSION; v++) assert.ok(kept.includes(v), `a town of version ${v}`);
  assert.ok(kept.length);
  for (const v of kept) {
    const t = await place(), { world } = t;
    t.saves.read(readFileSync(new URL(`./saved-town.v${v}.json`, import.meta.url), 'utf8'));
    t.saves.start();
    assert.equal(world.economy.cityName, 'Porto Vecchio');
    assert.deepEqual([world.buildings.list.length, world.roads.segments.size, t.parks.list.length, t.farms.list.length, t.woods.list.length, t.quarries.list.length, world.services.list.length], [22, 6, 1, 1, 1, 1, 2]);
    assert.equal(world.economy.population, 153);
    t.live(72);
    assert.ok(world.economy.population > 100 && Number.isFinite(world.economy.money), 'and life goes on');
  }
});

test('the maps are the ones people have built on', () => {
  // A saved town only holds what was changed about its map. Whoever has a good reason to shape the land differently has to
  // keep the old way for the towns that stand on it (savedGround refuses them otherwise).
  const known = {
    7: [96.77, 4.97, 25.43, 21.48, 50.5, 34.55, 41.68, 28.51, 6.65, 3.63, 5.35, 8.07, -16.57, -18.02, -17.39, -14.52],
    831337: [55.56, 4, 184.17, 139.55, 6.23, 5.43, 6.89, 9.46, 4.01, 12.23, 9, 6.98, -16.83, -12.82, -10.46, -16.78],
  };
  for (const [seed, heights] of Object.entries(known)) {
    const land = landOf(+seed), now = [];
    for (let z = -900; z <= 900; z += 600) for (let x = -900; x <= 900; x += 600) now.push(land.height(x, z));
    now.forEach((h, k) => assert.ok(Math.abs(h - heights[k]) < 0.1, `seed ${seed}, spot ${k}: ${h.toFixed(2)} instead of ${heights[k]}`));
  }
});

test('what does not hold a town for this game is refused, and says why', async () => {
  const t = await place(), good = JSON.parse(t.saves.write()), file = (x) => fromFile(new Blob([typeof x === 'string' ? x : JSON.stringify(x)]));
  for (const town of [null, 7, [], {}, { version: 'x', parts: {} }, { version: 1 }]) assert.throws(() => t.saves.read(JSON.stringify(town)), Unopened);
  assert.throws(() => t.saves.read({ ...good, version: VERSION + 1 }), /newer version/);
  assert.throws(() => t.saves.read({ ...good, parts: { ...good.parts, harbour: {} } }), /did not start/, 'better not at all than without its harbour');
  for (const junk of ['', '{', '[]', 'null', { game: 'Chess', town: good }, { game: 'Pirate Cities' }]) await assert.rejects(file(junk));
  await assert.rejects(file({ game: 'Pirate Cities', info: {}, town: { ...good, version: 99 } }), /newer version/);
});

test('a file holds the town and what there is to say about it, and nothing it says is taken on trust', async () => {
  const t = await port(), town = t.saves.write(), info = { id: 'a', copy: true, name: 'Nell’s “Rest” / 2', demo: false, savedAt: 5, date: '3 June 1681', rank: 'Hamlet', population: 214, money: 9, picture: 'data:image/jpeg;base64,AAAA' };
  const back = await fromFile(toFile(info, town));
  assert.deepEqual(JSON.parse(back.text), JSON.parse(town));
  assert.deepEqual({ ...back.info, id: 0 }, { ...info, id: 0, copy: false, seed: 7 });
  assert.notEqual(back.info.id, info.id, 'it may not write over a town that is here already');
  assert.equal(fileName(info), 'Nells Rest 2 3 June 1681.json');
  const odd = await fromFile(toFile({ name: { a: 1 }, population: '<b>', savedAt: null, picture: 'https://example.com/x.jpg', rank: 'x'.repeat(500) }, town));
  assert.deepEqual([odd.info.name, odd.info.population, odd.info.savedAt, odd.info.picture, odd.info.rank.length], ['A town', 0, 0, null, 60]);
});

/** A bit of a height map, and trees in rows on it. */
function ground({ seed = 1, step = 9 } = {}) {
  const N = 193, spacing = 2, half = 192, rng = makeRng(seed), hm = { N, spacing, half, version: 0, data: Float32Array.from({ length: N * N }, (_, k) => Math.fround(5 + Math.sin((k % N) / 9 + seed) + rng() * 0.01)) };
  const trees = [];
  for (let z = -180; z < 180; z += step) for (let x = -180; x < 180; x += step) trees.push({ x, z, alive: 1, size: 1, horizon: 0 });
  trees.push({ x: 0, z: 0, alive: 1, size: 1, horizon: 1 });
  const maskN = 96, vegetation = { trees, clearMask: new Uint8Array(maskN * maskN), mark: `${seed}:${step}`, isCleared: (x, z) => vegetation.clearMask[Math.floor((z + half) / 4) * maskN + Math.floor((x + half) / 4)] === 1 };
  const moved = [], chunks = [{ fine: false }, { fine: false }, { fine: false }], part = savedGround({ world: { coast: { distance: () => 0 } }, hm, vegetation, chunks, changed: (tile, ...box) => moved.push([tile, ...box]) });
  const clear = (x0, z0, x1, z1) => { for (const t of trees) if (!t.horizon && t.x >= x0 && t.x <= x1 && t.z >= z0 && t.z <= z1) t.alive = 0; for (let j = 0; j < maskN; j++) for (let i = 0; i < maskN; i++) { const x = i * 4 - half + 2, z = j * 4 - half + 2; if (x > x0 - 2 && x < x1 + 2 && z > z0 - 2 && z < z1 + 2) vegetation.clearMask[j * maskN + i] = 1; } };
  return { hm, vegetation, trees, part, moved, clear, chunks };
}
test('levelled ground, cleared land and every single tree come back', () => {
  const a = ground(), dig = [5, 6, 7, 193 * 80 + 40, 193 * 80 + 41, 193 * 192 + 192];
  dig.forEach((k, n) => { a.hm.data[k] = n * 1.7 - 3; });
  a.clear(-60, -60, 40, 20);
  a.trees[3].size = 0; a.trees[9].size = 0.37; a.chunks[1].fine = true;
  const was = JSON.parse(JSON.stringify(a.part.save())), b = ground();
  b.part.load(was);
  assert.deepEqual(b.hm.data, a.hm.data);
  for (const k of dig) { const x = (k % 193) * 2 - 192, z = Math.floor(k / 193) * 2 - 192; assert.ok(b.moved.some(([, x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1), 'and the land is drawn again there'); }
  assert.deepEqual(b.chunks, a.chunks);
  b.clear(100, 100, 150, 150);                                   // what putting up the town clears on the way
  b.part.finish(was);
  assert.deepEqual(b.trees.map((t) => [t.alive, Math.fround(t.size)]), a.trees.map((t) => [t.alive, Math.fround(t.size)]));
  assert.deepEqual(b.vegetation.clearMask, a.vegetation.clearMask);

  const c = ground({ step: 7 });                                 // other trees: another graphics setting
  c.part.load(was); c.part.finish(was);
  assert.ok(c.trees.every((t) => t.horizon || t.alive === (c.vegetation.isCleared(t.x, t.z) ? 0 : 1)));
  assert.ok(c.trees.filter((t) => !t.alive).length > 100);
  assert.throws(() => ground({ seed: 2 }).part.load(was), /map/, 'on another map it would hang in the air');
});

test('a saved table goes over the one a new town starts with, line by line', () => {
  const inner = { a: 1, b: 2 }, fresh = { inner, list: [1, 2, 3], none: null, n: 1, late: 7 };
  const out = takeOver(fresh, JSON.parse('{"inner":{"b":5,"c":6},"list":[9],"none":{"x":1},"n":null,"__proto__":{"evil":1},"inner2":{"__proto__":{"evil":1}}}'));
  assert.equal(out, fresh);
  assert.equal(out.inner, inner, 'whoever holds the table still does');
  assert.deepEqual([out.inner, out.list, out.none, out.n, out.late], [{ a: 1, b: 5, c: 6 }, [9], { x: 1 }, null, 7]);
  assert.equal({}.evil, undefined);
  assert.equal(out.evil, undefined);
});

test('lists of numbers survive being written as text', () => {
  const f = Float32Array.from([0, -0.1, 3.4e38, 1e-40, 7]), runs = [0, 1, 2, 9, 11, 12, 70000];
  assert.deepEqual(unpack(pack(f), Float32Array), f);
  assert.deepEqual(unpack(pack(new Float32Array(50000).fill(1.5)), Float32Array).length, 50000);
  for (const list of [[], [0], [5], runs]) assert.deepEqual(unpackRuns(packRuns(list)), list);
  const mask = Uint8Array.from({ length: 300 }, (_, i) => (i % 7 < 3 ? 1 : 0));
  assert.deepEqual(unpackMask(packMask(mask), new Uint8Array(300).fill(1)), mask);
  const rng = makeRng(5), other = makeRng(6);
  rng(); rng(); other.state = rng.state;
  assert.equal(other(), rng());
});
