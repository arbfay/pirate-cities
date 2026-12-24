// What success looks like: enough of it to notice, never so much that it hurts, and always together with its sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { EventBus } from '../src/core/EventBus.js';
import { makeRng } from '../src/shared/random.js';
import { GUNS, over, shells } from '../src/shared/salute.js';
import { SHAPES } from '../src/modules/effects/Bursts.js';
import { SOUNDS } from '../src/modules/audio/sounds.js';
import * as plan from '../src/modules/rewards/plan.js';

const kept = {};
globalThis.localStorage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
const rewards = await import('../src/modules/rewards/index.js');
const house = (more) => ({ id: 1, type: 'shop', state: 'built', level: 3, x: 0, y: 0, z: 0, w: 14, d: 12, yaw: 0.4, height: 12, ...more });

test('a new rank never flashes more than three times in a second, and a higher one is a greater show', () => {
  for (const calm of [false, true]) for (let i = 0; i < 6; i++) {
    const bright = [...(calm ? [] : GUNS), ...shells(i, calm)].sort((a, b) => a - b);
    for (const t of bright) assert.ok(bright.filter((s) => s >= t && s < t + 1).length <= 3, `rank ${i} at ${t}`);
    if (i) assert.ok(shells(i, calm).length >= shells(i - 1, calm).length && shells(5).length > shells(0).length);
    assert.ok(shells(i, true).length < shells(i).length && over(i) > shells(i).at(-1) + 2);
  }
});

test('whatever flies has a place, a way, an end and a shape the shader knows', () => {
  const rng = makeRng(4);
  const all = [20, 200, 900].flatMap((far) => [plan.coins(rng, [1, 2, 3], 30, far), plan.takings(rng, [1, 2, 3], 3, far), plan.finished(rng, house(), far), ...[false, true].flatMap((calm) => [plan.sparkle(rng, house(), far, { level: 5, calm }), plan.shot(rng, [0, 3, 0], [0, 1], far, { calm }),
    ...[false, true].flatMap((day) => Array.from({ length: 12 }, () => plan.rocket(rng, [0, 90, 0], 0, far, { calm, day, eye: [40, 60, 300] })))])]);
  for (const list of all) {
    assert.ok(list.length > 0 && list.length < 260);
    for (const p of list) {
      assert.ok(p.shape in SHAPES && p.life > 0 && p.life < 5 && (p.delay || 0) >= 0, JSON.stringify(p));
      for (const n of [...p.at, ...p.v, ...p.size, ...p.rgb, p.alpha ?? 1, p.fall ?? 0, p.drag ?? 0]) assert.ok(Number.isFinite(n), JSON.stringify(p));
    }
  }
  assert.ok(plan.coinsFor(100) < plan.coinsFor(2000) && plan.coinsFor(2000) < plan.coinsFor(9000) && plan.coinsFor(1e7) <= 36 && plan.coinsFor(1) >= 3);
});

test('the greatest show fits into the ring of the slowest computer', () => {
  const rng = makeRng(9), room = 1600 + 1800 * 0.3, flying = [];
  for (const at of shells(5)) for (const p of plan.rocket(rng, [0, 120, 0], 0, 300, { rich: 0.45 + 0.55 * 0.3, day: true })) flying.push([at - 0.9 + (p.delay || 0), at - 0.9 + (p.delay || 0) + p.life, at - 0.9]);
  // a slot is taken from the moment a rocket is planned until its last spark is out
  for (let t = 0; t < 12; t += 0.1) assert.ok(flying.filter(([, end, planned]) => planned <= t && end > t).length < room, `at ${t}`);
});

