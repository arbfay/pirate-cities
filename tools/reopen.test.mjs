// Saved towns once more, with the game's own houses, trees, quarries and ships (game.mjs) in place of the stand-ins in save.test.mjs.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { game, reopen } from './game.mjs';
import { plantField } from '../src/modules/farms/layout.js';
import { yardOf } from '../src/modules/works/layout.js';

/** Where two pieces of plain data part, the first few places. */
function differences(a, b, path = '', out = []) {
  if (out.length > 7 || Object.is(a, b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], `${path}.${k}`, out); return out; }
  out.push(`${path}: ${String(JSON.stringify(a)).slice(0, 90)} → ${String(JSON.stringify(b)).slice(0, 90)}`);
  return out;
}
const same = (a, b, what) => assert.deepEqual(differences(a, b), [], what);
const parts = (g) => JSON.parse(g.world.saves.write()).parts;
const ships = ({ world }) => world.harbour.api.ships().map((s) => [s.id, s.ship.state, Math.round(s.x * 10), Math.round(s.z * 10), Math.round(s.yaw * 100)]);
/**
 * What is drawn, group by group: how many shapes, their corners, and how high these lie. The ground to the letter; what lies on it
 * is laid afresh when a town is opened, on ground that may have been levelled next door since, so it only has to be about right.
 */
function drawn({ scene }) {
  const groups = new Map();
  for (const top of scene.children) top.traverse((m) => {
    const p = m.isMesh && m.geometry.attributes.position;
    if (!p) return;
    let high = 0;
    for (let i = 0; i < p.count; i++) high += p.getY(i);
    const name = `${top.name}/${m.name}`, g = groups.get(name) || [0, 0, 0];
    groups.set(name, [g[0] + 1, g[1] + p.count, g[2] + high]);
  });
  return Object.fromEntries([...groups].sort().map(([name, [n, corners, high]]) => [name, [n, corners, Math.round(name.startsWith('terrain') ? high : high / corners)]]));
}
/** The town seen from outside: nothing in here asks what gets saved. */
const look = (g, { world: w, sets } = g) => ({
  drawn: drawn(g), yards: [w.farms, w.woods, w.quarries].flatMap(({ list }) => list.map(({ id, yard: { x, z, yaw } }) => [id, x, z, yaw])),
  ground: Array.from(w.terrain.api.heightmap.data), trees: w.terrain.api.trees.map((t) => t.alive * Math.fround(t.size)), cleared: Array.from(w.terrain.api.vegetation.clearMask), fine: w.terrain.api.chunks.chunks.map((c) => !!c.fine),
  houses: w.buildings.list.map(({ id, type, level, state, x, y, z, height, floors, residents, jobs, prints, stacks }) => ({ id, type, level, state, x, y, z, height, floors, residents, jobs, prints, stacks })),
  plots: w.zones.api.lotsFor().map((l) => [l.id, l.type, l.buildingId, l.poly]), cells: w.zones.api.cellsInRect(-900, -900, 900, 900).map((c) => [c.x, c.z, c.type, c.lotId]),
  streets: [...w.roads.segments.values()].map((s) => [s.id, s.points.map((p) => [p.x, p.y, p.z])]), jetties: w.harbour.api.jetties, benches: w.parks.decor.length, set: [...sets].map(([id, items]) => [id, items.length]).sort(),
});

