import assert from 'node:assert/strict';
import test from 'node:test';
import { ROAD_TYPES, publicTypes } from '../src/modules/roads/RoadTypes.js';
import { ROAD_TYPES as menu } from '../src/modules/ui/catalog.js';
import { buildVehicleGeometry, VEHICLE_IDS, VEHICLE_SPECS } from '../src/modules/traffic/VehicleModels.js';
import { buildVehicle } from '../src/modules/simulation/vehicles.js';
import { makeRng } from '../src/shared/random.js';

test('the road picker and the lane graph use the same port streets', () => {
  const types = publicTypes();
  assert.deepEqual(Object.keys(types).sort(), ['avenue', 'local', 'path']);
  assert.deepEqual(Object.keys(menu).sort(), Object.keys(types).sort());
  for (const [id, def] of Object.entries(ROAD_TYPES)) {
    assert.equal(menu[id].speed, types[id].speed);
    assert.ok(def.speed <= 15);
    assert.equal(def.laneOffsets.length * 2, def.lanes);
  }
});

test('travellers fit the simulated gaps and have animated hooves at both distances', () => {
  assert.deepEqual(VEHICLE_IDS, ['horse', 'coach', 'chariot']);
  for (const type of VEHICLE_IDS) {
    const spec = VEHICLE_SPECS[type];
    for (const lod of [0, 1]) {
      const geo = buildVehicleGeometry(type, lod);
      const limbs = new Set(geo.attributes.aLimb.array);
      assert.ok(limbs.has(1) && limbs.has(2));
      assert.equal(limbs.has(3), type !== 'horse' && !lod);
      geo.computeBoundingBox();
      const { min, max } = geo.boundingBox;
      assert.ok(min.z >= -spec.len / 2 && max.z <= spec.len / 2);
      assert.ok(min.x >= -spec.wid / 2 - 0.05 && max.x <= spec.wid / 2 + 0.05);
      for (const attr of Object.values(geo.attributes)) assert.ok(attr.array.every(Number.isFinite));
    }
    const [{ key, geo }] = buildVehicle(type, makeRng(123));
    assert.equal(key, 'stable');
    assert.equal(geo.attributes.color.count, geo.attributes.position.count);
  }
});
