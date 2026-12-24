// Undo and redo (core/History): what one action did goes back, what the town did meanwhile stays. Real streets,
// plots, public buildings and parks; houses and ground are stand-ins simple enough to check by hand.
import assert from 'node:assert/strict';
import test from 'node:test';
import { History } from '../src/core/History.js';
import { groundKeeper } from '../src/modules/terrain/undo.js';
import { Economy, taxMood } from '../src/modules/simulation/economy.js';
import { Milestones } from '../src/modules/simulation/milestones.js';
import { RANKS } from '../src/shared/trade.js';
import { ZONE_IDS } from '../src/shared/zoneCatalog.js';
import { MATERIALS } from '../src/shared/materials.js';
import { town, CURVE } from './town.mjs';

function undoable() {
  const t = town(), { world, grid, net, parks, farms, woods, quarries } = t;
  const told = [], h = new History(world, { emit: (type, p) => { if (type === 'history:changed') told.push(p); else t.events.emit(type, p); } });
  world.services.version = 0;
  const sync = () => { if (grid.dirty) grid.ensure(); world.zones.lots = grid.lots; };
  // houses: numbered, one per plot, gone when their plot is
  let next = 1;
  const houses = new Map();
  const list = () => { world.buildings.list = [...houses.values()]; };
  const settleHouses = () => { const lots = new Map(grid.lots.map((l) => [l.id, l])); for (const b of [...houses.values()]) { const l = lots.get(b.lotId); if (!l || l.type !== b.type) { houses.delete(b.id); if (l && l.buildingId === b.id) l.buildingId = null; } else l.buildingId = b.id; } list(); };
  const grow = () => { sync(); for (const l of grid.lots) if (l.buildingId == null) { const id = next++; l.buildingId = id; houses.set(id, { id, lotId: l.id, type: l.type, x: l.x, z: l.z, w: l.w, d: l.d, yaw: l.yaw, prints: [{ x: l.x, z: l.z, w: l.w, d: l.d, yaw: l.yaw }] }); } list(); };
  world.buildings.api = { remove: (id) => { const b = houses.get(id), l = b && grid.lotById(b.lotId); if (l) l.buildingId = null; houses.delete(id); list(); return !!b; } };
  h.keep('roads', net.keeper());
  h.keep('services', t.model.keeper());
  h.keep('parks', { ...parks.keeper(), settle: () => { if (parks.list.length) parks.reshape(); } });
  h.keep('farms', { ...farms.keeper(), settle: () => { if (farms.list.length) farms.reshape(); } });
  for (const [k, m] of [['woods', woods], ['quarries', quarries]]) h.keep(k, { ...m.keeper(), settle: () => { if (m.list.length) m.reshape(); } });
  h.keep('zones', { look: () => { sync(); return grid.look(); }, diff: (b) => grid.diff(b), put: (d, e) => { grid.put(d, e.since, e.diff.buildings ? e.diff.buildings.back : []); sync(); settleHouses(); }, settle: sync });
  h.keep('buildings', {
    nextId: () => next, settle: settleHouses,
    look: () => new Map(houses),
    diff: (before) => { const gone = [...before.values()].filter((b) => !houses.has(b.id)), back = [...houses.keys()].filter((id) => !before.has(id)); return gone.length || back.length ? { gone, back } : null; },
    put: ({ gone, back }) => { for (const id of back) world.buildings.api.remove(id); for (const b of gone) { const l = grid.lotById(b.lotId); if (!l) continue; if (l.buildingId != null) houses.delete(l.buildingId); l.buildingId = b.id; houses.set(b.id, b); } list(); },
  });
  const state = () => {
    sync();
    return {
      streets: [...net.segments.values()].map((s) => `${s.id} ${s.a} ${s.b} ${s.type} ${s.length.toFixed(3)} ${s.points.length} ${s.lanes.length}`),
      nodes: [...net.nodes.values()].map((n) => `${n.id} ${[...n.segments].sort()}`).sort(),
      paint: grid.cells.filter((c) => c.type).map((c) => `${c.x.toFixed(2)} ${c.z.toFixed(2)} ${c.type}`).sort(),
      plots: grid.lots.filter((l) => l.buildingId != null).map((l) => `${l.id} ${l.buildingId} ${l.width}x${l.depth} ${l.x.toFixed(2)} ${l.z.toFixed(2)}`).sort(),
      houses: [...houses.keys()].sort((a, b) => a - b),
      services: t.services.list.map((s) => `${s.id} ${s.x.toFixed(2)} ${s.z.toFixed(2)}`).sort(),
      parks: parks.list.map((p) => `${p.id} ${p.name} ${p.style} ${p.seed} ${p.area} ${p.cleared.length} ${parks.itemsOf(p).length}`).sort(),
      farms: farms.list.map((f) => `${f.id} ${f.name} ${f.use} ${f.area} ${f.ripe} ${f.yaw.toFixed(4)} ${f.reached} ${f.hands}`).sort(),
      woods: woods.list.map((w) => `${w.id} ${w.name} ${w.use} ${w.area} ${w.spare} ${w.stand.toFixed(6)} ${w.reached}`).sort(),
      quarries: quarries.list.map((q) => `${q.id} ${q.name} ${q.use} ${q.area} ${q.vein.toFixed(6)} ${q.reached}`).sort(),
      stock: Object.values(world.economy.stock).map((v) => v.toFixed(3)),
      decor: parks.decor.map((d) => `${d.id} ${d.park}`).sort(),
      claims: [...world.land.claims.values()].map((c) => `${c.id} ${c.samples.length}`).sort(),
    };
  };
  return { ...t, h, told, grow, houses, state };
}
/** Three streets, houses on every plot. */
function village() {
  const t = undoable();
  t.roads.build([{ x: -120, z: 0 }, { x: 120, z: 0 }], 'avenue');
  t.roads.build([{ x: -60, z: 0 }, { x: -60, z: 60 }, { x: 0, z: 110 }], 'local', CURVE);
  t.roads.build([{ x: 60, z: 0 }, { x: 60, z: 120 }], 'local');
  t.zone();
  t.grow();
  return t;
}

