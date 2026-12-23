// Four zones with two uses each: what the catalogue promises, where the waterfront may go, and what each use does for a town.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ZONES, USES, USE_IDS, ZONE_IDS, SERVES, capacityOf, otherUse, zoneOf } from '../src/shared/zoneCatalog.js';
import { Economy, portAccounts, LEVEL_TAX_BONUS } from '../src/modules/simulation/economy.js';
import { QUAY_REACH } from '../src/core/Coast.js';
import { ZONE_BY_INDEX, zoneIndexOf } from '../src/modules/zoning/ZoneTypes.js';
import { CATEGORIES, useRows } from '../src/modules/ui/catalog.js';
import { hasThumb } from '../src/modules/ui/thumbs.js';
import { icon } from '../src/modules/ui/icons.js';
import { buildingName } from '../src/modules/ui/names.js';
import { makeRng } from '../src/shared/random.js';
import { holds } from '../src/shared/plots.js';
import { town } from './town.mjs';
import { houses } from './houses.mjs';

const earns = (u) => capacityOf(u, 12, 3) * USES[u].tax;

test('every zone offers two uses of the same ground: one for the town, one that can earn about twice as much', () => {
  assert.equal(USE_IDS.length, 8);
  for (const z of ZONE_IDS) {
    const [serves, pays] = ZONES[z].uses;
    assert.equal(ZONES[z].uses.length, 2);
    assert.equal(otherUse(serves), pays);
    assert.equal(otherUse(pays), serves);
    const more = earns(pays) / earns(serves);
    assert.ok(more > 1.8 && more < 2.5, `${pays} earns ${more.toFixed(2)} times what ${serves} does`);
  }
  for (const u of USE_IDS) assert.equal(ZONE_BY_INDEX[zoneIndexOf(u)].id, u);
  assert.equal(zoneIndexOf('office'), -1);
});

test('the menu shows each use with a picture, an icon, a name for its houses and what it yields', () => {
  const t = town(), items = CATEGORIES.find((c) => c.id === 'zoning').items;
  new Economy(t.world, t.events, t.model, () => 0.5);
  assert.deepEqual(items.map((i) => i.id), USE_IDS);
  for (const i of items) {
    assert.ok(hasThumb(i.id), `${i.id} has a picture`);
    assert.notEqual(icon(i.icon), icon('info'), `${i.id} has an icon`);
    assert.notEqual(buildingName({ id: 1, type: i.id, x: 0, z: 0 }, 'none'), 'none');
    assert.equal(i.group, ZONES[zoneOf(i.id)].name);
    const rows = i.rows(t.world);
    assert.ok(rows.length >= 4);
    assert.ok(rows.every((r) => r.k && !/NaN|undefined/.test(r.v)), JSON.stringify(rows));
  }
  assert.equal(useRows('wharf', t.world.economy, { plot: false }).length, 2);
  Object.assign(t.world.economy.uses.trade, { worth: 0.5 });
  assert.match(useRows('trade', t.world.economy).find((r) => r.k.startsWith('Tax')).v, /147 to/, 'half the tax when nothing can be shipped');
});

test('open water is what a boat can reach from the sea; a pond is not', () => {
  const { world } = town();
  world.terrain.isWater = (x, z) => x > 300 || Math.hypot(x + 200, z) < 40;
  world.coast.reset();
  assert.equal(world.coast.distance(400, 0), 0);
  assert.ok(Math.abs(world.coast.distance(200, 0) - 100) < 12);
  assert.ok(world.coast.distance(-200, 0) > 400, 'a pond in the middle of town');
  assert.equal(world.coast.isQuay(300 - QUAY_REACH + 8, 0), true);
  assert.equal(world.coast.isQuay(300 - QUAY_REACH - 12, 0), false);
});

test('waterfront sticks to plots that come close to the water, and to nothing else', () => {
  const t = town();
  t.world.terrain.isWater = (x) => x > 100;
  t.world.coast.reset();
  t.roads.build([{ x: 40, z: -90 }, { x: 40, z: 90 }]);
  t.roads.build([{ x: -120, z: -90 }, { x: -120, z: 90 }]);
  t.zone('fishing');
  assert.ok(t.grid.lots.length > 4);
  for (const l of t.grid.lots) assert.ok(l.x > 40 - 45, `a fishing hut at x = ${l.x}`);
  t.zone('shop');
  assert.ok(t.grid.lots.some((l) => l.x < -120) && t.grid.lots.every((l) => l.type === 'shop'));
});

