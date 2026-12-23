/**
 * props — what lies about in a pirate haven: lantern posts, nets on racks, handcarts, palisades, a pillory,
 * anchors, sacks and boats hauled up the beach. The heavy hero pieces (casks, crates,
 * cannon, chests) are scanned CC0 models; see MODELS in PropAssets.
 *
 * Same conventions as PropGeometry: origin on the ground, +Y up, +Z faces the road, one merged
 * BufferGeometry per material key. Timber UVs are in metres so the plank scan keeps its scale.
 */
import * as THREE from 'three';
import { makeRng } from '../../shared/random.js';
import { makeFlagGeometry } from '../../shared/flag.js';
import { Parts, at, cyl } from './PropGeometry.js';

const GRAIN = 1.5;   // metres of timber per repeat of the plank scan
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A sawn timber whose grain runs along its longest side. */
export function timber(w, h, d, seed = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, spans = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i, u = uv.getX(k) * spans[f][0], v = uv.getY(k) * spans[f][1];
    const along = spans[f][0] > spans[f][1];
    uv.setXY(k, (along ? v : u) / GRAIN + seed * 0.37, (along ? u : v) / GRAIN + seed * 0.61);
  }
  return g;
}
/** A round pole between two points. */
export function pole(a, b, r0, r1 = r0, seg = 6) {
  const dir = b.clone().sub(a), len = dir.length();
  const g = cyl(r1, r0, len, seg);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.4 + a.x * 0.31, uv.getY(i) * len / GRAIN + a.z * 0.17);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}
function ring(r, tube, seg = 12, sides = 5) { return new THREE.TorusGeometry(r, tube, sides, seg).rotateX(Math.PI / 2); }

/** Leaning post with an arm over the walk. The lantern itself is a scanned model hung at LANTERN_AT. */
export const LANTERN_AT = { x: 0, y: 1.86, z: 0.62, scale: 1.75 };
export function makeLanternPost() {
  const P = new Parts();
  P.add('wood', pole(V(0.03, -0.2, -0.04), V(-0.02, 2.95, 0.03), 0.095, 0.075, 7));
  P.add('wood', pole(V(0, 2.72, -0.16), V(0, 2.84, 0.80), 0.045, 0.036, 5));
  P.add('wood', pole(V(0, 2.22, 0.02), V(0, 2.78, 0.46), 0.034, 0.03, 5));
  P.add('rope', at(ring(0.10, 0.018, 8, 4), 0, 2.70, 0));
  P.add('rope', at(ring(0.10, 0.018, 8, 4), 0, 2.74, 0));
  P.add('iron', pole(V(0, 2.62, 0.62), V(0, 2.80, 0.62), 0.012));
  P.add('lamp_glow', at(cyl(0.05, 0.06, 0.20, 6), LANTERN_AT.x, LANTERN_AT.y + 0.32, LANTERN_AT.z));
  return P.finish();
}

/** Iron cresset on a pole: pitch-pine burning on the foreshore. */
export function makeTorch() {
  const P = new Parts();
  P.add('wood', pole(V(0, -0.3, 0), V(0.05, 1.95, 0.02), 0.075, 0.06, 6));
  P.add('iron', at(cyl(0.21, 0.10, 0.30, 8, true), 0.05, 2.06, 0.02));
  P.add('iron', at(ring(0.215, 0.016, 10, 4), 0.05, 2.20, 0.02));
  for (const [r, h, y, a] of [[0.13, 0.50, 2.38, 0], [0.09, 0.36, 2.30, 1.1]]) P.add('fire_night', at(new THREE.ConeGeometry(r, h, 6, 3, true), 0.05 + 0.04 * a, y, 0.02 - 0.03 * a, a));
  return P.finish();
}

/** A ship's plank across two sawn logs. */
export function makePlankBench() {
  const P = new Parts();
  for (const s of [-1, 1]) P.add('wood', at(cyl(0.17, 0.19, 0.42, 9), s * 0.62, 0.21, 0));
  P.add('wood', at(timber(1.75, 0.07, 0.40, 2), 0, 0.455, 0, 0, 0, 0.012));
  return P.finish();
}