const ACTIONS = {
  'a street through the plots': (t) => t.roads.build([{ x: -110, z: 45 }, { x: 110, z: 45 }], 'local'),
  'a demolished street': (t) => t.roads.remove([...t.world.roads.segments.keys()][1]),
  rezoning: (t) => t.grid.paintRect(-90, -50, 40, 50, 'shop'),
  'erased zoning': (t) => t.grid.paintRect(-90, -50, 40, 50, null),
  'a church on top of houses': (t) => t.services.place('church', 20, -30, { silent: true }),
  'a demolished house': (t) => t.world.buildings.api.remove(3),
  'a field': (t) => t.farms.create({ a: { x: -30, z: -60 }, b: { x: 50, z: -120 } }, 'crops'),
  woodcutting: (t) => t.woods.create({ a: { x: -30, z: -60 }, b: { x: 50, z: -120 } }, 'timber'),
  'a quarry': (t) => t.quarries.create({ a: { x: -30, z: -60 }, b: { x: 50, z: -120 } }, 'stone'),
  'a boardwalk': (t) => { const { stock } = t.world.economy; stock.timber -= 12; return t.roads.build([{ x: -110, z: 45 }, { x: -70, z: 45 }], 'path'); },
  'a park': (t) => t.parks.create({ a: { x: -40, z: -60 }, b: { x: 30, z: -110 } }, 'market'),
};
for (const [name, act] of Object.entries(ACTIONS)) test(`undo and redo ${name}`, () => {
  const t = village(), before = t.state();
  assert.ok(t.h.run(name, () => act(t)), 'the action itself works');
  const after = t.state();
  assert.notDeepEqual(after, before);
  assert.deepEqual(t.h.peek(), { undo: name, redo: null });
  assert.equal(t.h.undo(), name);
  assert.deepEqual(t.state(), before);
  assert.deepEqual(t.h.peek(), { undo: null, redo: name });
  assert.equal(t.h.redo(), name);
  // (a house that made way still kept its cells from the new street the first time round, so the paint may differ)
  const again = t.state();
  for (const what of ['nodes', 'plots', 'houses', 'services', 'parks', 'farms', 'claims']) assert.deepEqual(again[what], after[what], what);
  t.h.undo();
  assert.deepEqual(t.state(), before);
});

