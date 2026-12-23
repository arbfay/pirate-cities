// The land and what it is good for: woods, soil, places to land, and the fields drawn on it.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Heightmap } from '../src/modules/terrain/Heightmap.js';
import { makeGroundControl } from '../src/modules/terrain/GroundControl.js';
import { makeLand, landOf, describeLanding, GOOD_SOIL } from '../src/modules/terrain/Land.js';
import { plantField } from '../src/modules/farms/layout.js';
import { FARM_USES, FARM_IDS, FARM_MIN, FARM_MAX, FARM_CHANGE, RAW_LEAF, WORN_YIELD, otherCrop } from '../src/shared/farmCatalog.js';
import { WOOD_IDS, QUARRY_IDS } from '../src/shared/workCatalog.js';
import { ZONES, ZONE_IDS, SERVES, capacityOf } from '../src/shared/zoneCatalog.js';
import { Economy, grainPrice, leafWorth } from '../src/modules/simulation/economy.js';
import { CATEGORIES, INFO_VIEWS, farmRows } from '../src/modules/ui/catalog.js';
import { hasThumb } from '../src/modules/ui/thumbs.js';
import { ICONS } from '../src/modules/ui/icons.js';
import { PropRenderer } from '../src/modules/props/PropRenderer.js';
import { pitchCamp } from '../src/shared/camp.js';
import { makeRng } from '../src/shared/random.js';
import { town, CURVE } from './town.mjs';

const SEEDS = [831337, 1, 7, 42, 1234, 5], lands = new Map(SEEDS.map((s) => [s, landOf(s)]));
const share = (land, fn, step = 32) => { let n = 0, k = 0; for (let z = -1000; z <= 1000; z += step) for (let x = -1000; x <= 1000; x += step) if (land.dry(x, z)) { n++; if (fn(x, z)) k++; } return k / n; };

test('every map has real woods and some rich soil, and not everywhere', () => {
  for (const [seed, land] of lands) {
    const woods = share(land, (x, z) => land.woods(x, z) > 0.45), soil = share(land, (x, z) => land.soil(x, z) >= GOOD_SOIL), rock = share(land, (x, z) => land.stone(x, z) > 0.4);
    assert.ok(woods > 0.25 && woods < 0.46, `seed ${seed}: ${Math.round(woods * 100)} % woods`);
    assert.ok(soil > 0.06 && soil < 0.3, `seed ${seed}: ${Math.round(soil * 100)} % rich soil`);
    assert.ok(rock > 0.04, `seed ${seed}: ${Math.round(rock * 100)} % rock`);
  }
});

test('rich soil is flat ground by fresh water: none by the sea, on slopes or on bare rock', () => {
  for (const land of lands.values()) for (let z = -960; z <= 960; z += 48) for (let x = -960; x <= 960; x += 48) {
    if (land.soil(x, z) < GOOD_SOIL) continue;
    const s = land.survey(x, z, 1);
    assert.ok(s.sea > 60, `(${x}, ${z}) lies ${Math.round(s.sea)} m from the sea`);
    assert.ok(land.slope(x, z) < 0.022 && land.stone(x, z) < 0.4);
    assert.ok(land.quay(x, z) < 330, 'the river is not far');
  }
});

test('the start screen shows the land the game is played on', () => {
  const seed = 42, hm = new Heightmap({ size: 2048, spacing: 2, seed }).generate(), game = makeLand(hm, makeGroundControl(hm, seed)), menu = lands.get(seed);
  for (let z = -1000; z <= 1000; z += 80) for (let x = -1000; x <= 1000; x += 80) for (const k of ['soil', 'woods', 'stone']) assert.ok(Math.abs(game[k](x, z) - menu[k](x, z)) < 1e-6, `${k} at (${x}, ${z})`);
  assert.deepEqual(game.landings(), menu.landings());
  // and it stays that way when somebody levels a plot
  const spot = menu.landings()[0], before = game.soil(spot.x, spot.z);
  hm.flattenRect(spot.x - 20, spot.z - 20, spot.x + 20, spot.z + 20, hm.getHeight(spot.x, spot.z) + 4, 3);
  assert.equal(game.soil(spot.x, spot.z), before);
});