/** One metre of duckboard: odd planks thrown down so you can reach the door without losing a boot. */
export function makeDuckboard() {
  const P = new Parts(), rng = makeRng(77);
  for (let i = 0; i < 4; i++) P.add('wood', at(timber(0.96 + rng() * 0.22, 0.05, 0.21, i), (rng() - 0.5) * 0.10, 0.03 + rng() * 0.015, -0.375 + i * 0.25, (rng() - 0.5) * 0.10));
  return P.finish();
}

/** Uneven driftwood palisade, 2 m of it: the haven's garden fence. */
export function makeDriftFence(seed = 5, tall = false) {
  const rng = makeRng(seed), P = new Parts(), n = tall ? 11 : 9;
  for (let i = 0; i < n; i++) {
    const h = (tall ? 1.75 : 0.92) + rng() * (tall ? 0.45 : 0.42), x = (i + 0.5) / n * 2 - 1;
    const g = timber(2 / n - 0.035 + rng() * 0.02, h, 0.045, i + seed);
    P.add('wood', at(g, x, h / 2 - 0.08, (rng() - 0.5) * 0.03, 0, 0, (rng() - 0.5) * 0.10));
  }
  for (const y of tall ? [0.5, 1.35] : [0.36, 0.78]) P.add('wood', at(pole(V(-1.02, 0, 0), V(1.02, (rng() - 0.5) * 0.06, 0), 0.034, 0.028, 5), 0, y, -0.055));
  P.add('wood', pole(V(-1, -0.2, -0.05), V(-0.98, tall ? 1.95 : 1.15, -0.05), 0.06, 0.05, 6));
  return P.finish();
}

/** Nets drying on an A-frame, cork floats and all. */
export function makeNetRack() {
  const P = new Parts();
  for (const s of [-1, 1]) {
    P.add('wood', pole(V(s * 1.55, -0.1, 0.55), V(s * 1.45, 2.15, -0.04), 0.05, 0.04, 5));
    P.add('wood', pole(V(s * 1.55, -0.1, -0.55), V(s * 1.45, 2.15, 0.04), 0.05, 0.04, 5));
  }
  P.add('wood', pole(V(-1.85, 2.05, 0), V(1.85, 2.05, 0), 0.045, 0.04, 5));
  for (const s of [-1, 1]) {
    const g = new THREE.PlaneGeometry(2.9, 1.75, 10, 4), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / 2.9, v = 0.5 - p.getY(i) / 1.75;   // v runs down the drape
      p.setXYZ(i, p.getX(i), 2.06 - v * 1.72 - 0.10 * v * Math.sin(u * 14), s * (0.05 + v * 0.50 + 0.07 * v * Math.sin(u * 19)));
      uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * 4);
    }
    g.computeVertexNormals();
    P.add('net', g);
  }
  for (let i = 0; i < 6; i++) P.add('cork', at(cyl(0.05, 0.05, 0.07, 6), -1.2 + i * 0.48, 0.34, 0.58, 0, Math.PI / 2));
  return P.finish();
}

/** Split fish on lines under a pole frame. */
export function makeFishRack() {
  const P = new Parts(), rng = makeRng(31);
  for (const x of [-1.2, 1.2]) for (const z of [-0.45, 0.45]) P.add('wood', pole(V(x, -0.1, z), V(x * 0.96, 1.85, z), 0.045, 0.036, 5));
  for (const z of [-0.45, 0, 0.45]) {
    P.add('wood', pole(V(-1.35, 1.78, z), V(1.35, 1.78, z), 0.026, 0.024, 4));
    for (let i = 0; i < 9; i++) P.add('fish', at(new THREE.ConeGeometry(0.07, 0.40, 4, 1), -1.08 + i * 0.27 + rng() * 0.04, 1.55, z, rng() * 0.8, Math.PI));
  }
  for (const x of [-1.2, 1.2]) P.add('wood', pole(V(x, 1.72, -0.55), V(x, 1.72, 0.55), 0.03, 0.03, 4));
  return P.finish();
}