test('a street that cuts a park in two gives it back whole, with what the player stood in it', () => {
  const t = undoable();
  t.roads.build([{ x: -120, z: 0 }, { x: 120, z: 0 }]);
  t.sync();
  t.h.run('park', () => t.parks.create({ a: { x: -50, z: 20 }, b: { x: 50, z: 70 } }, 'grove'));
  t.h.run('bench', () => t.parks.decorate('bench', 30, 45));
  const whole = t.state();
  t.h.run('street', () => t.roads.build([{ x: 0, z: 0 }, { x: 0, z: 120 }]));
  assert.equal(t.parks.list.length, 2);
  t.h.undo();
  assert.deepEqual(t.state(), whole);
  t.h.undo();
  t.h.undo();
  assert.equal(t.parks.list.length + t.parks.decor.length, 0);
});

test('a park gets its style and its name back', () => {
  const t = village(), park = t.h.run('park', () => t.parks.create({ a: { x: -40, z: -60 }, b: { x: 30, z: -110 } }, 'market')), before = t.state(), name = park.name;
  t.h.run('style', () => t.parks.restyle(park.id, 'garden'));
  assert.notEqual(park.name, name);
  t.h.undo();
  assert.deepEqual(t.state(), before);
});

test('a field gives back its street, its crop and its other half', () => {
  const t = village(), { h, farms } = t;
  t.roads.build([{ x: -110, z: -164 }, { x: 60, z: -164 }], 'local');
  const field = h.run('field', () => farms.create({ a: { x: -100, z: -60 }, b: { x: 40, z: -150 } }, 'tobacco'));
  for (let k = 0; k < 24 * 40; k++) farms.hour(1);
  const worn = field.worn, before = t.state();
  assert.equal(field.ripe, 1);
  assert.ok(h.run('crop', () => farms.sow(field.id, 'crops')));
  assert.equal(field.ripe, 0);
  h.undo();
  assert.deepEqual(t.state(), before, 'the tobacco stands as high as it did');
  assert.equal(field.worn, worn);
  h.run('street', () => t.roads.build([{ x: -30, z: 0 }, { x: -30, z: -180 }], 'local'));
  assert.equal(farms.list.length, 2);
  h.undo();
  assert.deepEqual(t.state(), before);
  assert.equal(farms.get(field.id), field);
  h.run('gone', () => farms.remove(field.id));
  assert.equal(farms.list.length, 0);
  h.undo();
  assert.deepEqual(t.state(), before);
  while (h.undo());
  assert.equal(farms.list.length, 0);
  while (h.redo());
  assert.equal(farms.list.length, 0, 'redone, it is pulled down again');
});

test('undoing cannot freshen a field, and brings back what stood where it was sown', () => {
  const t = village(), { h, farms, parks } = t;
  t.roads.build([{ x: -110, z: -164 }, { x: 60, z: -164 }], 'local');
  parks.decorate('stall', -50, -120, { free: true, silent: true });
  const before = t.state(), field = h.run('field', () => farms.create({ a: { x: -100, z: -90 }, b: { x: -30, z: -152 } }, 'tobacco'));
  assert.equal(parks.decor.length, 0);
  h.undo();
  assert.deepEqual(t.state(), before);
  h.redo();
  farms.list[0].worn = 0.9;
  for (let n = 0; n < 3; n++) { assert.equal(h.run('more', () => farms.create({ a: { x: -31, z: -90 }, b: { x: 30, z: -152 } }, 'tobacco')), field); assert.ok(field.worn < 0.6); h.undo(); }
  assert.equal(field.worn, 0.9);
});

