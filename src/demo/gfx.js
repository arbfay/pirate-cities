/**
 * demo — shared graphics helpers.
 *
 * The demo haven adds a handful of things no module owns: the ground inside the blocks, the fort and the
 * other landmarks, the jetties and the ships. They all want the same ingredients — real CC0 PBR sets from
 * `public/assets/shared`, world-space UVs so a 90 m rampart does not stretch one texture tile across itself,
 * per-vertex tint for weathering, and merged geometry so none of it costs draw calls.
 *
 * Everything here is deterministic: no Math.random, no time dependence.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bakeModel } from '../shared/bakeModel.js';
import { buildRig, makeRatlineTexture, makeSailTexture } from './rig.js';
import { makeFlagGeometry, makeFlagMaterial, makeJollyRogerTexture } from '../shared/flag.js';

const BASE = '/assets/shared/';

/** Poly Haven sets (color / normal / ARM) shared with the buildings, roads and lots. */
const SETS = {
  cobble: 'cobblestone_floor_04', rubble: 'cobblestone_large_01', earth: 'brown_mud_dry',
  coral: 'coral_stone_wall', plaster: 'damaged_plaster', planks: 'weathered_brown_planks',
  timber: 'old_planks_02', shakes: 'roof_slates_02', tiles: 'roof_09',
};
/** Hulls: model id, scale to life size, and the turn that points the bow along +X. */
const SHIPS = {
  galleon: { id: 'dutch_ship_large_01', scale: 1.28, yaw: 0 },
  pinnace: { id: 'ship_pinnace', scale: 0.62, yaw: Math.PI / 2 },
};

/** sRGB hex → linear RGB triple (vertex colours are consumed linearly). */
export function lin(hex) {
  const c = new THREE.Color(hex);
  c.convertSRGBToLinear();
  return [c.r, c.g, c.b];
}

export class Gfx {
  constructor(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    this.group.name = 'demo';
    ctx.scene.add(this.group);
    this.mats = new Map();
    this.emissives = [];
    this.ships = {};
    this.rigs = {};
    this._off = null;
  }