test('fireworks stand in the picture, clear of the ground, on the side they were asked for', () => {
  const rng = makeRng(2), camera = new THREE.PerspectiveCamera(42, 16 / 9, 1, 5000), v = new THREE.Vector3();
  for (const [x, y, z] of [[0, 300, 260], [0, 60, 400], [0, 700, 80], [30, 12, 50]]) for (const side of [-1, 1]) for (let i = 0; i < 20; i++) {
    camera.position.set(x, y, z); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    const ray = (a, b) => v.set(a, b, 0.5).unproject(camera).sub(camera.position).normalize().toArray();
    const { at, ground, far } = plan.inTheSky(rng, { eye: [x, y, z], ray, ground: () => 0, distance: camera.position.length(), side });
    const seen = v.set(...at).project(camera);
    assert.ok(Math.sign(seen.x) === side && Math.abs(seen.x) < 0.8 && Math.abs(seen.y) < 0.8 && at[1] > ground, `${x},${y},${z}: ${seen.toArray()}`);
    assert.ok(far > 0);
  }
});

/** A town with a camera above it, and a list of all that happens. */
async function town({ calm = false, look = [0, 0, 0] } = {}) {
  kept['pirate-cities.calm'] = calm ? '1' : '0';
  const events = new EventBus(), camera = new THREE.PerspectiveCamera(42, 16 / 9, 1, 5000), seen = { bursts: 0, shakes: 0, stretched: [], sounds: [], gold: [], ranks: [] };
  camera.position.set(0, 120, 160); camera.lookAt(...look); camera.updateMatrixWorld();
  const ship = { id: 'ship-1', side: 'pirates', state: 'anchored' }, box = { x: 10, y: 0, z: -20, w: 46, d: 13, yaw: 0.2, height: 36 };
  const world = {
    seed: 5, env: { nightFactor: 0 }, time: { elapsedGameSeconds: 0 }, terrain: { waterLevel: 0, getHeight: () => 1 },
    economy: { uses: { shop: { pays: 3000 }, trade: { pays: 3720 } }, trade: { ships: [ship] } },
    buildings: { list: [house()], api: { stretch: (id) => seen.stretched.push(id) } }, props: { api: { find: () => [{ kind: 'cannon', x: 5, z: 5, yaw: 1 }] } },
    harbour: { api: { boxOf: (id) => (id === ship.id ? box : null), ships: () => [{ id: ship.id, ship, ...box }], jetties: [] } },
    effects: { api: { burst: (list) => { seen.bursts++; seen.last = list; } } },
  };
  events.on('audio:play', (name) => seen.sounds.push(name)); events.on('reward:gold', (g) => seen.gold.push(g)); events.on('reward:rank', (r) => seen.ranks.push(r.name));
  await rewards.init({ world, events, camera, cameraController: { distance: 200, shake: () => { seen.shakes++; } }, engine: { quality: { particles: 1 } } });
  const run = (seconds, pace = 0) => { for (let t = 0; t < seconds - 1e-6; t += 0.05) { world.time.elapsedGameSeconds += pace * 0.05; rewards.update(0.05); } };
  return { events, world, seen, ship, run, done: () => rewards.dispose() };
}

test('nothing is celebrated while a town is being built or opened', async () => {
  const t = await town();
  for (const [e, p] of [['trade:deal', { ship: t.ship, pay: 500 }], ['building:levelup', house()], ['milestone', { index: 0, name: 'Anchorage' }]]) t.events.emit(e, p);
  t.run(10);
  assert.deepEqual([t.seen.bursts, t.seen.sounds, t.seen.gold], [0, [], []]);
  t.done();
});

test('a bargain: coins at the ship, a sound, and the sum for the treasury; no fountain when the town is the one that pays', async () => {
  const t = await town();
  t.events.emit('game:ready');
  t.events.emit('trade:deal', { ship: t.ship, pay: 900 });
  assert.deepEqual([t.seen.bursts, t.seen.sounds, t.seen.gold[0].pay, t.seen.gold[0].at.x], [1, ['coins'], 900, 10]);
  t.events.emit('trade:deal', { ship: t.ship, pay: -300 });
  assert.deepEqual([t.seen.bursts, t.seen.gold[1].pay], [1, -300]);
  t.events.emit('trade:deal', { ship: null, pay: 25000 });                // a charter: no ship to show it at
  assert.deepEqual([t.seen.bursts, t.seen.gold[2].at], [1, null]);
  t.done();
});

