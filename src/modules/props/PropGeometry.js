/**
 * props — shared geometry helpers, broadleaf trees, shrubs and the lamp halo billboard.
 *
 * Local space convention: origin sits on the ground under the object, +Y up, +Z is the
 * "facing" direction (toward the road for street furniture, the nose for vehicles).
 * Every builder returns { matKey: BufferGeometry } — one merged geometry per material.
 *
 * Foliage is built the way the terrain module builds its forests: an envelope of blobs covered
 * with alpha-cut leaf *cards* carrying baked ambient occlusion in their vertex colour. Smooth
 * displaced spheres read as plastic balloons at street level; cards keep a broken silhouette,
 * let daylight through and cast dappled shadows.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SimplexNoise } from '../../shared/noise.js';
import { makeRng } from '../../shared/random.js';

const nid = (g) => (g.index ? g.toNonIndexed() : g);
const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Parts {
  constructor() { this.map = new Map(); }
  add(mat, geo) {
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(nid(geo));
    return this;
  }
  finish() {
    const out = {};
    for (const [mat, geos] of this.map) {
      const g = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      g.computeBoundingSphere();
      out[mat] = g;
    }
    return out;
  }
}

export const box = (w, h, d, seg = 1) => new THREE.BoxGeometry(w, h, d, seg, seg, seg);
export const cyl = (r0, r1, h, seg = 8, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
export const plane = (w, h) => new THREE.PlaneGeometry(w, h);
/** translate + optional rotation (yaw about Y, then pitch about X). */
export function at(g, x, y, z, ry = 0, rx = 0, rz = 0) {
  if (rz) g.rotateZ(rz);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

/** Flat white vertex colour so a geometry can be merged into a vertexColors material. */
export function white(g, shade = 1) {
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3).fill(shade);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** One foliage card: a quad of w×h at `pos`, oriented by `q`, with a forced shading normal + baked AO. */
export function card(w, h, pos, q, normal, shade) {
  const g = plane(w, h);
  g.applyQuaternion(q);
  g.translate(pos.x, pos.y, pos.z);
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, normal.x, normal.y, normal.z);
  const col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) { col[i * 3] = shade; col[i * 3 + 1] = shade; col[i * 3 + 2] = shade; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Quaternion turning the card (facing +Z) toward `dir` with a random roll. */
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v1 = new THREE.Vector3();
export function faceQuat(dir, roll) {
  _v1.copy(dir).normalize();
  _q1.setFromUnitVectors(FWD, _v1);
  _q2.setFromAxisAngle(_v1, roll);
  return _q2.clone().multiply(_q1);
}

/** Tapered trunk/branch section from `base` along `dir`, with baked AO darkening toward the base. */
function limb(r0, r1, len, seg, base, dir, shade = 0.85) {
  const g = cyl(r1, r0, len, seg);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
  g.applyQuaternion(q);
  g.translate(base.x, base.y, base.z);
  return white(g, shade);
}

/* ------------------------------------------------------------------- trees */

const TREE_SPEC = [
  // 0 — broad street tree (plane/maple): short clear trunk, wide asymmetric crown
  { trunk: 2.75, r0: 0.20, r1: 0.115, rx: 2.55, ry: 1.95, rz: 2.35, blobs: 4, sat: 3, up: 1.5, cardK: 1.95, branches: 4 },
  // 1 — narrow upright (hornbeam/ash): tall, columnar
  { trunk: 2.95, r0: 0.175, r1: 0.095, rx: 1.95, ry: 2.55, rz: 1.85, blobs: 3, sat: 3, up: 1.25, cardK: 1.75, branches: 4 },
  // 2 — small ornamental (flowering cherry): low round crown
  { trunk: 1.85, r0: 0.13, r1: 0.075, rx: 1.7, ry: 1.3, rz: 1.6, blobs: 3, sat: 3, up: 1.75, cardK: 1.7, branches: 4 },
  // 3 — conifer (spruce): short clear trunk under a stack of rings narrowing to a spire. The p4
  // critic's "every crown is the same rounded broadleaf blob" needs a silhouette that is not an
  // ellipsoid at all, so this one builds its blobs up the axis instead of around a centre.
  { trunk: 1.30, r0: 0.20, r1: 0.10, rx: 1.55, ry: 2.85, rz: 1.55, blobs: 6, sat: 0, up: 0.55, cardK: 1.45, branches: 5, cone: true },
];

/**
 * Street tree. `style` 0 broad · 1 upright · 2 small ornamental. `lod` 1 = far LOD (a third of the
 * cards, no branches). Returns { bark, leaves } (style 2 returns { bark, blossom }).
 */
export function makeTree(seed, style = 0, lod = 0) {
  const S = TREE_SPEC[style];
  const rng = makeRng(seed * 31 + 7);
  const noise = new SimplexNoise(seed);
  const leafKey = style === 2 ? 'blossom' : 'leaves';
  const P = new Parts();
  const R = (a, b) => a + rng() * (b - a);

  // --- trunk: two leaning sections so no two instances read as the same stamp
  const lean = new THREE.Vector3(R(-0.06, 0.06), 1, R(-0.06, 0.06)).normalize();
  const trunkH = S.trunk * R(0.95, 1.08);
  P.add('bark', limb(S.r0, S.r0 * 0.82, trunkH * 0.55, lod ? 4 : 7, new THREE.Vector3(0, -0.12, 0), lean, 0.62));
  const mid = lean.clone().multiplyScalar(trunkH * 0.55);
  P.add('bark', limb(S.r0 * 0.82, S.r1, trunkH * 0.5, lod ? 4 : 7, mid, lean, 0.9));

  const top = lean.clone().multiplyScalar(trunkH);
  const nb = lod ? 0 : S.branches;
  for (let i = 0; i < nb; i++) {
    const a = (i / nb) * Math.PI * 2 + R(-0.5, 0.5);
    const d = new THREE.Vector3(Math.cos(a) * 0.8, S.up * R(0.55, 0.95), Math.sin(a) * 0.8).normalize();
    const base = lean.clone().multiplyScalar(trunkH * R(0.72, 0.98));
    P.add('bark', limb(S.r1 * 0.85, S.r1 * 0.28, R(1.1, 1.9) * (style === 1 ? 1.35 : 1), 4, base, d, 0.8));
  }

  // --- crown envelope: one core blob + lobes + satellites
  const rx = S.rx * R(0.9, 1.1), ry = S.ry * R(0.92, 1.08), rz = S.rz * R(0.9, 1.1);
  const centre = top.clone().add(new THREE.Vector3(R(-0.35, 0.35), ry * 0.82, R(-0.35, 0.35)));
  const blobs = S.cone ? [] : [{ c: centre.clone(), r: Math.min(rx, ry) * 0.66 }];
  const nLobe = lod ? Math.max(1, S.blobs - 2) : S.blobs;
  if (S.cone) {
    // rings up the axis, radius falling to a point: a cone silhouette, not an ellipsoid
    const n = lod ? 4 : 7;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const rr = Math.max(0.22, Math.min(rx, rz) * (1.05 - 0.88 * t * t));
      blobs.push({
        c: top.clone().add(new THREE.Vector3(R(-0.14, 0.14), ry * (-0.72 + 1.62 * t), R(-0.14, 0.14))),
        r: rr,
      });
    }
  } else for (let i = 0; i < nLobe; i++) {
    const a = (i / nLobe) * Math.PI * 2 + R(-0.55, 0.55);
    const el = style === 1 ? R(-0.7, 0.9) : R(0.0, 0.6);
    const sp = R(0.42, 0.62);
    blobs.push({
      c: new THREE.Vector3(Math.cos(a) * Math.cos(el) * rx * sp, Math.sin(el) * ry * 0.72, Math.sin(a) * Math.cos(el) * rz * sp).add(centre),
      r: Math.min(rx, ry) * R(0.5, 0.72),
    });
  }
  const nSat = lod || S.cone ? 0 : S.sat;
  for (let i = 0; i < nSat; i++) {
    const a = R(0, Math.PI * 2), el = R(-0.4, 0.5), sp = R(0.5, 0.8);
    blobs.push({
      c: new THREE.Vector3(Math.cos(a) * Math.cos(el) * rx * sp, Math.sin(el) * ry * 0.66, Math.sin(a) * Math.cos(el) * rz * sp).add(centre),
      r: Math.min(rx, ry) * R(0.3, 0.46),
    });
  }

  // --- leaf cards over every blob, outward-facing, AO baked from height + distance from the core
  const cards = [];
  const rel = new THREE.Vector3();
  for (const b of blobs) {
    const per = Math.max(3, Math.round((lod ? 3.0 : 6.3) * (b.r / (Math.min(rx, ry) * 0.6))));
    for (let i = 0; i < per; i++) {
      const u = rng(), v = rng();
      const theta = Math.acos(1 - 1.55 * u), phi = 2 * Math.PI * v;      // biased to the upper hemisphere
      const dir = new THREE.Vector3(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
      const p = b.c.clone().addScaledVector(dir, b.r * 0.55);
      rel.subVectors(p, centre);
      const en = new THREE.Vector3(rel.x / (rx * rx), rel.y / (ry * ry), rel.z / (rz * rz)).normalize();
      const n = en.multiplyScalar(0.52).addScaledVector(dir, 0.28).add(new THREE.Vector3(0, 0.42, 0)).normalize();
      const size = b.r * S.cardK * R(0.85, 1.12) * (lod ? 1.35 : 1);
      const hF = clamp01((p.y - (centre.y - ry)) / (2 * ry));
      const oF = clamp01(rel.length() / Math.max(rx, rz));
      const nz = 0.5 + 0.5 * noise.noise3D(p.x * 0.9, p.y * 0.9, p.z * 0.9);
      const shade = 0.54 + 0.46 * (0.5 * hF + 0.36 * oF + 0.14 * nz);
      cards.push(card(size, size * R(0.86, 1.1), p, faceQuat(dir, R(0, Math.PI * 2)), n, shade));
    }
  }
  P.add(leafKey, mergeGeometries(cards, false));
  return P.finish();
}

/**
 * Garden / park shrub: a squat dome of leaf cards over two woody stems. Built from the same cards as
 * the trees so a hedge, a shrub and a street tree all catch the light the same way.
 * `style` 0 = round bushy, 1 = wider and lower.
 */
export function makeShrub(seed, style = 0) {
  const rng = makeRng(seed * 13 + 5);
  const P = new Parts();
  const R = (a, b) => a + rng() * (b - a);
  const h = style ? R(0.62, 0.82) : R(0.82, 1.05);
  const rx = style ? R(0.72, 0.92) : R(0.58, 0.74);
  const ry = h * 0.52;
  const centre = new THREE.Vector3(0, h * 0.56, 0);
  for (let i = 0; i < 2; i++) {
    const a = R(0, 6.283);
    P.add('bark', limb(0.045, 0.02, h * 0.7, 4, new THREE.Vector3(0, -0.05, 0),
      new THREE.Vector3(Math.cos(a) * 0.22, 1, Math.sin(a) * 0.22).normalize(), 0.6));
  }
  const cards = [];
  const n = style ? 11 : 10;
  for (let i = 0; i < n; i++) {
    const u = rng(), v = (i + rng() * 0.7) / n;
    const theta = Math.acos(1 - 1.5 * u), phi = 2 * Math.PI * v;
    const dir = new THREE.Vector3(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
    const p = new THREE.Vector3(dir.x * rx * 0.5, centre.y + dir.y * ry * 0.55, dir.z * rx * 0.5);
    const nrm = new THREE.Vector3(dir.x, dir.y * 0.8 + 0.5, dir.z).normalize();
    const size = R(0.78, 1.02) * (rx + ry);
    const shade = 0.58 + 0.42 * clamp01((p.y / (h || 1)) * 0.7 + 0.3);
    cards.push(card(size, size * R(0.8, 1.0), p, faceQuat(dir, R(0, 6.283)), nrm, shade));
  }
  P.add('shrub_leaf', mergeGeometries(cards, false));
  return P.finish();
}

/** Camera-facing quad used for the lamp halo (billboarded in the vertex shader). */
export function makeHaloQuad() {
  return plane(1, 1);
}
