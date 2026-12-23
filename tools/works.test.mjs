// Woodcutting, quarries, and the timber and stone the town is built of.
import assert from 'node:assert/strict';
import test from 'node:test';
import { town } from './town.mjs';
import { landOf } from '../src/modules/terrain/Land.js';
import { Economy } from '../src/modules/simulation/economy.js';
import { Yard } from '../src/modules/simulation/yard.js';
import { SERVICE_TYPES } from '../src/shared/portServices.js';
import { WOOD_USES, QUARRY_USES, FELLING, REGROWTH, SPARED, MINING, WORK_CHANGE, otherWood } from '../src/shared/workCatalog.js';
import { MATERIALS, MATERIAL_IDS, CARGO, RESERVE, ROOM, DECAY, HEWN, LANDED, STREETS, bill, houseNeeds, inWords, lessOf, nothing, valueOf } from '../src/shared/materials.js';
import { SERVES } from '../src/shared/zoneCatalog.js';
import { GroundMemory } from '../src/shared/groundMemory.js';
import { regrown } from '../src/modules/works/woods.js';
import { campItems, quarryItems, yardOf, ranks, sizeOf } from '../src/modules/works/layout.js';
import { makeRng } from '../src/shared/random.js';

const free = { free: true, silent: true }, WEEK = 168;
/** Thick woods north of the street and west of x = 40, open ground to the east; rock to the south, with copper in the middle of it. */
function wilds() {
  const t = town();
  t.roads.build([{ x: -300, z: 0 }, { x: 300, z: 0 }]);
  t.world.terrain.api = { land: { soil: () => 0.7, woods: (x, z) => (z > 0 && x < 40 ? 0.9 : 0), stone: (x, z) => (z < 0 ? 0.95 : 0), ore: (x, z) => (Math.hypot(x, z + 60) < 45 && z < 0 ? 0.8 : 0) } };
  return t;
}
const rect = (x0, x1, z0 = 12, z1 = 92) => ({ a: { x: x0, z: z0 }, b: { x: x1, z: z1 } });
const pass = (model, weeks, worked = 1, room = 1) => { for (let h = 0; h < WEEK * weeks; h++) model.hour(worked, room); };

// ------------------------------------------------------------------------------------------------ woods
test('woodcutters take the woods and nothing else, and carts reach them across open ground', () => {
  const { woods, world } = wilds(), money = world.economy.money;
  const plan = woods.survey(rect(-60, 90), 'timber');
  assert.ok(plan.ok && plan.region.bounds.x1 <= 41, 'the open ground is left out');
  assert.equal(plan.reached, true);
  const wood = woods.create(rect(-60, 90), 'timber');
  assert.equal(money - world.economy.money, plan.cost);
  assert.ok(Math.abs(wood.thick - 0.9) < 0.01 && wood.stand === 1 && wood.spare);
  assert.match(woods.survey(rect(60, 140), 'timber').reason, /room|small/);
  // forty metres back from the street is near enough, eighty is not
  assert.equal(woods.survey(rect(-200, -120, 45, 100), 'timber').reached, true);
  const far = woods.create(rect(-200, -120, 90, 150), 'timber', free);
  assert.equal(far.reached, false);
  assert.equal(woods.wants(far) + woods.givesNow(far), 0);
});

test('a neighbour who clears the edge of a wood thins it, and undoing that gives the trees back', () => {
  const { woods, world } = wilds(), wood = woods.create(rect(-100, -20), 'timber', free), full = woods.givesNow(wood);
  world.terrain.api.isCleared = (x) => x > -40;
  woods.gauge();
  assert.ok(wood.thick > 0.6 && wood.thick < 0.75, `${wood.thick}`);
  assert.ok(woods.givesNow(wood) < full * 0.85);
  world.terrain.api.isCleared = () => false;
  woods.hour(0, 1);                                                      // the crew sees for itself, every hour
  assert.ok(Math.abs(wood.thick - 0.9) < 0.01);
});

