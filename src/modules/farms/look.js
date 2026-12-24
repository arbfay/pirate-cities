/**
 * How a field looks: ploughed ground lying on the terrain, and the plants in their rows.
 *
 * The ground is a grid on the terrain's own 2 m lattice, so it fits it exactly; the shader draws the furrows and, as the
 * crop comes up, the green of the rows, which is all that is left of the plants from far away. The plants are crossed
 * cards, one instanced mesh per field, and fade out where the ground takes over.
 *
 * How far each crop has grown and how worn its soil is lives in one small texture, a texel per field, so nothing has to
 * be rebuilt while it grows.
 */
import * as THREE from 'three';
import { ROW, BAND, rowOf } from './layout.js';
import { makeRng } from '../../shared/random.js';

const SLOTS = 512, DIR = '/assets/shared/';
const FAR = 360;                 // metres at which the plants have faded out (High)
const STATE = /* glsl */ `
uniform sampler2D uFields;
vec4 fieldState(float slot) { return texture2D(uFields, vec2((slot + 0.5) / ${SLOTS.toFixed(1)}, 0.5)); }
`;
const GROUND_V = /* glsl */ `
attribute float aEdge;
attribute vec2 aRow;
attribute vec2 aField;
varying float vEdge;
varying vec2 vRow;
varying vec2 vCrop;
varying vec4 vState;
varying vec2 vSoilUv;
${STATE}`;
const GROUND_F = /* glsl */ `
varying float vEdge;
varying vec2 vRow;
varying vec2 vCrop;
varying vec4 vState;
varying vec2 vSoilUv;
float fd_h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fd_n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fd_h(i), fd_h(i + vec2(1.0, 0.0)), f.x), mix(fd_h(i + vec2(0.0, 1.0)), fd_h(i + vec2(1.0, 1.0)), f.x), f.y); }
`;
const GROUND_MAP = /* glsl */ `
float fdA = fd_n(vSoilUv * 0.16 + 5.0), fdB = fd_n(vSoilUv * 0.8), fdC = fd_n(vSoilUv * 3.7);
float fdIn = vEdge + (fdB - 0.5) * 0.9 + (fdC - 0.5) * 0.4 - 0.15;
if (fdIn < 0.0) discard;
float fdGrow = vState.r, fdWorn = vState.g;
float fdRows = vRow.y / ${ROW.toFixed(2)};
float fdSharp = 1.0 - smoothstep(0.18, 0.62, fwidth(fdRows));                 // rows closer than a pixel run together
float fdRidge = 0.5 - 0.5 * cos(fdRows * 6.28318);                             // 1 on the ridge, where the plants stand
float fdTilled = smoothstep(0.7, 1.7, fdIn);
float fdTrack = 1.0 - smoothstep(1.0, 1.5, abs(mod(vRow.x, 46.0) - 1.3));
fdTilled *= 1.0 - fdTrack;
bool fdLow = vCrop.x < 0.5 && mod(floor(vRow.y / ${(ROW * BAND).toFixed(2)}), 3.0) == 1.0;
vec3 fdEarth = texture2D(map, vMapUv).rgb * mix(vec3(0.74, 0.62, 0.52), vec3(0.98, 0.90, 0.78), fdWorn) * mix(0.82, 1.14, fdA);
fdEarth *= mix(1.0, mix(0.56, 1.16, fdRidge), fdTilled * mix(0.35, 1.0, fdSharp));
vec3 fdLeaf = vCrop.x > 0.5 ? vec3(0.115, 0.200, 0.030) : fdLow ? vec3(0.090, 0.185, 0.030) : vec3(0.125, 0.180, 0.024);
fdLeaf *= mix(0.72, 1.25, fdC) * mix(0.85, 1.15, fdB);
fdLeaf = mix(fdLeaf, vec3(0.19, 0.16, 0.06), fdWorn * 0.45);
float fdCover = mix(0.88, smoothstep(0.30, 0.75, fdRidge + (fdC - 0.5) * 0.5), fdSharp) * smoothstep(0.02, 0.9, fdGrow) * fdTilled;
diffuseColor.rgb *= mix(fdEarth, fdLeaf, fdCover * 0.92);
// grass at the edges and along the track
float fdWeed = (1.0 - smoothstep(0.0, 1.1, fdIn)) * 0.75 + fdTrack * 0.35 * smoothstep(0.45, 0.8, fdB);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.090, 0.150, 0.024) * (0.65 + 0.8 * fdC), clamp(fdWeed, 0.0, 0.8));
`;

