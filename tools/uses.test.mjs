// Four zones with two uses each: what the catalogue promises, where the waterfront may go, and what each use does for a town.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ZONES, USES, USE_IDS, ZONE_IDS, SERVES, capacityOf, otherUse, zoneOf } from '../src/shared/zoneCatalog.js';
import { Economy } from '../src/modules/simulation/economy.js';
import { QUAY_REACH } from '../src/core/Coast.js';
import { ZONE_BY_INDEX, zoneIndexOf } from '../src/modules/zoning/ZoneTypes.js';
import { CATEGORIES, useRows } from '../src/modules/ui/catalog.js';
import { hasThumb } from '../src/modules/ui/thumbs.js';
import { icon } from '../src/modules/ui/icons.js';
import { buildingName } from '../src/modules/ui/names.js';
import { makeRng } from '../src/shared/random.js';
import { town } from './town.mjs';

const earns = (u) => capacityOf(u, 12, 3) * USES[u].tax;

test('every zone offers two uses of the same ground: one for the town, one that earns about twice as much', () => {
  assert.equal(USE_IDS.length, 8);
  for (const z of ZONE_IDS) {
    const [serves, pays] = ZONES[z].uses;
    assert.equal(ZONES[z].uses.length, 2);
    assert.equal(otherUse(serves), pays);
    assert.equal(otherUse(pays), serves);
    const more = earns(pays) / earns(serves);
    assert.ok(more > 1.6 && more < 3.4, `${pays} earns ${more.toFixed(2)} times what ${serves} does`);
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
    assert.equal(rows.length, 4);
    assert.ok(rows.every((r) => r.k && !/NaN|undefined/.test(r.v)), JSON.stringify(rows));
  }
  assert.equal(useRows('wharf', t.world.economy, { plot: false }).length, 2);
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

test('another use of the zone takes a built plot whole or not at all; another zone clears it', () => {
  const t = town();
  t.roads.build([{ x: -120, z: 0 }, { x: 120, z: 0 }]);
  t.zone('cottage');
  t.settle();
  const before = t.grid.lots.map((l) => `${l.id} ${l.width}x${l.depth}`), lot = t.grid.lots[3];
  t.grid.paintCells(lot._cells.slice(0, lot._cells.length - 1), 'lodging');       // most of it, and none of the neighbours
  assert.deepEqual(t.grid.lots.map((l) => `${l.id} ${l.width}x${l.depth}`), before, 'every plot is where it was');
  assert.deepEqual(t.grid.lots.filter((l) => l.type === 'lodging').map((l) => l.id), [lot.id]);
  assert.equal(t.grid.lotById(lot.id).buildingId, lot.buildingId, 'and somebody still lives there');
  t.grid.paintCells([t.grid.lotById(lot.id)._cells[0]], 'cottage');
  assert.equal(t.grid.lotById(lot.id).type, 'lodging', 'a corner is not enough');
  t.grid.paintCells(t.grid.lotById(lot.id)._cells, 'shop');
  assert.ok(!t.grid.lotById(lot.id) || t.grid.lotById(lot.id).buildingId == null);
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

test('shops keep the town supplied, and that lifts its mood', () => {
  const without = settled(TOWN), some = settled({ ...TOWN, shop: 15 }), enough = settled({ ...TOWN, shop: 40 });
  assert.equal(without.needs.supplied, 0);
  assert.ok(some.needs.supplied > 0.3 && some.needs.supplied < 0.8);
  assert.equal(enough.needs.supplied, 1);
  assert.ok(enough.happiness > some.happiness && some.happiness > without.happiness + 0.02);
  assert.ok(without.demandByUse.shop > 0.6 && enough.demandByUse.shop < 0.25, 'and the demand says so');
});

test('fishermen feed part of the town, but nobody lives on fish alone', () => {
  const none = settled(TOWN), some = settled({ ...TOWN, fishing: 10 }), many = settled({ ...TOWN, fishing: 80 });
  assert.equal(none.food, 0);
  assert.ok(Math.abs(some.needs.fed - 10 * some.jobFill * SERVES.fishing / some.population) < 0.01);
  assert.equal(many.needs.fed, 0.6);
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
  const each = (e, u) => e.uses[u].pays / (e.uses[u].jobs * e.jobFill);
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