function wheel(P, r, x, y, z) {
  P.add('wood', at(new THREE.TorusGeometry(r - 0.035, 0.04, 5, 16), x, y, z, Math.PI / 2));
  P.add('iron', at(new THREE.TorusGeometry(r, 0.014, 4, 16), x, y, z, Math.PI / 2));
  P.add('wood', at(cyl(0.07, 0.07, 0.16, 8), x, y, z, 0, 0, Math.PI / 2));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI;
    P.add('wood', pole(V(x, y + Math.cos(a) * (r - 0.05), z + Math.sin(a) * (r - 0.05)), V(x, y - Math.cos(a) * (r - 0.05), z - Math.sin(a) * (r - 0.05)), 0.02, 0.02, 4));
  }
}
function sack(P, x, y, z, s, a) {
  const g = new THREE.SphereGeometry(0.30, 8, 6).scale(1.0 * s, 0.72 * s, 0.78 * s);
  P.add('sack', at(g, x, y + 0.20 * s, z, a));
  P.add('sack', at(new THREE.ConeGeometry(0.09 * s, 0.16 * s, 6), x + Math.cos(a) * 0.30 * s, y + 0.27 * s, z - Math.sin(a) * 0.30 * s, a, 0, -1.2));
}

/** Two-wheeled barrow with a load of flour nobody paid duty on. */
export function makeHandcart() {
  const P = new Parts();
  for (let i = 0; i < 5; i++) P.add('wood', at(timber(0.20, 0.05, 1.7, i), -0.42 + i * 0.21, 0.72, 0));
  for (const s of [-1, 1]) {
    P.add('wood', at(timber(0.05, 0.30, 1.7, 7 + s), s * 0.54, 0.88, 0));
    P.add('wood', pole(V(s * 0.40, 0.70, 0.8), V(s * 0.34, 0.62, 2.0), 0.035, 0.03, 5));
    P.add('wood', pole(V(s * 0.36, 0.68, 0.95), V(s * 0.36, 0, 1.02), 0.03, 0.03, 4));
    wheel(P, 0.50, s * 0.66, 0.50, -0.10);
  }
  P.add('iron', at(cyl(0.03, 0.03, 1.35, 5), 0, 0.50, -0.10, 0, 0, Math.PI / 2));
  sack(P, -0.2, 0.74, -0.45, 1.0, 0.4); sack(P, 0.22, 0.74, -0.30, 0.95, 2.2); sack(P, 0.0, 0.74, 0.30, 1.05, 1.2); sack(P, 0.05, 1.05, -0.20, 0.9, 2.8);
  return P.finish();
}
export function makeSacks() {
  const P = new Parts();
  sack(P, -0.42, 0, 0, 1.15, 0.2); sack(P, 0.20, 0, 0.12, 1.2, 1.9); sack(P, -0.08, 0, -0.42, 1.1, 1.1); sack(P, -0.10, 0.36, -0.05, 1.05, 2.6);
  return P.finish();
}

/** Bower anchor leaning on its stock. */
export function makeAnchor() {
  const P = new Parts(), G = [];
  G.push(pole(V(0, 0.12, 0), V(0, 1.85, 0), 0.07, 0.055, 7));
  for (const s of [-1, 1]) {
    let p = V(0, 0.10, 0);
    for (let i = 1; i <= 4; i++) { const a = (i / 4) * 1.15, q = V(s * Math.sin(a) * 0.78, 0.88 - Math.cos(a) * 0.78, 0); G.push(pole(p, q, 0.075 - i * 0.008, 0.067 - i * 0.008, 6)); p = q; }
    G.push(at(new THREE.ConeGeometry(0.16, 0.30, 3, 1), p.x - s * 0.02, p.y + 0.02, 0, 0, 0, s * -0.55));
  }
  G.push(at(new THREE.TorusGeometry(0.13, 0.022, 5, 12), 0, 1.98, 0));
  for (const g of G) P.add('iron', g);
  P.add('wood', at(timber(0.15, 0.15, 1.5, 3), 0, 1.62, 0));
  const out = P.finish();
  for (const g of Object.values(out)) { g.rotateX(-0.42); g.translate(0, 0.02, 0.35); g.computeBoundingSphere(); }
  return out;
}