test('a crew that leaves some standing lives on what grows back; one that does not leaves bare ground for ever', () => {
  const { woods } = wilds(), a = woods.create(rect(-250, -170), 'timber', free), b = woods.create(rect(-100, -20), 'timber', free), notes = [];
  woods.events = { emit: (type, n) => { if (type === 'notification') notes.push(n.title); } };
  const first = woods.givesNow(a);
  assert.ok(Math.abs(first - WOOD_USES.timber.holds * a.area / 1000 * a.thick * FELLING) < 1e-9);
  woods.setSpare(b.id, false);
  pass(woods, 40);
  const lasting = woods.lasting('timber', a.area, a.thick);
  assert.ok(a.stand > SPARED && a.stand < SPARED + 0.1, `${a.stand}`);
  assert.ok(Math.abs(woods.givesNow(a) - lasting) < lasting * 0.1, `${woods.givesNow(a)} against ${lasting}`);
  assert.ok(lasting < first / 3 && woods.wants(a) < a.hands * 0.6, 'and it needs fewer hands');
  assert.equal(b.stand, 0);
  assert.equal(woods.wants(b) + woods.givesNow(b), 0);
  assert.deepEqual(notes.sort(), [`${a.name} is thinned out`, `${b.name} is bare`].sort());
  // nothing seeds it again
  woods.remove(b.id);
  pass(woods, 100);
  assert.equal(woods.groundAt(-60, 50), 0);
  assert.match(woods.survey(rect(-100, -20), 'timber').reason, /room/);
});

test('what was left standing grows back by itself, and nobody gets it back sooner by giving up and starting again', () => {
  const { woods } = wilds(), shape = rect(-100, -20), wood = woods.create(shape, 'timber', free);
  pass(woods, 6);
  const { stand } = wood;
  assert.ok(stand < 0.6);
  woods.remove(wood.id);
  for (const dx of [0, 3, 7]) assert.ok(Math.abs(woods.survey(rect(-97 + dx, -30 + dx), 'timber', free).stand - stand) < 0.02, 'whatever its exact shape');
  assert.ok(woods.survey(shape, 'timber', free).gives < woods.survey(rect(-250, -170), 'timber', free).gives);
  pass(woods, 20);
  const later = woods.survey(shape, 'timber', free).stand;
  assert.ok(Math.abs(later - regrown(stand, 20 * WEEK)) < 0.02 && later > 0.9);
  assert.ok(regrown(0.5, WEEK) - 0.5 < REGROWTH * 1.02 && regrown(0.02, 10 * WEEK) < 0.2, 'slowly, and slower with little left');
});

test('a street through a wood makes two of it, and the crew keeps to what it was told in both', () => {
  const { woods, roads } = wilds(), wood = woods.create(rect(-200, -60), 'timber', free);
  woods.setSpare(wood.id, false);
  pass(woods, 1);
  const { stand } = wood;
  roads.build([{ x: -130, z: 0 }, { x: -130, z: 200 }]);
  woods.reshape();
  assert.equal(woods.list.length, 2);
  for (const w of woods.list) assert.ok(!w.spare && Math.abs(w.stand - stand) < 0.02, `${w.name}: ${w.spare}, ${w.stand} against ${stand}`);
});

test('the ground remembers in squares of four metres, each counted for as much as lies in the area', () => {
  const { woods, world } = wilds(), all = woods.survey(rect(-200, -101), 'timber').region, memory = new GroundMemory(world), half = woods.survey(rect(-200, -151), 'timber').region;
  memory.keep(half, 0, 0);
  const share = half.area / all.area, read = memory.read(all, (v) => v, 1);
  assert.ok(Math.abs(read - (1 - share)) < 0.03, `${read} against ${1 - share}`);
  // one row of samples in a square counts for less than four of them
  const N = woods.survey(rect(-200, -101), 'timber').region.window.N, one = { cells: [0 * N + 0, 0 * N + 1, 0 * N + 2, 0 * N + 3, 0 * N + 4, 0 * N + 5, 0 * N + 6], window: { N, h: 0 } }, few = new GroundMemory(world);
  few.known.set(0, { value: 0, at: 0 });
  assert.ok(Math.abs(few.read(one, (v) => v, 1) - 5 / 7) < 1e-9, `${few.read(one, (v) => v, 1)}`);
});

