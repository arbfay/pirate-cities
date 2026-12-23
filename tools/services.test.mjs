import assert from 'node:assert/strict';
import test from 'node:test';
import { makeRng } from '../src/shared/random.js';
import { ServicesModel, SERVICE_IDS, LOCAL_IDS, SERVICE_TYPES } from '../src/modules/simulation/services.js';
import { Economy, departureRate, portAccounts } from '../src/modules/simulation/economy.js';
import { LandRegister } from '../src/core/LandRegister.js';
import { RECIPES, makeBuilder } from '../src/modules/simulation/recipes.js';
import { SERVICES, INFO_VIEWS } from '../src/modules/ui/catalog.js';
import { thumb, viewThumb } from '../src/modules/ui/thumbs.js';
import { icon } from '../src/modules/ui/icons.js';
import { USES } from '../src/shared/zoneCatalog.js';
import { CARGO, MATERIALS } from '../src/shared/materials.js';

function port() {
  const e = { money: 500000, population: 0, happiness: 0.65,
    demand: { homes: 0.8, market: 0.5, workshops: 0.5, waterfront: 0.5 } };
  const world = {
    size: 2048, half: 1024, inBounds: (x, z) => Math.max(Math.abs(x), Math.abs(z)) <= 1024,
    terrain: { isWater: () => false, getHeight: () => 0 },
    services: {}, time: { totalDays: 0, day: 1, month: 1, year: 1680 },
    roads: { segments: new Map() }, buildings: { version: 0, list: [] }, economy: e,
  };
  world.land = new LandRegister(world);
  const events = { emit() {} };
  const services = new ServicesModel(world, events, e);
  const economy = new Economy(world, events, services, makeRng(1680));
  services.api.onChange(() => economy.recomputeRates());
  return { e, world, economy, api: services.api, services };
}

test('each port service has a model, an illustrated menu entry and a chart if local', () => {
  assert.deepEqual(SERVICE_IDS, ['well', 'granary', 'pub', 'church', 'hide', 'watch', 'customs', 'guild']);
  for (const id of SERVICE_IDS) {
    const def = SERVICE_TYPES[id];
    assert.equal(SERVICES[id].cost, def.cost);
    assert.notEqual(icon(id), icon('info'));
    assert.match(thumb(id), /<svg/);
    assert.equal(!!INFO_VIEWS[id], !!def.radius);
    assert.equal(!!viewThumb(id), !!def.radius);
    const p = makeBuilder();
    RECIPES[id](p, def, makeRng(1680));
    assert.ok(p.list.length > 5);
    for (const { key, geo } of p.list) {
      assert.ok(geo.attributes.position.array.every(Number.isFinite), id);
      if (key === 'pool') continue;
      geo.computeBoundingBox();
      const { min, max } = geo.boundingBox;
      assert.ok(Math.max(-min.x, max.x) <= def.w / 2 + 0.01, id + ' width');
      assert.ok(Math.max(-min.z, max.z) <= def.d / 2 + 0.01, id + ' depth');
      assert.ok(max.y <= def.height + 1, id + ' height');
    }
  }
});

test('rotated footprints are selectable and blocked sites never charge twice', () => {
  const { api, e } = port();
  const site = api.place('church', 0, 0, { yaw: Math.PI / 2 });
  assert.equal(api.at(14, 0), site);
  assert.equal(api.at(0, 14), null);
  assert.equal(api.place('well', 22, 0), null);
  // the settlers brought 80 blocks; the other 80 a church takes are bought from a ship
  assert.equal(e.money, 500000 - SERVICE_TYPES.church.cost - 80 * MATERIALS.stone.price);
  assert.deepEqual(e.stock, { timber: CARGO.timber - 60, stone: 0 });
  assert.equal(api.remove(site.id), true);
  assert.equal(api.remove(site.id), false);
  assert.equal(api.stats().church.count, 0);
  assert.equal(api.canPlace('well', 22, 0).ok, true);
});

