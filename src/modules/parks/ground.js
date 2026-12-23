/**
 * The made ground of parks and yards: footpaths, squares, dug beds, all lying on the terrain.
 *
 * Each patch is a 1 m grid draped over the ground whose vertices carry distances (to the edge of the
 * patch, to the nearest path, to the nearest bed). The shader cuts the shapes out of those, so a path
 * curves cleanly on a coarse grid, and frays the edge with noise so nothing ends in a ruled line. Where a
 * patch has no surface of its own the terrain's grass shows through. One material serves the whole town.
 *
 *   build({ bounds, edge(x,z), path(x,z), bed(x,z), base, paving, seed }) → Mesh
 *     edge  metres inside the patch (negative outside)     path  metres outside the nearest path (negative on it)
 *     bed   metres inside the nearest bed                  base  'none' | 'cobbles' | 'earth'
 *     paving 'earth' | 'cobbles' for the paths
 */
import * as THREE from 'three';

const LIFT = 0.045;      // metres above the terrain
const DIR = '/assets/shared/';
const FAR = 9;           // distances are clamped here: enough for the shader, and they interpolate better

const DECL_V = /* glsl */ `
attribute vec3 aDist;
attribute vec3 aKind;
varying vec3 vDist;
varying vec3 vKind;
varying vec3 vPark;
`;
const DECL_F = /* glsl */ `
varying vec3 vDist;
varying vec3 vKind;
varying vec3 vPark;
uniform sampler2D uStone;
uniform sampler2D uStoneN;
float pk_h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pk_n(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pk_h(i), pk_h(i + vec2(1.0, 0.0)), f.x), mix(pk_h(i + vec2(0.0, 1.0)), pk_h(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;
const MAP_F = /* glsl */ `
vec2 pkW = vPark.xz;
float pkA = pk_n(pkW * 0.21 + vKind.z * 17.0), pkB = pk_n(pkW * 0.95 + 3.0), pkC = pk_n(pkW * 4.1);
float pkFray = (pkB - 0.5) * 0.75 + (pkC - 0.5) * 0.42;
float pkIn = vDist.x + pkFray * 1.1 - 0.35;            // the patch's own surface
float pkPath = -vDist.y + pkFray * 0.42;               // on a footpath
float pkBed = vDist.z + pkFray * 0.16;                 // in a dug bed
// a big bare yard goes back to grass where nobody walks
float pkWild = vKind.x > 1.5 ? smoothstep(0.50, 0.66, pk_n(pkW * 0.075 + vKind.z * 31.0) + 0.10 * pkFray) * smoothstep(1.0, 4.0, vDist.y) : 0.0;
float pkBase = vKind.x > 0.5 ? min(pkIn, 0.9 - pkWild * 1.8) : -1.0;
if (pkPath < 0.0 && pkBed < 0.0 && pkBase < 0.0) discard;
float pkRim = pkPath > 0.0 ? pkPath : pkBed > 0.0 ? 1.0 : pkBase;       // how far in from the fraying edge
bool pkOnBed = pkBed > 0.0 && pkPath < 0.0;
// cobbles where the square or the path is paved, sinking into the ground here and there
float pkPaved = pkOnBed ? 0.0 : pkPath > 0.0 ? max(vKind.y, step(0.5, vKind.x) * step(vKind.x, 1.5)) : step(vKind.x, 1.5);
float pkSunk = smoothstep(0.52, 0.80, pkA * 0.62 + pkB * 0.38);
pkPaved *= 1.0 - 0.85 * pkSunk;
vec3 pkEarth = texture2D(map, vMapUv).rgb * vec3(0.80, 0.82, 0.92);
vec3 pkStone = texture2D(uStone, pkW / 3.4).rgb * vec3(0.55, 0.56, 0.58);
vec3 pkCol = mix(pkEarth, pkStone, pkPaved);
pkCol *= mix(0.80, 1.18, pkA) * mix(0.88, 1.10, pkC);
// feet keep the middle of a path bare and pale, straw and weeds gather at its sides
if (pkPath > 0.0 && pkPaved < 0.5) pkCol *= mix(0.86, 1.12, smoothstep(0.0, 0.8, pkPath));
if (vKind.x > 1.5 && pkPath < 0.0 && !pkOnBed) pkCol = mix(pkCol, vec3(0.36, 0.27, 0.12) * (0.55 + 0.9 * pkC), smoothstep(0.52, 0.84, pkB) * 0.45);
if (pkOnBed) {
  float drill = abs(fract(pkBed * 1.05) - 0.5) * 2.0;
  pkCol = pkEarth * vec3(0.58, 0.50, 0.42) * mix(0.72, 1.18, drill) * mix(0.85, 1.1, pkC);
  // what grows there, for the distance at which single plants are no longer drawn
  float leaf = smoothstep(0.24, 0.52, pk_n(pkW * 2.3 + 9.0) * 0.6 + pkC * 0.4) * smoothstep(0.12, 0.4, pkBed);
  pkCol = mix(pkCol, mix(vec3(0.060, 0.105, 0.028), vec3(0.150, 0.130, 0.040), step(0.62, pk_h(floor(pkW / 7.0)))) * (0.7 + 0.7 * pkC), leaf * 0.85);
}
// grass creeps in from the edges
float pkWeed = (1.0 - smoothstep(0.0, 0.55, pkRim)) * (pkOnBed ? 0.25 : 0.8) + (pkPaved > 0.4 ? 0.5 * smoothstep(0.60, 0.85, pkB) : 0.0);
pkCol = mix(pkCol, vec3(0.062, 0.082, 0.026) * (0.65 + 0.8 * pkC), clamp(pkWeed, 0.0, 0.85));
diffuseColor.rgb *= pkCol;
`;
const NORMAL_F = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 sn = texture2D(uStoneN, pkW / 3.4).xyz * 2.0 - 1.0;
  vec3 up = normalize(nonPerturbedNormal + (viewMatrix * vec4(sn.x * 1.5, 0.0, -sn.y * 1.5, 0.0)).xyz);
  normal = normalize(mix(normal, up, pkPaved));
}
`;

