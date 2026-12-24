// Where ships lie and jetties go, on the land of real maps.
import assert from 'node:assert/strict';
import test from 'node:test';
import { landOf } from '../src/modules/terrain/Land.js';
import { along, course, jettiesFor, jettySpot, moorings, reef } from '../src/modules/harbour/places.js';
import { makeRng } from '../src/shared/random.js';

const SEEDS = [1, 7, 21, 42, 1337, 831337, 4711, 99];
const worldOf = (seed) => { const land = landOf(seed); return { half: land.half, terrain: { waterLevel: land.waterLevel, getHeight: land.height, api: { land } } }; };
const depth = (w, x, z) => w.terrain.waterLevel - w.terrain.getHeight(x, z);

test('every landing place on every map has deep water for four ships, and a way in and out', () => {
  for (const seed of SEEDS) {
    const w = worldOf(seed);
    for (const spot of w.terrain.api.land.landings()) {
      const all = moorings(w, spot);
      assert.ok(all.length >= 4, `${seed} ${spot.name}: ${all.length} moorings`);
      all.forEach((m, i) => {
        assert.ok(depth(w, m.x, m.z) > 1.4, `${seed} ${spot.name}: aground`);
        for (const o of all.slice(0, i)) assert.ok(Math.hypot(o.x - m.x, o.z - m.z) > 70, 'they would foul each other');
        for (const out of [false, true]) {
          const way = course(w, m, out);
          for (let t = 0; t <= 1; t += 0.05) { const p = along(way, t); assert.ok(depth(w, p.x, p.z) > 0.8, `${seed} ${spot.name}: a ship ${out ? 'leaving' : 'coming in'} runs aground at ${t.toFixed(2)}`); }
          // she meets her mooring along her own line, or she would jump round
          const p = along(way, out ? 0.001 : 0.999), l = Math.hypot(p.dx, p.dz), bow = (p.dx * Math.cos(m.yaw) - p.dz * Math.sin(m.yaw)) / l;
          assert.ok(bow > 0.25, `${seed}: ${bow}`);
        }
      });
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
      assert.ok(up >= 0.3 && up <= 1.9 && depth(w, j.x + dx * j.length, j.z + dz * j.length) > 0.8);
      for (const o of got) assert.ok(Math.hypot(o.x - j.x, o.z - j.z) >= 46);
      got.push(j);
    }
  }
  assert.ok(laid > asked * 0.6, `${laid} of ${asked}`);
  assert.equal(jettySpot(worldOf(7), worldOf(7).terrain.api.land.landings()[0], [], () => false), null, 'not on somebody’s ground');
  assert.deepEqual([0, 1, 2, 3, 6, 9, 40].map(jettiesFor), [0, 1, 1, 2, 3, 4, 4]);
});

test('there is a wreck to look at, in shallow water', () => {
  let found = 0;
  for (const seed of SEEDS) { const w = worldOf(seed), r = reef(w, makeRng(seed), { x: 0, z: 0 }); if (r) { found++; assert.ok(depth(w, r.x, r.z) > 1 && Math.abs(r.x) > 160); } }
  assert.ok(found >= 5, `${found}`);
});
