/**
 * How a quarry looks: benches cut into the hillside (terrain.api.terrace), and over them the ground people have broken —
 * pale grit on the level, faces of cut rock with the marks of wedges, green streaks where there is copper.
 *
 * The ground is a grid on the terrain's own 2 m lattice, like the fields', with a shader that tells floor from face by its slope.
 */
import * as THREE from 'three';

const DIR = '/assets/shared/', RISE = 6;
const HEAD_V = /* glsl */ `
attribute vec2 aCut;
varying vec2 vCut;
varying vec3 vRock;
varying vec3 vUp;
`;
const HEAD_F = /* glsl */ `
varying vec2 vCut;
varying vec3 vRock;
varying vec3 vUp;
uniform sampler2D uFace;
float qh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float qn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(qh(i), qh(i + vec2(1.0, 0.0)), f.x), mix(qh(i + vec2(0.0, 1.0)), qh(i + vec2(1.0, 1.0)), f.x), f.y); }
`;
const MAP = /* glsl */ `
float qA = qn(vRock.xz * 0.11), qB = qn(vRock.xz * 0.7), qC = qn(vRock.xz * 3.3);
float qIn = vCut.x + (qB - 0.5) * 2.2 + (qC - 0.5) * 0.8 - 0.4;
if (qIn < 0.0) discard;
vec3 qUp = normalize(vUp);
float qFace = smoothstep(0.90, 0.72, qUp.y + (qC - 0.5) * 0.06);
// the floor: broken stone trodden into pale dust, darker where carts turn
const vec3 qLum = vec3(0.30, 0.59, 0.11);
vec3 qFloor = vec3(dot(texture2D(map, vRock.xz / 3.2).rgb, qLum)) * mix(vec3(1.30, 1.20, 1.02), vec3(2.05, 1.93, 1.68), qA) * mix(0.82, 1.14, qC);
// the face: seen from the side, bedding running level, wedge marks upright
vec2 qSide = abs(qUp.x) > abs(qUp.z) ? vRock.zy : vRock.xy;
vec3 qRock = mix(texture2D(uFace, qSide / 4.6).rgb, vec3(dot(texture2D(uFace, qSide / 4.6).rgb, qLum)), 0.6) * vec3(1.36, 1.24, 1.05);
float qBed = smoothstep(0.42, 0.5, abs(fract(vRock.y / 1.15 + qn(qSide * 0.4) * 0.25) - 0.5));
float qWedge = smoothstep(0.40, 0.5, abs(fract(qSide.x / 0.62 + qh(vec2(floor(vRock.y / 1.15), 3.0))) - 0.5));
qRock *= 1.0 - 0.42 * qBed - 0.15 * qWedge;
// copper: thin green runs down the face, rust where the water goes
float qVein = smoothstep(0.70, 0.92, qn(qSide * vec2(0.9, 0.35) + 7.0) + 0.22 * qC) * vCut.y;
qRock = mix(qRock, vec3(0.16, 0.10, 0.06), vCut.y * 0.45 * smoothstep(0.55, 0.85, qn(qSide * vec2(0.7, 0.2) + 31.0)));
qRock = mix(qRock, vec3(0.062, 0.108, 0.078) * (0.75 + 0.7 * qC), qVein * 0.62);
qFloor = mix(qFloor, vec3(0.115, 0.125, 0.095), vCut.y * 0.45 * smoothstep(0.55, 0.85, qB));
diffuseColor.rgb *= mix(qFloor, qRock, qFace);
// rubble and weeds along the rim
float qRim = 1.0 - smoothstep(0.0, 2.4, qIn);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.105, 0.05) * (0.7 + 0.7 * qC), qRim * 0.6);
`;

export class QuarryLook {
  constructor(ctx, group) {
    this.ctx = ctx; this.group = group;
    this.views = new Map();        // quarry id → { mesh, quarry }
    this.cut = new WeakMap();      // region → true once its benches are in the ground: undo keeps the heights itself
  }