// Real houses, on streets at every angle to the map: plots that share a map square with their neighbours used to lose the house.
const at = (deg, r = 130) => { const a = deg * Math.PI / 180, x = Math.cos(a) * r, z = Math.sin(a) * r; return [{ x: -x, z: -z }, { x, z }]; };
const facts = (b) => `${b.id} ${b.type} ${b.state} ${b.level} ${b.progress} ${b.residents} ${b.jobs} ${b.x} ${b.z} ${b.w} ${b.d} ${b.height}`;
for (const deg of [0, 15, 30, 45, 70]) test(`changing the use of a house keeps it and its neighbours, on a street at ${deg}°`, async () => {
  for (const use of ['cottage', 'lodging']) {
    const t = await houses({ streets: [at(deg)], use });
    t.grow(12);
    const all = [...t.list()];
    assert.ok(all.length > 15 && all.length === t.grid.lots.length);
    for (const b of all) {
      const before = t.list().map(facts), lot = t.lotOf(b), { level } = b, was = t.list().length;
      t.h.run('change', () => t.paint(lot.cells, otherUse(use)));
      assert.equal(t.list().length, was, 'nobody lost a house');
      assert.ok(t.list().includes(b) && b.type === otherUse(use) && b.state === 'construction' && b.level === level && b.progress === 0.4);
      assert.equal(t.list().filter((o) => o.type === use).length, was - 1, 'and no neighbour was changed');
      t.h.undo();
      assert.deepEqual(t.list().map(facts), before, 'undo brings the old use back');
      t.h.redo();
      assert.ok(t.list().includes(b) && b.type === otherUse(use));
      t.h.undo();
    }
    t.paint(t.lotOf(all[3]).cells, otherUse(use));
    t.grow(1);
    assert.equal(all[3].state, 'built', 'a day later it is lived in again');
    t.paint(t.lotOf(all[5]).cells, 'craft');
    assert.ok(!t.list().includes(all[5]) && t.list().length === all.length - 1, 'another zone does clear the plot, and only that one');
    t.paint(t.lotOf(all[8]).cells, null);
    assert.ok(!t.list().includes(all[8]) && t.list().length === all.length - 2, 'and so does taking the zoning away');
  }
});

test('pointing at a house is enough, and the preview shows what painting does', async () => {
  for (const deg of [0, 30, 45]) {
    const t = await houses({ streets: [at(deg)], use: 'lodging' });
    t.grow(12);
    const brush = (x, z, use) => { const cells = t.grid.cellsInRect(x - 8, z - 8, x + 8, z + 8), opts = { at: { x, z } }, seen = t.grid.survey(cells, use, opts.at).cells.filter((c) => c.type !== zoneIndexOf(use)).length; assert.equal(t.paint(cells, use, opts), seen); };
    const b = t.list()[4], n = t.list().length;
    brush(b.x, b.z, 'cottage');
    assert.deepEqual(t.list().filter((o) => o.type === 'cottage'), [b], 'one click with the ordinary brush changes that house and no other');
    for (const o of t.list()) brush(o.x, o.z, 'cottage');                       // a stroke over the whole street
    assert.ok(t.list().length === n && t.list().every((o) => o.type === 'cottage'));
    const lot = t.lotOf(b), corner = lot._cells[lot._cells.length - 1], out = { x: corner.x + (corner.x - lot.x) * 3, z: corner.z + (corner.z - lot.z) * 3 };
    assert.equal(t.grid.survey([corner], 'lodging', out).cells.length, 0, 'grazing a corner leaves the house alone');
  }
});

test('a house whose plot has lost its side yard is rebuilt on what is left of it', async () => {
  const t = await houses({ streets: [[{ x: -50, z: 0 }, { x: 50, z: 0 }]] }), { entries } = t.api.internals(), whole = (e) => holds(t.lotOf(e.b).poly, e.site.poly, 0.8);
  t.grow(12);
  t.roads.build([{ x: 52, z: 12 }, { x: 52, z: 120 }]);
  t.changed();
  const cut = [...entries.values()].filter((e) => !whole(e));
  assert.equal(cut.length, 1, 'the new street took the side yard of the house on the corner');
  t.paint(t.lotOf(cut[0].b).cells, 'lodging');
  assert.ok(t.list().includes(cut[0].b) && cut[0].b.type === 'lodging' && whole(cut[0]));
});

