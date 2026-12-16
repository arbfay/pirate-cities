import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Engine } from '../src/core/Engine.js';

test('empty zoning meshes keep their normal pass when paving is added later', () => {
  const scene = new THREE.Scene();
  const scan = () => Engine.prototype._scanMaterials.call({ scene, registerMaterial() {} });
  const paving = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
  scene.add(paving);
  scan();
  paving.geometry = new THREE.PlaneGeometry(4, 4);
  scan();
  assert.equal(paving.material.allowOverride, true);

  const unlit = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  unlit.geometry.deleteAttribute('normal');
  scene.add(unlit);
  scan();
  assert.equal(unlit.material.allowOverride, false);
});
