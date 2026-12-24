/** Flags: the emblems, their textures and a wind-whipped cloth material, for the props module and the ships. */
import * as THREE from 'three';
import { makeRng } from './random.js';

/** Skull over crossed bones, about 200 units wide at k = 1, on whatever dark ground is already there. */
export function drawSkull(g, cx, cy, k, ground = '#14120f', bone = '#d8ceb2') {
  g.save();
  g.translate(cx, cy); g.scale(k, k);
  g.fillStyle = g.strokeStyle = bone; g.lineCap = 'round'; g.lineWidth = 17;
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(-88 * s, 18); g.lineTo(88 * s, 90); g.stroke();
    for (const e of [-1, 1]) for (const n of [-1, 1]) { g.beginPath(); g.arc(e * 92 * s + n * 4, 54 + e * 36 + n * 9, 11, 0, 7); g.fill(); }
  }
  g.fillStyle = ground; g.beginPath(); g.ellipse(0, -16, 76, 88, 0, 0, 7); g.fill();
  g.fillStyle = bone;
  g.beginPath(); g.ellipse(0, -34, 62, 60, 0, 0, 7); g.fill();
  g.beginPath(); g.roundRect(-36, 2, 72, 48, 12); g.fill();
  g.fillStyle = ground;
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 26, -30, 17, 19, s * 0.25, 0, 7); g.fill(); }
  g.beginPath(); g.moveTo(0, -10); g.lineTo(-10, 10); g.lineTo(10, 10); g.fill();
  for (let i = -2; i <= 2; i++) g.fillRect(i * 13 - 2, 22, 4, 26);
  g.restore();
}

/** A crown with three points, about 200 units wide at k = 1. */
export function drawCrown(g, cx, cy, k, gold = '#d9a93c') {
  g.save();
  g.translate(cx, cy); g.scale(k, k);
  g.fillStyle = gold;
  g.beginPath(); g.moveTo(-72, 34); g.lineTo(-92, -46); g.lineTo(-42, -4); g.lineTo(0, -72); g.lineTo(42, -4); g.lineTo(92, -46); g.lineTo(72, 34); g.closePath(); g.fill();
  g.beginPath(); g.roundRect(-74, 44, 148, 24, 6); g.fill();
  for (const [x, y, r] of [[-92, -54, 11], [0, -84, 13], [92, -54, 11]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  g.restore();
}

/** The Crown's ensign: a gold crown on red. No kingdom in particular. */
export function makeEnsignTexture() {
  const w = 384, h = 256, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), rng = makeRng(1680);
  g.fillStyle = '#8c1f1b'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${rng() < 0.5 ? '190,80,60' : '40,5,5'},0.12)`; g.fillRect(rng() * w, rng() * h, 1 + rng() * 26, 1); }
  g.fillStyle = '#d9a93c'; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14);
  drawCrown(g, 186, 136, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Skull over crossed bones on black, frayed at the fly. */
export function makeJollyRogerTexture() {
  const w = 384, h = 256, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), rng = makeRng(1701);
  g.fillStyle = '#14120f'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${rng() < 0.5 ? '70,62,50' : '0,0,0'},0.16)`; g.fillRect(rng() * w, rng() * h, 1 + rng() * 26, 1); }
  drawSkull(g, 192, 132, 1);
  g.globalCompositeOperation = 'destination-out';
  for (let y = 0; y < h; y += 7) { const d = 5 + rng() * 24; g.beginPath(); g.moveTo(w, y - 3); g.lineTo(w - d, y + 3); g.lineTo(w, y + 9); g.fill(); }
  for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(w * (0.55 + rng() * 0.42), rng() * h, 3 + rng() * 5, 2 + rng() * 5, rng() * 3, 0, 7); g.fill(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Cloth hung by its uv.x = 0 edge that whips harder towards the fly. Displaces along the normal, so it works
 * just as well on flags already merged into a world-space mesh. `uTime` is a shared uniform.
 */
export function makeFlagMaterial(map, uTime) {
  const m = new THREE.MeshStandardMaterial({ map, color: 0xffffff, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.92 });
  m.customProgramCacheKey = () => 'port-flag-v2';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFlagTime = uTime;
    sh.vertexShader = `uniform float uFlagTime;\n${sh.vertexShader}`
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
  transformed += normal * sin(uFlagTime * 5.2 - uv.x * 7.5) * 0.34 * uv.x;
  transformed.y += sin(uFlagTime * 3.1 - uv.x * 4.6) * 0.12 * uv.x;`);
  };
  return m;
}

/** Rippled sheet hung from its left edge, w × h metres, centred on y = 0. */
export function makeFlagGeometry(w = 2.8, h = 1.9) {
  const g = new THREE.PlaneGeometry(w, h, 10, 3), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / w + 0.5;
    p.setXYZ(i, u * w + 0.06, p.getY(i) - 0.08 * h * u * u, Math.sin(u * 7.5) * 0.07 * w * u);
  }
  g.computeVertexNormals();
  return g;
}