test('builders’ yards really build a town faster', async () => {
  const days = async (builders) => {
    const t = await houses({ streets: [at(0), at(90), [{ x: -130, z: 100 }, { x: 130, z: 100 }]], use: 'lodging' });
    Object.assign(t.world.economy, { needs: { builders }, demandByUse: { lodging: 0.5 }, happiness: 0.6 });
    for (let h = 1; h < 24 * 30; h++) { t.api.fastForward(3600); if (t.list().filter((b) => b.state === 'built').length >= t.grid.lots.length * 0.9) return h; }
    return Infinity;
  };
  const [slow, fast] = [await days(0), await days(1)];
  assert.ok(slow / fast > 1.35, `${slow} hours without, ${fast} with`);
});

/** A settled town with this many people's homes and jobs of each use. The smoke is kept away from the homes. */
function settled(uses, { days = 40, grain = false } = {}) {
  const t = town(), e = t.world.economy, eco = new Economy(t.world, t.events, t.model, makeRng(7));
  eco.quiet = true;
  let id = 0;
  t.world.buildings.list = Object.entries(uses).flatMap(([type, n]) => Array.from({ length: Math.ceil(n / 20) }, (_, i) => {
    const size = Math.min(20, n - i * 20), home = zoneOf(type) === 'homes';
    return { id: 'b' + id++, type, state: 'built', level: 1, x: home ? i * 4 : 600, z: home ? 0 : 600, residents: home ? size : 0, jobs: home ? 0 : size };
  }));
  t.world.buildings.version = 1;
  if (grain) {
    t.roads.build([{ x: -60, z: 40 }, { x: 160, z: 40 }]);
    for (const [s, x] of [['well', 0], ['granary', 60]]) assert.ok(t.services.place(s, x, 60, { free: true, silent: true }), t.services.lastError);
  }
  for (let h = 0; h < 24 * days; h++) eco.hour();
  return e;
}
const TOWN = { cottage: 300, craft: 40, curing: 60 };
const GOOD = { grain: true };

test('shops keep the town supplied, and that lifts its mood', () => {
  const without = settled(TOWN, GOOD), some = settled({ ...TOWN, shop: 15 }, GOOD), enough = settled({ ...TOWN, shop: 40 }, GOOD);
  assert.equal(without.needs.supplied, 0);
  assert.ok(some.needs.supplied > 0.3 && some.needs.supplied < 0.8);
  assert.equal(enough.needs.supplied, 1);
  assert.ok(enough.happiness > some.happiness && some.happiness > without.happiness + 0.02);
  assert.ok(enough.spirit > without.spirit, 'and a happy town pays its taxes');
  assert.ok(without.demandByUse.shop > 0.6 && enough.demandByUse.shop < 0.25, 'and the demand says so');
});

test('fishermen feed part of the town, but nobody lives on fish alone', () => {
  const none = settled(TOWN), some = settled({ ...TOWN, fishing: 10 }), many = settled({ ...TOWN, fishing: 80 });
  assert.ok(Math.abs(none.food - SERVES.garden) < 1e-9, 'only what grows in the garden');
  assert.ok(Math.abs(some.needs.fish - 10 * some.jobFill * SERVES.fishing / some.population) < 0.01);
  assert.equal(many.needs.fish, 0.6);
  assert.ok(many.population >= some.population && some.happiness > none.happiness);
});

test('builders speed up a town as far as there are enough of them', () => {
  assert.equal(settled({ cottage: 300, shop: 60 }).needs.builders, 0);
  const few = settled({ cottage: 300, shop: 60, craft: 10 }).needs.builders;
  assert.ok(few > 0.15 && few < 0.6);
  assert.equal(settled({ cottage: 300, craft: 60 }).needs.builders, 1);
});

test('trading houses and curing sheds earn half until warehouses can ship their goods', () => {
  const stuck = settled({ cottage: 400, trade: 50, curing: 50 }), ships = settled({ cottage: 400, trade: 50, curing: 50, wharf: 50 });
  assert.equal(stuck.needs.cargo, 0);
  assert.equal(ships.needs.cargo, 1);
  const each = (e, u) => e.uses[u].pays / (e.uses[u].jobs * e.jobFill * e.spirit);
  for (const u of ['trade', 'curing']) assert.ok(Math.abs(each(ships, u) / each(stuck, u) - 2) < 1e-6);
  assert.ok(stuck.demandByUse.wharf > 0.7);
});

test('cottages make a content town, lodging houses a full and thirsty one', () => {
  const jobs = { craft: 60, curing: 100, shop: 40 }, families = settled({ cottage: 300, ...jobs }), lodgers = settled({ lodging: 300, ...jobs });
  assert.ok(families.happiness > lodgers.happiness + 0.03);
  assert.ok(lodgers.thirst > families.thirst * 2);
  assert.ok(families.uses.cottage.pays > lodgers.uses.lodging.pays * 1.3, 'per head a family pays more');
  const early = { cottage: 300, lodging: 300, craft: 400 }, e = settled(early, { days: 1 });
  assert.ok(e.uses.lodging.residents > e.uses.cottage.residents, 'rooms are let sooner');
});