  async load() {
    const { assets, engine } = this.ctx;
    const tex = {};
    const jobs = Object.entries(SETS).map(async ([key, dir]) => {
      const f = (n) => `${BASE}${dir}/${n}.jpg`;
      tex[key] = await assets.loadPBR({ map: f('color'), normalMap: f('normal'), roughnessMap: f('arm'), aoMap: f('arm') }, { anisotropy: engine.maxAnisotropy });
    });
    for (const [key, spec] of Object.entries(SHIPS)) {
      jobs.push(assets.loadGLTF(`${BASE}models/${spec.id}/${spec.id}.glb`).then((gltf) => {
        // the models are authored with the waterline at y = 0
        const baked = bakeModel(gltf.scene, { scale: spec.scale, yaw: spec.yaw, centre: false, ground: false });
        for (const p of baked.parts) engine.registerMaterial(p.material);
        this.ships[key] = baked;
      }).catch((err) => console.warn('[demo] ship model missing:', spec.id, err && err.message)));
    }
    await Promise.all(jobs);
    this.tex = tex;

    const M = (name, set, o = {}) => {
      const mat = new THREE.MeshStandardMaterial({
        ...(set ? tex[set] : {}),
        color: o.gain ? new THREE.Color().setRGB(...o.gain) : new THREE.Color(o.color != null ? o.color : 0xffffff),
        roughness: o.roughness != null ? o.roughness : 1,
        metalness: o.metalness || 0,
        vertexColors: true,
        side: o.side || THREE.FrontSide,
        emissive: o.emissive || 0x000000,
        emissiveIntensity: 0,
      });
      if (o.normalScale) mat.normalScale.set(o.normalScale, o.normalScale);
      mat.name = 'demo-' + name;
      engine.registerMaterial(mat);
      this.mats.set(name, mat);
      return mat;
    };

    // Textured materials hold the tint in material.color (a linear gain over the scan) and take the vertex
    // colour as a MODULATION around 1.0: macro dirt, wear, per-instance variation. The untextured ones are
    // white and let the vertex colour be the albedo.
    M('rubble', 'rubble', { gain: [0.72, 0.76, 0.84], normalScale: 1.6 });
    M('earth', 'earth', { gain: [0.96, 1.07, 1.32], roughness: 1.2, normalScale: 1.4 });
    // Courts and yards: vertex colour is (brightness, share still sound, share gone to grass), see patchCourt.
    patchCourt(M('court_setts', 'cobble', { gain: [0.66, 0.66, 0.68], normalScale: 1.5 }), tex.earth.map, [0.98, 0.92, 0.88]);
    patchCourt(M('court_rubble', 'rubble', { gain: [0.62, 0.62, 0.64], normalScale: 1.6 }), tex.earth.map, [1.04, 0.97, 0.92]);
    patchCourt(M('court_earth', 'earth', { gain: [0.86, 0.86, 0.94], roughness: 1.2, normalScale: 1.4 }), null, [0.075, 0.090, 0.030]);
    M('coral', 'coral', { gain: [1.02, 1.0, 0.96], normalScale: 1.6 });
    M('plaster', 'plaster', { gain: [1.10, 1.12, 1.10], normalScale: 1.4 });
    M('planks', 'planks', { gain: [1.45, 1.50, 1.60], normalScale: 1.4 });
    M('timber', 'timber', { gain: [1.55, 1.45, 1.32], normalScale: 1.4 });
    M('shakes', 'shakes', { gain: [0.66, 0.56, 0.45], normalScale: 1.6 });
    M('tiles', 'tiles', { gain: [0.98, 0.60, 0.44], normalScale: 1.5 });
    M('iron', null, { color: 0x2a2725, roughness: 0.6, metalness: 0.6 });
    M('cloth', null, { roughness: 0.95, side: THREE.DoubleSide });
    // Night-lit: candles behind small panes, and beacon fires.
    this.emissives.push({ mat: M('window_lit', null, { color: 0x14110d, roughness: 0.35, emissive: 0xffa850 }), day: 0, night: 2.2 });
    this.emissives.push({ mat: M('fire', null, { color: 0x1c1008, roughness: 0.8, emissive: 0xff7a22 }), day: 0.6, night: 6.0 });
    // running gear for the ships
    const cloth = (key, o) => {
      const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.94, ...o });
      m.name = 'demo-' + key;
      engine.registerMaterial(m);
      return m;
    };
    this.rigMats = {
      wood: cloth('spars', { ...tex.timber, color: new THREE.Color().setRGB(1.15, 0.98, 0.80), side: THREE.FrontSide }),
      rope: cloth('rope', { color: 0x1d1712, side: THREE.FrontSide }),
      sail: cloth('sail', { map: makeSailTexture(false) }),
      black: cloth('sail-black', { map: makeSailTexture(true) }),
      ratline: cloth('ratline', { map: makeRatlineTexture(), alphaTest: 0.32 }),
    };
    this.flagMat = makeFlagMaterial(makeJollyRogerTexture(), engine.globalUniforms.uTime);
    this.flagMat.name = 'demo-flag';
    engine.registerMaterial(this.flagMat);

    this._off = this.ctx.events.on('time:tick', () => this.updateNight());
    this.updateNight();
    return this;
  }

  updateNight() {
    const n = (this.ctx.world.env && this.ctx.world.env.nightFactor) || 0;
    const k = Math.min(1, Math.max(0, n * 1.25));
    for (const e of this.emissives) e.mat.emissiveIntensity = e.day + (e.night - e.day) * k;
  }

  mat(name) {
    const m = this.mats.get(name);
    if (!m) throw new Error('[demo] unknown material ' + name);
    return m;
  }

  /** The black flag, hung from (x,y,z) and streaming along `yaw`. */
  flag(x, y, z, yaw, w = 4, h = 2.7, parent = this.group) {
    const mesh = new THREE.Mesh(makeFlagGeometry(w, h), this.flagMat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /**
   * A ship as a group of its own (bow along local +X, waterline at y = 0, `metres` per model unit in
   * userData.scale), or null if the hull is missing. Only the timber casts: sails and hull cover the ropes.
   */
  ship(kind, { rig = true, furled = false, cast = true } = {}) {
    const hull = this.ships[kind];
    if (!hull) return null;
    const g = new THREE.Group();
    g.name = 'demo-ship-' + kind;
    const add = (geometry, material, casts) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      mesh.layers.enable(this.ctx.engine.LAYER_REFLECTED);
      g.add(mesh);
    };
    for (const { geometry, material } of hull.parts) add(geometry, material, cast);
    const { scale } = SHIPS[kind];
    if (rig) {
      const key = `${kind}:${furled}`;
      const parts = this.rigs[key] || (this.rigs[key] = buildRig(kind, { furled }));
      for (const [k, geo] of Object.entries(parts)) {
        if (!geo) continue;
        if (!geo.userData.scaled) { geo.scale(scale, scale, scale); geo.computeBoundingSphere(); geo.userData.scaled = true; }
        add(geo, this.rigMats[k], cast && k !== 'rope' && k !== 'ratline');
      }
    }
    g.userData.scale = scale;
    this.group.add(g);
    return g;
  }

  /**
   * Merge `geos` into one mesh with material `name` and add it to the demo group.
   * Ground surfaces should not cast (they are flat) but must receive.
   */
  mesh(name, geos, o = {}) {
    // mergeGeometries refuses a mix of indexed and non-indexed inputs, and the demo mixes
    // BoxGeometry/CylinderGeometry (indexed) with its own hand-built shells (not) — so flatten.
    const list = geos.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
    if (!list.length) return null;
    const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
    if (!geo) { console.warn('[demo] merge failed for', name, list.length); return null; }
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.mat(name));
    mesh.name = 'demo-' + name + (o.tag ? '-' + o.tag : '');
    mesh.castShadow = o.cast !== false;
    mesh.receiveShadow = o.receive !== false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (o.reflected !== false) mesh.layers.enable(this.ctx.engine.LAYER_REFLECTED);
    if (o.noAO) mesh.layers.enable(this.ctx.engine.LAYER_NO_AO);
    if (o.renderOrder) mesh.renderOrder = o.renderOrder;
    this.group.add(mesh);
    return mesh;
  }

  dispose() {
    if (this._off) this._off();
    this.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.group.parent && this.group.parent.remove(this.group);
  }
}