test('nobody fells timber the yard has no room for, but dye-wood goes to the ships', () => {
  const { woods } = wilds(), a = woods.create(rect(-250, -170), 'timber', free), b = woods.create(rect(-100, -20), 'dyewood', free);
  pass(woods, 2, 1, 0);
  assert.equal(a.stand, 1);
  assert.ok(b.stand < 0.7);
  assert.equal(otherWood('timber'), 'dyewood');
  const cost = woods.changeCost(b, 'timber');
  assert.equal(cost, Math.round(b.area * WORK_CHANGE / 10) * 10);
  const { stand } = b;
  assert.ok(woods.sow(b.id, 'timber', free) && b.stand === stand, 'other trees are not more trees');
});

// ------------------------------------------------------------------------------------------------ quarries
test('stone lasts for ever, a vein of copper does not', () => {
  const { quarries } = wilds(), stone = quarries.create(rect(-250, -190, -90, -12), 'stone', free), ore = quarries.create(rect(-60, 60, -110, -12), 'ore', free), notes = [];
  quarries.events = { emit: (type, n) => { if (type === 'notification') notes.push(n.title); } };
  assert.ok(ore.ore > 0.7 && Math.hypot(ore.bounds.x0, 0) < 50, 'only where there is any');
  assert.ok(stone.area > 4000 && Math.abs(quarries.givesNow(stone) - QUARRY_USES.stone.gives * stone.area / 1000 * stone.rock) < 1e-9);
  const gave = quarries.givesNow(stone);
  pass(quarries, 1 / MINING - 1);
  assert.ok(ore.vein > 0 && ore.vein < 0.05);
  pass(quarries, 2);
  assert.equal(ore.vein, 0);
  assert.equal(quarries.wants(ore) + quarries.givesNow(ore), 0);
  assert.equal(quarries.givesNow(stone), gave);
  assert.deepEqual(notes, [`The vein in ${ore.name} thins out`, `${ore.name} is worked out`]);
  // the rock is still good for stone, and there is no way back
  assert.ok(quarries.sow(ore.id, 'stone', free) && quarries.givesNow(ore) > 0);
  assert.equal(quarries.sow(ore.id, 'ore', free), false);
  assert.equal(quarries.sow(stone.id, 'ore', free), false, 'no copper where there never was any');
  quarries.remove(ore.id);
  assert.equal(quarries.survey(rect(-60, 60, -110, -12), 'ore', free).vein, 0);
});

test('a quarry takes along the crags inside it, but nothing that belongs to somebody', () => {
  const { quarries, world, parks } = wilds(), { land } = world.terrain.api, spot = { a: { x: 100, z: -90 }, b: { x: 200, z: -14 } }, whole = quarries.survey(spot, 'stone').area;
  const crag = (r) => { land.stone = (x, z) => (z < 0 && Math.hypot(x - 150, z + 50) > r ? 0.95 : 0); return quarries.survey(spot, 'stone').area; };
  assert.equal(crag(8), whole);
  assert.ok(crag(14) < whole - 550, 'a whole hollow without rock is left out');
  land.stone = (x, z) => (z < 0 ? 0.95 : 0);
  const park = parks.create({ a: { x: 142, z: -58 }, b: { x: 158, z: -42 } }, 'grove', free);
  assert.ok(park.area < 300);
  assert.ok(quarries.survey(spot, 'stone').area <= whole - park.area);
});

test('some maps have copper, always in rock and within reach of a cart, and the start screen knows', () => {
  const count = [0, 0, 0];
  for (let i = 0; i < 24; i++) {
    const land = landOf((i * 7919 + 13) % 1000000), veins = land.veins();
    count[veins.length]++;
    for (const v of veins) {
      let level = 0, ore = 0;
      for (let a = 0; a < 16; a++) if (land.dry(v.x + Math.sin(a) * 85, v.z + Math.cos(a) * 85) && land.slope(v.x + Math.sin(a) * 85, v.z + Math.cos(a) * 85) < 0.02) level++;
      for (let z = -80; z <= 80; z += 8) for (let x = -80; x <= 80; x += 8) if (land.ore(v.x + x, v.z + z) >= 0.25) { ore += 64; assert.ok(land.stone(v.x + x, v.z + z) >= 0.3); }
      assert.ok(level >= 1 && ore > 1500, `${level} ways in, ${ore} m²`);
    }
  }
  assert.ok(count[0] >= 4 && count[1] >= 6 && count[2] >= 1, count.join());
  assert.deepEqual(landOf(42).veins(), landOf(42).veins());
  const land = landOf(42), near = land.landings()[0], far = Math.min(...land.veins().map((v) => Math.hypot(v.x - near.x, v.z - near.z)));
  assert.equal(near.survey.copper, far);
});