test('undoing a change of crop after weeks gives neither rested soil nor a free harvest', () => {
  const t = village(), { h, farms } = t, weeks = (n) => { for (let q = 0; q < 168 * n; q++) farms.hour(1); };
  t.roads.build([{ x: -110, z: -164 }, { x: 60, z: -164 }], 'local');
  const at = (x0, x1) => ({ a: { x: x0, z: -90 }, b: { x: x1, z: -152 } }), field = farms.create(at(-100, -30), 'tobacco', { free: true, silent: true });
  field.reached = true;
  weeks(13);
  assert.equal(field.worn, 1);
  h.run('rest', () => farms.sow(field.id, 'crops'));
  weeks(7);
  assert.equal(field.worn, 0);
  h.undo();
  assert.deepEqual([field.use, field.worn], ['tobacco', 1], 'as if it had never been changed');
  h.redo();
  assert.deepEqual([field.use, field.worn], ['crops', 1]);
  // what food crops rested while they stood stays rested, whatever is undone
  field.worn = 0.8;
  h.run('more', () => farms.create(at(-31, 30), 'crops'));
  weeks(2);
  h.undo();
  assert.ok(Math.abs(field.worn - 0.48) < 0.01, `${field.worn}`);
});

test('redoing an extension does not ripen the new ground', () => {
  const t = village(), { h, farms } = t;
  t.roads.build([{ x: -110, z: -164 }, { x: 60, z: -164 }], 'local');
  const at = (x0, x1) => ({ a: { x: x0, z: -90 }, b: { x: x1, z: -152 } }), field = farms.create(at(-100, -30), 'crops', { free: true, silent: true });
  field.ripe = 1;
  h.run('more', () => farms.create(at(-31, 30), 'crops'));
  const { ripe } = field;
  assert.ok(ripe < 0.6);
  h.undo();
  assert.equal(field.ripe, 1, 'what stood there still stands');
  h.redo();
  assert.ok(Math.abs(field.ripe - ripe) < 1e-9, `${field.ripe} against ${ripe}`);
});

test('undoing woodcutting moves trees about, but never puts one back', () => {
  const t = village(), { h, woods } = t, weeks = (n) => { for (let q = 0; q < 168 * n; q++) woods.hour(1); };
  t.roads.build([{ x: -110, z: -164 }, { x: 60, z: -164 }], 'local');
  const at = (x0, x1) => ({ a: { x: x0, z: -90 }, b: { x: x1, z: -152 } }), all = () => { let sum = 0; for (let z = -150; z <= -92; z += 2) for (let x = -98; x <= 28; x += 2) sum += woods.groundAt(x, z); return sum; };
  const wood = woods.create(at(-100, -30), 'timber', { free: true, silent: true });
  woods.setSpare(wood.id, false);
  weeks(2);
  const old = wood.stand;
  assert.ok(old < 0.7);
  h.run('more', () => woods.create(at(-31, 30), 'timber'));
  assert.ok(wood.stand > old + 0.1, 'fresh woods added');
  h.undo();
  assert.ok(Math.abs(wood.stand - old) < 1e-6 && woods.groundAt(0, -120) > 0.97, 'and given back untouched');
  h.redo();
  weeks(2);
  const { stand } = wood, left = all();
  h.undo();
  assert.ok(wood.stand <= old && woods.groundAt(0, -120) < 0.75, `felled there too: ${woods.groundAt(0, -120)}`);
  assert.ok(Math.abs(all() - left) < left * 0.03, 'no more and no fewer trees than before');
  h.redo();
  assert.ok(Math.abs(wood.stand - stand) < 0.03, `${wood.stand} against ${stand}`);
  // changing the use back and forth, or giving it up and taking that back, is no cure either
  h.run('dye', () => woods.sow(wood.id, 'dyewood'));
  weeks(1);
  const now = wood.stand;
  h.undo();
  assert.deepEqual([wood.use, wood.stand], ['timber', now]);
  h.run('gone', () => woods.remove(wood.id));
  h.undo();
  assert.ok(Math.abs(wood.stand - now) < 0.01);
  h.run('spare', () => woods.setSpare(wood.id, true));
  h.undo();
  assert.equal(wood.spare, false);
});