export function makeRopeCoil() {
  const P = new Parts();
  for (let i = 0; i < 4; i++) P.add('rope', at(ring(0.36 - (i % 2) * 0.035, 0.045, 14, 5), 0.01 * i, 0.045 + i * 0.075, 0));
  P.add('rope', pole(V(0.34, 0.05, 0), V(0.95, 0.03, 0.42), 0.04, 0.035, 5));
  return P.finish();
}
export function makeShot() {
  const P = new Parts();
  for (const [n, y] of [[3, 0.09], [2, 0.235], [1, 0.38]]) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    P.add('iron', at(new THREE.IcosahedronGeometry(0.095, 1), (i - (n - 1) / 2) * 0.19, y, (j - (n - 1) / 2) * 0.19));
  }
  return P.finish();
}

/** Jolly-boat hauled up the shingle, oars shipped. Clinker hull lofted from ribs. */
export function makeRowboat() {
  const P = new Parts(), L = 4.4, N = 10, M = 6;
  const hull = (t, j, inset) => {
    const u = t * 2 - 1, beam = 0.80 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), t < 0.5 ? 4.5 : 2.6)), 0.6) + (t < 0.5 ? 0.10 : 0.015);
    const a = (j / M) * Math.PI, sheer = 0.72 + 0.26 * u * u + (u > 0 ? 0.10 * u : 0);
    const keel = 0.10 + 0.34 * Math.pow(Math.max(0, u), 4);
    return V(Math.cos(a) * (beam - inset), keel + (sheer - keel) * (1 - Math.pow(Math.sin(a), 0.75)) + inset * 0.6, u * L / 2);
  };
  for (const inset of [0, 0.045]) {
    const pos = [], uv = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const a = hull(i / N, j, inset), b = hull((i + 1) / N, j, inset), c = hull((i + 1) / N, j + 1, inset), d = hull(i / N, j + 1, inset);
      const tri = inset ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
      const T = inset ? [[0, 0], [1, 1], [0, 1], [0, 0], [1, 0], [1, 1]] : [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]];
      tri.forEach((p, k) => { pos.push(p.x, p.y, p.z); uv.push((j + T[k][0]) / M * 1.3, (i + T[k][1]) / N * L / GRAIN); });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    P.add(inset ? 'wood' : 'paint', g);
  }
  for (const z of [-1.1, 0.1, 1.1]) P.add('wood', at(timber(1.45 - Math.abs(z) * 0.18, 0.05, 0.26, z), 0, 0.60, z));
  for (const s of [-1, 1]) P.add('wood', pole(V(s * 0.30, 0.66, -1.9), V(s * 0.22, 0.78, 1.7), 0.03, 0.026, 5));
  const out = P.finish();
  for (const g of Object.values(out)) { g.rotateZ(0.16); g.translate(0, -0.05, 0); g.computeBoundingSphere(); }
  return out;
}

/** Cask and gun as they need to look from across the square. */
export function makeFarBarrel({ x: d, y: h }) {
  const P = new Parts(), r = d / 2;
  for (const [y, a, b] of [[0.25, 0.80, 1], [0.75, 1, 0.80]]) P.add('wood', at(cyl(r * a, r * b, h / 2, 9), 0, h * y, 0, 0, y < 0.5 ? Math.PI : 0));
  for (const [y, k] of [[0.10, 0.88], [0.33, 0.98], [0.67, 0.98], [0.90, 0.88]]) P.add('iron', at(cyl(r * k + 0.012, r * k + 0.012, 0.05, 9, true), 0, h * y, 0));
  return P.finish();
}
export function makeFarCannon() {
  const P = new Parts();
  P.add('iron', at(cyl(0.10, 0.17, 1.95, 8), 0, 0.56, 0.18, 0, Math.PI / 2));
  P.add('iron', at(cyl(0.13, 0.12, 0.16, 8), 0, 0.56, 1.10, 0, Math.PI / 2));
  for (const s of [-1, 1]) {
    P.add('wood', at(timber(0.12, 0.34, 1.35), s * 0.24, 0.36, -0.25));
    for (const z of [-0.72, 0.18]) P.add('wood', at(cyl(0.17, 0.17, 0.10, 8), s * 0.40, 0.17, z, 0, 0, Math.PI / 2));
  }
  return P.finish();
}

