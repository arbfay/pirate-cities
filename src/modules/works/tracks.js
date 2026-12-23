/**
 * Cart tracks across open ground, from where people work to the street: a strip of beaten earth that lies on the terrain
 * and fades into the grass on both sides.
 */
import * as THREE from 'three';

const WIDTH = 3.4, STEP = 2.5, DIR = '/assets/shared/brown_mud_dry/';

export class Tracks {
  constructor(ctx, group) { this.ctx = ctx; this.group = group; this.meshes = new Map(); }
  async init() {
    const { assets, engine } = this.ctx, t = await assets.loadPBR({ map: DIR + 'color.jpg', normalMap: DIR + 'normal.jpg' }, { repeat: [1, 1], anisotropy: engine.maxAnisotropy });
    const m = this.material = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: 1, color: 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    m.name = 'cart-track';
    m.customProgramCacheKey = () => 'cart-track-2';
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aSide; varying float vSide;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSide = aSide; transformed.y += 0.0011 * max(0.0, distance(cameraPosition, transformed) - 90.0);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSide;')
        .replace('#include <map_fragment>', `#include <map_fragment>
float tkS = abs(vSide), tkRut = smoothstep(0.16, 0.0, abs(tkS - 0.42)), tkN = texture2D(map, vMapUv * 0.37).g;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11))) * vec3(1.16, 1.0, 0.80), 0.75) * mix(0.95, 0.62, tkRut);
diffuseColor.a *= smoothstep(1.0, 0.45, tkS + (tkN - 0.3) * 0.9) * 0.88;`);
    };
    engine.registerMaterial(m);
  }
  /** Lay the track of `id` from one spot to another, or take it away. */
  lay(id, from, to) {
    this.drop(id);
    if (!to) return;
    const { terrain } = this.ctx.world, dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz);
    if (l < 6) return;
    const n = Math.ceil(l / STEP), pos = [], uv = [], side = [], idx = [], nor = [], px = -dz / l, pz = dx / l, bow = Math.min(5, l * 0.08) * (Math.sin(from.x * 0.7 + from.z) > 0 ? 1 : -1), v = new THREE.Vector3();
    for (let k = 0; k <= n; k++) {
      const t = k / n, off = bow * Math.sin(t * Math.PI) + 0.5 * Math.sin(t * 9 + from.x);
      for (let q = -1; q <= 1; q += 0.5) {
        const x = from.x + dx * t + px * (off + q * WIDTH / 2), z = from.z + dz * t + pz * (off + q * WIDTH / 2);
        terrain.getNormal(x, z, v);
        pos.push(x, terrain.getHeight(x, z) + 0.06, z); nor.push(v.x, v.y, v.z); uv.push(q * WIDTH / 6.8, t * l / 3.4); side.push(q);
        if (k < n && q < 1) { const a = k * 5 + (q + 1) * 2; idx.push(a, a + 1, a + 5, a + 1, a + 6, a + 5); }
      }
    }
    const g = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute;
    g.setAttribute('position', new F(pos, 3)); g.setAttribute('normal', new F(nor, 3)); g.setAttribute('uv', new F(uv, 2)); g.setAttribute('aSide', new F(side, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.name = 'cart-track'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.renderOrder = 1;
    mesh.userData = { from, to };
    this.group.add(mesh);
    this.meshes.set(id, mesh);
  }
  drape() { for (const [id, m] of [...this.meshes]) this.lay(id, m.userData.from, m.userData.to); }
  drop(id) { const m = this.meshes.get(id); if (m) { this.group.remove(m); m.geometry.dispose(); this.meshes.delete(id); } }
  dispose() { for (const id of [...this.meshes.keys()]) this.drop(id); if (this.material) this.material.dispose(); }
}
