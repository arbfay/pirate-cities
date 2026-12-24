// Saved towns (core/Save): what comes back is the same town to the last digit, and it lives on the way it would have. Real
// streets, plots, public buildings, drawn land and economy; houses and trees are stand-ins that remember no less.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EventBus } from '../src/core/EventBus.js';
import { Saves, VERSION, trouble } from '../src/core/Save.js';
import * as simulation from '../src/modules/simulation/index.js';
import { savedGround } from '../src/modules/terrain/saved.js';
import { landOf } from '../src/modules/terrain/Land.js';
import { pack, packMask, packRuns, unpack, unpackMask, unpackRuns } from '../src/shared/pack.js';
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
  const t = await place(), { run, grid, parks, farms, woods, quarries, services, world } = t, silent = { silent: true };
  run([[-260, 0], [0, 12]], [[260, -8]], 'avenue', CURVE);
  run([[-150, -170]], [[-150, 190]]);
  run([[-60, 5], [-60, 90]], [[40, 170]], 'local', CURVE);
  run([[90, -180], [60, -60], [90, 40]], [[70, 150], [130, 230]], 'local', { curve: 'catmull' });
  run([[-200, 100]], [[180, 120]]);
  run([[-200, -110]], [[180, -90]]);
  run([[-150, 190], [-60, 235]], [[130, 230]], 'local', CURVE);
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
  t.roads.remove(doomed[1]);
  run([[-20, -200]], [[-30, 5]]);                                // through a field, across two streets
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
  return t;
}
const lookOf = ({ net, grid, parks, farms, world }) => ({
  streets: [...net.segments.values()].map((s) => [s.id, s.length, s.trimA, s.trimB, s.phase, Array.from(s.heights), s.points.map((p) => [p.x, p.y, p.z]), s.lanes.map((l) => l.points.length)]),
  corners: [...net.nodes.values()].map((n) => [n.id, n.y, n.segments, n.grad, n.junction && n.junction.padRadius]),
  plots: grid.lots.map(({ id, type, x, z, w, d, yaw, width, depth, buildingId, poly, roadSegmentId }) => [id, type, x, z, w, d, yaw, width, depth, buildingId, poly, roadSegmentId]),
  parks: parks.list.map((p) => [p.id, p.layout, p.extras, p.bounds, p.outline]), items: parks.list.map((p) => parks.itemsOf(p).length), amenity: parks.amenityAt(-80, 20),
  fields: farms.list.map((f) => [f.id, f.region.edge(f.x + 3, f.z - 2), f.region.room, f.region.inside(f.x, f.z)]),
  ground: [...world.land.claims.values()].map((c) => [c.id, c.kind, c.samples.length, c.entity.id]).sort(),
  coverage: world.services.api.coverageAt(-80, -30),
});

/** Where two pieces of plain data part, the first few places. */
function differences(a, b, path = '', out = []) {
  if (out.length > 5 || Object.is(a, b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], `${path}.${k}`, out); return out; }
  if (a !== b) out.push(`${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`.slice(0, 200));
  return out;
}

test('a town comes back the same to the last digit, and lives on the way it would have', async () => {
  const t = await port(), { world } = t;
  t.grid.dirty = true;                                           // plots are cut anew when a town is opened, as after any change to a street
  const text = t.saves.write(), look = lookOf(t);
  assert.ok(world.economy.population > 300 && world.buildings.list.length > 60, `${world.economy.population} people in ${world.buildings.list.length} houses`);
  assert.ok(world.economy.trade.calls > 2 && world.economy.budget, 'ships have called and a week has been booked');
  t.live(400);
  const later = t.saves.write();

  const back = await place();
  back.saves.read(text);
  assert.equal(back.world.time.paused, true, 'the clock stands still until the town is on show');
  back.saves.start();
  assert.deepEqual(differences(look, lookOf(back)), []);
  assert.deepEqual(differences(JSON.parse(text), JSON.parse(back.saves.write())), []);
  assert.equal(back.notes.length, 0, 'nobody announces what is old news');
  back.live(400);
  assert.deepEqual(differences(JSON.parse(later), JSON.parse(back.saves.write())), []);
  console.log(`# ${Math.round(text.length / 1024)} kB for ${world.buildings.list.length} houses`);
});