let town = null;
/** One town for all tests that only look at it. */
const settled = () => (town = town || settle());
/** A few weeks at a river landing: every use, drawn land that was given up again, improved houses with benches in their gardens. */
async function settle() {
  const g = await game({ seed: 1337 }), { world: w, frames, live } = g, { landings, dry } = w.terrain.api.land, L = landings.call(w.terrain.api.land).find((l) => l.name === 'Stony Point'), silent = { silent: true };
  w.landing = { x: L.x, z: L.z, name: L.name };
  w.economy.money = 5e6; Object.assign(w.economy.stock, { timber: 5000, stone: 5000 });
  const does = (label, act) => { const r = w.history.run(label, act); frames(4); return r; };
  does('street', () => w.roads.api.build([{ x: L.x - 160, z: L.z }, { x: L.x, z: L.z + 14 }, { x: L.x + 160, z: L.z }], 'local', { curve: 'bezier' }));
  does('street', () => w.roads.api.build([{ x: L.x + 40, z: L.z - 130 }, { x: L.x + 40, z: L.z + 130 }], 'local'));
  g.events.emit('game:ready');
  does('homes', () => w.zones.api.paintRect(L.x - 170, L.z - 60, L.x + 20, L.z + 70, 'cottage'));
  does('work', () => w.zones.api.paintRect(L.x + 20, L.z - 130, L.x + 170, L.z + 130, 'craft'));
  does('quay', () => w.zones.api.paintRect(L.x - 170, L.z - 130, L.x + 170, L.z + 130, 'wharf'));
  does('well', () => w.services.api.place('well', L.x - 40, L.z + 20, silent));
  /** Draw on the closest ground that will do, `from` metres away at least. */
  const draw = (api, use, size, from = 40, free = { ...silent, free: true }) => {
    for (let r = from; r < 900; r += 20) for (let a = 0; a < 6.2; a += 0.35) {
      const x = L.x + Math.cos(a) * r, z = L.z + Math.sin(a) * r, shape = { a: { x, z }, b: { x: x + size, z: z + size } };
      const s = dry(x, z) && api.survey(shape, use, { free: true });
      if (s && s.ok && s.reached !== false) return does(use, () => api.create(shape, use, free));
    }
    return null;
  };
  live(24 * 6);
  const drawn = [draw(w.farms.api, 'tobacco', 50), draw(w.woods.api, 'timber', 90), draw(w.woods.api, 'dyewood', 50), draw(w.quarries.api, 'stone', 60), draw(w.quarries.api, 'stone', 45, 200), draw(w.parks.api, 'grove', 30)];
  assert.equal(new Set(drawn.map((d) => d.id)).size, 6, `every kind of land is drawn: ${drawn.map((d) => d && d.id)}`);
  for (const { region: { bounds: b }, yard, x, z } of [drawn[0], drawn[1]]) {                                 // along the far side of the field and the wood
    const side = yard.x > x ? b.x0 - 15 : b.x1 + 15;
    does('street', () => w.roads.api.build([{ x: side, z: z - 30 }, { x: side, z: z + 30 }], 'local'));
  }
  let benches = 0;
  for (const b of w.buildings.list) for (let i = 0; i < 4; i++) { const u = (i % 2 - 0.5) * b.w * 0.6, v = (i < 2 ? 0.36 : -0.36) * b.d, s = Math.sin(b.yaw), c = Math.cos(b.yaw); if (w.parks.api.decorate('bench', b.x + u * c + v * s, b.z - u * s + v * c, { free: true, silent: true })) benches++; }
  live(24 * 14);
  for (let i = 0; i < 24 * 12; i++) w.woods.api.hour(1, 1);      // twelve days with every hand there, and room in the yard
  const left = [drawn[2].x, drawn[2].z];
  does('give up', () => w.woods.api.remove(drawn[2].id));
  does('give up', () => w.quarries.api.remove(drawn[4].id));
  does('pull down', () => w.buildings.api.remove(w.buildings.list[3].id));
  live(24 * 6);
  return { ...g, benches, left };
}

test('the real town comes back as it was, stays that way, and lives on the same', async () => {
  const t = await settled(), { world: w } = t, text = w.saves.write(), was = JSON.parse(text).parts, seen = look(t);
  assert.ok(w.buildings.list.length > 25 && w.buildings.list.some((b) => b.level > 1) && w.buildings.list.some((b) => b.type === 'wharf'), 'houses, better houses and warehouses');
  assert.ok(t.benches > 20 && w.harbour.api.jetties.length && w.woods.list[0].stand < 0.8 && w.woods.api.groundAt(...t.left) < 0.99, 'benches, jetties, felled trees, and ground that remembers them');
  const [wood] = w.woods.list, [field] = w.farms.list;
  for (const [{ yard }, today] of [[wood, yardOf(w, wood, 9)], [field, plantField(w, { ...field, yard: null }).yard]]) assert.ok(Math.hypot(yard.x - today.x, yard.z - today.z) > 4, 'a new crew would put its yard somewhere else by now');
  const back = await reopen(text);
  same(seen, look(back), 'it looks the same');
  same(was, parts(back), 'and it is the same');
  assert.deepEqual([back.errors, back.world.history.peek()], [[], { undo: null, redo: null }]);
  for (const g of [t, back]) { g.world.traffic.congestion = 0.1; g.live(24 * 10); g.frames(5); }
  same(look(t), look(back), 'ten days later as well');
  same(parts(t), parts(back));
  assert.deepEqual([t.errors, back.errors], [[], []]);

  // the first thing the player undoes goes back to the ground as it was when the town was opened
  const before = look(back);
  back.world.history.run('street', () => back.world.roads.api.build([{ x: w.landing.x - 100, z: w.landing.z - 90 }, { x: w.landing.x - 100, z: w.landing.z + 100 }], 'local'));
  assert.notDeepEqual(back.world.terrain.api.heightmap.data, Float32Array.from(before.ground));
  assert.equal(back.world.history.undo(), 'street');
  same(before.ground, Array.from(back.world.terrain.api.heightmap.data));
  same(before.houses.map((b) => b.id).sort(), back.world.buildings.list.map((b) => b.id).sort());

  // the page may be closed in the very frame a street goes through a wood
  const { x, area, region: { bounds } } = back.world.woods.list[0], z = bounds.z0 + 4;
  back.world.history.run('street', () => back.world.roads.api.build([{ x: x - 45, z }, { x: x + 45, z }], 'local'));
  const three = (p) => ({ woods: p.woods, farms: p.farms, parks: p.parks }), at = three(parts(back));
  back.frames(5);
  assert.ok(back.world.woods.list[0].area < area - 50, 'the street takes its share of the wood');
  same(at, three(parts(back)));
});