test('houses: only those in view, one after the other, and old news is dropped', async () => {
  const t = await town();
  t.events.emit('game:ready');
  t.events.emit('building:levelup', house({ id: 7, z: 900 }));            // behind the camera
  t.run(1);
  assert.deepEqual([t.seen.bursts, t.seen.sounds], [0, []], 'neither seen nor heard');
  for (let i = 0; i < 200; i++) t.events.emit('building:levelup', house({ id: 100 + i, x: i % 9 }));
  t.run(1);
  assert.ok(t.seen.bursts >= 4 && t.seen.bursts <= 8, `${t.seen.bursts} in a second`);
  t.run(20);
  assert.ok(t.seen.bursts <= 26 && t.seen.stretched.length === t.seen.bursts, `${t.seen.bursts} of 200`);
  t.done();
});

test('shops show a coin for every ten florins, however fast the clock runs', async () => {
  const t = await town(), week = 7 * 86400, perSecond = 6720 / week;
  t.events.emit('game:ready');
  t.run(60, 180);                                                         // an hour of the game in 20 seconds
  const expected = 60 * 180 * perSecond / 10;
  assert.ok(Math.abs(t.seen.bursts - expected) <= 2, `${t.seen.bursts} against ${expected}`);
  const before = t.seen.bursts;
  t.run(30, 180 * 8);
  assert.ok(t.seen.bursts - before <= 30 / 0.9 + 1 && t.seen.bursts - before > 15, 'at full speed they take turns');
  assert.deepEqual(t.seen.sounds, [], 'and they never make a noise');
  t.done();
});

test('a new rank: guns and fireworks when the sound says so, and two at once are one show', async () => {
  const t = await town();
  t.events.emit('game:ready');
  t.events.emit('milestone', { index: 2, name: 'Port' }); t.events.emit('milestone', { index: 3, name: 'Harbour Town' });
  assert.deepEqual([t.seen.ranks, t.seen.sounds], [['Port', 'Harbour Town'], ['rank']], 'both are announced');
  t.run(over(2));
  assert.equal(t.seen.bursts, GUNS.length + shells(2).length);
  assert.equal(t.seen.shakes, GUNS.length);
  t.done();
});

test('calm: everything is still said, and nothing flashes, shakes or stretches', async () => {
  const t = await town({ calm: true });
  assert.equal(t.world.rewards.api.calm, true, 'remembered');
  t.events.emit('game:ready');
  t.events.emit('building:levelup', house());
  t.run(1); const sparkles = t.seen.last;
  t.events.emit('milestone', { index: 5, name: 'Free Port' }); t.events.emit('trade:deal', { ship: t.ship, pay: 900 });
  t.run(12, 180);
  assert.deepEqual([t.seen.shakes, t.seen.stretched, t.seen.ranks, t.seen.gold.length, t.seen.sounds], [0, [], ['Free Port'], 1, ['improved', 'rank', 'coins']]);
  assert.ok(!sparkles.some((p) => p.shape === 'glow'));
  assert.ok(!plan.shot(makeRng(1), [0, 0, 0], [0, 1], 200, { calm: true }).some((p) => p.shape === 'glow'), 'a gun without its flash');
  t.world.rewards.api.calm = false;
  assert.equal(kept['pirate-cities.calm'], '0');
  t.done();
});

test('the sound of a new rank has a thud for every rocket', () => {
  const at = []; const kit = Object.fromEntries(['tone', 'noise', 'reed'].map((k) => [k, (t) => { if (k === 'tone') at.push(t); }]));
  const end = SOUNDS.rank(kit, 100, { shells: shells(4) });
  for (const s of [...GUNS, ...shells(4)]) assert.ok(at.some((t) => Math.abs(t - 100 - s) < 0.01), `${s}`);
  assert.ok(end > 100 + shells(4).at(-1));
});