/** Crop cards side by side: maize, beans, tobacco. */
function cropTexture() {
  const W = 256, H = 256, c = document.createElement('canvas');
  c.width = W * 3; c.height = H;
  const g = c.getContext('2d'), rng = makeRng(1680);
  const leaf = (x, y, len, w, a, droop, fill) => {                // a blade that arches over
    const ex = x + Math.sin(a) * len, ey = y - Math.cos(a) * len + droop, mx = x + Math.sin(a) * len * 0.55, my = y - Math.cos(a) * len * 0.8 - droop * 0.25;
    const nx = Math.cos(a) * w, ny = Math.sin(a) * w;
    g.fillStyle = fill; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(mx - nx, my - ny, ex, ey); g.quadraticCurveTo(mx + nx, my + ny, x, y); g.fill();
  };
  const green = (l, warm = 0) => `rgb(${Math.round((86 + warm * 60) * l)},${Math.round((122 + warm * 14) * l)},${Math.round(40 * l)})`;
  for (let p = 0; p < 4; p++) {                                   // maize: tall stalks, arching blades, a tassel
    const x = 38 + p * 60 + rng() * 14, top = 34 + rng() * 40;
    g.strokeStyle = green(0.8, 0.3); g.lineWidth = 6; g.beginPath(); g.moveTo(x, H); g.lineTo(x + (rng() - 0.5) * 12, top); g.stroke();
    for (let k = 0; k < 11; k++) leaf(x, H - 22 - k * (H - 40 - top) / 11, 62 + rng() * 26, 7, (k % 2 ? 1 : -1) * (0.62 + rng() * 0.5), 26 + rng() * 26, green(0.78 + 0.44 * (k / 11) + rng() * 0.14, rng() * 0.22));
    g.strokeStyle = 'rgb(186,164,92)'; g.lineWidth = 2.4; for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(x, top + 8); g.lineTo(x + k * 8, top - 20 + Math.abs(k) * 6); g.stroke(); }
    if (p % 2) { g.fillStyle = 'rgb(188,170,86)'; g.beginPath(); g.ellipse(x + 10, H * 0.55, 8, 20, 0.35, 0, 7); g.fill(); }
  }
  g.save(); g.beginPath(); g.rect(W, 0, W, H); g.clip();          // beans: a low mound of leaves
  for (let k = 0; k < 330; k++) {
    const x = W + 26 + rng() * (W - 52), off = Math.abs(x - W * 1.5) / (W / 2), y = H + 4 - rng() * 214 * Math.sqrt(1 - off * off * 0.8);
    g.fillStyle = green(0.50 + 0.52 * (H - y) / 220 + rng() * 0.22, rng() * 0.15); g.beginPath(); g.ellipse(x, y, 15 + rng() * 9, 9 + rng() * 6, rng() * 3, 0, 7); g.fill();
  }
  g.restore();
  g.save(); g.beginPath(); g.rect(W * 2, 0, W, H); g.clip();      // tobacco: broad leaves in tiers, pink flowers on top
  for (let p = 0; p < 2; p++) {
    const x = W * 2 + 68 + p * 122 + rng() * 10, top = 62 + rng() * 24;
    g.strokeStyle = green(0.85, 0.2); g.lineWidth = 7; g.beginPath(); g.moveTo(x, H); g.lineTo(x, top); g.stroke();
    for (let k = 0; k < 12; k++) { const y = H - 12 - k * (H - 28 - top) / 12, len = 86 - k * 4.4; leaf(x, y, len, 19 - k * 0.7, (k % 2 ? 1 : -1) * (0.95 - k * 0.035 + rng() * 0.2), 20 + rng() * 12, green(0.72 + 0.38 * (k / 12) + rng() * 0.1, 0.12 + rng() * 0.18)); }
    for (let k = 0; k < 9; k++) { g.fillStyle = k % 3 ? 'rgb(226,178,182)' : 'rgb(240,214,206)'; g.beginPath(); g.ellipse(x + (rng() - 0.5) * 34, top - 6 - rng() * 20, 5, 6, 0, 0, 7); g.fill(); }
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class FieldLook {
  constructor(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    this.group.name = 'farms';
    this.group.matrixAutoUpdate = false;
    ctx.scene.add(this.group);
    this.state = new Float32Array(SLOTS * 4);
    this.texture = new THREE.DataTexture(this.state, SLOTS, 1, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
    this.slots = new Map();      // field id → slot
    this.views = new Map();      // field id → { ground, plants, x, z, r }
    this.uniforms = { uFields: { value: this.texture }, uTime: { value: 0 }, uWind: { value: new THREE.Vector3(0.7, 0.7, 0.4) }, uFar: { value: FAR } };
  }

  async init() {
    const { assets, engine } = this.ctx;
    this.density = engine.quality ? engine.quality.density : 1;
    this.uniforms.uFar.value = FAR * Math.max(0.55, Math.min(1.25, this.density));
    const earth = await assets.loadPBR({ map: DIR + 'brown_mud_dry/color.jpg', normalMap: DIR + 'brown_mud_dry/normal.jpg', roughnessMap: DIR + 'brown_mud_dry/arm.jpg' }, { repeat: [1 / 3.4, 1 / 3.4], anisotropy: engine.maxAnisotropy });
    const soil = this.soil = new THREE.MeshStandardMaterial({ map: earth.map, normalMap: earth.normalMap, roughnessMap: earth.roughnessMap, roughness: 1.2, metalness: 0, dithering: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    soil.name = 'field-ground';
    soil.customProgramCacheKey = () => 'field-ground-1';
    soil.onBeforeCompile = (sh) => {
      sh.uniforms.uFields = this.uniforms.uFields;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + GROUND_V)
        // the terrain is drawn coarser far away, so the field floats a little higher there
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vEdge = aEdge; vRow = aRow; vCrop = aField; vState = fieldState(aField.y); vSoilUv = position.xz;
transformed.y += 0.0011 * max(0.0, distance(cameraPosition, transformed) - 90.0);`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GROUND_F).replace('#include <map_fragment>', GROUND_MAP);
    };
    engine.registerMaterial(soil);

    this.cards = cropTexture();
    const plant = this.plant = new THREE.MeshStandardMaterial({ map: this.cards, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.78, metalness: 0, color: new THREE.Color(1.55, 1.75, 0.62) });      // the open sky would turn the leaves blue
    plant.name = 'field-plants';
    plant.customProgramCacheKey = () => 'field-plants-2';
    plant.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec2 aPlant;
uniform float uTime; uniform vec3 uWind; uniform float uFar;
${STATE}`)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = (vMapUv.x + aPlant.x) / 3.0;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec4 st = fieldState(aPlant.y);
  vec3 o = instanceMatrix[3].xyz;
  float d = distance(cameraPosition.xz, o.xz), fade = 1.0 - smoothstep(uFar * 0.72, uFar, d);
  float grown = st.r * (1.0 - 0.3 * st.g) * fade;
  transformed *= vec3(0.35 + 0.65 * grown, grown, 0.35 + 0.65 * grown) * step(0.02, grown);
  float sway = (sin(uTime * 1.3 + o.x * 0.31 + o.z * 0.23) + 0.4 * sin(uTime * 3.1 + o.x * 0.9)) * 0.06 * uWind.z * transformed.y;
  transformed.xz += uWind.xy * sway;
}`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_HEMI_LIGHTS > 0
  reflectedLight.indirectDiffuse = max(reflectedLight.indirectDiffuse, diffuseColor.rgb * mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, 0.6) * 0.9);
#endif`);
    };
    engine.registerMaterial(plant);

    // two cards, crossed; the normals point up so the rows are lit like the ground they stand on
    const card = (a) => { const q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(a); for (let i = 0; i < 4; i++) q.attributes.normal.setXYZ(i, 0, 1, 0); return q; };
    const A = card(0.35), B = card(0.35 + Math.PI / 2), g = this.cross = new THREE.BufferGeometry(), join = (n, k) => new THREE.Float32BufferAttribute([...A.attributes[n].array, ...B.attributes[n].array], k);
    g.setAttribute('position', join('position', 3)); g.setAttribute('normal', join('normal', 3)); g.setAttribute('uv', join('uv', 2));
    g.setIndex([...A.index.array, ...[...B.index.array].map((i) => i + 4)]);
  }

  slotOf(id) {
    if (!this.slots.has(id)) { const used = new Set(this.slots.values()); let s = 0; while (used.has(s)) s++; this.slots.set(id, s % SLOTS); }
    return this.slots.get(id);
  }
  /** How far the crop is and how tired the soil (cheap; called as it grows). */
  grow(field) {
    const o = this.slotOf(field.id) * 4;
    if (Math.abs(this.state[o] - field.ripe) < 0.004 && Math.abs(this.state[o + 1] - field.worn) < 0.01) return;
    this.state[o] = field.ripe; this.state[o + 1] = field.worn;
    this.texture.needsUpdate = true;
  }

  build(field, plants) {
    this.drop(field.id, true);
    const slot = this.slotOf(field.id), { terrain } = this.ctx.world, { region, yaw, use } = field, b = region.bounds, crop = use === 'tobacco' ? 1 : 0;
    // the terrain's own lattice: even metres
    const x0 = Math.floor((b.x0 - 1) / 2) * 2, z0 = Math.floor((b.z0 - 1) / 2) * 2, W = Math.ceil((b.x1 + 1 - x0) / 2) + 1, D = Math.ceil((b.z1 + 1 - z0) / 2) + 1;
    const edge = new Float32Array(W * D), index = new Int32Array(W * D).fill(-1), pos = [], nor = [], uv = [], ed = [], row = [], fd = [], idx = [], n = new THREE.Vector3();
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) edge[j * W + i] = Math.max(-6, Math.min(12, region.edge(x0 + i * 2, z0 + j * 2)));
    const vert = (i, j) => {
      const k = j * W + i;
      if (index[k] >= 0) return index[k];
      const x = x0 + i * 2, z = z0 + j * 2, r = rowOf(x, z, yaw);
      pos.push(x, terrain.getHeight(x, z) + 0.05, z);
      terrain.getNormal(x, z, n);
      nor.push(n.x, n.y, n.z); uv.push(x, z); ed.push(edge[k]); row.push(r.u, r.v); fd.push(crop, slot);
      return (index[k] = pos.length / 3 - 1);
    };
    for (let j = 0; j < D - 1; j++) for (let i = 0; i < W - 1; i++) {
      const k = j * W + i;
      if (Math.max(edge[k], edge[k + 1], edge[k + W], edge[k + W + 1]) < -0.8) continue;
      const a = vert(i, j), e = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      idx.push(a, c, e, e, c, d);
    }
    const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute;
    g.setAttribute('position', new F(pos, 3)); g.setAttribute('normal', new F(nor, 3)); g.setAttribute('uv', new F(uv, 2));
    g.setAttribute('aEdge', new F(ed, 1)); g.setAttribute('aRow', new F(row, 2)); g.setAttribute('aField', new F(fd, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const ground = new THREE.Mesh(g, this.soil);
    ground.name = 'field-ground';
    ground.receiveShadow = true;
    ground.matrixAutoUpdate = false;
    this.group.add(ground);

    let mesh = null;
    if (plants.length) {
      const cross = this.cross.clone(), meta = new Float32Array(plants.length * 2);
      mesh = new THREE.InstancedMesh(cross, this.plant, plants.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
      plants.forEach((it, i) => {
        const kind = crop ? 2 : it.low ? 1 : 0, w = [1.7, 1.15, 1.75][kind] * it.s, h = [2.15, 0.72, 1.55][kind] * it.s;
        m.compose(p.set(it.x, terrain.getHeight(it.x, it.z) - 0.04, it.z), q.setFromAxisAngle(up, it.yaw), s.set(w, h, w));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, col.setRGB(it.shade, it.shade, it.shade * 0.96));
        meta[i * 2] = kind; meta[i * 2 + 1] = slot;
      });
      cross.setAttribute('aPlant', new THREE.InstancedBufferAttribute(meta, 2));
      mesh.name = 'field-plants';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.layers.set(this.ctx.engine.LAYER_NO_AO ?? 1);
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
    const c = g.boundingSphere;
    this.views.set(field.id, { ground, plants: mesh, list: plants, x: c.center.x, z: c.center.z, y: c.center.y, r: c.radius });
    this.state[slot * 4] = -1;
    this.grow(field);
  }

  drop(id, keepSlot = false) {
    const v = this.views.get(id);
    if (v) { this.group.remove(v.ground); v.ground.geometry.dispose(); if (v.plants) { this.group.remove(v.plants); v.plants.geometry.dispose(); v.plants.dispose(); } this.views.delete(id); }
    if (!keepSlot) this.slots.delete(id);
  }

  /** Somebody levelled ground: lie down on it again. */
  drape() {
    const { terrain } = this.ctx.world, m = new THREE.Matrix4();
    for (const v of this.views.values()) {
      const p = v.ground.geometry.attributes.position;
      let moved = false;
      for (let i = 0; i < p.count; i++) { const y = terrain.getHeight(p.getX(i), p.getZ(i)) + 0.05; if (Math.abs(y - p.getY(i)) > 0.01) { p.setY(i, y); moved = true; } }
      if (!moved) continue;
      p.needsUpdate = true;
      if (v.plants) { v.list.forEach((it, i) => { v.plants.getMatrixAt(i, m); m.elements[13] = terrain.getHeight(it.x, it.z) - 0.04; v.plants.setMatrixAt(i, m); }); v.plants.instanceMatrix.needsUpdate = true; }
    }
  }

  update(elapsed) {
    const { engine, world } = this.ctx, cam = engine.camera.position, far = this.uniforms.uFar.value;
    this.uniforms.uTime.value = elapsed;
    if (world.env && world.env.wind) this.uniforms.uWind.value.set(world.env.wind.x, world.env.wind.y, 0.25 + 0.75 * (world.env.windStrength || 0));
    for (const v of this.views.values()) if (v.plants) v.plants.visible = Math.hypot(cam.x - v.x, cam.y - v.y, cam.z - v.z) - v.r < far;
  }

  dispose() {
    for (const id of [...this.views.keys()]) this.drop(id);
    this.ctx.scene.remove(this.group);
    for (const d of [this.soil, this.plant, this.cards, this.texture, this.cross]) if (d) d.dispose();
  }
}