// ------------------------------------------------------------------------------------------------ the yard
const yard = (over = {}) => { const e = { money: 1e5, population: 0, ...over }; return { e, y: new Yard(e) }; };
const run = (y, state, hours = WEEK) => { for (let h = 0; h < hours; h++) y.hour(state); };

test('logs and blocks are worth more once a builders’ yard has sawn them', () => {
  const a = yard({ stock: { timber: 100, stone: 100 } }), b = yard({ stock: { timber: 100, stone: 100 } });
  run(a.y, { logs: 200, blocks: 40 }); run(b.y, { logs: 200, blocks: 40, sawyers: 48 });
  assert.ok(Math.abs(a.e.stock.timber - 100 - 200 * HEWN) < 1 && Math.abs(b.e.stock.timber - 300) < 1);
  assert.ok(Math.abs(a.e.stock.stone - 100 - 40 * HEWN) < 1 && Math.abs(b.e.stock.stone - 140) < 1);
  // and there is only so much room for it
  run(a.y, { logs: 900 }, WEEK * 4);
  assert.ok(a.e.stock.timber > ROOM * 0.9 && a.e.stock.timber <= ROOM + 1, `${a.e.stock.timber}`);
  assert.ok(a.y.space('timber') < 0.1 && a.y.space('stone') === 1);
});

test('ships bring what is missing, only so much a week, and the town pays for all of it', () => {
  const { e, y } = yard({ stock: nothing() });
  let paid = 0;
  for (let h = 0; h < WEEK; h++) { y.hour({ owed: { timber: 5000, stone: 0 } }); paid += e.materials.due / WEEK; }
  const got = e.stock.timber + e.stock.stone, worth = valueOf(e.stock);
  assert.ok(Math.abs(got - LANDED) < 1, `${got}`);
  for (let h = 0; h < WEEK; h++) { e.stock = { timber: 1e4, stone: 1e4 }; y.hour({}); paid += e.materials.due / WEEK; }
  assert.ok(Math.abs(paid - worth) < 1, `${paid} paid for ${worth}`);
  // with nothing asked for they only fill the reserve, and warehouses land more
  const quiet = yard({ stock: nothing() }), busy = yard({ stock: nothing() }), broke = yard({ stock: nothing(), money: -1 });
  run(quiet.y, {}); run(busy.y, { owed: { timber: 5000, stone: 0 }, dockers: 100 }); run(broke.y, { owed: { timber: 5000, stone: 0 } });
  assert.ok(Math.abs(quiet.e.stock.timber - RESERVE.timber) < 0.5 && Math.abs(quiet.e.stock.stone - RESERVE.stone) < 0.5);
  assert.ok(busy.e.stock.timber > LANDED * 1.5 && broke.e.stock.timber < LANDED * 0.3 && broke.e.stock.timber > 0);
});

test('the damp uses up timber and stone every week, less of it where builders have the time', () => {
  const need = { houses: { timber: 1000, stone: 200 }, services: { timber: 300, stone: 300 } }, used = (builders) => { const { e, y } = yard({ stock: { timber: 5000, stone: 5000 } }); run(y, { ...need, builders }); return { timber: 5000 - e.stock.timber, stone: 5000 - e.stock.stone }; };
  const alone = used(0), helped = used(1);
  assert.ok(Math.abs(alone.timber - 1000 * DECAY.house - 300 * DECAY.service) < 0.1 && Math.abs(alone.stone - 200 * DECAY.house - 300 * DECAY.service) < 0.1, inWords(alone));
  for (const m of MATERIAL_IDS) assert.ok(Math.abs(helped[m] - alone[m] * (1 - SERVES.repairs)) < 0.1, `${helped[m]}`);
});