/** Market stall: a plank counter under a sagging sail awning, heaped with whatever came ashore. */
export function makeStall() {
  const P = new Parts(), rng = makeRng(19);
  const Y = { f: 1.95, b: 2.45 };
  for (const s of [-1, 1]) {
    P.add('wood', pole(V(s * 1.35, -0.2, 0.85), V(s * 1.35, Y.f + 0.08, 0.85), 0.045, 0.038, 5));
    P.add('wood', pole(V(s * 1.35, -0.2, -0.85), V(s * 1.35, Y.b + 0.08, -0.85), 0.05, 0.04, 5));
  }
  for (let i = 0; i < 3; i++) P.add('wood', at(timber(2.6, 0.05, 0.27, i), 0, 0.88 - i * 0.012, 0.62 - i * 0.28));
  for (const x of [-1.1, 1.1]) P.add('wood', at(timber(0.09, 0.86, 0.7, x), x, 0.43, 0.36));
  const g = new THREE.PlaneGeometry(3.1, 2.3, 8, 5).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / 1.55, v = (p.getZ(i) + 1.15) / 2.3;
    const drop = v > 0.85 ? (v - 0.85) * 1.6 : 0;
    p.setY(i, Y.b + (Y.f - Y.b) * v - 0.20 * (1 - u * u) * Math.sin(Math.PI * v) - drop + (rng() - 0.5) * 0.02);
  }
  g.computeVertexNormals();
  P.add('canvas', g);
  for (let i = 0; i < 3; i++) P.add('cork', at(cyl(0.24, 0.18, 0.15, 9), -0.85 + i * 0.82, 0.98, 0.42 + (i % 2) * 0.12));
  for (let i = 0; i < 24; i++) {
    const b = i % 3, a = rng() * 6.28, r = rng() * 0.15;
    P.add(b === 1 ? 'fruit_b' : 'fruit_a', at(new THREE.IcosahedronGeometry(0.068, 0), -0.85 + b * 0.82 + Math.cos(a) * r, 1.07 + (0.15 - r) * 0.5, 0.42 + (b % 2) * 0.12 + Math.sin(a) * r));
  }
  return P.finish();
}

/** Pillory on its little stage. */
export function makePillory() {
  const P = new Parts();
  for (let i = 0; i < 6; i++) P.add('wood', at(timber(0.29, 0.08, 1.5, i), -0.75 + i * 0.30, 0.34, 0));
  for (const x of [-0.8, 0.8]) for (const z of [-0.6, 0.6]) P.add('wood', at(timber(0.12, 0.34, 0.12, 1), x, 0.15, z));
  for (const s of [-1, 1]) P.add('wood', at(timber(0.15, 1.75, 0.15, s + 2), s * 0.72, 1.20, 0));
  P.add('wood', at(timber(1.62, 0.22, 0.09, 5), 0, 1.62, 0));
  P.add('wood', at(timber(1.62, 0.22, 0.09, 6), 0, 1.86, 0));
  for (const [x, r] of [[0, 0.10], [-0.42, 0.055], [0.42, 0.055]]) P.add('iron', at(cyl(r, r, 0.10, 10), x, 1.74, 0, 0, Math.PI / 2));
  return P.finish();
}

/** Iron pot over a driftwood fire. */
export function makeCookfire() {
  const P = new Parts(), rng = makeRng(9);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; P.add('stone', at(new THREE.DodecahedronGeometry(0.13 + rng() * 0.05), Math.cos(a) * 0.55, 0.05, Math.sin(a) * 0.55, a)); }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.283 + 0.5; P.add('wood', pole(V(Math.cos(a) * 0.75, -0.05, Math.sin(a) * 0.75), V(0, 1.65, 0), 0.035, 0.028, 5)); P.add('wood', pole(V(Math.cos(a) * 0.45, 0.07, Math.sin(a) * 0.45), V(-Math.cos(a) * 0.1, 0.14, -Math.sin(a) * 0.1), 0.05, 0.04, 5)); }
  P.add('iron', at(new THREE.SphereGeometry(0.25, 10, 6, 0, 6.2832, 1.1, 2.05), 0, 0.74, 0));
  P.add('iron', at(ring(0.225, 0.018, 12, 4), 0, 0.85, 0));
  P.add('iron', pole(V(0, 0.9, 0), V(0, 1.6, 0), 0.01));
  for (const [r, h, x, z] of [[0.17, 0.46, 0, 0], [0.11, 0.32, 0.13, 0.08], [0.10, 0.30, -0.12, 0.05]]) P.add('fire', at(new THREE.ConeGeometry(r, h, 6, 3, true), x, 0.10 + h / 2, z));
  return P.finish();
}

