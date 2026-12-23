/**
 * What stands about where people work the land: saw pits and log piles in the woods, blocks, sheerlegs and the mouth of a
 * mine in the hills. Same conventions as PirateProps: origin on the ground, +Y up, +Z faces the street, one merged
 * geometry per material.
 */
import * as THREE from 'three';
import { makeRng } from '../../shared/random.js';
import { Parts, at, cyl } from './PropGeometry.js';
import { pole, timber } from './PirateProps.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Trunks in a heap, bark on, as they came off the sledge. */
export function makeLogPile() {
  const P = new Parts(), rng = makeRng(17);
  for (const z of [-1.2, 1.2]) P.add('wood', pole(V(-1.7, 0.09, z), V(1.7, 0.09, z), 0.10, 0.09, 6));
  const rows = [4, 3, 2];
  rows.forEach((n, r) => {
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.78, y = 0.52 + r * 0.66, l = 2.3 + rng() * 0.6, w = 0.35 + rng() * 0.05, tilt = (rng() - 0.5) * 0.08;
      P.add('log', pole(V(x - tilt, y, -l), V(x + tilt, y, l - 0.3), w, w * 0.86, 9));
      for (const [z, q] of [[-l, w], [l - 0.3, w * 0.86]]) P.add('wood', at(new THREE.CircleGeometry(q * 0.97, 9), x + (z > 0 ? tilt : -tilt), y, z + (z > 0 ? 0.012 : -0.012), z > 0 ? 0 : Math.PI));
    }
  });
  return P.finish();
}

/** A log on two trestles with a two-man saw halfway through it, sawdust underneath. */
export function makeSawPit() {
  const P = new Parts();
  for (const z of [-1.7, 1.7]) {
    for (const s of [-1, 1]) { P.add('wood', pole(V(s * 0.85, -0.1, z - 0.25), V(-s * 0.18, 1.55, z), 0.075, 0.06, 6)); P.add('wood', pole(V(s * 0.85, -0.1, z + 0.25), V(-s * 0.18, 1.55, z), 0.075, 0.06, 6)); }
    P.add('wood', at(timber(1.3, 0.12, 0.12, z), 0, 0.62, z));
  }
  P.add('log', pole(V(0, 1.52, -2.9), V(0.03, 1.50, 2.7), 0.33, 0.29, 10));
  for (const [z, r] of [[-2.91, 0.32], [2.71, 0.28]]) P.add('wood', at(new THREE.CircleGeometry(r, 10), 0, 1.51, z, z > 0 ? 0 : Math.PI));
  P.add('iron', at(timber(0.012, 1.9, 0.20), 0.04, 1.55, 0.35, 0, 0.10));
  for (const y of [0.62, 2.48]) P.add('wood', at(timber(0.62, 0.055, 0.055, y), 0.04, y, 0.35));
  P.add('wood', at(new THREE.ConeGeometry(1.0, 0.22, 9), 0.05, 0.08, 0.3));
  for (let i = 0; i < 5; i++) P.add('wood', at(timber(0.34, 0.06, 3.0, i), 1.75, 0.10 + i * 0.075, 0.1, (i % 2 - 0.5) * 0.05));
  return P.finish();
}

/** Billets of dye-wood, split and stripped to the red heart, corded for the ship. */
export function makeDyePile() {
  const P = new Parts(), rng = makeRng(29);
  for (let r = 0; r < 6; r++) for (let i = 0; i < 9; i++) {
    const x = (i - 4) * 0.215 + (r % 2) * 0.1, y = 0.13 + r * 0.185;
    P.add('dyewood', at(cyl(0.10 + rng() * 0.02, 0.09 + rng() * 0.02, 1.25 + rng() * 0.12, 6), x, y, (rng() - 0.5) * 0.1, 0, Math.PI / 2));
  }
  for (const s of [-1, 1]) P.add('wood', pole(V(s * 1.10, -0.2, 0), V(s * 1.13, 1.45, 0), 0.055, 0.045, 5));
  return P.finish();
}

/** Cut blocks, set down where the crane let go of them. */
export function makeBlockStack() {
  const P = new Parts(), rng = makeRng(41);
  for (const [x, y, z, a] of [[-0.85, 0, 0.1, 0.05], [0.35, 0, -0.1, -0.08], [1.5, 0, 0.35, 0.3], [-0.3, 0.66, 0, 0.12], [0.75, 0, 1.5, 0.9]]) {
    const w = 0.98 + rng() * 0.2, h = 0.62 + rng() * 0.06, d = 1.15 + rng() * 0.35;
    P.add('block', at(new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, a));
  }
  return P.finish();
}

