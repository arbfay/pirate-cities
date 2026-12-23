/**
 * Coconut palm, shared by the terrain's forests and the props module: geometry builder plus the two canvas
 * textures it needs. A curved, ringed trunk and a crown of arching fronds, each a folded strip of alpha
 * card. Vertex colours carry the crown's own shade.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './random.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

function tint(g, shade) {
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(shade), 3));
  return g;
}

/** @returns {{trunk:THREE.BufferGeometry, foliage:THREE.BufferGeometry, height:number, width:number}} */
export function buildPalm(rng, { tall = 7.5, lean = 0.7 + rng() * 1.8, lod = 0 } = {}) {
  const turn = rng() * 6.283, N = lod ? 4 : 8;
  const spine = (t) => V(Math.cos(turn) * lean * Math.pow(t, 1.8), tall * t, Math.sin(turn) * lean * Math.pow(t, 1.8));
  const radius = (t) => 0.115 + 0.13 * Math.pow(1 - t, 5) + 0.05 * (1 - t);
  const wood = [], leaves = [];
  for (let i = 0; i < N; i++) {
    const a = spine(i / N), b = spine((i + 1) / N);
    if (i === 0) a.y -= 0.4;
    const dir = b.clone().sub(a), len = dir.length();
    const g = new THREE.CylinderGeometry(radius((i + 1) / N) * 1.05, radius(i / N), len, lod ? 5 : 7, 1, true);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, (uv.getY(k) + i) * tall / N / 1.1);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
    g.translate(a.x, a.y, a.z);
    wood.push(tint(g, 0.75 + 0.3 * (i / N)));
  }
  const top = spine(1), fronds = lod ? 9 : 16, S = lod ? 3 : 5;
  const pos = [], uv = [], nrm = [], col = [];
  for (let f = 0; f < fronds; f++) {
    const az = (f / fronds) * 12.566 + rng() * 0.5;
    const up = f < fronds * 0.45 ? 0.95 - rng() * 0.35 : 0.28 - rng() * 0.55;      // young fronds stand, old ones hang
    const len = 2.7 + rng() * 0.9, wide = 0.95 + rng() * 0.25, shade = 0.66 + 0.34 * Math.max(0, up);
    const dir = V(Math.cos(az), 0, Math.sin(az)), side = V(-Math.sin(az), 0, Math.cos(az));
    const rib = (t) => top.clone().addScaledVector(dir, len * t * (1 - 0.16 * t)).add(V(0, len * (up * t - (0.62 + 0.42 * up) * t * t) + 0.05, 0));
    for (let i = 0; i < S; i++) for (const s of [-1, 1]) {
      const a = rib(i / S), b = rib((i + 1) / S);
      const hang = (p, t) => p.clone().addScaledVector(side, s * wide * 0.5).add(V(0, -wide * (0.16 + 0.22 * t), 0));
      const A = hang(a, i / S), B = hang(b, (i + 1) / S);
      const n = V(dir.x * 0.25 + side.x * s * 0.35, 0.9, dir.z * 0.25 + side.z * s * 0.35).normalize();
      const e = s > 0 ? 1 : 0;
      const quad = s > 0 ? [[a, 0.5, i], [A, e, i], [B, e, i + 1], [a, 0.5, i], [B, e, i + 1], [b, 0.5, i + 1]]
        : [[a, 0.5, i], [B, e, i + 1], [A, e, i], [a, 0.5, i], [b, 0.5, i + 1], [B, e, i + 1]];
      for (const [p, u, k] of quad) {
        pos.push(p.x, p.y, p.z); uv.push(u, k / S); nrm.push(n.x, n.y, n.z);
        const c = shade * (0.72 + 0.28 * k / S); col.push(c, c, c);
      }
    }
  }
  if (!lod) for (let i = 0; i < 5; i++) {
    const a = i * 1.257;
    wood.push(tint(new THREE.SphereGeometry(0.13, 6, 5).translate(top.x + Math.cos(a) * 0.2, top.y - 0.14, top.z + Math.sin(a) * 0.2), 0.7));
  }
  const foliage = new THREE.BufferGeometry();
  foliage.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  foliage.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  foliage.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  foliage.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const trunk = mergeGeometries(wood.map((g) => g.toNonIndexed()), false);
  let width = 0, height = 0;
  for (const g of [trunk, foliage]) {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    height = Math.max(height, max.y);
    width = Math.max(width, -2 * min.x, 2 * max.x, -2 * min.z, 2 * max.z);
  }
  return { trunk, foliage, height, width };
}

/** One frond seen from above: midrib up the middle, leaflets raked towards the tip. */
export function makeFrondTexture() {
  const w = 256, h = 512, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), rng = makeRng(611);
  g.clearRect(0, 0, w, h);
  g.lineCap = 'round';
  for (let i = 0; i < 74; i++) for (const s of [-1, 1]) {
    const t = i / 74, y = h * (0.985 - t * 0.93), len = w * 0.49 * Math.pow(Math.sin(Math.PI * (0.10 + 0.84 * t)), 0.55) * (0.86 + rng() * 0.14);
    if (rng() < 0.05) continue;                                     // wind has taken a few
    const x = w / 2 + s * len, y1 = y - len * (0.42 + 0.35 * t) + (rng() - 0.5) * 8;
    g.strokeStyle = `hsl(${72 + rng() * 22} ${42 + rng() * 16}% ${24 + rng() * 17}%)`;
    g.lineWidth = 5.2 - 2.2 * t;
    g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + s * len * 0.55, y - len * 0.16, x, y1); g.stroke();
  }
  g.strokeStyle = 'hsl(58 40% 44%)'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, h * 0.05); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
export function makePalmBarkTexture() {
  const w = 64, h = 128, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), rng = makeRng(37);
  g.fillStyle = '#84745c'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 8) { g.fillStyle = `rgba(48,38,27,${0.5 + rng() * 0.3})`; g.fillRect(0, y + rng() * 2, w, 2.5); g.fillStyle = 'rgba(214,198,166,0.28)'; g.fillRect(0, y + 4, w, 1.5); }
  for (let i = 0; i < 180; i++) { g.fillStyle = `rgba(${rng() < 0.5 ? '35,27,18' : '190,172,140'},0.25)`; g.fillRect(rng() * w, rng() * h, 1, 3 + rng() * 6); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
