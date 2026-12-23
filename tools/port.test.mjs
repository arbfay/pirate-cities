import assert from 'node:assert/strict';
import test from 'node:test';
import { makeRng, hash2 } from '../src/shared/random.js';
import { recipeFor } from '../src/modules/buildings/levelRecipe.js';
import { portArchitecture } from '../src/modules/buildings/port.js';
import { constructionDetail, constructionMass } from '../src/modules/buildings/construction.js';
import { USE_IDS, capacityOf, isHome } from '../src/shared/zoneCatalog.js';

const portMaterials = new Set(['planks', 'limewash', 'stone', 'thatch', 'shakes', 'terracotta', 'timber', 'fabric', 'barrel', 'iron', 'lamp', 'sign', 'net']);
const roofs = new Set(['thatch', 'shakes', 'terracotta']);
for (const type of USE_IDS) {
  test(`${type}: houses hold what the catalogue says, more with every level, and use port materials`, () => {
    for (const seed of [17, 1337, 831337]) {
      const lot = { w: seed === 17 ? 8 : 24, d: seed === 17 ? 8 : 32, avenue: seed === 1337 }, cells = lot.w * lot.d / 64;
      let held = 0;
      for (let level = 1; level <= 5; level++) {
        const b = { type, seed, level }, recipe = recipeFor(b, lot), now = isHome(type) ? recipe.residents : recipe.jobs;
        assert.equal(recipe.residents * recipe.jobs, 0, 'people live there or work there');
        assert.ok(now >= held && now >= capacityOf(type, cells * 0.87, level) && now <= capacityOf(type, cells * 1.13, level));
        held = now;
        const port = portArchitecture(b, lot, recipe, makeRng(hash2(seed, level)));
        assert.equal(port.residents, recipe.residents);
        assert.equal(port.jobs, recipe.jobs);
        assert.ok(port.height > 0 && port.floors > 0);
        assert.ok(port.mass.some(p => roofs.has(p.mat) || p.geo === 'hull'));      // an upturned boat counts
        for (const s of port.stacks) assert.ok([s.x, s.y, s.z].every(Number.isFinite) && s.y > 0 && s.y <= port.height + 0.01);
        for (const p of [...port.mass, ...port.detail, ...constructionMass(port, 0.5), ...constructionDetail(b, port, 0.5, makeRng(seed))]) {
          assert.ok(portMaterials.has(p.mat), p.mat);
          assert.ok([p.x, p.y, p.z, p.w, p.h, p.d].every(Number.isFinite));
          assert.ok(p.w > 0 && p.h > 0 && p.d > 0);
        }
      }
    }
  });
}
