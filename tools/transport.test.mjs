import assert from 'node:assert/strict';
import test from 'node:test';
import { ROAD_TYPES, publicTypes } from '../src/modules/roads/RoadTypes.js';
import { ROAD_TYPES as menu } from '../src/modules/ui/catalog.js';
import { buildVehicleGeometry, VEHICLE_IDS, VEHICLE_SPECS } from '../src/modules/traffic/VehicleModels.js';
import { buildVehicle } from '../src/modules/simulation/vehicles.js';
import { makeRng } from '../src/shared/random.js';
import { readVehicles } from '../src/modules/audio/TrafficEmitters.js';
import { makeHoofbeats } from '../src/modules/audio/buffers.js';

test('the road picker and the lane graph use the same unmarked port streets', () => {
  const types = publicTypes();
  assert.deepEqual(Object.keys(types).sort(), ['avenue', 'local', 'path']);
  assert.deepEqual(Object.keys(menu).sort(), Object.keys(types).sort());
  for (const [id, def] of Object.entries(ROAD_TYPES)) {
    assert.equal(menu[id].speed, types[id].speed);
    assert.ok(def.speed <= 15);
    assert.equal(def.laneOffsets.length * 2, def.lanes);
    assert.equal(def.lines.length, 0);
    assert.ok(!def.trees && !def.lamps && !def.medianHalf);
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

test('horse traffic reaches the audio mixer and the hoofbeat loop has two distinct beats', () => {
  const list = VEHICLE_IDS.map((type, id) => ({ type, id, x: id, z: 0, speed: 3 }));
  assert.deepEqual(readVehicles({ traffic: { list } }, new Map(), 0.016).map(v => v.type), VEHICLE_IDS);
  const ctx = { createBuffer: (_, length) => {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  } };
  const samples = makeHoofbeats(ctx, makeRng(831337)).getChannelData(0);
  assert.ok(samples.every(s => Number.isFinite(s) && Math.abs(s) <= 1));
  for (const i of [0, 8000]) {
    assert.ok(samples.slice(i, i + 3000).some(s => Math.abs(s) > 0.25));
    assert.ok(samples.slice(i + 3500, i + 8000).every(s => s === 0));
  }
});