test('there are several places to land, each dry, level, by the water and good for what it is named after', () => {
  const kinds = new Set();
  for (const seed of [...SEEDS, 99, 2024, 77, 500000, 3, 4]) {
    const land = lands.get(seed) || landOf(seed), list = land.landings();
    assert.ok(list.length >= 3, `seed ${seed} has ${list.length}`);
    assert.equal(new Set(list.map((p) => p.id)).size, list.length);
    for (const p of list) {
      kinds.add(p.id);
      assert.ok(land.dry(p.x, p.z) && land.slope(p.x, p.z) < 0.02 && land.quay(p.x, p.z) <= 130, `${p.name}, seed ${seed}`);
      assert.ok(p.survey.room >= 0.36, 'room for a town');
      assert.ok(list.every((o) => o === p || Math.hypot(o.x - p.x, o.z - p.z) >= 380));
      if (p.id === 'soil') assert.ok(p.survey.soil > 0.35);
      if (p.id === 'woods') assert.ok(p.survey.woods > 0.35);
      if (p.id === 'stone') assert.ok(p.survey.stone > 0.2);
      if (p.id === 'strand') assert.ok(p.survey.soil < 0.2 && p.survey.sea < 260);
      if (p.id === 'river') assert.ok(p.survey.sea > 700);
      // the chart accepts its own flags, and calls the ground at one by the name on it
      for (const [dx, dz] of [[0, 0], [25, -20]]) { const d = describeLanding(land, p.x + dx, p.z + dz); if (dx) assert.ok(!d.ok || d.name === p.name); else assert.deepEqual([d.ok, d.name, d.says], [true, p.name, p.says]); }
    }
  }
  assert.equal(kinds.size, 5, 'every kind turns up somewhere');
});

test('any other spot can be picked too, except water, the edge and the crags', () => {
  const land = lands.get(831337);
  assert.match(describeLanding(land, 0, 940).reason, /water/);
  assert.match(describeLanding(land, 1010, 0).reason, /edge/);
  let steep = null, picked = 0;
  for (let z = -900; z <= 900; z += 60) for (let x = -900; x <= 900; x += 60) { const d = describeLanding(land, x, z); if (d.ok) { picked++; assert.ok(d.name && d.says); } else if (/steep/.test(d.reason)) steep = d; }
  assert.ok(steep && picked > 200);
});

// ------------------------------------------------------------------------------------------------ fields
/** A town whose soil is known: rich west of x = 60, poor to x = 200, nothing beyond. */
function farmland() {
  const t = town();
  t.world.terrain.api = { land: { soil: (x) => (x < 60 ? 0.9 : x < 200 ? 0.3 : 0) } };
  t.roads.build([{ x: -200, z: 0 }, { x: 260, z: 0 }]);
  return t;
}
const free = { free: true, silent: true };

test('a field takes the ground that suits it, and its soil decides what it gives', () => {
  const { farms, world } = farmland(), money = world.economy.money;
  const rich = farms.create({ a: { x: -100, z: 12 }, b: { x: -20, z: 80 } }, 'crops'), poor = farms.create({ a: { x: 90, z: 12 }, b: { x: 170, z: 80 } }, 'crops');
  assert.ok(Math.abs(rich.soil - 0.9) < 0.01 && Math.abs(poor.soil - 0.3) < 0.01);
  assert.ok(farms.harvest('crops', rich.area, rich.soil) > 2.8 * farms.harvest('crops', poor.area, poor.soil));
  assert.equal(money - world.economy.money, [rich, poor].reduce((n, f) => n + Math.round(f.area * FARM_USES.crops.cost / 10) * 10, 0));
  // half of this one would lie where nothing grows
  const edge = farms.survey({ a: { x: 160, z: -80 }, b: { x: 240, z: -14 } }, 'crops');
  assert.ok(edge.ok && edge.region.bounds.x1 <= 202 && edge.area < 80 * 66 * 0.62);
  assert.match(farms.survey({ a: { x: 205, z: 12 }, b: { x: 255, z: 80 } }, 'crops').reason, /room|small/);
  assert.match(farms.survey({ a: { x: -60, z: -40 }, b: { x: -45, z: -20 } }, 'crops').reason, /too small for a field/);
  assert.match(farms.survey({ a: { x: -195, z: -20 }, b: { x: 55, z: -190 } }, 'crops').reason, /too large for one field/);
  world.economy.money = 5;
  assert.equal(farms.survey({ a: { x: -100, z: -80 }, b: { x: -20, z: -14 } }, 'crops').reason, 'not enough money');
});