// ------------------------------------------------------------------------------------------------
// geometry helpers — every geometry carries position/normal/uv/color so any two can be merged.

const WHITE = [1, 1, 1];

/** Attach (or overwrite) a flat vertex colour. */
export function tint(geo, rgb) {
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const c = rgb || WHITE;
  for (let i = 0; i < n; i++) { arr[i * 3] = c[0]; arr[i * 3 + 1] = c[1]; arr[i * 3 + 2] = c[2]; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function ensure(geo, rgb) {
  if (!geo.attributes.color) tint(geo, rgb);
  else if (rgb) {
    const a = geo.attributes.color;
    for (let i = 0; i < a.count; i++) a.setXYZ(i, rgb[0], rgb[1], rgb[2]);
    a.needsUpdate = true;
  }
  if (!geo.attributes.uv) {
    const n = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  return geo;
}

/** Box with world-scaled UVs (`tile` metres per texture repeat). */
export function box(w, h, d, tile = 2, rgb) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // BoxGeometry vertex groups: +X, -X, +Y, -Y, +Z, -Z — 4 verts each.
  const spans = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = spans[f];
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * su / tile, uv.getY(k) * sv / tile);
    }
  }
  uv.needsUpdate = true;
  return ensure(g, rgb);
}

/** Cylinder / cone / prism with world-scaled UVs. */
export function cyl(rTop, rBot, h, seg = 12, tile = 2, rgb, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  const uv = g.attributes.uv, circ = Math.PI * (rTop + rBot);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ / tile, uv.getY(i) * h / tile);
  uv.needsUpdate = true;
  return ensure(g, rgb);
}

/** Gable roof: ridge along local X, eaves at y=0, apex at y=h. */
export function gable(w, h, d, tile = 2, rgb) {
  const hw = w / 2, hd = d / 2;
  const tri = [];
  const P = (x, y, z) => ({ x, y, z });
  const quad = (a, b, c, e) => { tri.push([a, b, c], [a, c, e]); };
  // two pitched planes
  quad(P(-hw, 0, hd), P(hw, 0, hd), P(hw, h, 0), P(-hw, h, 0));
  quad(P(hw, 0, -hd), P(-hw, 0, -hd), P(-hw, h, 0), P(hw, h, 0));
  // gable ends
  tri.push([P(hw, 0, hd), P(hw, 0, -hd), P(hw, h, 0)]);
  tri.push([P(-hw, 0, -hd), P(-hw, 0, hd), P(-hw, h, 0)]);
  return fromTriangles(orientOutward(tri, { x: 0, y: h * 0.35, z: 0 }), tile, rgb);
}