test('a house takes what there is and waits for the rest', () => {
  const { e, y } = yard({ stock: { timber: 10, stone: 1 } }), owed = y.take({ timber: 8, stone: 3 });
  assert.deepEqual([owed, e.stock], [{ timber: 0, stone: 2 }, { timber: 2, stone: 0 }]);
  assert.equal(y.deliver(owed), false);
  e.stock.stone = 5;
  assert.equal(y.deliver(owed), true);
  assert.deepEqual(e.stock, { timber: 2, stone: 3 });
  assert.equal(y.spare({ timber: 1, stone: 0 }), false, 'improvements leave the reserve alone');
  e.stock.timber = 100;
  assert.equal(y.spare({ timber: 1, stone: 0 }), true);
  // better houses take more, and stone from level 3
  assert.ok(houseNeeds(9, 1).stone === 0 && houseNeeds(9, 2).stone === 0 && houseNeeds(9, 3).stone > 1 && houseNeeds(9, 5).timber > houseNeeds(9, 1).timber);
  assert.deepEqual(lessOf({ timber: 3, stone: 1 }, { timber: 1, stone: 2 }), { timber: 2, stone: 0 });
});

test('public buildings cost what they did if you buy the timber and stone, and less if you have your own', () => {
  const before = { well: 4500, granary: 14500, pub: 8200, church: 22500, hide: 12500, watch: 17500, customs: 27500, guild: 31000 };
  for (const [id, was] of Object.entries(before)) {
    const def = SERVICE_TYPES[id], bought = def.cost + bill(nothing(), def).cost, own = def.cost + bill({ timber: 1000, stone: 1000 }, def).cost;
    assert.ok(Math.abs(bought - was) <= 100, `${id}: ${bought} against ${was}`);
    assert.ok(own < bought && own > bought * 0.8);
  }
  assert.equal(inWords(SERVICE_TYPES.church), '60 timber, 160 stone');
  assert.ok(STREETS.avenue.stone > 0 && STREETS.path.timber > 0 && inWords(STREETS.local) === '');
  const { services, world } = wilds(), { economy } = world, money = economy.money;
  assert.deepEqual(economy.stock, CARGO);
  assert.ok(services.place('church', 100, 30));
  assert.deepEqual(economy.stock, { timber: CARGO.timber - 60, stone: 0 });
  assert.equal(money - economy.money, SERVICE_TYPES.church.cost + 80 * MATERIALS.stone.price);
});

// ------------------------------------------------------------------------------------------------ in a town
/** A mixed town of 100 finished houses, with or without its own woods and quarry. */
function village({ works = false, yards = true, weeks = 40 } = {}) {
  const t = wilds(), e = t.world.economy, eco = new Economy(t.world, t.events, t.model, makeRng(3));
  eco.quiet = true;
  let id = 0;
  for (const [type, n, cells] of [['cottage', 34, 7], ['lodging', 20, 12], ['shop', 8, 9], ['trade', 6, 12], ['craft', yards ? 8 : 0, 12], ['curing', 8, 12], ['fishing', 6, 7], ['wharf', 6, 12]]) for (let i = 0; i < n; i++) {
    const home = type === 'cottage' || type === 'lodging', people = cells * (type === 'lodging' ? 3.6 : 1.2);
    t.world.buildings.list.push({ id: `h${id++}`, type, level: 3, state: 'built', w: 24, d: cells * 64 / 24, x: 60 + (id * 13) % 200, z: home ? 20 : 260, residents: home ? people : 0, jobs: home ? 0 : people });
  }
  for (const [s, x] of [['well', 60], ['granary', 110], ['watch', 160], ['pub', 210]]) assert.ok(t.services.place(s, x, 20, { ...free, ignoreBuildings: true }), t.model.lastError);
  if (works) { assert.ok(t.woods.create(rect(-250, -150, 12, 112), 'timber', free)); assert.ok(t.quarries.create(rect(-250, -200, -80, -12), 'stone', free)); }
  let net = 0, abroad = 0;
  for (let h = 0; h < WEEK * weeks; h++) { eco.hour(); if (h >= WEEK * (weeks - 10)) { net += e.net / WEEK / 10; abroad += e.costs.materials / WEEK / 10; } }
  return { ...t, e, eco, net, abroad };
}