test('fields, streets, houses, parks and public buildings keep off each other’s ground, on slanting streets too', () => {
  for (const slant of [0, 0.4, 0.8]) {
    const t = town(), c = Math.cos(slant), s = Math.sin(slant), P = (u, v) => ({ x: u * c - v * s, z: u * s + v * c });
    t.farms.plain = 0.8;
    t.roads.build([P(-200, 0), P(200, 0)]);
    const field = t.farms.create({ a: P(-90, 14), b: P(-10, 90) }, 'crops', free), park = t.parks.create({ a: P(-40, 14), b: P(50, 70) }, 'grove', free);
    t.services.place('church', ...Object.values(P(100, 14)), free);
    t.zone();
    t.settle();
    const mine = new Set(field.region.cells), road = t.world.land.syncRoads();
    assert.ok(field.area > 5000, `${field.area} m²`);
    assert.ok(!field.region.cells.some((k) => road[k]), 'no furrow in the street');
    assert.ok(!park.region.cells.some((k) => mine.has(k)), 'the park went round it');
    for (const l of t.grid.lots) assert.ok(!t.farms.at(l.x, l.z), `a plot in the field at (${l.x.toFixed()}, ${l.z.toFixed()})`);
    const spot = field.region;
    assert.equal(t.services.canPlace('well', spot.x, spot.z).ok, false, 'no well in the maize');
    // and a field does not push anybody out of their house
    const over = t.farms.survey({ a: P(10, -12), b: P(120, -90) }, 'tobacco', free);
    if (over.region.cells) for (const l of t.grid.lots) if (l.buildingId != null) assert.ok(!over.region.inside(l.x, l.z));
  }
});

test('a street through a field cuts it in two, and both halves know how worn they are', () => {
  const t = farmland(), { farms, world } = t, field = farms.create({ a: { x: -120, z: 12 }, b: { x: 0, z: 110 } }, 'tobacco', free), was = field.area;
  field.worn = 0.5; field.ripe = 0.8;
  t.roads.build([{ x: -60, z: 0 }, { x: -60, z: 160 }]);
  farms.reshape();
  assert.equal(farms.list.length, 2);
  assert.ok(farms.list.every((f) => f.worn === 0.5 && f.ripe === 0.8 && f.use === 'tobacco' && f.reached));
  const left = farms.list.reduce((n, f) => n + f.area, 0);
  assert.ok(left < was - 1000 && left > was * 0.75, `${left} of ${was} m²`);
  assert.equal([...world.land.claims.values()].filter((c) => c.kind === 'farm').length, 2);
});

test('nobody works a field no street reaches; a street that comes by wakes it up', () => {
  const t = farmland(), { farms } = t, field = farms.create({ a: { x: -120, z: 60 }, b: { x: -40, z: 130 } }, 'crops', free);
  assert.equal(field.reached, false);
  for (let h = 0; h < 200; h++) farms.hour(1);
  assert.equal(field.ripe, 0);
  assert.equal(farms.totals().crops.hands + farms.yieldOf(field) + farms.weeklyUpkeep(), 0);
  t.roads.build([{ x: -140, z: 0 }, { x: -140, z: 140 }]);
  farms.reshape();
  farms.hour(1); farms.hour(1);
  assert.ok(field.reached && field.ripe > 0 && farms.totals().crops.hands === field.hands && farms.weeklyUpkeep() === field.upkeep);
});