/**
 * Flip any triangle whose face normal points back towards `ref` — the cheap way to guarantee a
 * hand-built shell (a roof, a hipped lid) has consistent outward normals whichever way its stations
 * were walked. A face lit from behind reads as pure black.
 */
export function orientOutward(tris, ref = { x: 0, y: 0, z: 0 }) {
  for (const t of tris) {
    const [a, b, c] = t;
    const nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
    const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const ox = (a.x + b.x + c.x) / 3 - ref.x, oy = (a.y + b.y + c.y) / 3 - ref.y, oz = (a.z + b.z + c.z) / 3 - ref.z;
    if (nx * ox + ny * oy + nz * oz < 0) { t[1] = c; t[2] = b; }
  }
  return tris;
}

/** Build a geometry from explicit triangles with tri-planar-ish world UVs. */
export function fromTriangles(tris, tile = 2, rgb) {
  const n = tris.length * 3;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let k = 0;
  for (const t of tris) {
    const [a, b, c] = t;
    let nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
    let ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    let nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    for (const p of t) {
      pos[k * 3] = p.x; pos[k * 3 + 1] = p.y; pos[k * 3 + 2] = p.z;
      nrm[k * 3] = nx; nrm[k * 3 + 1] = ny; nrm[k * 3 + 2] = nz;
      if (ay >= ax && ay >= az) { uv[k * 2] = p.x / tile; uv[k * 2 + 1] = p.z / tile; }
      else if (ax >= az) { uv[k * 2] = p.z / tile; uv[k * 2 + 1] = p.y / tile; }
      else { uv[k * 2] = p.x / tile; uv[k * 2 + 1] = p.y / tile; }
      k++;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return ensure(g, rgb);
}

/** Move / rotate (about Y) / scale a geometry in place. */
export function at(geo, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) {
  if (sx !== 1 || sy !== 1 || sz !== 1) geo.scale(sx, sy, sz);
  if (ry) geo.rotateY(ry);
  geo.translate(x, y, z);
  return geo;
}

/** A 4-point convex quad (world coords, y each) as two triangles with world-space UVs. */
export function quadXZ(p0, p1, p2, p3, tile = 2, rgb) {
  const pos = new Float32Array(18), uv = new Float32Array(12), nrm = new Float32Array(18);
  const pts = [p0, p1, p2, p0, p2, p3];
  for (let i = 0; i < 6; i++) {
    pos[i * 3] = pts[i].x; pos[i * 3 + 1] = pts[i].y; pos[i * 3 + 2] = pts[i].z;
    uv[i * 2] = pts[i].x / tile; uv[i * 2 + 1] = pts[i].z / tile;
  }
  for (let t = 0; t < 2; t++) {
    const a = pts[t * 3], b = pts[t * 3 + 1], c = pts[t * 3 + 2];
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (let i = 0; i < 3; i++) { const k = (t * 3 + i) * 3; nrm[k] = nx; nrm[k + 1] = ny; nrm[k + 2] = nz; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return ensure(g, rgb);
}

/** Vertical quad between two ground points, dropping `depth` (a kerb face / skirt). */
export function skirtQuad(ax, ay, az, bx, by, bz, depth, tile = 2, rgb) {
  return quadXZ(
    { x: ax, y: ay, z: az }, { x: bx, y: by, z: bz },
    { x: bx, y: by - depth, z: bz }, { x: ax, y: ay - depth, z: az }, tile, rgb,
  );
}

/**
 * A terrain-conforming paved surface.
 *
 * `cells(u, v)` returns null to leave a cell out, or a `{ mat, rgb, tile }` descriptor. Cells are
 * emitted per material bucket and the boundary of each bucket gets a vertical kerb skirt, which is
 * what gives every paved area a real edge for contact shadows and AO instead of a floating decal.
 *
 * @param {{ u0,u1,v0,v1, step, toWorld(u,v), heightAt(x,z), cell(u,v), lift, skirt }} o
 * @returns {Map<string, THREE.BufferGeometry[]>}
 */
export function pavedField(o) {
  const { u0, u1, v0, v1, step, toWorld, heightAt, cell } = o;
  const lift = o.lift != null ? o.lift : 0.17;
  const skirt = o.skirt != null ? o.skirt : 0.42;
  const nu = Math.max(1, Math.round((u1 - u0) / step));
  const nv = Math.max(1, Math.round((v1 - v0) / step));
  // The city frame may be left- or right-handed against world XZ depending on which way the coast
  // runs. Emit the winding that makes the ground normal point UP either way, or every paved metre is
  // back-face culled and invisible.
  const oa = toWorld(u0, v0), ob = toWorld(u0 + step, v0), oc = toWorld(u0, v0 + step);
  const flip = ((ob.x - oa.x) * (oc.z - oa.z) - (ob.z - oa.z) * (oc.x - oa.x)) > 0;
  const out = new Map();
  const desc = new Array((nu + 1) * (nv + 1)).fill(null);
  const pt = new Array((nu + 1) * (nv + 1)).fill(null);
  const idx = (i, j) => j * (nu + 1) + i;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = u0 + i * step, v = v0 + j * step;
      const w = toWorld(u, v);
      pt[idx(i, j)] = { x: w.x, y: heightAt(w.x, w.z) + lift, z: w.z };
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      desc[idx(i, j)] = cell(u0 + (i + 0.5) * step, v0 + (j + 0.5) * step);
    }
  }
  const push = (matName, g) => {
    let a = out.get(matName);
    if (!a) out.set(matName, (a = []));
    a.push(g);
  };
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const d = desc[idx(i, j)];
      if (!d) continue;
      const a = pt[idx(i, j)], b = pt[idx(i + 1, j)], c = pt[idx(i + 1, j + 1)], e = pt[idx(i, j + 1)];
      push(d.mat, flip ? quadXZ(a, e, c, b, d.tile || 2, d.rgb) : quadXZ(a, b, c, e, d.tile || 2, d.rgb));
      // kerb skirts on any edge that leaves the paved set
      const nb = [
        [i - 1, j, a, e], [i + 1, j, c, b], [i, j - 1, b, a], [i, j + 1, e, c],
      ];
      for (const [ni, nj, p, q] of nb) {
        const inside = ni >= 0 && ni < nu && nj >= 0 && nj < nv && desc[idx(ni, nj)];
        if (inside) continue;
        const [s, e2] = flip ? [q, p] : [p, q];
        push(d.mat, skirtQuad(s.x, s.y, s.z, e2.x, e2.y, e2.z, skirt, d.tile || 2, d.rgb));
      }
    }
  }
  return out;
}