/** Hen coop / privy: a lean-to of odd boards under a shake lid. */
export function makeCoop() {
  const P = new Parts(), rng = makeRng(13);
  for (let i = 0; i < 7; i++) for (const z of [-0.6, 0.6]) P.add('wood', at(timber(0.23, 1.25 + rng() * 0.08, 0.04, i), -0.72 + i * 0.24, 0.66, z));
  for (let i = 0; i < 5; i++) for (const x of [-0.84, 0.84]) P.add('wood', at(timber(0.04, 1.28, 0.23, i), x, 0.66, -0.5 + i * 0.25));
  P.add('iron', at(timber(0.42, 0.62, 0.03), -0.18, 0.42, 0.63));
  for (const s of [-1, 1]) P.add('wood', at(timber(1.95, 0.05, 0.92, s), 0, 1.50, s * 0.38, 0, s * 0.62));
  return P.finish();
}

/** Spare spars and planks, chocked. */
export function makeTimberStack() {
  const P = new Parts(), rng = makeRng(3);
  for (const z of [-1.3, 1.3]) P.add('wood', at(timber(1.5, 0.14, 0.16, z), 0, 0.07, z));
  for (let r = 0; r < 3; r++) for (let i = 0; i < 5 - r; i++) P.add('wood', pole(V((i - (4 - r) / 2) * 0.28, 0.27 + r * 0.24, -1.9 - rng() * 0.3), V((i - (4 - r) / 2) * 0.28, 0.27 + r * 0.24, 1.9 + rng() * 0.3), 0.135, 0.115, 7));
  return P.finish();
}

/** Fingerpost at a crossroads. The skull is a warning, or possibly an advertisement. */
export function makeFingerpost() {
  const P = new Parts();
  P.add('wood', pole(V(0, -0.2, 0), V(0.04, 2.7, 0), 0.075, 0.06, 6));
  for (const [y, a, w, s] of [[2.25, 0.5, 1.1, 1], [1.95, -0.9, 0.95, 2], [1.66, 2.2, 1.0, 3]]) {
    P.add('wood', at(timber(w, 0.22, 0.045, s).translate(w * 0.42, 0, 0.06), 0.02, y, 0, a, 0, 0));
  }
  P.add('bone', at(new THREE.SphereGeometry(0.14, 9, 7), 0.04, 2.84, 0));
  P.add('bone', at(new THREE.BoxGeometry(0.15, 0.10, 0.14), 0.04, 2.72, 0.045));
  for (const s of [-1, 1]) P.add('iron', at(new THREE.SphereGeometry(0.036, 6, 4), 0.04 + s * 0.052, 2.84, 0.118));
  return P.finish();
}

/** A farmhand's hut: planks on short posts under a steep reed roof, one door, a lean-to for the tools. */
export function makeFieldHut() {
  const P = new Parts(), rng = makeRng(61), w = 4.4, d = 3.4, h = 2.1;
  for (const x of [-1, 1]) for (const z of [-1, 1]) P.add('wood', pole(V(x * w / 2, -0.4, z * d / 2), V(x * w / 2, h + 0.1, z * d / 2), 0.10, 0.09, 6));
  for (let i = 0; i < 6; i++) {
    const y = 0.24 + i * 0.34, t = 0.31;
    P.add('wood', at(timber(w, t, 0.06, i), 0, y, -d / 2, 0, 0, (rng() - 0.5) * 0.012));
    for (const s of [-1, 1]) P.add('wood', at(timber(0.06, t, d, i + 9), s * w / 2, y, 0));
    for (const s of [-1, 1]) P.add('wood', at(timber(w / 2 - 0.55, t, 0.06, i + 5), s * (w / 4 + 0.275), y, d / 2));
  }
  P.add('wood', at(timber(1.0, 1.95, 0.05, 4), 0.42, 1.0, d / 2 + 0.36, 0.9));
  P.add('wood', at(timber(1.3, 0.14, 0.12, 2), 0, 2.02, d / 2));
  for (const s of [-1, 1]) P.add('thatch', at(timber(w + 1.0, 0.18, 2.75, s), 0, h + 0.78, s * 1.06, 0, s * 0.72));
  P.add('thatch', at(cyl(0.17, 0.17, w + 1.05, 7), 0, h + 1.62, 0, 0, 0, Math.PI / 2));
  for (const s of [-1, 1]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([s * w / 2, h, -d / 2, s * w / 2, h, d / 2, s * w / 2, h + 1.5, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 1, 1], 2)); g.setIndex(s > 0 ? [0, 2, 1] : [0, 1, 2]); g.computeVertexNormals(); P.add('wood', g); }
  return P.finish();
}