test('a crop grows in about five days, tobacco wears the soil out and food crops rest it', () => {
  const { farms, notes } = farmland(), days = (n, hands = 1) => { for (let h = 0; h < 24 * n; h++) farms.hour(hands); };
  const leaf = farms.create({ a: { x: -120, z: 12 }, b: { x: -40, z: 80 } }, 'tobacco', free), fresh = () => farms.yieldOf(leaf) / leaf.soil;
  assert.equal(fresh(), 0, 'nothing to pick on the first day');
  days(2.5);
  assert.ok(Math.abs(leaf.ripe - 0.5) < 0.02);
  days(3);
  assert.equal(leaf.ripe, 1);
  days(7 * 16);
  assert.equal(leaf.worn, 1);
  assert.ok(Math.abs(fresh() - WORN_YIELD) < 1e-9, 'worn soil still yields something');
  assert.equal(notes.filter((n) => /tired/.test(n.title)).length, 1, 'and the player hears of it once');
  assert.ok(farms.sow(leaf.id, 'crops', free) && leaf.ripe === 0 && leaf.worn === 1);
  days(7 * 7);
  assert.equal(leaf.worn, 0);
  assert.equal(leaf.ripe, 1);
  const idle = farms.create({ a: { x: -30, z: 12 }, b: { x: 40, z: 80 } }, 'tobacco', free);
  days(30, 0);
  assert.equal(idle.ripe + idle.worn, 0, 'without hands nothing happens');
});

test('changing the crop is cheap, but no way to get tobacco for less; more of the same crop next door joins', () => {
  const { farms, world } = farmland(), field = farms.create({ a: { x: -120, z: 12 }, b: { x: -60, z: 80 } }, 'crops', free), { crops, tobacco } = FARM_USES;
  assert.equal(otherCrop('crops'), 'tobacco');
  const before = world.economy.money, cost = farms.changeCost(field, 'tobacco');
  assert.equal(cost, Math.round(field.area * FARM_CHANGE / 10) * 10);
  assert.ok(cost < 0.2 * field.area * tobacco.cost && crops.cost + FARM_CHANGE >= tobacco.cost - 1e-9);
  assert.ok(farms.sow(field.id, 'tobacco'));
  assert.equal(before - world.economy.money, cost);
  assert.equal(farms.sow(field.id, 'tobacco'), false);
  field.ripe = 1;
  const was = field.area, same = farms.create({ a: { x: -62, z: 12 }, b: { x: 0, z: 80 } }, 'tobacco', free);
  assert.equal(same, field);
  assert.ok(field.area > was * 1.8 && Math.abs(field.ripe - was / field.area) < 1e-9, 'the new ground has yet to be sown');
  const other = farms.create({ a: { x: 2, z: 12 }, b: { x: 50, z: 80 } }, 'crops', free);
  assert.notEqual(other, field);
  const paid = world.economy.money, back = farms.refundFor(other);
  assert.ok(farms.remove(other.id, { refund: true }) && back === Math.round(other.area * crops.cost / 2));
  assert.equal(world.economy.money, paid + back);
  assert.equal(farms.at(20, 40), null);
});

test('worn soil stays worn when a field is pulled down and sown again, and rests with time', () => {
  const { farms } = farmland(), at = (x) => ({ a: { x, z: 12 }, b: { x: x + 60, z: 80 } }), weeks = (n) => { for (let h = 0; h < 168 * n; h++) farms.hour(1); };
  const old = farms.create(at(-120), 'tobacco', free);
  weeks(14);
  assert.equal(old.worn, 1);
  farms.remove(old.id);
  const plan = farms.survey(at(-120), 'tobacco', free);
  assert.ok(plan.worn > 0.99 && Math.abs(plan.gives - farms.harvest('tobacco', plan.area, plan.soil, plan.worn)) < 1e-9, 'and the label says so before you pay');
  assert.equal(farms.survey(at(-30), 'tobacco', free).worn, 0, 'the ground next to it is fresh');
  for (const dx of [2, 5]) { const f = farms.survey({ a: { x: -120 + dx, z: 14 + dx }, b: { x: -70 + dx, z: 70 + dx } }, 'tobacco', free); assert.ok(f.worn > 0.98, `a field drawn ${dx} m further on finds it as worn: ${f.worn}`); }
  const again = farms.create(at(-120), 'tobacco', free);
  assert.ok(again.worn > 0.99);
  farms.remove(again.id);
  weeks(3);
  assert.ok(Math.abs(farms.survey(at(-120), 'crops', free).worn - (1 + 3 * FARM_USES.crops.wear)) < 0.03, 'lying fallow rests it');
  weeks(5);
  assert.equal(farms.survey(at(-120), 'crops', free).worn, 0);
  // fresh ground added to a worn field makes it less worn on average
  const worn = farms.create(at(-120), 'tobacco', free), size = worn.area;
  worn.worn = 0.8;
  farms.create(at(-61), 'tobacco', free);
  assert.ok(Math.abs(worn.worn - 0.8 * size / worn.area) < 1e-9);
});