/** Merge one bucket map into another (used to gather many blocks into one mesh per material). */
export function mergeInto(target, add) {
  for (const [k, v] of add) {
    let a = target.get(k);
    if (!a) target.set(k, (a = []));
    for (const g of v) a.push(g);
  }
  return target;
}

/** Bucket helper for structures: `push(mat, geo)`. */
export class Bucket {
  constructor() { this.map = new Map(); }
  push(mat, geo) {
    if (!geo) return this;
    let a = this.map.get(mat);
    if (!a) this.map.set(mat, (a = []));
    a.push(geo);
    return this;
  }
  add(mat, geo, x, y, z, ry = 0, rgb) {
    if (rgb) tint(geo, rgb);
    return this.push(mat, at(geo, x, y, z, ry));
  }
  emit(gfx, opts = {}) {
    const made = [];
    for (const [mat, geos] of this.map) made.push(gfx.mesh(mat, geos, opts));
    this.map.clear();
    return made;
  }
  get count() { let n = 0; for (const v of this.map.values()) n += v.length; return n; }
}

/* ------------------------------------------------------------------------------------------------ */

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Building kit: parts are given in a local frame (u right, y up, w front) and land in the world at
 * (x, y, z) turned by `yaw`. `put` leaves movable things (casks, guns, lanterns) to the props module.
 */
