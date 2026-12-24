import assert from 'node:assert/strict';
import test from 'node:test';
import { landOf } from '../src/modules/terrain/Land.js';
import { COLS, DEEP, WIDE, pickSite } from '../src/demo/site.js';

const SEEDS = [1, 7, 21, 42, 1337, 831337];

test('the demo port finds level ground by deep water on every map', () => {
  for (const seed of SEEDS) {
    const land = landOf(seed), site = pickSite(land);
    assert.ok(site.level > 0.8, `seed ${seed}: ${site.level} level`);
    assert.ok(site.wet < 0.02, `seed ${seed}: ${site.wet} under water`);
    assert.ok(site.deep > 0.7, `seed ${seed}: ${site.deep} deep enough for ships`);
    for (const u of COLS) for (const row of site.rows) {
      const p = site.L(u, row(u));
      assert.ok(land.dry(p.x, p.z), `seed ${seed}: a street corner in the water`);
      assert.ok(row(u) > -DEEP && Math.abs(u) < WIDE);
    }
  }
});

test('its frame turns there and back, with the sea on the far side of the front street', () => {
  const land = landOf(42), site = pickSite(land), p = site.L(120, -80), back = site.toLocal(p.x, p.z);
  assert.ok(Math.abs(back.u - 120) < 1e-6 && Math.abs(back.v + 80) < 1e-6);
  const out = site.L(0, site.shore(0) + 60);
  assert.ok(land.height(out.x, out.z) < land.waterLevel);
});

test('lanes lead out of town to land worth working, over ground a cart can cross', () => {
  let found = 0;
  for (const seed of SEEDS) {
    const land = landOf(seed), site = pickSite(land);
    assert.ok(site.lanes.length >= 2, `seed ${seed}: ${site.lanes.length} lanes`);
    for (const { kind, way } of site.lanes) {
      found |= { soil: 1, woods: 2, stone: 4, ore: 4 }[kind];
      for (let i = 0; i < way.length; i++) {
        assert.ok(land.dry(way[i].x, way[i].z), `seed ${seed}: the ${kind} lane gets wet feet`);
        if (i) assert.ok(Math.abs(land.height(way[i].x, way[i].z) - land.height(way[i - 1].x, way[i - 1].z)) < 1.6);
      }
    }
  }
  assert.equal(found, 7);
});