test('resting the soil pays: two fields that swap crops earn more than two left alone', () => {
  const FOOD = 2;                                                      // ƒ a week for the grain one person would eat instead
  const year = (every) => {
    const { farms, world } = farmland(), at = (x) => ({ a: { x, z: 12 }, b: { x: x + 90, z: 112 } }), two = [farms.create(at(-190), 'crops', free), farms.create(at(-90), 'tobacco', free)], before = world.economy.money;
    let made = 0;
    for (let h = 1; h <= 168 * 60; h++) {
      farms.hour(1);
      const { crops, tobacco } = farms.totals();
      made += (crops.good * FARM_USES.crops.feeds * FOOD + tobacco.good * FARM_USES.tobacco.earns) / 168;
      if (every && h % (168 * every) === 0) for (const f of two) farms.sow(f.id, otherCrop(f.use));
    }
    return made + world.economy.money - before;
  };
  const alone = year(0);
  for (const weeks of [4, 6, 8, 11]) assert.ok(year(weeks) > alone * 1.1, `every ${weeks} weeks: ${Math.round(year(weeks))} against ${Math.round(alone)}`);
});

test('drawing right beside a field or a park extends it without losing any ground, whatever the gap', () => {
  let joined = 0, apart = 0;
  for (const kind of ['farms', 'parks']) for (const slant of [0, 0.35]) for (const gap of [-1, 0, 0.5, 1, 1.5, 2, 3, 5]) for (const [first, second] of [[50, 90], [90, 14]]) {
    const t = town(), c = Math.cos(slant), s = Math.sin(slant), P = (u, v) => ({ x: u * c - v * s, z: u * s + v * c }), model = t[kind], type = kind === 'farms' ? 'crops' : 'grove', label = `${kind}, slant ${slant}, gap ${gap}`;
    t.farms.plain = 0.8;
    t.roads.build([P(-300, 0), P(300, 0)]);
    const one = model.create({ a: P(-120, 12), b: P(-120 + first, 62) }, type, free), was = one.area, shape = { a: P(-120 + first + gap, 12), b: P(-120 + first + gap + second, 82) };
    const plan = model.survey(shape, type), before = t.world.economy.money;
    assert.ok(plan.ok, label);
    model.create(shape, type);
    const now = model.list.reduce((n, f) => n + f.area, 0);
    assert.equal(now, was + plan.area, `${label}: what was there stays`);
    assert.ok(plan.area > second * 70 * 0.9, label);
    assert.equal(before - t.world.economy.money, plan.cost, label);
    assert.equal(model.list.length, plan.joins ? 1 : 2, label);
    if (plan.joins) joined++; else apart++;
  }
  assert.ok(joined >= 24 && apart >= 16, `${joined} joined, ${apart} apart`);
  // with a wall between them they cannot be one, however close
  const t = farmland(), { farms, world } = t, { N, half } = world.land, wall = [];
  for (let z = 5; z < 120; z++) wall.push((z + half) * N + half - 60);
  const one = farms.create({ a: { x: -120, z: 12 }, b: { x: -60, z: 80 } }, 'crops', free), was = one.area;
  world.land.claim('wall', { kind: 'service', cells: wall, entity: { name: 'Wall' } });
  const two = farms.create({ a: { x: -60, z: 12 }, b: { x: 0, z: 80 } }, 'crops', free);
  assert.ok(two && two !== one && one.area === was && two.area > 3500);
});