/** Three spars lashed together at the top, a block and tackle, and a stone on the hook. */
export function makeSheerlegs() {
  const P = new Parts(), top = V(0, 6.2, 0);
  for (const [x, z] of [[-2.3, 1.5], [2.3, 1.5], [0, -2.7]]) P.add('wood', pole(V(x, -0.2, z), V(top.x + x * 0.04, top.y + 0.35, top.z + z * 0.04), 0.125, 0.09, 7));
  P.add('wood', at(timber(3.1, 0.12, 0.12, 2), 0, 1.75, 1.08));
  P.add('rope', at(cyl(0.16, 0.16, 0.34, 8), 0, 6.05, 0));
  P.add('wood', at(timber(0.24, 0.40, 0.20), 0, 5.62, 0));
  for (const s of [-1, 1]) P.add('rope', pole(V(s * 0.05, 5.5, 0), V(s * 0.05, 2.9, 0), 0.018, 0.018, 4));
  P.add('rope', pole(V(0.1, 5.6, 0), V(0.3, 1.85, 1.02), 0.018, 0.018, 4));
  P.add('wood', at(cyl(0.16, 0.16, 1.0, 8), 0, 1.98, 1.16, 0, 0, Math.PI / 2));
  P.add('iron', at(cyl(0.05, 0.05, 0.2, 5), 0, 2.80, 0));
  for (const s of [-1, 1]) P.add('rope', pole(V(0, 2.75, 0), V(s * 0.48, 2.12, 0), 0.02, 0.02, 4));
  P.add('block', at(new THREE.BoxGeometry(1.0, 0.66, 1.2), 0, 1.80, 0, 0.35));
  return P.finish();
}

/** The mouth of a mine: a timbered portal, spoil banked against it, a barrow way running out. */
export function makeMineHead() {
  const P = new Parts(), rng = makeRng(53);
  for (const z of [0, -0.9, -1.8]) {
    for (const s of [-1, 1]) P.add('wood', pole(V(s * 1.25, -0.4, z), V(s * 1.05, 2.45, z), 0.16, 0.14, 7));
    P.add('wood', at(timber(2.9, 0.28, 0.28, z), 0, 2.55, z));
  }
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) P.add('wood', at(timber(0.07, 0.36, 2.0, i), s * 1.18, 0.35 + i * 0.4, -0.9));
  for (let i = 0; i < 7; i++) P.add('wood', at(timber(0.38, 0.07, 2.1, i), -1.2 + i * 0.4, 2.74, -0.9));
  P.add('dark', at(new THREE.PlaneGeometry(2.3, 2.6), 0, 1.25, -1.75));
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI, s = 0.42 + rng() * 0.5, r = 1.75 + rng() * 1.0;
    P.add('block', at(new THREE.DodecahedronGeometry(s, 0), Math.cos(a) * r, Math.max(0, 2.2 * Math.sin(a) + (rng() - 0.5)), -1.0 - rng() * 1.6, rng() * 6, rng() * 6));
  }
  for (const s of [-1, 1]) P.add('wood', at(timber(0.16, 0.07, 5.2, s), s * 0.36, 0.06, 1.7));
  for (let i = 0; i < 6; i++) P.add('wood', at(timber(1.1, 0.06, 0.16, i), 0, 0.03, -0.4 + i * 0.85));
  return P.finish();
}

/** Broken ore, green where the air has got at it. */
export function makeOreHeap() {
  const P = new Parts(), rng = makeRng(67);
  for (let i = 0; i < 46; i++) {
    const a = rng() * 6.283, r = Math.sqrt(rng()) * 1.45, y = Math.max(0, 0.95 * (1 - r / 1.55)), s = 0.16 + rng() * 0.2;
    P.add(i % 3 ? 'ore' : 'block', at(new THREE.DodecahedronGeometry(s, 0), Math.cos(a) * r, y + s * 0.4, Math.sin(a) * r, rng() * 6, rng() * 6));
  }
  P.add('block', at(new THREE.ConeGeometry(1.45, 0.95, 9), 0, 0.42, 0));
  return P.finish();
}
