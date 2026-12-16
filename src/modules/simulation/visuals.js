/**
 * Visuals owned by the simulation module:
 *   1. Service buildings — procedural PBR architecture (recipes.js) merged into one mesh per
 *      material, procedural fleet vehicles (vehicles.js), driveways to the nearest road (drop
 *      kerb via roads.api.sampleEdge), additive light pools at night, smoke / steam sources for
 *      the effects module. Per-building albedo jitter + base grime are baked as vertex colours.
 *   2. Stand-in massing blocks for the economy's synthetic stock (standins.js) until the
 *      buildings module delivers real buildings.
 *   3. Info-view overlay (infoview.js).
 * Textures: CC0 ambientCG sets (public/assets/simulation/tex), shared sets (public/assets/shared)
 * and seeded canvas textures (textures.js). Everything loads lazily.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, hashString } from '../../shared/random.js';
import { smoothstep } from '../../shared/math.js';
import { SERVICE_TYPES } from './services.js';
import { RECIPES, makeBuilder } from './recipes.js';
import { buildVehicle } from './vehicles.js';
import { makeLightPool } from './textures.js';
import { InfoViewOverlay } from './infoview.js';
import { StandInBuildings } from './standins.js';

const TEX = '/assets/simulation/tex/';
const SETS = {
  concrete: { dir: TEX + 'Concrete034/', files: { map: 'Color.jpg', normalMap: 'NormalGL.jpg', roughnessMap: 'Roughness.jpg' } },
  brick_yellow: { dir: '/assets/shared/bricks_yellow/', files: { map: 'color.jpg', normalMap: 'normal.jpg', roughnessMap: 'roughness.jpg', aoMap: 'ao.jpg' } },
  paving: { dir: TEX + 'PavingStones131/', files: { map: 'Color.jpg', normalMap: 'NormalGL.jpg', roughnessMap: 'Roughness.jpg', aoMap: 'AmbientOcclusion.jpg' } },
};
const NO_SHADOW = new Set(['paving', 'pool', 'kerb']);
const NO_AO = new Set(['pool']);
const WALL_KEYS = new Set(['stone', 'ochre', 'white']);

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();

export class ServiceVisuals {
  constructor(ctx, services) {
    this.ctx = ctx;
    this.services = services;
    this.group = new THREE.Group();
    this.group.name = 'service-buildings';
    ctx.scene.add(this.group);
    this.materials = null;
    this.meshes = new Map();
    this.smokeIds = [];
    this._dirty = false;
    this._loading = null;
    this.standins = new StandInBuildings(ctx);
    this.infoView = new InfoViewOverlay(ctx, services, this.standins);
    this._off = services.api.onChange(() => { this._dirty = true; this.infoView.markDirty(); this._terrainWatchUntil = performance.now() + 6000; });
    this._offInfo = ctx.events.on('services:infoview', (type) => this.infoView.setType(type));
    // the terrain may finish flattening after we built: re-fit once it reports changes
    this._terrainWatchUntil = 0;
    this._offTerrain = ctx.events.on('terrain:changed', () => { if (this.services.list.length && performance.now() < this._terrainWatchUntil) this._dirty = true; });
    this._offRoads = ctx.events.on('roads:changed', () => { if (this.services.list.length) this._dirty = true; });
    if (services.list.length) this._dirty = true;
  }

  /** Stand-in stock for the economy's synthetic building list (dropped once real buildings exist). */
  setStandIns(list) { this.standins.setList(list); this.infoView.markDirty(); }

  ensureLoaded() {
    if (this._loading) return this._loading;
    const { assets, engine } = this.ctx;
    this._loading = (async () => {
      const sets = {};
      await Promise.all(Object.entries(SETS).map(async ([key, s]) => {
        const files = {};
        for (const [slot, f] of Object.entries(s.files)) files[slot] = s.dir + f;
        sets[key] = await assets.loadPBR(files);
        for (const t of Object.values(sets[key])) t.anisotropy = engine.maxAnisotropy;
      }));

      const reg = (m) => engine.registerMaterial(m);
      const mk = (set, extra = {}, prep = null) => {
        const t = sets[set] || {};
        const params = { roughness: 1, metalness: t.metalnessMap ? 0.6 : 0 };
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (t[k]) params[k] = t[k];
        const m = new THREE.MeshStandardMaterial({ ...params, ...extra });
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
        if (prep) prep(m);                       // custom cache key + onBeforeCompile before registration
        return reg(m);
      };
      const paint = (color, roughness = 0.55, metalness = 0.1, extra = {}) => reg(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
      const wall = (set, extra = {}) => mk(set, { vertexColors: true, ...extra });

      const mats = {
        stone: wall('brick_yellow', { color: 0xdbc19a }),
        ochre: wall('concrete', { color: 0xf1a865 }),
        white: wall('concrete', { color: 0xffedcd }),
        kerb: mk('concrete', { color: 0xc7ae8b }),
        paving: mk('paving', { color: 0xe6cca0 }),
        roof: mk('concrete', { color: 0xbf4924, normalScale: new THREE.Vector2(0.5, 0.5) }),
        oak: paint(0x804424, 0.88, 0), dark: paint(0x39271e, 0.87, 0),
        blue: paint(0x17575b, 0.76, 0), red: paint(0x9c2920, 0.77, 0),
        sail: paint(0xffe6af, 0.9, 0), gold: paint(0xe4a64a, 0.35, 0.43),
        leaves: paint(0x3f6432, 0.94, 0), water: paint(0x228c9c, 0.23, 0.12),
        stable: reg(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })),
        glass: reg(new THREE.MeshStandardMaterial({ color: 0x293232, emissive: 0xff9b3d, roughness: 0.5 })),
        lamp: reg(new THREE.MeshStandardMaterial({ color: 0xfdb64f, emissive: 0xffaa46, roughness: 0.4 })),
        pool: new THREE.MeshBasicMaterial({ map: makeLightPool(), color: 0xffad56, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      };
      this.materials = mats;
      this._dirty = true;
    })();
    return this._loading;
  }

  /** Rebuild the merged meshes from the service list (one mesh per material). */
  rebuild() {
    this._dirty = false;
    if (!this.materials) return;
    const byKey = new Map();
    const push = (key, geo) => { if (!byKey.has(key)) byKey.set(key, []); byKey.get(key).push(geo); };
    const world = this.ctx.world;
    const smoke = [];
    for (const b of this.services.list) {
      const def = SERVICE_TYPES[b.type];
      const recipe = RECIPES[b.type];
      if (!def || !recipe) continue;
      const yaw = b.yaw || 0;
      // terrace level: the flattened lot level (services.place) or the highest pad corner
      const hx = def.w / 2, hd = def.d / 2, c = Math.cos(yaw), sn = Math.sin(yaw);
      let y = Number.isFinite(b.y) ? b.y : world.terrain.getHeight(b.x, b.z), lo = y;
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const h = world.terrain.getHeight(b.x + sx * hx * c + sz * hd * sn, b.z - sx * hx * sn + sz * hd * c);
        if (!b.flattened && h > y) y = h;
        if (h < lo) lo = h;
      }
      b.y = y;
      const rng = makeRng(hashString(b.id));
      const P = makeBuilder(y - lo);
      recipe(P, def, rng);
      // per-building albedo jitter (warm/cool, ±6 %) baked into the wall vertex colours with base grime
      const tint = [0.94 + rng() * 0.12, 0.94 + rng() * 0.12, 0.94 + rng() * 0.12];
      _q.setFromEuler(_e.set(0, yaw, 0));
      _m.compose(_v.set(b.x, y, b.z), _q, _s);
      for (const { key, geo } of P.list) {
        if (WALL_KEYS.has(key)) bakeGrime(geo, tint);
        geo.applyMatrix4(_m);
        push(key, geo);
      }
      for (const v of P.vehicles) {
        const parts = buildVehicle(v.model, makeRng(hashString(b.id + ':' + v.model + ':' + v.x.toFixed(1) + v.z.toFixed(1))));
        const lm = new THREE.Matrix4().compose(new THREE.Vector3(v.x, 0.02, v.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, v.yaw, 0)), _s);
        lm.premultiply(_m);
        for (const { key, geo } of parts) push(key, geo.applyMatrix4(lm));
      }
      for (const acc of P.access) buildDriveway(push, world, b, acc, _m);
      for (const sm of P.smoke) {
        const p = new THREE.Vector3(sm.x, sm.y, sm.z).applyMatrix4(_m);
        smoke.push({ ...sm, x: p.x, y: p.y, z: p.z });
      }
    }
    for (const mesh of this.meshes.values()) { this.group.remove(mesh); mesh.geometry.dispose(); }
    this.meshes.clear();
    for (const [key, geos] of byKey) {
      const mat = this.materials[key] || this.materials.stone;
      // mergeGeometries needs a uniform attribute set: position/normal/uv (+ color on wall keys)
      const keepColor = !!mat.vertexColors;
      for (const g of geos) {
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && !(keepColor && k === 'color')) g.deleteAttribute(k);
        if (keepColor && !g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        if (!g.attributes.normal) g.computeVertexNormals();
      }
      const indexed = geos.filter((g) => !!g.index).length;
      const list = indexed === geos.length || indexed === 0 ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g));
      const merged = mergeGeometries(list, false);
      for (const g of geos) g.dispose();
      if (!merged) { console.warn('[simulation] merge failed for', key); continue; }
      if (mat.aoMap && !merged.attributes.uv1) merged.setAttribute('uv1', merged.attributes.uv);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = 'services-' + key;
      mesh.castShadow = !NO_SHADOW.has(key);
      mesh.receiveShadow = !NO_AO.has(key);
      if (NO_AO.has(key)) mesh.layers.enable(this.ctx.engine.LAYER_NO_AO ?? 1);
      else mesh.layers.enable(this.ctx.engine.LAYER_REFLECTED ?? 3); // static architecture shows in planar water reflections
      if (key === 'pool') mesh.renderOrder = 6;
      this.group.add(mesh);
      this.meshes.set(key, mesh);
    }
    this._applySmoke(smoke);
  }

  _applySmoke(list) {
    const fx = this.ctx.world.effects && this.ctx.world.effects.api;
    if (!fx || typeof fx.addSource !== 'function') return;
    for (const id of this.smokeIds) fx.removeSource(id);
    this.smokeIds = list.map((s) => fx.addSource({ ...s, id: 'svc-' + this.smokeIds.length + '-' + s.x.toFixed(0) + '-' + s.z.toFixed(0) + '-' + s.kind }));
  }

  update(dt) {
    if (this._dirty) {
      if (!this.materials) this.ensureLoaded();
      else this.rebuild();
    }
    const night = this.ctx.world.env.nightFactor || 0;
    if (this.materials) {
      const m = this.materials;
      const soft = smoothstep(0.15, 0.7, night);
      m.lamp.emissiveIntensity = 1.5 * soft;
      m.glass.emissiveIntensity = 0.76 * soft;
      m.pool.opacity = 0.42 * soft;
      const pool = this.meshes.get('pool');
      if (pool) pool.visible = soft > 0.02;
    }
    this.standins.update();
    this.infoView.update(dt);
  }

  dispose() {
    this._off && this._off();
    this._offInfo && this._offInfo();
    this._offTerrain && this._offTerrain();
    this._offRoads && this._offRoads();
    const fx = this.ctx.world.effects && this.ctx.world.effects.api;
    if (fx) for (const id of this.smokeIds) fx.removeSource(id);
    for (const mesh of this.meshes.values()) { this.group.remove(mesh); mesh.geometry.dispose(); }
    if (this.materials) {
      this.materials.pool.map.dispose();
      for (const mat of Object.values(this.materials)) mat.dispose();
    }
    this.ctx.scene.remove(this.group);
    this.standins.dispose();
    this.infoView.dispose();
  }
}