test('a town with its own woods and quarry pays the ships next to nothing, and is better off for it', () => {
  const without = village(), own = village({ works: true });
  assert.ok(without.abroad > 500 && without.abroad < 0.25 * without.net, `${Math.round(without.abroad)} of ${Math.round(without.net)}`);
  assert.ok(own.abroad < without.abroad * 0.1, `${Math.round(own.abroad)}`);
  assert.ok(own.net > without.net + 200, `${Math.round(own.net)} against ${Math.round(without.net)}`);
  assert.ok(own.e.stock.timber > 100, 'and there is timber to build with');
  // everything on the books adds up
  for (const { e } of [without, own]) {
    assert.ok(Math.abs(e.expenses - Object.values(e.costs).reduce((a, b) => a + b, 0) - e.port.theft) <= 1);
    assert.ok(Math.abs(e.income - Object.values(e.taxes).reduce((a, b) => a + b, 0) - e.port.excise - e.port.duties - e.farms.sold - e.works.sold) <= 1);
  }
  // crews need hands from the town
  assert.equal(own.e.works.hands, own.woods.wants(own.woods.list[0]) + own.quarries.wants(own.quarries.list[0]));
});

test('builders’ yards are in demand where there are logs to saw', () => {
  const none = village({ yards: false, weeks: 6 }), logs = village({ yards: false, works: true, weeks: 6 });
  assert.ok(logs.e.materials.sawn < 0.1);
  assert.ok(logs.e.demandByUse.craft >= none.e.demandByUse.craft);
  const sawn = village({ works: true, weeks: 6 }), use = ({ e: { materials: m } }) => m.made.stone / m.logs.stone;
  assert.ok(sawn.e.materials.sawn > 0.9 && use(sawn) > 0.95 && use(logs) < 0.65, `${use(sawn)} and ${use(logs)}`);
});

test('dye-wood and copper sell for half without a warehouse, and in full with enough', () => {
  const sold = (wharves) => {
    const t = village({ weeks: 1 });
    for (const b of t.world.buildings.list) if (b.type === 'wharf' && !wharves) b.type = 'fishing';
    t.woods.create(rect(-250, -150, 12, 112), 'dyewood', free); t.quarries.create(rect(-60, 60, -110, -12), 'ore', free);
    for (let h = 0; h < 48; h++) t.eco.hour();
    return { of: t.e.works.sold / ((t.woods.totals().dyewood.gives + t.quarries.totals().ore.gives) * t.e.jobFill), cargo: t.e.needs.cargo };
  };
  const none = sold(false), some = sold(true);
  assert.ok(none.cargo === 0 && Math.abs(none.of - 0.5) < 0.02, `${none.of}`);
  assert.ok(some.cargo > 0.3 && some.of > none.of + 0.1, `${some.of}`);
});

// ------------------------------------------------------------------------------------------------ what it looks like
test('camps and quarries keep to their ground; trees fall from the yard outwards and come back young', () => {
  const { woods, quarries, world } = wilds();
  for (const use of ['timber', 'dyewood']) {
    const wood = woods.create(rect(-250, -170), use, free), yard = yardOf(world, wood, 9), items = campItems(wood, yard);
    assert.ok(yard.road && Math.abs(yard.road.z) < 7 && items.length >= 7);
    for (const it of items) assert.ok(wood.region.inside(it.x, it.z), it.kind);
    assert.deepEqual(items, campItems(wood, yard), 'the same every time');
    woods.remove(wood.id);
  }
  const quarry = quarries.create(rect(-60, 60, -110, -12), 'ore', free), things = quarryItems(world, quarry, yardOf(world, quarry, 7));
  assert.ok(things.some((i) => i.kind === 'mine_head') && things.every((i) => quarry.region.inside(i.x, i.z)));
  const trees = Array.from({ length: 200 }, (_, i) => ({ x: (i % 20) * 5, z: Math.floor(i / 20) * 8 })), r = ranks(trees, { x: 0, z: 0 });
  assert.deepEqual([...r].sort((a, b) => a - b).map((v) => +v.toFixed(3)), trees.map((_, i) => +(i / 199).toFixed(3)));
  const near = trees.reduce((n, t, i) => n + (Math.hypot(t.x, t.z) < 40 ? r[i] : 0), 0) / trees.filter((t) => Math.hypot(t.x, t.z) < 40).length;
  assert.ok(near > 0.65, 'those near the yard go first');
  for (const stand of [0, 0.3, 0.7, 1]) { const whole = [...r].filter((v) => sizeOf(v, stand) > 0.5).length / 200; assert.ok(Math.abs(whole - stand) < 0.05, `${stand}: ${whole}`); }
  assert.ok([...r].every((v) => sizeOf(v, 1) === 1 && sizeOf(v, 0) === 0) && sizeOf(0.5, 0.5) > 0 && sizeOf(0.5, 0.5) < 1);
});
