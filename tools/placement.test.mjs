// Where things may stand: one register of the land, plots that follow the street, public buildings on real
// plots, and parks in what is left over. Runs the real modules, without a renderer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { World } from '../src/core/World.js';
import { RoadNetwork } from '../src/modules/roads/RoadNetwork.js';
import { ZoneGrid } from '../src/modules/zoning/ZoneGrid.js';
import { ServicesModel, SERVICE_IDS } from '../src/modules/simulation/services.js';
import { ParksModel } from '../src/modules/parks/model.js';
import { yardOf } from '../src/modules/parks/yards.js';
import { PARK_IDS, PARK_STYLES, DECOR, DECOR_IDS, PARK_REFUND } from '../src/shared/parkCatalog.js';
import { CATEGORIES } from '../src/modules/ui/catalog.js';
import { hasThumb } from '../src/modules/ui/thumbs.js';
import { ICONS } from '../src/modules/ui/icons.js';
import { rectPoly, sharedArea, holds, inRect } from '../src/shared/plots.js';

const CURVE = { curve: 'bezier' };
function town() {
  const world = new World({ mapSize: 2048, seed: 7, time: 12, weather: 'clear' }), notes = [];
  const events = { emit: (type, n) => { if (type === 'notification') notes.push(n); } };
  const net = new RoadNetwork(world, events);
  world.roads.api = { build: (p, t = 'local', o) => net.build(p, t, o), remove: (i) => net.remove(i), nearest: (x, z, d) => net.nearest(x, z, d), sampleEdge: (i, t, s) => net.sampleEdge(i, t, s) };
  const grid = new ZoneGrid(world, events);
  const sync = () => { grid.dirty = true; grid.ensure(); world.zones.lots = grid.lots; };
  world.zones.api = { plotAt: (...a) => grid.plotAt(...a) };
  world.land.onChange(() => { grid.dirty = true; });
  const services = new ServicesModel(world, events, world.economy), parks = new ParksModel(world, events);
  world.services.list = services.list;
  world.parks.api = parks;
  const zone = (type = 'res-low') => { grid.dirty = true; grid.ensure(); grid.paintRect(-500, -500, 500, 500, type); world.zones.lots = grid.lots; };
  /** Put a house on every lot, the way the buildings module records them. */
  const settle = () => { sync(); world.buildings.list = grid.lots.map((l, i) => { l.buildingId = 'b' + i; return { id: 'b' + i, lotId: l.id, x: l.x, z: l.z, w: l.w, d: l.d, yaw: l.yaw, prints: [{ x: l.x, z: l.z, w: l.w, d: l.d, yaw: l.yaw }] }; }); };
  world.buildings.api = { remove: (id) => { const i = world.buildings.list.findIndex((b) => b.id === id); if (i < 0) return false; const [b] = world.buildings.list.splice(i, 1); const l = grid.lotById(b.lotId); if (l) l.buildingId = null; return true; } };
  world.economy.money = 1e6;
  return { world, roads: world.roads.api, grid, services: services.api, parks, zone, sync, settle, notes };
}
const box = (l) => rectPoly(l.x, l.z, l.w, l.d, l.yaw);
/** A block closed by curved streets, about 190 × 170 m. */
function block() {
  const t = town();
  t.roads.build([{ x: -90, z: -90 }, { x: 90, z: -90 }]);
  t.roads.build([{ x: -90, z: -90 }, { x: -90, z: 20 }, { x: 0, z: 90 }], 'local', CURVE);
  t.roads.build([{ x: 0, z: 90 }, { x: 90, z: 70 }, { x: 90, z: -90 }], 'local', CURVE);
  return t;
}

test('plots on a bend fill the land beside it and never overlap', () => {
  const q = 0.5523;
  for (const r of [45, 70, 110]) for (const type of ['res-low', 'com-high']) {
    const t = town();
    t.roads.build([{ x: r, z: 0 }, { x: r, z: r * q }, { x: r * q, z: r }, { x: 0, z: r }], 'local', CURVE);
    t.roads.build([{ x: 0, z: r }, { x: -r * q, z: r }, { x: -r, z: r * q }, { x: -r, z: 0 }], 'local', CURVE);
    t.zone(type);
    const lots = t.grid.lots, boxes = lots.map(box);
    assert.ok(lots.length > 4, `${lots.length} lots at ${r} m`);
    let shared = 0;
    for (let i = 0; i < lots.length; i++) {
      assert.ok(holds(lots[i].poly, boxes[i], 0.05), 'a building stays inside its plot');
      for (let j = i + 1; j < lots.length; j++) shared += sharedArea(boxes[i], boxes[j]);
    }
    assert.ok(shared < 1, `${shared.toFixed(1)} m² shared at ${r} m`);
    let band = 0;
    for (let x = -200; x <= 200; x += 3) for (let z = -200; z <= 200; z += 3) { const h = t.roads.nearest(x, z, 38.5); if (h && h.distance > 6 && h.distance <= 38 && h.t > 0.005 && h.t < 0.995) band += 9; }
    const used = lots.reduce((a, l) => a + l.area, 0) / band;
    assert.ok(used > 0.9, `${Math.round(used * 100)} % of the land in reach at ${r} m is in plots`);
  }
});