test('the settlers’ camp can be seen from as far as the opening view, on any graphics setting', () => {
  const t = farmland(), { parks } = t;
  t.world.terrain.isWater = () => false;
  assert.ok(pitchCamp(t.world, { x: -100, z: 60 }) >= 10);
  assert.ok(parks.decor.every((d) => d.far >= 450));
  // the renderer goes by it, and by the usual distance for everything else
  const matrix = () => ({ instanceMatrix: { array: new Float32Array(16 * 40), count: 40 }, userData: {} }), camera = new THREE.PerspectiveCamera(50, 1, 1, 5000), kind = { items: [{ x: 0, y: 0, z: 0, yaw: 0, s: 1, far: 700 }, { x: 5, y: 0, z: 0, yaw: 0, s: 1 }], meshes: [matrix()], lodMeshes: [], maxDist: 90, lodDist: 50, radius: 3 };
  const draw = (d) => {
    camera.position.set(0, 0, d);
    PropRenderer.prototype.pass.call({ frustum: new THREE.Frustum(), assets: { shared: { uNight: { value: 0 } }, kinds: new Map([['stall', kind]]) }, hist: new Float64Array(64), stats: {}, _finish: PropRenderer.prototype._finish }, camera);
    return kind.meshes[0].count;
  };
  assert.deepEqual([60, 300, 650, 800].map(draw), [2, 1, 1, 0]);
});

test('a field that loses its last street says so, once', () => {
  const t = farmland(), { farms, notes } = t, field = farms.create({ a: { x: -100, z: 12 }, b: { x: -20, z: 80 } }, 'crops', free), told = () => notes.filter((n) => /No way to/.test(n.title)).length;
  assert.ok(field.reached && !farms.create({ a: { x: -100, z: 140 }, b: { x: -20, z: 200 } }, 'crops', free).reached);
  assert.equal(told(), 0, 'one that never had a street is no news');
  for (const id of [...t.world.roads.segments.keys()]) t.roads.remove(id);
  farms.reshape(); farms.reshape();
  assert.equal(field.reached, false);
  assert.equal(told(), 1);
  t.roads.build([{ x: -200, z: 0 }, { x: 260, z: 0 }]);
  farms.reshape();
  assert.ok(field.reached);
  assert.equal(told(), 1);
});

test('a field as large as it gets does not keep the next one away', () => {
  const t = town(), { farms } = t;
  t.farms.plain = 0.8;
  t.roads.build([{ x: -400, z: 0 }, { x: 400, z: 0 }]);
  const strip = (x, w) => ({ a: { x, z: 12 }, b: { x: x + w, z: 132 } }), first = farms.create(strip(-380, 190), 'crops', free), second = farms.create(strip(-190, 120), 'crops', free);
  assert.ok(first && second && first !== second, farms.lastError);
  assert.equal(farms.create(strip(-70, 60), 'crops', free), second, 'and that one grows as usual');
  // a drag across half the map is refused before anybody surveys it
  for (const areas of [farms, t.parks]) { const s = areas.survey({ a: { x: -900, z: 20 }, b: { x: 900, z: 900 } }, areas === farms ? 'crops' : 'grove', free); assert.match(s.reason, /too large for one/); assert.equal(s.region.cells, undefined); }
});

test('decorations make way for a field, and none are stood in it', () => {
  const t = farmland(), { farms, parks } = t, inside = parks.decorate('stall', -60, 40, free), outside = parks.decorate('palm', -160, 40, free);
  farms.create({ a: { x: -100, z: 12 }, b: { x: -20, z: 80 } }, 'crops', free);
  assert.deepEqual(parks.decor, [outside]);
  assert.ok(inside && parks.canDecorate('palm', -60, 60).reason === 'a field grows here');
});

test('what stands in a field stands inside it, clear of the yard, and always comes out the same', () => {
  const t = town();
  t.farms.plain = 0.8;
  t.roads.build([{ x: -120, z: -60 }, { x: 0, z: -90 }, { x: 130, z: -40 }], 'local', CURVE);
  for (const use of FARM_IDS) {
    const field = t.farms.create({ a: { x: -90 + 95 * FARM_IDS.indexOf(use), z: -60 }, b: { x: -10 + 95 * FARM_IDS.indexOf(use), z: 50 } }, use, free), a = plantField(t.world, field), b = plantField(t.world, field);
    assert.deepEqual(a, b);
    assert.ok(a.plants.length > field.area * 0.25 && a.plants.length < field.area * 0.5, `${a.plants.length} plants on ${field.area} m²`);
    for (const p of a.plants) assert.ok(field.region.inside(p.x, p.z) && Math.hypot(p.x - a.yard.x, p.z - a.yard.z) >= a.yard.r);
    assert.ok(a.items.some((i) => i.kind === (use === 'tobacco' ? 'drying_shed' : 'field_hut')));
    assert.ok(a.items.every((i) => !t.world.land.isRoad(i.x, i.z)));
  }
});