test('the accounts add up over all eight uses', () => {
  const e = settled(Object.fromEntries(USE_IDS.map((u) => [u, zoneOf(u) === 'homes' ? 200 : 30])), { grain: true });
  for (const z of ZONE_IDS) assert.ok(Math.abs(e.taxes[z] - ZONES[z].uses.reduce((n, u) => n + e.uses[u].pays, 0)) < 1e-6 && e.taxes[z] > 0);
  assert.equal(Math.round(Object.values(e.taxes).reduce((a, b) => a + b, 0) + e.port.excise + e.port.duties), e.income);
  for (const z of ZONE_IDS) assert.equal(e.demand[z], Math.max(...ZONES[z].uses.map((u) => e.demandByUse[u])));
});

/** A hundred plots on the same streets with the same public buildings; `serve`: the share of each zone's plots that go to the use that serves the town. */
const PLOTS = { homes: 56, market: 14, workshops: 16, waterfront: 14 };
function mixed(serve, plots = PLOTS) {
  const t = town(), e = t.world.economy, eco = new Economy(t.world, t.events, t.model, makeRng(3));
  eco.quiet = true; e.money = 150000;
  t.roads.build([{ x: -300, z: 40 }, { x: 300, z: 40 }]);
  ['well', 'granary', 'pub', 'watch', 'church', 'customs', 'guild'].forEach((s, i) => assert.ok(t.services.place(s, -180 + i * 60, 18, { free: true, silent: true }), t.services.lastError));
  let id = 0;
  t.world.buildings.list = ZONE_IDS.flatMap((z) => Array.from({ length: plots[z] }, (_, i) => {
    const type = ZONES[z].uses[i < Math.round(plots[z] * serve[z]) ? 0 : 1], home = z === 'homes', n = capacityOf(type, 9, 3);
    return { id: 'b' + id++, type, state: 'built', level: 3, x: home ? (((i * 37) % plots[z]) / plots[z] - 0.5) * 380 : 150 + (i % 10) * 10, z: home ? 0 : z === 'market' ? 60 : -260, residents: home ? n : 0, jobs: home ? 0 : n };
  }));
  t.world.buildings.version = 1;
  let net = 0;
  for (let h = 0; h < 24 * 50; h++) { eco.hour(); if (h >= 24 * 43) net += (e.net + e.port.theft) / 168; }
  return { net, e };
}
const HALF = { homes: 0.5, market: 0.5, workshops: 0.5, waterfront: 0.5 }, every = (v) => Object.fromEntries(ZONE_IDS.map((z) => [z, v]));

for (const z of ZONE_IDS) test(`${z}: the town that earns most has some of both uses`, () => {
  const [none, some, half, all] = [0, 0.25, 0.5, 1].map((share) => mixed({ ...HALF, [z]: share }).net), best = Math.max(some, half);
  assert.ok(best > none && best > all, `ƒ a week with none, a quarter, half and all of it serving the town: ${[none, some, half, all].map(Math.round)}`);
});

test('a town of nothing but earning uses pays less than a balanced one, and is miserable', () => {
  const greedy = mixed(every(0)), balanced = mixed(HALF), kind = mixed(every(1));
  assert.ok(greedy.net < balanced.net * 0.9 && greedy.e.happiness < balanced.e.happiness - 0.2, `${Math.round(greedy.net)} against ${Math.round(balanced.net)}`);
  assert.ok(kind.e.happiness > 0.9 && kind.net > 0, 'one of nothing but serving uses is small and happy, and gets by');
});

test('nobody comes to a town without work, and those who are there leave', () => {
  const e = mixed(every(0), { homes: 100, market: 0, workshops: 0, waterfront: 0 }).e;
  assert.ok(e.population < e.residentialCapacity * 0.15, `${e.population} of ${e.residentialCapacity}`);
  assert.ok(e.demandByUse.shop > 0.6 && e.demandByUse.craft > 0.6 && e.demandByUse.lodging < 0.2, 'and the bars ask for work, not for homes');
});