test('other trees are planted for another graphics setting, and the town makes room for them', async () => {
  const t = await settled(), text = t.world.saves.write(), back = await reopen(text, { quality: 'high' }), { world: w } = back, { trees, isCleared } = w.terrain.api;
  assert.notEqual(trees.length, t.world.terrain.api.trees.length);
  const near = trees.filter((x) => !x.horizon && x.alive);
  assert.equal(near.filter((x) => isCleared(x.x, x.z) || w.land.isRoad(x.x, x.z)).length, 0);
  assert.equal(w.buildings.list.filter((b) => near.some((x) => Math.hypot(x.x - b.x, x.z - b.z) < 4)).length, 0);
  const standing = ({ world }) => { const [wood] = world.woods.list, mine = world.terrain.api.trees.filter((x) => !x.horizon && x.alive && wood.region.inside(x.x, x.z)); return mine.reduce((n, x) => n + x.size, 0) / mine.length; };
  assert.ok(standing(t) < 0.9 && Math.abs(standing(t) - standing(back)) < 0.1, `${standing(t).toFixed(2)} of the wood stood, ${standing(back).toFixed(2)} of it does now`);
  same(look(t).houses, look(back).houses);
});

test('a house or two may be lost on the way, and the player hears of it; a town without its houses is not opened at all', async () => {
  const saved = JSON.parse((await settled()).world.saves.write()), { list } = saved.parts.buildings, all = list.length;
  list[2].lotId = 'lot9999'; list[5].type = 'casino';
  const { yaw, x, z, id, extra } = list[7], [s, c] = [Math.sin(yaw), Math.cos(yaw)], { w, d } = extra.site;
  extra.poly = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([u, v]) => ({ x: x + u * w * c + v * d * s, z: z - u * w * s + v * d * c }));      // its plot has changed since it was built
  const back = await reopen(JSON.stringify(saved));
  same(extra.poly, parts(back).buildings.list.find((b) => b.id === id).extra.poly, 'it remembers what it was laid out on');
  assert.equal(back.world.buildings.list.length, all - 2);
  assert.deepEqual(back.notes.map((n) => n.title), ['2 houses are gone']);
  assert.ok(back.world.zones.api.lotsFor().every((l) => l.buildingId == null || back.world.buildings.api.get(l.buildingId)), 'their plots are free');
  for (const b of list) b.lotId = 'lot9999';
  await assert.rejects(reopen(JSON.stringify(saved)), /no longer fit/);
});

test('ships are where they were: on their way in, at anchor, and on their way out', async () => {
  const g = await game({ seed: 1337 }), { world: w, sim } = g, L = w.terrain.api.land.landings().find((l) => l.name === 'Stony Point');
  w.landing = { x: L.x, z: L.z, name: L.name };
  w.roads.api.build([{ x: L.x - 80, z: L.z }, { x: L.x + 80, z: L.z }], 'local');
  g.frames(5); g.events.emit('game:ready');
  sim.trade.call('crown', 'settlers', { anchored: true }); g.watch(1);
  sim.trade.dismiss(w.economy.trade.ships[0].id);
  sim.trade.call('crown', 'settlers', { anchored: true });
  sim.trade.call('pirates', 'leave'); g.watch(4);
  const was = ships(g);
  assert.deepEqual(was.map((s) => s[1]).sort(), ['anchored', 'arriving', 'leaving']);
  const back = await reopen(w.saves.write());
  assert.deepEqual(ships(back), was);
  for (const q of [g, back]) q.watch(25);
  assert.deepEqual(ships(back), ships(g), 'and they sail on');

  // a street along the bank raises the bed of the river: moorings beyond it can no longer be reached
  w.roads.api.build([{ x: -320, z: -250 }, { x: -348, z: -130 }], 'local');
  g.watch(2);
  const cut = await reopen(w.saves.write());
  cut.sim.trade.call('pirates', 'leave');
  cut.watch(25);
  assert.deepEqual(cut.errors, []);
  assert.equal(cut.world.harbour.api.ships().length, w.economy.trade.ships.filter((s) => s.state !== 'leaving').length + 1);
  for (const s of cut.world.harbour.api.ships()) assert.ok(cut.world.terrain.isWater(s.x, s.z) && Math.hypot(s.x, s.z) > 50, `${s.id} floats at ${Math.round(s.x)}, ${Math.round(s.z)}`);
});

test('every part a town has is kept by some module', () => {
  const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(new URL(`${f.name}/`, dir)) : /\.js$/.test(f.name) ? [readFileSync(new URL(f.name, dir), 'utf8')] : []));
  const [, order] = readFileSync(new URL('../src/core/Save.js', import.meta.url), 'utf8').match(/const ORDER = \[(.*)\];/), code = files(new URL('../src/modules/', import.meta.url)).join('\n');
  const names = order.split(', ').map((n) => n.slice(1, -1)), kept = [...code.matchAll(/saves\.keep\('(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(kept.sort(), names.sort());
});