// ------------------------------------------------------------------------------------------------ what they do for the town
const PLOTS = { homes: 56, market: 14, workshops: 16, waterfront: 14 };
/** The hundred plots of uses.test.mjs, half of every zone serving the town, with fields along a second street. */
function townWith({ crops = 0, tobacco = 0, soil = 0.8, serve = {}, days = 90, granary = true }) {
  const t = town(), e = t.world.economy, eco = new Economy(t.world, t.events, t.model, makeRng(3)), S = { homes: 0.5, market: 0.5, workshops: 0.5, waterfront: 0.5, ...serve };
  eco.quiet = true; e.money = 1e6; t.farms.plain = soil;
  t.roads.build([{ x: -300, z: 40 }, { x: 300, z: 40 }]);
  t.roads.build([{ x: -700, z: -600 }, { x: 700, z: -600 }]);
  ['well', 'granary', 'pub', 'watch', 'church', 'customs', 'guild'].forEach((s, i) => (granary || s !== 'granary') && t.services.place(s, -180 + i * 60, 18, free));
  let id = 0, col = 0;
  t.world.buildings.list = ZONE_IDS.flatMap((z) => Array.from({ length: PLOTS[z] }, (_, i) => {
    const type = ZONES[z].uses[i < Math.round(PLOTS[z] * S[z]) ? 0 : 1], home = z === 'homes', n = capacityOf(type, 9, 3);
    return { id: 'b' + id++, type, state: 'built', level: 3, x: home ? (((i * 37) % PLOTS[z]) / PLOTS[z] - 0.5) * 380 : 150 + (i % 10) * 10, z: home ? 0 : z === 'market' ? 60 : -260, residents: home ? n : 0, jobs: home ? 0 : n };
  }));
  t.world.buildings.version = 1;
  for (const [use, n] of [['crops', crops], ['tobacco', tobacco]]) for (let i = 0; i < n; i++, col++) { const x = -680 + (col % 11) * 125, side = col < 11 ? 1 : -1; assert.ok(t.farms.create({ a: { x, z: -600 + side * 10 }, b: { x: x + 100, z: -600 + side * 110 } }, use, free), t.farms.lastError); }
  let net = 0;
  for (let h = 0; h < 24 * days; h++) { eco.hour(); if (h >= 24 * (days - 14)) net += (e.net + e.port.theft) / (24 * 14); }
  return { net, e, farms: t.farms };
}

test('food crops feed the people the fishermen do not, and the grain bill falls', () => {
  const none = townWith({}).e, two = townWith({ crops: 2 }).e, inland = townWith({ crops: 2, serve: { waterfront: 0 } }).e;
  assert.equal(none.needs.crops, 0);
  assert.ok(two.needs.fish > 0.5 && two.needs.fish <= 0.6 && Math.abs(two.needs.fed - two.needs.fish - two.needs.crops) < 1e-9 && two.needs.fed <= 1);
  assert.ok(two.grain < none.grain * 0.2, `${Math.round(two.grain)} against ${Math.round(none.grain)}`);
  assert.equal(inland.needs.fish, 0);
  assert.ok(Math.abs(inland.needs.crops - inland.jobFill * 20 * 0.8 * FARM_USES.crops.feeds / inland.population) < 0.03, 'as many as the soil allows');
  assert.ok(two.farms.eaten < 1 && inland.farms.eaten === 1, 'what nobody eats goes to waste');
});