test('undo gives timber and stone back, and redo buys what the yard no longer has', () => {
  const t = village(), { h, world } = t, { economy } = world, had = { ...economy.stock }, money = economy.money, church = () => t.services.place('church', 20, -30, { silent: true, ignoreBuildings: true });
  assert.ok(h.run('church', church));
  const paid = money - economy.money;
  assert.ok(economy.stock.stone < had.stone);
  h.undo();
  assert.deepEqual([economy.stock, economy.money], [had, money]);
  economy.stock.timber = 10; economy.stock.stone = 0;
  h.redo();
  assert.deepEqual(economy.stock, { timber: 0, stone: 0 });
  assert.equal(money - economy.money, paid + 50 * MATERIALS.timber.price + 80 * MATERIALS.stone.price);
  h.undo();
  assert.equal(economy.money, money - 0);
});

test('houses that went up since go only with the ground they stand on', () => {
  const t = village(), settled = t.state();
  t.h.run('street', () => t.roads.build([{ x: 120, z: 0 }, { x: 220, z: 0 }], 'avenue'));
  t.h.run('zoning', () => t.grid.paintRect(110, -40, 230, 40, 'cottage'));
  t.grow();
  const grown = t.houses.size;
  assert.ok(grown > settled.houses.length);
  t.h.run('house', () => t.world.buildings.api.remove(settled.houses[0]));
  t.h.undo();
  assert.equal(t.houses.size, grown, 'undoing the last thing leaves the new houses alone');
  t.h.undo();
  assert.deepEqual([...t.houses.keys()].sort((a, b) => a - b), settled.houses, 'their zoning went, and so did they');
  t.h.undo();
  assert.deepEqual(t.state(), settled);
});

test('money comes back, but taxes paid in the meantime stay; a refund has to be there to be returned', () => {
  const t = village(), e = t.world.economy;
  e.money = 100000;
  t.h.run('pub', () => t.services.place('pub', 30, 40, { silent: true }));
  const cost = 100000 - e.money;
  assert.ok(cost > 0);
  e.money += 777;
  t.h.undo();
  assert.equal(e.money, 100777);
  t.h.redo();
  assert.equal(e.money, 100777 - cost);
  t.h.run('demolish', () => { t.services.remove(t.services.list[0].id); e.money += 500; });
  e.money = 100;
  assert.equal(t.h.undo(), null);
  assert.equal(t.h.peek().undo, 'demolish', 'still there for when there is money');
  e.money = 500;
  assert.equal(t.h.undo(), 'demolish');
  assert.equal(e.money, 0);
});

test('one drag is one step, nothing done is no step, and a new action ends the redo', () => {
  const t = village(), before = t.state(), drag = {};
  for (let x = -100; x < 60; x += 16) t.h.run('brush', () => t.grid.paintRect(x, -30, x + 16, 0, 'craft'), { stroke: drag });
  t.h.run('nothing', () => t.services.place('church', 0, 0, { silent: true }));
  assert.equal(t.h.peek().undo, 'brush');
  t.h.undo();
  assert.deepEqual(t.state(), before);
  assert.equal(t.h.peek().undo, null);
  t.h.run('erase', () => t.grid.paintRect(-100, -30, 0, 0, null));
  assert.deepEqual(t.h.peek(), { undo: 'erase', redo: null });
  assert.deepEqual(t.told.map((p) => p.did), [null, 'undo', null]);
});

test('streets changed behind its back make the history worthless, so it forgets', () => {
  const t = village();
  t.h.run('street', () => t.roads.build([{ x: 120, z: 0 }, { x: 220, z: 0 }]));
  t.roads.build([{ x: 220, z: 0 }, { x: 300, z: 0 }]);
  assert.equal(t.h.undo(), null);
  assert.deepEqual(t.h.peek(), { undo: null, redo: null });
});