test('a new street only takes the houses it runs into', () => {
  const t = town();
  t.roads.build([{ x: -150, z: 0 }, { x: 150, z: 0 }]);
  t.zone();
  t.settle();
  const before = t.grid.lots.map((l) => ({ id: l.id, box: box(l), x: l.x, z: l.z }));
  t.roads.build([{ x: 10, z: 0 }, { x: 10, z: 120 }]);
  t.sync();
  const now = new Map(t.grid.lots.map((l) => [l.id, l]));
  const lost = before.filter((b) => !now.has(b.id) || !holds(now.get(b.id).poly, b.box, 0.8));
  assert.ok(lost.length >= 1 && lost.length <= 2, `${lost.length} of ${before.length} lost`);
  for (const b of lost) assert.ok(b.z > 0 && Math.abs(b.x - 10) < 18, 'only beside the new street');
});

test('public buildings stand on whole cells facing the street, and houses keep off their plot', () => {
  for (const id of SERVICE_IDS) {
    const t = town();
    t.roads.build([{ x: -150, z: -60 }, { x: 150, z: 50 }]);
    t.zone();
    const rec = t.services.place(id, 0, 30, { free: true });
    assert.ok(rec, `${id}: ${t.services.lastError}`);
    assert.equal(rec.plot.cols * rec.plot.depth * 64, Math.round(rec.plot.w * rec.plot.d), id);
    assert.ok(holds(rec.plot.poly, rectPoly(rec.x, rec.z, rec.w, rec.d, rec.yaw), 0.1), id + ' fits its plot');
    const door = { x: rec.x + Math.sin(rec.yaw) * rec.d, z: rec.z + Math.cos(rec.yaw) * rec.d };
    assert.ok(t.roads.nearest(door.x, door.z, 90).distance < t.roads.nearest(rec.x, rec.z, 90).distance, id + ' faces the street');
    t.sync();
    for (const l of t.grid.lots) assert.ok(sharedArea(l.poly.length === 4 ? l.poly : box(l), rec.plot.poly) < 3, id + ' shares ground with a house');
    for (const it of yardOf(rec).items) assert.ok(!inRect(rec, it.x, it.z, -0.2), `${it.kind} inside the ${id}`);
  }
});

test('placing one says which houses would go, and only those go', () => {
  const t = town();
  t.roads.build([{ x: -150, z: 0 }, { x: 150, z: 0 }]);
  t.zone();
  t.settle();
  const all = t.world.buildings.list.length, plan = t.services.canPlace('church', 0, 22);
  assert.ok(plan.ok && plan.clears.length > 0 && plan.clears.length < 6);
  const gone = new Set(plan.clears.map((b) => b.id));
  const rec = t.services.place('church', 0, 22);
  assert.equal(t.world.buildings.list.length, all - gone.size);
  for (const b of t.world.buildings.list) assert.ok(sharedArea(box(b), rec.plot.poly) < 0.5 && !gone.has(b.id));
  assert.equal(t.services.place('well', rec.x, rec.z, { snap: false }), null);
  assert.match(t.services.lastError, /church/);
});

test('one click fills the middle of a block and stops at the houses', () => {
  const t = block();
  t.zone();
  t.settle();
  const s = t.parks.survey({ x: 0, z: -10 }, 'grove');
  assert.ok(s.ok, s.reason);
  assert.equal(s.cost, Math.round(s.area * PARK_STYLES.grove.cost / 10) * 10);
  const purse = t.world.economy.money, park = t.parks.create({ x: 0, z: -10 }, 'grove');
  assert.equal(t.world.economy.money, purse - s.cost);
  assert.ok(park.area > 800);
  const N = t.world.land.N, h = t.world.land.half;
  for (const k of park.region.cells) {
    const x = (k % N) - h, z = Math.floor(k / N) - h;
    assert.ok(!t.world.land.isRoad(x, z), 'not on the street');
    assert.ok(!t.world.buildings.list.some((b) => inRect(b, x, z, -1)), 'not under a house');
  }
  assert.equal(t.parks.at(0, -10), park);
  assert.match(t.parks.survey({ x: 0, z: -10 }, 'grove').reason, /taken/);
  assert.match(t.parks.survey({ x: 500, z: 500 }, 'grove').reason, /too open/);
});

test('every style lays out inside its ground, the same way each time', () => {
  for (const style of PARK_IDS) {
    const t = block(), again = block();
    for (const x of [t, again]) { x.zone(); x.settle(); }
    const a = t.parks.create({ x: 0, z: -10 }, style), b = again.parks.create({ x: 0, z: -10 }, style);
    assert.deepEqual(a.layout.items, b.layout.items, style);
    assert.ok(a.layout.items.length > 30, style);
    for (const it of a.layout.items) assert.ok(a.region.edge(it.x, it.z) > -1, `${it.kind} outside the ${style}`);
    const first = a.layout.items.map((i) => `${i.kind}${i.x.toFixed(1)}`).join();
    assert.ok(t.parks.restyle(a.id, style));
    assert.notEqual(a.layout.items.map((i) => `${i.kind}${i.x.toFixed(1)}`).join(), first, 'shuffling gives another layout');
  }
});