  async init() {
    const { assets, engine } = this.ctx;
    const floor = await assets.loadPBR({ map: DIR + 'Ground048/color.jpg', normalMap: DIR + 'Ground048/normal.jpg' }, { repeat: [1, 1], anisotropy: engine.maxAnisotropy });
    const face = await assets.loadPBR({ map: DIR + 'Rock030/color.jpg' }, { repeat: [1, 1], anisotropy: engine.maxAnisotropy });
    const m = this.material = new THREE.MeshStandardMaterial({ map: floor.map, normalMap: floor.normalMap, roughness: 0.96, metalness: 0, dithering: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.name = 'quarry-ground';
    m.customProgramCacheKey = () => 'quarry-ground-4';
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uFace = { value: face.map };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + HEAD_V)
        // from 420 m on the terrain is drawn coarser and rounds the benches off (TerrainChunks.keepFine), so this stands out from it
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = aCut; vRock = position; vUp = normal;\nfloat qFar = distance(cameraPosition, transformed);\ntransformed += normal * (0.10 + 2.0 * smoothstep(370.0, 420.0, qFar) + min(2.0, 0.003 * max(0.0, qFar - 420.0)));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD_F).replace('#include <map_fragment>', MAP);
    };
    engine.registerMaterial(m);
  }

  /** Cut the benches of new ground. `old` is what was a quarry before: it is cut already. */
  dig(region, old) {
    if (this.cut.has(region)) return;
    this.cut.set(region, true);
    const { api } = this.ctx.world.terrain;
    if (!api || !api.terrace) return;
    const had = old ? new Set(old.cells) : null, N = region.window.N, h = region.window.h;
    api.terrace(region.bounds, RISE, (x, z) => (had && had.has(Math.round(z + h) * N + Math.round(x + h)) ? -1 : region.edge(x, z)), (x, z) => 1.3 * Math.sin(x * 0.041 + z * 0.023) + 0.8 * Math.sin(z * 0.067 - x * 0.031));
  }

  /** A saved town's quarry: its benches are in the ground already. */
  dug(region) {
    const { api } = this.ctx.world.terrain;
    this.cut.set(region, true);
    if (api && api.keepFine) api.keepFine(region.bounds);
  }

  build(quarry) {
    this.drop(quarry.id);
    const { terrain } = this.ctx.world, { region, use } = quarry, b = region.bounds, green = use === 'ore' ? 1 : quarry.ore > 0.2 ? 0.35 : 0;
    const x0 = Math.floor((b.x0 - 1) / 2) * 2, z0 = Math.floor((b.z0 - 1) / 2) * 2, W = Math.ceil((b.x1 + 1 - x0) / 2) + 1, D = Math.ceil((b.z1 + 1 - z0) / 2) + 1;
    const edge = new Float32Array(W * D), index = new Int32Array(W * D).fill(-1), pos = [], nor = [], uv = [], cut = [], idx = [], n = new THREE.Vector3();
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) edge[j * W + i] = Math.max(-6, Math.min(12, region.edge(x0 + i * 2, z0 + j * 2)));
    const vert = (i, j) => {
      const k = j * W + i;
      if (index[k] >= 0) return index[k];
      const x = x0 + i * 2, z = z0 + j * 2;
      terrain.getNormal(x, z, n);
      pos.push(x, terrain.getHeight(x, z) + 0.06, z); nor.push(n.x, n.y, n.z); uv.push(x / 3.2, z / 3.2); cut.push(edge[k], green);
      return (index[k] = pos.length / 3 - 1);
    };
    for (let j = 0; j < D - 1; j++) for (let i = 0; i < W - 1; i++) {
      const k = j * W + i;
      if (Math.max(edge[k], edge[k + 1], edge[k + W], edge[k + W + 1]) < -1.4) continue;
      const a = vert(i, j), e = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      idx.push(a, c, e, e, c, d);
    }
    const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute;
    g.setAttribute('position', new F(pos, 3)); g.setAttribute('normal', new F(nor, 3)); g.setAttribute('uv', new F(uv, 2)); g.setAttribute('aCut', new F(cut, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    Object.assign(mesh, { name: 'quarry-ground', receiveShadow: true, castShadow: false, matrixAutoUpdate: false });
    this.group.add(mesh);
    this.views.set(quarry.id, { mesh, quarry });
  }
  drop(id) { const v = this.views.get(id); if (v) { this.group.remove(v.mesh); v.mesh.geometry.dispose(); this.views.delete(id); } }
  /** The ground moved: lie down on it again. */
  drape() { for (const v of [...this.views.values()]) this.build(v.quarry); }
  dispose() { for (const id of [...this.views.keys()]) this.drop(id); if (this.material) this.material.dispose(); }
}