test('fish and gardens save grain; builders save upkeep; idle warehouses earn little', () => {
  const fish = mixed({ ...HALF, waterfront: 1 }).e, none = mixed({ ...HALF, waterfront: 0 }).e;
  assert.ok(fish.costs.grain / fish.population < none.costs.grain / none.population * 0.55);
  assert.equal(fish.expenses, Math.round(Object.values(fish.costs).reduce((a, b) => a + b, 0) + fish.port.theft));
  const yards = mixed({ ...HALF, workshops: 1 }).e, sheds = mixed({ ...HALF, workshops: 0 }).e;
  assert.ok(Math.abs(yards.costs.services / sheds.costs.services - (1 - SERVES.repairs)) < 0.02);
  const idle = settled({ cottage: 400, craft: 60, wharf: 80 }, GOOD), busy = settled({ cottage: 400, trade: 60, curing: 60, wharf: 48 }, GOOD), each = (e) => e.uses.wharf.pays / (e.uses.wharf.jobs * e.jobFill * e.spirit);
  assert.ok(Math.abs(each(idle) / each(busy) - 0.4) < 0.02);
});

test('smoke next door spoils the mood of a home, and exporters’ duties wait for warehouses too', () => {
  const near = (type) => { const t = town(), eco = new Economy(t.world, t.events, t.model, makeRng(3)); eco.quiet = true; t.world.buildings.list = [...Array.from({ length: 12 }, (_, i) => ({ id: 'h' + i, type: 'cottage', state: 'built', level: 1, x: i * 6, z: 0, residents: 20, jobs: 0 })), ...Array.from({ length: 8 }, (_, i) => ({ id: 'w' + i, type, state: 'built', level: 1, x: i * 6, z: 40, residents: 0, jobs: 15 }))]; t.world.buildings.version = 1; for (let h = 0; h < 600; h++) eco.hour(); return t.world.economy; };
  assert.ok(near('curing').pollution > near('craft').pollution + 0.2 && near('craft').pollution > near('shop').pollution + 0.2);
  const duties = (uses) => { const e = mixed(HALF).e; Object.assign(e.needs, uses); return portAccounts(e, 0).duties; };
  assert.ok(duties({ cargo: 0 }) < duties({ cargo: 1 }) * 0.8);
});

test('better houses pay more, homes and workplaces alike', () => {
  const tax = (level) => { const t = town(), eco = new Economy(t.world, t.events, t.model, makeRng(3)); eco.quiet = true; t.world.buildings.list = [{ id: 'h', type: 'cottage', state: 'built', level, x: 0, z: 0, residents: 60, jobs: 0 }, { id: 's', type: 'shop', state: 'built', level, x: 20, z: 0, residents: 0, jobs: 10 }]; t.world.buildings.version = 1; for (let h = 0; h < 48; h++) eco.hour(); const { uses } = t.world.economy; return [uses.cottage.taxed / uses.cottage.residents, uses.shop.taxed / uses.shop.jobs]; };
  assert.deepEqual(tax(1), [1, 1]);
  for (const v of tax(5)) assert.ok(Math.abs(v - (1 + 4 * LEVEL_TAX_BONUS)) < 1e-9);
});

test('a town that drove everybody out can win people back', () => {
  const t = town(), e = t.world.economy, eco = new Economy(t.world, t.events, t.model, makeRng(3)), weeks = (n) => { for (let h = 0; h < 168 * n; h++) eco.hour(); };
  eco.quiet = true;
  const many = (n, id, type, z, hold) => Array.from({ length: n }, (_, i) => ({ id: id + i, type, state: 'built', level: 1, x: i * 8, z, residents: type === 'lodging' ? hold : 0, jobs: type === 'lodging' ? 0 : hold }));
  const homes = many(12, 'h', 'lodging', 0, 25), work = [...many(4, 's', 'shop', 30, 10), ...many(8, 'w', 'trade', 400, 14)];
  const stand = (list) => { t.world.buildings.list = list; t.world.buildings.version = (t.world.buildings.version || 0) + 1; };
  stand([...homes, ...work]);
  for (const z of ZONE_IDS) eco.setTax(z, 0.3);
  weeks(60);
  assert.ok(e.population < 40 && e.happiness < 0.2, `${e.population} stayed in spite of everything`);
  stand(work);                                                              // the player gives up on the empty houses
  for (const z of ZONE_IDS) eco.setTax(z, 0.08);
  weeks(2);
  assert.equal(e.population, 0);
  stand([...homes, ...work]);
  weeks(8);
  assert.ok(e.population > 150, `${e.population} came back`);
});

test('a first street without a single public building still grows into a hamlet', () => {
  const e = settled({ cottage: 200, craft: 60 }, { days: 30 });
  assert.ok(e.population > 80, `${e.population} people`);
});