test('the ground goes back too, except where a newer house stands, and that waits its turn', () => {
  const N = 65, hm = { N, spacing: 2, half: 64, version: 0, data: new Float32Array(N * N).fill(5) };
  const vegetation = { trees: [{ x: 0, z: 0, alive: 1 }, { x: 40, z: 40, alive: 1 }], clearMask: new Uint8Array(32 * 32), maskN: 32, maskCell: 4, half: 64 };
  const world = { buildings: { list: [] } }, patches = [];
  const k = groundKeeper({ world, hm, vegetation, changed: (r) => patches.push(r) });
  const at = (x, z) => ((z + 64) / 2) * N + (x + 64) / 2, dig = (x, z, h) => { hm.data[at(x, z)] = h; hm.version++; };
  assert.equal(k.diff(null, null), null, 'the first look only remembers');
  dig(0, 0, 7); dig(40, 40, 8); vegetation.trees[0].alive = vegetation.trees[1].alive = 0;
  const street = k.diff(null, null);
  dig(0, 0, 9); dig(20, 0, 3);                                    // a house goes up on it and levels its plot
  world.buildings.list.push({ id: 12, x: 0, z: 0, w: 16, d: 16, yaw: 0 });
  assert.equal(k.diff(null, street), street);
  assert.equal(street.h.get(at(0, 0)), 5, 'what was there first is what counts');
  const left = k.put(street, { since: 12 });
  assert.deepEqual([hm.data[at(0, 0)], hm.data[at(20, 0)], hm.data[at(40, 40)]], [9, 5, 5]);
  assert.deepEqual(vegetation.trees.map((v) => v.alive), [0, 1]);
  assert.ok(patches.length > 0);
  world.buildings.list.length = 0;
  k.put(k.join(null, left), { since: 0 });
  assert.equal(hm.data[at(0, 0)], 5);
  assert.equal(vegetation.trees[0].alive, 1);
});

test('taxes: every rate can be set, and the books and the mood follow', () => {
  const t = town(), e = t.world.economy, eco = new Economy(t.world, t.events, t.model, () => 0.5);
  Object.assign(e, { population: 1000, jobFill: 1 });
  for (const u of Object.values(e.uses)) u.taxed = 100;
  eco.recomputeRates();
  const even = { ...e.taxes }, net = e.net;
  assert.ok(Math.abs(e.taxMood) < 1e-9, '10 % is neutral');
  for (const k of ZONE_IDS) {
    assert.equal(eco.setTax(k, 0.12), true);
    assert.ok(e.taxes[k] > even[k] * 1.19, `${k} pays more`);
  }
  assert.ok(e.net > net && e.taxMood < 0);
  eco.setTax('homes', 5);
  assert.equal(e.taxRate.homes, 0.3, 'there is a limit');
  assert.ok(taxMood({ homes: 0, market: 0, workshops: 0, waterfront: 0 }) > 0.2);
  assert.ok(Math.abs(Object.values(e.costs).reduce((a, b) => a + b, 0) + e.port.theft - e.expenses) < 1, 'the costs shown add up');
});

test('a new town knows what it can become', () => {
  const t = town();
  new Milestones(t.world, t.events);
  const m = t.world.economy.milestone;
  assert.deepEqual([m.name, m.next, m.nextPopulation, m.progress], ['Founding', RANKS[0].name, RANKS[0].population, 0]);
});

test('a house keeps its plot on the terrace it cut into a hillside', () => {
  const t = village(), before = t.state(), flat = t.world.terrain.getHeight;
  const b = [...t.houses.values()][0];
  t.world.terrain.getHeight = (x, z) => (Math.hypot(x - b.x, z - b.z) < 9 ? 12 : flat(x, z));
  t.sync();
  assert.deepEqual(t.state().plots, before.plots);
});