export class ParkGround {
  constructor(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    this.group.name = 'parks';
    this.group.matrixAutoUpdate = false;
    ctx.scene.add(this.group);
    this.material = null;
  }

  async init() {
    const { assets, engine } = this.ctx, o = { repeat: [1 / 3.1, 1 / 3.1], anisotropy: engine.maxAnisotropy };
    const earth = await assets.loadPBR({ map: DIR + 'brown_mud_dry/color.jpg', normalMap: DIR + 'brown_mud_dry/normal.jpg', roughnessMap: DIR + 'brown_mud_dry/arm.jpg' }, o);
    const stone = await assets.loadPBR({ map: DIR + 'cobblestone_large_01/color.jpg', normalMap: DIR + 'cobblestone_large_01/normal.jpg' }, { anisotropy: engine.maxAnisotropy });
    const mat = this.material = new THREE.MeshStandardMaterial({ map: earth.map, normalMap: earth.normalMap, roughnessMap: earth.roughnessMap, roughness: 1.25, metalness: 0, dithering: true });
    mat.name = 'park-ground';
    mat.normalScale.set(1.3, 1.3);
    mat.customProgramCacheKey = () => 'park-ground-3';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uStone = { value: stone.map };
      shader.uniforms.uStoneN = { value: stone.normalMap };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + DECL_V)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDist = aDist; vKind = aKind; vPark = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + DECL_F)
        .replace('#include <map_fragment>', MAP_F)
        .replace('#include <normal_fragment_maps>', NORMAL_F);
    };
    engine.registerMaterial(mat);
  }

  build({ bounds, edge, path = () => FAR, bed = () => -FAR, base = 'none', paving = 'earth', seed = 0 }) {
    const { terrain } = this.ctx.world, H = (x, z) => terrain.getHeight(x, z);
    const x0 = Math.floor(bounds.x0) - 3, z0 = Math.floor(bounds.z0) - 3, W = Math.ceil(bounds.x1) + 4 - x0, D = Math.ceil(bounds.z1) + 4 - z0;
    const kind = [base === 'none' ? 0 : base === 'cobbles' ? 1 : 2, paving === 'cobbles' ? 1 : 0, (seed % 997) / 997];
    const clamp = (v) => Math.max(-FAR, Math.min(FAR, v));
    const dist = new Float32Array(W * D * 3), on = new Uint8Array(W * D);
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i, x = x0 + i, z = z0 + j, e = clamp(edge(x, z));
      const p = e > -4 ? clamp(path(x, z)) : FAR, b = e > 0 ? clamp(bed(x, z)) : -FAR;
      dist[k * 3] = e; dist[k * 3 + 1] = p; dist[k * 3 + 2] = b;
      on[k] = (kind[0] && e > -1.6) || p < 1.5 || b > -1.5 ? 1 : 0;
    }
    const index = new Int32Array(W * D).fill(-1), pos = [], nor = [], uv = [], ds = [], ks = [], idx = [], n = new THREE.Vector3();
    const vert = (i, j) => {
      const k = j * W + i;
      if (index[k] >= 0) return index[k];
      const x = x0 + i, z = z0 + j;
      pos.push(x, Math.max(H(x, z), H(x + 0.8, z), H(x - 0.8, z), H(x, z + 0.8), H(x, z - 0.8)) + LIFT, z);
      terrain.getNormal(x, z, n);
      nor.push(n.x, n.y, n.z); uv.push(x, z);
      ds.push(dist[k * 3], dist[k * 3 + 1], dist[k * 3 + 2]); ks.push(...kind);
      return (index[k] = pos.length / 3 - 1);
    };
    for (let j = 0; j < D - 1; j++) for (let i = 0; i < W - 1; i++) {
      const k = j * W + i;
      if (!on[k] && !on[k + 1] && !on[k + W] && !on[k + W + 1]) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
    if (!idx.length) return null;
    const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute;
    g.setAttribute('position', new F(pos, 3)); g.setAttribute('normal', new F(nor, 3)); g.setAttribute('uv', new F(uv, 2));
    g.setAttribute('aDist', new F(ds, 3)); g.setAttribute('aKind', new F(ks, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.name = 'park-ground';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  drop(mesh) { if (mesh) { this.group.remove(mesh); mesh.geometry.dispose(); } }

  dispose() {
    for (const m of [...this.group.children]) this.drop(m);
    this.ctx.scene.remove(this.group);
    if (this.material) this.material.dispose();
  }
}

/** Metres outside the nearest of a layout's paths and plaza (negative on them). */
export function pathField({ paths, plaza }) {
  const segs = [];
  for (const { pts, w } of paths) for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dz = b.z - a.z;
    segs.push([a.x, a.z, dx, dz, 1 / (dx * dx + dz * dz || 1), w / 2]);
  }
  return (x, z) => {
    let best = plaza ? Math.hypot(plaza.x - x, plaza.z - z) - plaza.r : Infinity;
    for (const [ax, az, dx, dz, k, r] of segs) {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) * k)), d = Math.hypot(x - ax - dx * t, z - az - dz * t) - r;
      if (d < best) best = d;
    }
    return best;
  };
}

/** Metres inside the nearest of a list of turned rectangles (negative outside). */
export function rectField(rects) {
  const R = rects.map((r) => [r.x, r.z, Math.cos(r.yaw), Math.sin(r.yaw), r.w / 2, r.d / 2]);
  return (x, z) => {
    let best = -Infinity;
    for (const [cx, cz, c, s, w, d] of R) {
      const dx = x - cx, dz = z - cz, u = Math.abs(dx * c - dz * s) - w, v = Math.abs(dx * s + dz * c) - d;
      const o = Math.max(u, v), e = o > 0 && u > 0 && v > 0 ? -Math.hypot(u, v) : -o;
      if (e > best) best = e;
    }
    return best;
  };
}
