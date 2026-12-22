/**
 * props — ground cover geometry: grass tufts and undergrowth (four species, so grass is never one
 * flat green), ground decals (contact occlusion, night light pools, dug beds) and field stones.
 *
 * Same conventions as PropGeometry: origin on the ground under the object, +Y up, +Z facing,
 * one merged BufferGeometry per material key.
 */
import * as THREE from 'three';
import { makeRng } from '../../shared/random.js';
import { Parts, plane } from './PropGeometry.js';

/** A ground-aligned unit quad (scaled per instance). Used by every decal kind. */
export function makeGroundQuad(matKey) {
  const g = plane(1, 1);
  g.rotateX(-Math.PI / 2);
  const P = new Parts();
  P.add(matKey, g);
  return P.finish();
}

/** Card tuft of grass/undergrowth: crossed alpha planes, splayed and tilted so no two read alike. */
export function makeGrassTuft(seed, style = 0, matKey = 'tuft_a') {
  const rng = makeRng(seed * 29 + 11);
  const R = (a, b) => a + rng() * (b - a);
  const P = new Parts();
  const spec = [
    // Cards are wide and low: one instance has to cover ~1 m2 of ground, because a whole district's
    // worth of ground cover has to fit in a placement list the culling pass can walk every frame.
    { n: 3, w: [1.00, 1.45], h: [0.34, 0.50], spread: 0.26, tilt: 0.09 },   // fine lawn
    { n: 3, w: [0.85, 1.25], h: [0.55, 0.80], spread: 0.30, tilt: 0.12 },   // tall meadow
    { n: 3, w: [0.95, 1.35], h: [0.28, 0.44], spread: 0.32, tilt: 0.16 },   // dry weedy
    { n: 3, w: [0.90, 1.30], h: [0.40, 0.60], spread: 0.28, tilt: 0.11 },   // flowering
  ][style];
  for (let i = 0; i < spec.n; i++) {
    const w = R(spec.w[0], spec.w[1]), h = R(spec.h[0], spec.h[1]);
    const yaw = (i / spec.n) * Math.PI + R(-0.25, 0.25);
    const g = plane(w, h);
    g.translate(0, h * 0.5, 0);
    g.rotateZ(R(-spec.tilt, spec.tilt));
    g.rotateY(yaw);
    g.translate(R(-spec.spread, spec.spread), -0.02, R(-spec.spread, spec.spread));
    // shading normal tipped toward the sky: a blade card lit purely edge-on goes black in shadow,
    // which is what makes cheap grass cards read as flat cut-outs
    const n = new THREE.Vector3(Math.sin(yaw) * 0.42, 1, Math.cos(yaw) * 0.42).normalize();
    const na = g.attributes.normal;
    for (let k = 0; k < na.count; k++) na.setXYZ(k, n.x, n.y, n.z);
    P.add(matKey, g);
  }
  return P.finish();
}

/** Field stone: a jittered low icosahedron, half-buried. */
export function makeRock(seed) {
  const rng = makeRng(seed * 7 + 5);
  const g = new THREE.IcosahedronGeometry(0.30, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const s = 0.72 + rng() * 0.55;
    pos.setXYZ(i, pos.getX(i) * s * 1.25, Math.max(-0.06, pos.getY(i) * s * 0.62), pos.getZ(i) * s * 1.1);
  }
  g.computeVertexNormals();
  g.translate(0, 0.11, 0);
  const P = new Parts();
  P.add('stone', g);
  return P.finish();
}