/** Vertex colour = building tint × base grime (dark run-off in the lowest 2.6 m). Local space, pad at y = 0. */
function bakeGrime(geo, tint) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const g = 1 - 0.30 * (1 - smoothstep(0, 2.6, y));
    col[i * 3] = tint[0] * g; col[i * 3 + 1] = tint[1] * g; col[i * 3 + 2] = tint[2] * g;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Quad strip between edge A (a0→a1) and edge B (b0→b1), UVs in metres, y from the points. */
function strip(a0, a1, b0, b1, uvScale = 4, lift = 0) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([a0.x, a0.y + lift, a0.z, a1.x, a1.y + lift, a1.z, b0.x, b0.y + lift, b0.z, b1.x, b1.y + lift, b1.z]);
  const w = a0.distanceTo(a1), len = a0.distanceTo(b0);
  const uv = new Float32Array([0, 0, w / uvScale, 0, 0, len / uvScale, w / uvScale, len / uvScale]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  g.computeVertexNormals();
  // keep the strip facing up whatever the winding came out as
  if (g.attributes.normal.getY(0) < 0) { g.setIndex([0, 1, 2, 1, 3, 2]); g.computeVertexNormals(); }
  return g;
}

/** A short paved approach between the courtyard and the nearest street. */
function buildDriveway(push, world, b, acc, m) {
  const roads = world.roads && world.roads.api;
  if (!roads || typeof roads.nearest !== 'function' || typeof roads.sampleEdge !== 'function') return;
  const p = new THREE.Vector3(acc.x, 0, acc.z).applyMatrix4(m);
  const dir = new THREE.Vector3(acc.dx ?? 0, 0, acc.dz ?? 1).transformDirection(m).setY(0).normalize();
  const probe = p.clone().addScaledVector(dir, 10);
  const hit = roads.nearest(probe.x, probe.z, 45) || roads.nearest(p.x, p.z, 45);
  if (!hit || !hit.segment) return;
  const tan = new THREE.Vector3(hit.tangent.x, 0, hit.tangent.z).normalize();
  const nrm = new THREE.Vector3(-tan.z, 0, tan.x); // road normal (+side)
  const side = Math.sign(nrm.dot(new THREE.Vector3(p.x - hit.point.x, 0, p.z - hit.point.z))) || 1;
  const edge = roads.sampleEdge(hit.segment.id, hit.t, side);
  if (!edge) return;
  const E = new THREE.Vector3(edge.x, edge.y, edge.z);
  const toRoad = new THREE.Vector3(E.x - p.x, 0, E.z - p.z);
  const len = toRoad.length();
  if (len < 0.8 || len > 45 || toRoad.dot(dir) <= 0) return;
  const w = acc.w || 7;
  const lat = new THREE.Vector3(-dir.z, 0, dir.x);
  if (tan.dot(lat) < 0) tan.negate();
  const A = p.clone().setY(b.y + 0.135);
  const a0 = A.clone().addScaledVector(lat, -w / 2), a1 = A.clone().addScaledVector(lat, w / 2);
  const b0 = E.clone().addScaledVector(tan, -w / 2), b1 = E.clone().addScaledVector(tan, w / 2);
  b0.y = b1.y = E.y + 0.015;
  push('paving', strip(a0, a1, b0, b1, 5));
  // the driveway corridor is paved: clear grass tufts and shrubs off it (terrain already clears
  // the service footprint itself on services:changed, but not the access strip)
  const tapi = world.terrain && world.terrain.api;
  if (tapi && typeof tapi.clearVegetationRect === 'function') {
    const xs = [a0.x, a1.x, b0.x, b1.x], zs = [a0.z, a1.z, b0.z, b1.z];
    try { tapi.clearVegetationRect(Math.min(...xs) - 1.5, Math.min(...zs) - 1.5, Math.max(...xs) + 1.5, Math.max(...zs) + 1.5); } catch (_) { /* optional */ }
  }
  // drop kerb across the sidewalk (sidewalk outer edge → carriageway edge, ~0.2 m lower)
  const type = roads.types && roads.types[hit.segment.type];
  const sw = type && Number.isFinite(type.cwHalf) ? Math.max(0.8, hit.segment.width / 2 - type.cwHalf) : 2.2;
  const inward = nrm.clone().multiplyScalar(-side);
  const c0 = b0.clone().addScaledVector(inward, sw - 0.15), c1 = b1.clone().addScaledVector(inward, sw - 0.15);
  c0.y = c1.y = E.y - 0.19;
  push('paving', strip(b0, b1, c0, c1, 5, 0.012));
  // flared stone kerbs
  for (const s of [-1, 1]) {
    const ea = s < 0 ? a0 : a1, eb = s < 0 ? b0 : b1;
    const out = lat.clone().multiplyScalar(s);
    push('kerb', strip(ea.clone().addScaledVector(out, 0.0), ea.clone().addScaledVector(out, 0.32), eb.clone().addScaledVector(tan, s * 0.0), eb.clone().addScaledVector(tan, s * 0.32), 2, 0.055));
  }
}
