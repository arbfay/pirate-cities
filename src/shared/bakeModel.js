/**
 * Flatten a loaded glTF into one float BufferGeometry per material, origin on the ground under the model.
 * The repo's GLBs are stored quantised (KHR_mesh_quantization), and applying a matrix to 16-bit normalised
 * attributes clips them, so every attribute is widened to float first.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function floatAttribute(a) {
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
  return new THREE.BufferAttribute(out, a.itemSize);
}

/**
 * @param {THREE.Object3D} scene glTF scene (left untouched)
 * @param {{scale?:number, yaw?:number, centre?:boolean, ground?:boolean, only?:(o:THREE.Object3D)=>boolean}} [opts]
 * @returns {{parts:{geometry:THREE.BufferGeometry, material:THREE.Material}[], size:THREE.Vector3}}
 */
export function bakeModel(scene, { scale = 1, yaw = 0, centre = true, ground = true, only = null } = {}) {
  scene.updateWorldMatrix(true, true);
  const byMat = new Map(), box = new THREE.Box3();
  const turn = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale));
  scene.traverse((o) => {
    if (!o.isMesh || (only && !only(o))) return;
    const src = o.geometry, g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) if (src.attributes[k]) g.setAttribute(k, floatAttribute(src.attributes[k]));
    if (src.index) g.setIndex(src.index.clone());
    g.applyMatrix4(o.matrixWorld).applyMatrix4(turn);
    g.computeBoundingBox();
    box.union(g.boundingBox);
    const list = byMat.get(o.material) || [];
    list.push(g);
    byMat.set(o.material, list);
  });
  const c = box.getCenter(new THREE.Vector3());
  const parts = [...byMat].map(([material, geos]) => {
    const geometry = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    geometry.translate(centre ? -c.x : 0, ground ? -box.min.y : 0, centre ? -c.z : 0);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return { geometry, material };
  });
  return { parts, size: box.getSize(new THREE.Vector3()) };
}