/** Tobacco hangs to dry under a long reed roof on poles, open to the wind on every side. */
export function makeDryingShed() {
  const P = new Parts(), rng = makeRng(83), w = 7.6, d = 4.4, h = 2.5;
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) P.add('wood', pole(V(-w / 2 + i * w / 3, -0.4, s * d / 2), V(-w / 2 + i * w / 3, h, s * d / 2), 0.11, 0.09, 6));
  for (const s of [-1, 1]) P.add('wood', pole(V(-w / 2 - 0.4, h, s * d / 2), V(w / 2 + 0.4, h, s * d / 2), 0.085, 0.08, 5));
  for (const y of [1.55, 2.4]) for (let i = 0; i < 5; i++) P.add('wood', pole(V(-w / 2 + 0.5 + i * (w - 1) / 4, y, -d / 2), V(-w / 2 + 0.5 + i * (w - 1) / 4, y, d / 2), 0.035, 0.03, 4));
  for (const y of [1.55, 2.4]) for (let i = 0; i < 5; i++) for (let k = 0; k < 6; k++) {
    const g = new THREE.ConeGeometry(0.20 + rng() * 0.05, 0.80, 5, 1, true);
    P.add('leaf_dry', at(g, -w / 2 + 0.5 + i * (w - 1) / 4 + (rng() - 0.5) * 0.08, y - 0.42, -d / 2 + 0.45 + k * (d - 0.9) / 5, rng() * 3));
  }
  for (const s of [-1, 1]) P.add('thatch', at(timber(w + 1.3, 0.2, 3.2, s), 0, h + 0.72, s * 1.32, 0, s * 0.56));
  P.add('thatch', at(cyl(0.18, 0.18, w + 1.35, 7), 0, h + 1.5, 0, 0, 0, Math.PI / 2));
  return P.finish();
}

/** Somebody's old coat on a cross, with a hat. The parrots are not taken in. */
export function makeScarecrow() {
  const P = new Parts();
  P.add('wood', pole(V(0, -0.3, 0), V(0.05, 2.25, 0), 0.05, 0.04, 5));
  P.add('wood', pole(V(-0.85, 1.62, 0), V(0.88, 1.70, 0), 0.035, 0.03, 5));
  P.add('sack', at(cyl(0.20, 0.34, 0.95, 7), 0.02, 1.24, 0));
  for (const s of [-1, 1]) P.add('sack', at(cyl(0.10, 0.13, 0.70, 6), s * 0.46, 1.62, 0, 0, 0, Math.PI / 2 + s * 0.05));
  P.add('thatch', at(new THREE.SphereGeometry(0.17, 8, 6), 0.05, 2.02, 0));
  P.add('leaf_dry', at(cyl(0.36, 0.38, 0.04, 10), 0.05, 2.15, 0));
  P.add('leaf_dry', at(cyl(0.13, 0.17, 0.20, 8), 0.05, 2.25, 0));
  return P.finish();
}

/** Tall pole flying the black flag. The cloth is a rippled sheet with the emblem in its texture. */
export function makeBlackFlag() {
  const P = new Parts();
  P.add('wood', pole(V(0, -0.4, 0), V(0, 8.2, 0), 0.11, 0.06, 7));
  P.add('iron', at(new THREE.SphereGeometry(0.10, 8, 6), 0, 8.26, 0));
  P.add('jolly_roger', makeFlagGeometry().translate(0, 7.0, 0));
  return P.finish();
}

/* ----------------------------------------------------------------- textures */

export function makeNetTexture() {
  const n = 64, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.strokeStyle = '#8b7551'; g.lineWidth = 5;
  for (const s of [1, -1]) for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(i * n, s > 0 ? 0 : n); g.lineTo(i * n + n, s > 0 ? n : 0); g.stroke(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