test('parks grow, get trimmed by streets, keep houses out and pay half back', () => {
  const t = town();
  t.roads.build([{ x: -150, z: 0 }, { x: 150, z: 0 }]);
  const park = t.parks.create({ a: { x: -40, z: 8 }, b: { x: 0, z: 60 } }, 'garden'), area = park.area;
  assert.equal(t.parks.create({ a: { x: 0, z: 8 }, b: { x: 40, z: 60 } }, 'garden'), park, 'the same style next door joins on');
  assert.ok(park.area > area * 1.8);
  assert.notEqual(t.parks.create({ a: { x: 42, z: 10 }, b: { x: 80, z: 60 } }, 'market'), park);
  t.zone();
  for (const l of t.grid.lots) assert.ok(!t.parks.at(l.x, l.z), 'no house in a park');
  assert.equal(t.services.canPlace('well', -20, 30, { snap: false }).reason, 'a park is laid out here');
  const full = park.area, count = t.parks.list.length;
  t.roads.build([{ x: 10, z: 0 }, { x: 10, z: 100 }]);
  t.parks.reshape();
  assert.equal(t.parks.list.length, count + 1, 'cut in two, it becomes two parks');
  const half = t.parks.list.at(-1);
  assert.equal(half.style, 'garden');
  assert.ok(park.area < full && park.area + half.area > full * 0.75);
  for (const it of park.layout.items) assert.ok(!t.world.land.isRoad(it.x, it.z), it.kind + ' in the street');
  const purse = t.world.economy.money, due = t.parks.refundFor(park);
  assert.equal(due, Math.round(park.area * PARK_STYLES.garden.cost * PARK_REFUND));
  t.parks.remove(park.id, { refund: true });
  assert.equal(t.world.economy.money, purse + due);
  assert.equal(t.parks.at(-20, 30), null);
});

test('decorations keep off streets and walls, clear what they replace, and give way to houses', () => {
  const t = town();
  t.roads.build([{ x: -150, z: 0 }, { x: 150, z: 0 }]);
  assert.match(t.parks.canDecorate('bench', 0, 0).reason, /street/);
  const park = t.parks.create({ a: { x: -40, z: 10 }, b: { x: 40, z: 70 } }, 'grove');
  const palm = t.parks.itemsOf(park).find((i) => i.kind.startsWith('palm')), n = t.parks.itemsOf(park).length;
  const purse = t.world.economy.money, d = t.parks.decorate('cannon', palm.x, palm.z);
  assert.equal(d.park, park.id);
  assert.equal(t.world.economy.money, purse - DECOR.cannon.cost);
  assert.ok(t.parks.itemsOf(park).length < n, 'the palm under it is gone');
  assert.match(t.parks.canDecorate('cannon', palm.x + 0.3, palm.z).reason, /already/);
  assert.equal(t.parks.thingAt(palm.x, palm.z).decor, d);
  t.parks.removeDecor(d.id, { refund: true });
  assert.equal(t.world.economy.money, purse - DECOR.cannon.cost * (1 - PARK_REFUND));
  assert.equal(t.parks.itemsOf(park).length, n, 'and back when the cannon goes');
  const loose = t.parks.decorate('bench', -90, 30);
  assert.equal(loose.park, null);
  t.world.buildings.list.push({ id: 'b', x: -90, z: 30, w: 8, d: 8, yaw: 0, prints: [{ x: -90, z: 30, w: 8, d: 8, yaw: 0 }] });
  t.parks.tidy();
  assert.equal(t.parks.decor.length, 0);
});

test('parks please the neighbours: more from bigger ones, less further off', () => {
  const t = town();
  t.roads.build([{ x: -200, z: 0 }, { x: 200, z: 0 }]);
  assert.equal(t.parks.amenityAt(0, -30), 0);
  t.parks.create({ a: { x: -15, z: 10 }, b: { x: 15, z: 40 } }, 'garden');
  const small = t.parks.amenityAt(0, -30);
  t.parks.create({ a: { x: -15, z: 40 }, b: { x: 15, z: 120 } }, 'garden');
  const near = t.parks.amenityAt(0, -30), far = t.parks.amenityAt(0, -160);
  assert.ok(small > 0.1 && near > small && far < near && t.parks.amenityAt(0, -600) === 0 && near <= 1);
  assert.ok(t.parks.weeklyUpkeep() > 0);
});

test('the Parks menu shows every style and decoration, with a picture and an icon', () => {
  const cat = CATEGORIES.find((c) => c.id === 'parks');
  assert.equal(cat.items.length, PARK_IDS.length + DECOR_IDS.length);
  for (const it of cat.items) { assert.ok(hasThumb(it.thumbId), it.id); assert.ok(ICONS[it.icon], it.icon); assert.ok(it.cost > 0 && it.desc); }
  assert.deepEqual(CATEGORIES.map((c) => c.key), ['1', '2', '3', '4', '5', '6']);
});