export class Kit {
  constructor(gfx, bucket, x, y, z, yaw) { Object.assign(this, { gfx, bucket, x, y, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw) }); }

  world(u, w) { return { x: this.x + u * this.c + w * this.s, z: this.z - u * this.s + w * this.c }; }

  add(mat, geo, u, v, w, ry = 0, rgb) {
    if (rgb) tint(geo, rgb);
    if (ry) geo.rotateY(ry);
    geo.translate(u, v, w).rotateY(this.yaw).translate(this.x, this.y, this.z);
    this.bucket.push(mat, geo);
    return this;
  }
  /** Box standing on height `v`. */
  block(mat, u, v, w, width, height, depth, { tile = 3, ry = 0, rgb } = {}) {
    return this.add(mat, box(width, height, depth, tile), u, v + height / 2, w, ry, rgb);
  }
  /** Squared or round spar between two local points. */
  beam(a, b, t = 0.2, { mat = 'timber', round = false, rgb } = {}) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), len = p.distanceTo(q);
    const geo = round ? cyl(t * 0.42, t * 0.5, len, 7, 1.5) : box(t, len, t, 1.5);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, q.clone().sub(p).normalize()));
    return this.add(mat, geo, (p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2, 0, rgb);
  }
  /** Straight-sided mass on any footprint [[u,w],…], leaning in by `batter` metres at the top. */
  mass(mat, pts, v, height, { batter = 0, tile = 3.4, top = mat, topTile = tile, rgb } = {}) {
    const upper = batter ? insetPolygon(pts, batter) : pts;
    const area = pts.reduce((a, [x, z], i) => { const [X, Z] = pts[(i + 1) % pts.length]; return a + x * Z - X * z; }, 0);
    const walls = [], V = ([x, z], y) => ({ x, y, z });
    pts.forEach((p, i) => {
      const k = (i + 1) % pts.length, a = V(p, 0), b = V(pts[k], 0), c = V(upper[k], height), d = V(upper[i], height);
      if (area > 0) walls.push([a, c, b], [a, d, c]); else walls.push([a, b, c], [a, c, d]);
    });
    this.add(mat, fromTriangles(walls, tile, rgb), 0, v, 0);
    const lid = THREE.ShapeUtils.triangulateShape(upper.map(([x, z]) => new THREE.Vector2(x, z)), []).map((t) => {
      const [a, b, c] = t.map((i) => V(upper[i], height));
      return (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0 ? [a, b, c] : [a, c, b];
    });
    return this.add(top, fromTriangles(lid, topTile, rgb), 0, v, 0);
  }
  /** Breast wall along the rim of a rampart, notched for guns. Returns the gun positions. */
  parapet(mat, pts, v, { inset = 0.6, height = 1.25, gap = 1.3, bay = 7, rgb } = {}) {
    const rim = insetPolygon(pts, inset), guns = [];
    const area = pts.reduce((a, [x, z], i) => { const [X, Z] = pts[(i + 1) % pts.length]; return a + x * Z - X * z; }, 0);
    rim.forEach(([x0, z0], i) => {
      const [x1, z1] = rim[(i + 1) % rim.length], len = Math.hypot(x1 - x0, z1 - z0);
      const du = (x1 - x0) / len, dw = (z1 - z0) / len, ry = Math.atan2(-dw, du);
      const n = Math.floor(len / bay);
      const cuts = [0];
      for (let k = 0; k < n; k++) { const m = len * (k + 0.5) / n; cuts.push(m - gap / 2, m + gap / 2); guns.push({ u: x0 + du * m, w: z0 + dw * m, yaw: Math.atan2(area > 0 ? dw : -dw, area > 0 ? -du : du) }); }
      cuts.push(len);
      for (let k = 0; k < cuts.length; k += 2) {
        const a = cuts[k], b = cuts[k + 1];
        if (b - a > 0.3) this.block(mat, x0 + du * (a + b) / 2, v, z0 + dw * (a + b) / 2, b - a, height, 1.0, { ry, rgb });
      }
    });
    return guns;
  }
  /** Hipped lid over w × d, ridge along u. */
  hip(mat, u, v, w, width, rise, depth, { ridge = Math.max(0, width - depth), ry = 0, tile = 3, rgb } = {}) {
    const W = width / 2, D = depth / 2, R = ridge / 2, P = (x, y, z) => ({ x, y, z });
    const a = P(-W, 0, D), b = P(W, 0, D), c = P(W, 0, -D), d = P(-W, 0, -D), e = P(-R, rise, 0), f = P(R, rise, 0);
    const tris = [[a, b, f], [a, f, e], [c, d, e], [c, e, f], [b, c, f], [d, a, e], [a, c, b], [a, d, c]];
    return this.add(mat, slopeUv(fromTriangles(orientOutward(tris, P(0, rise * 0.3, 0)), 1, rgb), tile), u, v, w, ry);
  }
  /** Pitched lid, ridge along u. */
  gable(mat, u, v, w, width, rise, depth, { ry = 0, tile = 3, rgb } = {}) {
    return this.add(mat, slopeUv(gable(width, rise, depth, 1, rgb), tile), u, v, w, ry);
  }
  /** Small casement with plank shutters, on a wall whose outward normal is `ry` (0 = +w). */
  window(u, v, w, ry = 0, { width = 1.1, height = 1.5, shutters = [0.10, 0.17, 0.17] } = {}) {
    const n = [Math.sin(ry), Math.cos(ry)], t = [Math.cos(ry), -Math.sin(ry)];
    const at_ = (mat, side, out, W, H, D, rgb) => this.block(mat, u + t[0] * side + n[0] * out, v - H / 2, w + t[1] * side + n[1] * out, W, H, D, { ry, tile: 1.4, rgb });
    at_('window_lit', 0, 0.03, width, height, 0.08);
    for (const s of [-1, 1]) at_('timber', s * (width / 2 + 0.04), 0.06, 0.12, height + 0.2, 0.14);
    at_('timber', 0, 0.07, 0.07, height, 0.12);
    this.block('timber', u + n[0] * 0.1, v - height / 2 - 0.16, w + n[1] * 0.1, width + 0.5, 0.14, 0.3, { ry });
    this.block('timber', u + n[0] * 0.07, v + height / 2, w + n[1] * 0.07, width + 0.3, 0.16, 0.18, { ry });
    if (shutters) for (const s of [-1, 1]) at_('cloth', s * (width * 0.8 + 0.12), 0.05, width * 0.52, height, 0.07, shutters);
    return this;
  }
  /** Plank door with strap hinges. */
  door(u, v, w, ry = 0, width = 1.3, height = 2.2) {
    const n = [Math.sin(ry), Math.cos(ry)];
    this.block('timber', u + n[0] * 0.05, v, w + n[1] * 0.05, width, height, 0.12, { ry, tile: 1.6 });
    for (const k of [0.25, 0.75]) this.block('iron', u + n[0] * 0.13, v + height * k, w + n[1] * 0.13, width * 0.9, 0.09, 0.03, { ry });
    return this;
  }
  /** Sentry box: a pepper-pot turret on the rim of a wall. */
  garita(u, v, w, r = 1.25) {
    this.add('coral', cyl(r, r * 0.55, 1.3, 9, 2.4), u, v - 0.65, w);
    this.add('coral', cyl(r, r, 2.7, 9, 2.4), u, v + 1.35, w);
    this.add('shakes', cyl(0.05, r * 1.25, 1.6, 9, 2), u, v + 3.5, w);
    for (let k = 0; k < 4; k++) { const a = k * 1.571 + 0.78; this.block('window_lit', u + Math.sin(a) * r * 0.95, v + 1.2, w + Math.cos(a) * r * 0.95, 0.22, 0.9, 0.2, { ry: a }); }
    return this;
  }
  /** Flagpole with the black flag streaming from the truck. */
  pole(u, v, w, height = 12, size = 4.2) {
    this.beam([u, v, w], [u, v + height, w], 0.3, { round: true });
    const p = this.world(u, w);
    this.gfx.flag(p.x, this.y + v + height - size * 0.36, p.z, this.yaw + 0.5, size, size * 0.66);
    return this;
  }
  /** One prop from the props module, facing local `yaw`. */
  put(kind, u, w, yaw = 0, { v = 0, ...o } = {}) {
    const api = this.gfx.ctx.world.props && this.gfx.ctx.world.props.api, p = this.world(u, w);
    if (api && api.place) api.place(kind, { ...p, y: this.y + v, yaw: this.yaw + yaw, ...o });
    return this;
  }
}