test('the more grain a town buys, the dearer it gets', () => {
  assert.ok(grainPrice(200) < grainPrice(1500) && grainPrice(3000) === 2 * grainPrice(0) && grainPrice(9000) === grainPrice(3000));
  const { e } = townWith({ serve: { waterfront: 0 } });
  assert.ok(Math.abs(e.grain / e.grainPrice - e.population * (1 - e.needs.fed) * (1 - SERVES.garden * e.uses.cottage.residents / e.population) * e.coverage.granary) < 3);
  assert.equal(townWith({ granary: false, days: 20 }).e.grain, 0, 'without a granary there is nowhere to buy it');
});

test('tobacco sells for a third raw, and for all of it once it is cured and shipped', () => {
  assert.equal(leafWorth(0, 1), RAW_LEAF);
  assert.equal(leafWorth(1, 0), RAW_LEAF);
  assert.equal(leafWorth(1, 1), 1);
  const raw = townWith({ tobacco: 2, serve: { workshops: 1, waterfront: 1 }, days: 21 }).e, sold = townWith({ tobacco: 2, days: 21 }).e;
  assert.ok(raw.farms.cured === 0 && sold.farms.cured > 0.9 && sold.needs.cargo > 0.9);
  assert.ok(sold.farms.sold / sold.farms.leaf > 2.5 * raw.farms.sold / raw.farms.leaf);
  // it takes sheds and warehouses, and the demand bars say so
  const few = { workshops: 0.7, waterfront: 0.8 }, plain = townWith({ serve: few, days: 21 }).e, leafy = townWith({ tobacco: 3, serve: few, days: 21 }).e;
  assert.ok(leafy.demandByUse.curing > plain.demandByUse.curing + 0.05, `sheds: ${leafy.demandByUse.curing} against ${plain.demandByUse.curing}`);
  assert.ok(leafy.needs.cargo < plain.needs.cargo - 0.05, `cargo: ${leafy.needs.cargo} against ${plain.needs.cargo}`);
});

test('fields pay on good soil, some of both pays best, and too much of either does not', () => {
  const net = (o) => Math.round(townWith({ days: 120, ...o }).net), none = net({}), both = net({ crops: 2, tobacco: 2 }), food = net({ crops: 4 }), leaf = net({ tobacco: 4 });
  assert.ok(both > none * 1.05 && both > food && both > leaf, `without ƒ${none}, both ƒ${both}, only food ƒ${food}, only tobacco ƒ${leaf}`);
  assert.ok(net({ tobacco: 11 }) < both, 'a town that is all plantation has no hands left');
  assert.ok(net({ crops: 2, tobacco: 2, soil: 0.25 }) < both - 300, 'and the soil matters');
});

test('the books show the fields', () => {
  const { e } = townWith({ crops: 1, tobacco: 1, days: 30 });
  assert.ok(e.costs.farms > 0 && e.farms.sold > 0 && e.farms.hands > 0);
  assert.equal(e.jobs - townWith({ days: 1 }).e.jobs, e.farms.hands, 'work in the fields is work');
  assert.equal(e.expenses, Math.round(Object.values(e.costs).reduce((a, b) => a + b, 0) + e.port.theft));
  assert.equal(e.income, Math.round(Object.values(e.taxes).reduce((a, b) => a + b, 0) + e.port.excise + e.port.duties + e.farms.sold));
});

test('the Land menu shows what fields, woods and hills are good for, with a picture, an icon and figures; the chart is there', () => {
  const t = town(), cat = CATEGORIES.find((c) => c.id === 'land');
  new Economy(t.world, t.events, t.model, () => 0.5);
  assert.deepEqual(cat.items.map((i) => i.options.type), [...FARM_IDS, ...WOOD_IDS, ...QUARRY_IDS]);
  for (const i of cat.items) {
    assert.ok(hasThumb(i.thumbId) && ICONS[i.icon] && i.desc && i.price);
    assert.ok(i.rows(t.world).every((r) => r.k && !/NaN|undefined/.test(r.v)), JSON.stringify(i.rows(t.world)));
  }
  assert.ok(farmRows('tobacco', t.world.economy).length >= 5);
  assert.ok(INFO_VIEWS.land && hasThumb('view:land'));
  assert.ok(FARM_MIN < 48 * 36 && FARM_MAX > 120 * 120, 'a click sows a field of an allowed size');
});
