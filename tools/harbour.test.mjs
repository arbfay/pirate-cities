// Where ships lie and jetties go, on the land of real maps.
import assert from 'node:assert/strict';
import test from 'node:test';
import { landOf } from '../src/modules/terrain/Land.js';
import { course, jettiesFor, jettyFits, jettySpot, moorings, reef, sailing, soundings } from '../src/modules/harbour/places.js';
import { makeRng } from '../src/shared/random.js';

const SEEDS = [1, 7, 21, 42, 1337, 831337, 4711, 99];
const worldOf = (seed) => { const land = landOf(seed); return { half: land.half, terrain: { waterLevel: land.waterLevel, getHeight: land.height, api: { land } } }; };
const depth = (w, x, z) => w.terrain.waterLevel - w.terrain.getHeight(x, z);

const turned = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('wherever people land, four ships find room to lie within sight of the town', () => {
  const far = [];
  for (const seed of SEEDS) {
    const w = worldOf(seed), water = soundings(w);
    for (const spot of w.terrain.api.land.landings()) {
      const all = moorings(w, spot, { water });
      assert.ok(all.length >= 4, `${seed} ${spot.name}: ${all.length} moorings`);
      far.push(Math.hypot(all[0].x - spot.x, all[0].z - spot.z));
      all.forEach((m, i) => {
        for (const a of [-23, -12, 0, 12, 23]) for (const b of [-6, 0, 6]) assert.ok(depth(w, m.x + a * Math.cos(m.yaw) + b * Math.sin(m.yaw), m.z - a * Math.sin(m.yaw) + b * Math.cos(m.yaw)) > 0.9, `${seed} ${spot.name}: a galleon touches at mooring ${i}`);
        for (const o of all.slice(0, i)) assert.ok(Math.hypot(o.x - m.x, o.z - m.z) >= 72, 'they would foul each other');
      });
    }
  }
  assert.ok(far.filter((d) => d < 230).length >= far.length - 1 && Math.max(...far) < 500, far.map(Math.round).join(' '));
});

test('she follows the water out to sea and back, never aground, never through another ship, and never with a jump', () => {
  for (const seed of SEEDS) {
    const w = worldOf(seed), water = soundings(w);
    for (const spot of w.terrain.api.land.landings()) {
      const all = moorings(w, spot, { water }), avoid = all.map(({ x, z }) => ({ x, z, r: 34 }));
      for (const m of all) {
        const way = course(w, m, { water, avoid, side: seed % 2 ? 1 : -1 });
        assert.ok(way && way.length > 600, `${seed} ${spot.name}: no way out`);
        assert.ok(Math.abs(Math.sin(way.yaw - m.yaw)) < 1e-9, 'she lies as the mooring has it, one way or the other');
        for (const out of [false, true]) {
          const home = sailing(way, 0, out);
          assert.ok(Math.hypot(home.x - m.x, home.z - m.z) < 1e-6 && turned(home.yaw, way.yaw) < 1e-6);
          let was = home;
          for (let s = 2; s <= way.length; s += 2) {
            const p = sailing(way, s, out), at = `${seed} ${spot.name}, ${s} m ${out ? 'out' : 'in'}`;
            assert.ok(Math.abs(p.z) > w.half || depth(w, p.x, p.z) > 1, `aground: ${at}`);
            assert.ok(turned(p.yaw, was.yaw) < 0.16 && Math.hypot(p.x - was.x, p.z - was.z) < 2.5, `a jump: ${at}, ${turned(p.yaw, was.yaw)}`);
            for (const o of all) if (o !== m) assert.ok(Math.hypot(o.x - p.x, o.z - p.z) > 7, `through another ship: ${at}`);
            was = p;
          }
        }
        assert.ok(turned(sailing(way, 90, false).yaw, way.yaw) <= Math.PI / 2 + 1e-6, 'her bow points the way she came');
      }
    }
  }
});

test('jetties start on dry sand, end in deep water and keep their distance', () => {
  let laid = 0, asked = 0;
  for (const seed of SEEDS) {
    const w = worldOf(seed), { land } = w.terrain.api, got = [];
    for (const spot of land.landings()) for (const shift of [-60, 0, 60]) {
      asked++;
      // a warehouse some way back from the water, where one could stand
      const quay = { x: spot.x + shift, z: spot.z }, j = jettySpot(w, quay, got);
      if (!j) continue;
      laid++;
      const dx = Math.sin(j.yaw), dz = Math.cos(j.yaw), up = -depth(w, j.x, j.z);
      assert.ok(up >= 0.2 && up <= 1.9 && depth(w, j.x + dx * j.length, j.z + dz * j.length) > 0.8);
      for (const o of got) assert.ok(Math.hypot(o.x - j.x, o.z - j.z) >= 46);
      got.push(j);
    }
  }
  assert.ok(laid > asked * 0.6, `${laid} of ${asked}`);
  assert.equal(jettySpot(worldOf(7), worldOf(7).terrain.api.land.landings()[0], [], () => false), null, 'not on somebody’s ground');
  // a boardwalk along the beach: the jetty starts beyond it, or not at all
  const w = worldOf(42), strand = w.terrain.api.land.landings().find((l) => l.name === 'Open Strand'), plain = jettySpot(w, strand, []);
  const out = { x: Math.sin(plain.yaw), z: Math.cos(plain.yaw) };
  const walk = (x, z) => { const u = (x - plain.x) * out.x + (z - plain.z) * out.z; return u > 3 && u < 6; };
  assert.equal(jettyFits(w, plain, (x, z) => !walk(x, z)), false);
  const beyond = jettySpot(w, strand, [], (x, z) => !walk(x, z));
  assert.ok(!beyond || jettyFits(w, beyond, (x, z) => !walk(x, z)));
  assert.deepEqual([0, 1, 2, 3, 6, 9, 40].map(jettiesFor), [0, 1, 1, 2, 3, 4, 4]);
});

test('there is a wreck to look at, in shallow water', () => {
  let found = 0;
  for (const seed of SEEDS) { const w = worldOf(seed), r = reef(w, makeRng(seed), { x: 0, z: 0 }); if (r) { found++; assert.ok(depth(w, r.x, r.z) > 1 && Math.abs(r.x) > 160); } }
  assert.ok(found >= 5, `${found}`);
});