/**
 * Ground that has failed in patches. Below the noise threshold the paving holds; above it the second
 * surface shows: the earth scan for cobbles, trodden grass for bare yards. Deep hollows hold water.
 * Blending per pixel keeps the boundary ragged instead of stepping along the 4 m paving cells.
 */
function patchCourt(mat, under, gain) {
  mat.customProgramCacheKey = () => `demo-court-${under ? 'mud' : 'grass'}-v2`;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uUnder = { value: under };
    sh.uniforms.uUnderGain = { value: new THREE.Vector3(...gain) };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
uniform sampler2D uUnder; uniform vec3 uUnderGain;
float ct_h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ct_n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ct_h(i), ct_h(i + vec2(1, 0)), f.x), mix(ct_h(i + vec2(0, 1)), ct_h(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', /* glsl */`
  vec3 ctTop = texture2D(map, vMapUv).rgb;
  float ctN = ct_n(vMapUv * 0.23) * 0.52 + ct_n(vMapUv * 0.71 + 7.0) * 0.30 + ct_n(vMapUv * 3.1) * 0.18;
  float ctLost = smoothstep(-0.05, 0.07, ctN - mix(0.26, 0.74, vColor.g) - (dot(ctTop, vec3(0.33)) - 0.25) * 0.35);
  ${under ? 'vec3 ctUnder = texture2D(uUnder, vMapUv * 1.07 + 0.31).rgb * uUnderGain;' : 'vec3 ctUnder = uUnderGain * (0.65 + 0.7 * ct_n(vMapUv * 9.0));'}
  float ctPool = ${under ? 'smoothstep(0.76, 0.79, ct_n(vMapUv * 0.55 + 3.0) * 0.7 + ctN * 0.4) * ctLost' : '0.0'};
  ${under ? 'diffuseColor.rgb *= mix(ctTop, ctUnder, ctLost);' : 'diffuseColor.rgb = mix(diffuseColor.rgb * ctTop, ctUnder, ctLost * 0.85);'}
  // broad stains, so the scan's own repeat never shows from the air
  diffuseColor.rgb *= 0.74 + 0.52 * ct_n(vMapUv * 0.085 + 11.0);
  float ctTurf = smoothstep(-0.10, 0.10, vColor.b * 1.25 - 0.12 - ct_n(vMapUv * 0.16 + 5.0) * 0.55 - ct_n(vMapUv * 0.62) * 0.30 - ct_n(vMapUv * 4.0) * 0.15);
  float ctBlade = ct_n(vMapUv * 34.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.050, 0.067, 0.019) * (0.55 + 0.55 * ctBlade + 0.45 * ct_n(vMapUv * 0.4 + 2.0)), ctTurf * 0.94);
  ctPool *= 1.0 - ctTurf;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.04, 0.03), ctPool * 0.8);`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.r;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.08, ctPool);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize(mix(normal, nonPerturbedNormal, max(max(ctLost * 0.55, ctPool * 0.95), ctTurf * 0.8)));');
  };
  return mat;
}

/** Move every edge of a polygon inwards by `d` and re-intersect neighbours (mitred). */
export function insetPolygon(pts, d) {
  const n = pts.length;
  const area = pts.reduce((a, [x, z], i) => { const [X, Z] = pts[(i + 1) % n]; return a + x * Z - X * z; }, 0);
  const sgn = area > 0 ? 1 : -1;
  const line = pts.map(([x, z], i) => {
    const [X, Z] = pts[(i + 1) % n], l = Math.hypot(X - x, Z - z) || 1, dx = (X - x) / l, dz = (Z - z) / l;
    return { x: x - dz * d * sgn, z: z + dx * d * sgn, dx, dz };
  });
  return line.map((b, i) => {
    const a = line[(i + n - 1) % n], det = a.dx * b.dz - a.dz * b.dx;
    if (Math.abs(det) < 1e-6) return [b.x, b.z];
    const t = ((b.x - a.x) * b.dz - (b.z - a.z) * b.dx) / det;
    return [a.x + a.dx * t, a.z + a.dz * t];
  });
}

/** Roof UVs: u along the eaves, v up the slope, so shakes and tiles course the right way. */
function slopeUv(g, tile) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), h = Math.hypot(nx, nz);
    if (h < 1e-3) continue;
    const along = (p.getX(i) * nz - p.getZ(i) * nx) / h, up = p.getY(i) / Math.max(0.2, Math.sqrt(1 - ny * ny));
    uv.setXY(i, along / tile, up / tile);
  }
  return g;
}