test('wells open pub kitchens and removal restores partial trade without rebuilding the pub', () => {
  const { api, services } = port();
  const pub = api.place('pub', 0, 0);
  assert.equal(pub.siteFactor, 0.4);
  assert.equal(api.stats().pub.capacity, 220);
  const well = api.place('well', 60, 0);
  assert.equal(api.canPlace('pub', 0, 40).siteFactor, 1);
  assert.equal(pub.efficiency, 1);
  assert.equal(api.coverageAt(0, 0, 'pub'), 1);
  assert.equal(api.coverageAt(400, 0, 'well'), 0);
  services.updateStrain({ pub: 1100 });
  assert.equal(api.coverageAt(0, 0, 'pub'), 0.5);
  services.updateStrain({});
  api.remove(well.id);
  assert.equal(api.stats().pub.capacity, 220);
  assert.ok(Math.abs(api.coverageAt(0, 0, 'pub') - 0.4) < 1e-6);
});

test('treasure hides pool spendable gold and only exposed gold is at risk', () => {
  const { api, e } = port();
  e.population = 500;
  const first = api.place('hide', 0, 0);
  api.place('hide', 850, -700);
  assert.equal(e.money, 500000 - 2 * SERVICE_TYPES.hide.cost);
  assert.equal(e.port.protectedGold, 400000);
  assert.equal(e.port.exposed, 76600);
  assert.equal(e.port.theft, 383);
  assert.equal(api.grid('hide'), null);
  assert.deepEqual(Object.keys(api.coverageAt(0, 0)), LOCAL_IDS);
  api.remove(first.id);
  assert.equal(e.port.protectedGold, 200000);
  e.coverage.watch = 1;
  assert.ok(portAccounts(e, 200000).theft < e.port.theft);
  e.money = 10000;
  assert.ok(api.place('well', 20, 0));
  assert.equal(e.port.protectedGold, 10000 - SERVICE_TYPES.well.cost - 30 * MATERIALS.stone.price);     // the blocks went into the hides
  assert.equal(e.port.theft, 0);
  e.money = -500;
  assert.equal(portAccounts(e, 200000).protectedGold, 0);
});

test('grain and water remove shortage pressure and parish relief halves departures', () => {
  assert.equal(departureRate(0, 1, 1, 0), 0);
  for (const [water, grain] of [[1, 0], [0, 1], [0, 0]]) {
    const rate = departureRate(0.002, water, grain, 0);
    assert.ok(rate > 0.002);
    assert.equal(departureRate(0.002, water, grain, 1), rate / 2);
  }
});

test('hourly settlement, pub disorder, local duties and apprentices feed the weekly accounts', () => {
  const { api, world, e, economy } = port();
  api.place('well', 60, 0);
  api.place('granary', -60, 0);
  api.place('pub', 0, 60);
  api.place('customs', 0, -60);
  world.buildings.list.push(
    { id: 'home', type: 'lodging', residents: 150, x: 0, z: 0 },
    { id: 'shop', type: 'shop', jobs: 20, x: 100, z: 0 },
    { id: 'works', type: 'shop', jobs: 20, x: 810, z: 0 },
  );
  for (let i = 0; i < 48; i++) economy.hour();
  assert.ok(e.population > 0 && e.port.excise > 0 && e.disorder > 0);
  assert.equal(e.coverage.customs, 0.5);
  const before = e.education;
  const watch = api.place('watch', -60, 60);
  api.place('guild', 60, 60);
  for (let i = 48; i < 168; i++) economy.hour();
  assert.equal(e.disorder, 0);
  assert.ok(e.education > before);
  assert.ok(e.port.duties > 20 * USES.shop.duty * e.jobFill * (0.65 + before * 0.55));
  api.remove(watch.id);
  world.time.totalDays = 7;
  economy.hour();
  assert.ok(e.disorder > 0);
  assert.equal(e.budget.hours, 168);
  assert.ok(e.budget.excise > 0 && e.budget.duties > 0 && e.budget.theft > 0);
  const tax = Object.values(e.budget.taxes).reduce((sum, amount) => sum + amount, 0);
  assert.ok(Math.abs(e.budget.income - tax - e.budget.excise - e.budget.duties) <= 3);
  assert.ok(Math.abs(e.budget.expenses - e.budget.services - e.budget.admin - e.budget.theft - e.budget.grain - e.budget.materials) <= 2);
});
