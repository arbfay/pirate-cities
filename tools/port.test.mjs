import assert from 'node:assert/strict';
import test from 'node:test';
import { makeRng, hash2 } from '../src/shared/random.js';
import { recipeFor, levelUpRecipe } from '../src/modules/buildings/levelRecipe.js';
import { portArchitecture } from '../src/modules/buildings/port.js';
import { constructionDetail, constructionMass } from '../src/modules/buildings/generators.js';

const capacities = ({ residents, jobs, floors }) => ({ residents, jobs, floors });
const portMaterials = new Set(['planks', 'limewash', 'stone', 'thatch', 'shakes', 'terracotta', 'timber', 'fabric', 'barrel', 'iron', 'lamp', 'sign', 'net']);
const roofs = new Set(['thatch', 'shakes', 'terracotta']);
for (const type of ['res-low', 'res-high', 'com-low', 'com-high', 'ind', 'office']) {
  test(`${type} keeps the original seeded capacities and uses port materials`, () => {
    for (const seed of [17, 1337, 831337]) {
      const lot = { w: seed === 17 ? 8 : 24, d: seed === 17 ? 8 : 32, avenue: seed === 1337 };
      let prev = { residents: 0, jobs: 0, floors: 0 };
      for (let level = 1; level <= 5; level++) {
        const b = { type, seed, level };
        const choose = (env) => level === 1 ? { recipe: recipeFor(b, lot, 0, env), variant: 0 }
          : levelUpRecipe(b, lot, prev, env);
        const original = choose({}), roll = choose({ capacityOnly: true });
        assert.equal(roll.variant, original.variant);
        assert.deepEqual(capacities(roll.recipe), capacities(original.recipe));
        prev = capacities(roll.recipe);
        const port = portArchitecture(b, lot, roll.recipe, makeRng(hash2(seed, level)));
        assert.equal(port.residents, prev.residents);
        assert.equal(port.jobs, prev.jobs);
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
