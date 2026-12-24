/**
 * What the ships and jetties are made with: weathered timber, scanned hulls with sails and rigging, the black
 * flag, and a kit that lays squared and round spars and merges them, so that a jetty costs one draw call.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bakeModel } from '../../shared/bakeModel.js';
import { RIGS, buildRig, makeRatlineTexture, makeSailTexture } from './rig.js';
import { makeEnsignTexture, makeFlagGeometry, makeFlagMaterial, makeJollyRogerTexture } from '../../shared/flag.js';

const BASE = '/assets/shared/';

/** Hulls: model id, scale to life size, and the turn that points the bow along +X. */
const SHIPS = {
  galleon: { id: 'dutch_ship_large_01', scale: 1.28, yaw: 0 },
  pinnace: { id: 'ship_pinnace', scale: 0.62, yaw: Math.PI / 2 },
};

export class Gfx {
  constructor(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    this.group.name = 'harbour';
    ctx.scene.add(this.group);
    this.ships = {};
    this.rigs = {};
    this.ensigns = {};
  }

  async load() {
    const { assets, engine } = this.ctx;
    const at = (n) => `${BASE}old_planks_02/${n}.jpg`;
    let tex = {};
    const jobs = [assets.loadPBR({ map: at('color'), normalMap: at('normal'), roughnessMap: at('arm'), aoMap: at('arm') }, { anisotropy: engine.maxAnisotropy }).then((t) => { tex = t; })];
    for (const [key, spec] of Object.entries(SHIPS)) {
      jobs.push(assets.loadGLTF(`${BASE}models/${spec.id}/${spec.id}.glb`).then((gltf) => {
        // the models are authored with the waterline at y = 0
        const baked = bakeModel(gltf.scene, { scale: spec.scale, yaw: spec.yaw, centre: false, ground: false });
        for (const p of baked.parts) engine.registerMaterial(p.material);
        this.ships[key] = baked;
      }).catch((err) => console.warn('[harbour] ship model missing:', spec.id, err && err.message)));
    }
    await Promise.all(jobs);

    // the tint is a gain over the scan; the vertex colours vary it from board to board
    this.timber = new THREE.MeshStandardMaterial({ ...tex, color: new THREE.Color().setRGB(0.44, 0.30, 0.18), roughness: 1, metalness: 0, vertexColors: true });
    this.timber.normalScale.set(1.4, 1.4);
    this.timber.name = 'harbour-timber';
    engine.registerMaterial(this.timber);
    // running gear for the ships
    const cloth = (key, o) => {
      const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.94, ...o });
      m.name = 'harbour-' + key;
      engine.registerMaterial(m);
      return m;
    };
    this.rigMats = {
      wood: cloth('spars', { ...tex, color: new THREE.Color().setRGB(0.29, 0.18, 0.10), side: THREE.FrontSide }),
      rope: cloth('rope', { color: 0x1d1712, side: THREE.FrontSide }),
      sail: cloth('sail', { map: makeSailTexture() }),
      pirates: cloth('sail-skull', { map: makeSailTexture('skull') }),
      crown: cloth('sail-crown', { map: makeSailTexture('crown') }),
      ratline: cloth('ratline', { map: makeRatlineTexture(), alphaTest: 0.32 }),
    };
    const flag = (name, map) => { const m = makeFlagMaterial(map, engine.globalUniforms.uTime); m.name = 'harbour-flag-' + name; engine.registerMaterial(m); return m; };
    this.flags = { pirates: flag('pirates', makeJollyRogerTexture()), crown: flag('crown', makeEnsignTexture()) };
    return this;
  }

  /**
   * A ship as a group of its own (bow along local +X, waterline at y = 0), under the colours of `side`, or null if the
   * hull is missing. `setSails(bool)` sets or furls them. Only the timber casts: sails and hull cover the ropes.
   */
  ship(kind, side) {
    const hull = this.ships[kind];
    if (!hull) return null;
    const g = new THREE.Group(), { scale } = SHIPS[kind], sets = {}, cast = kind === 'galleon';
    g.name = `harbour-ship-${kind}-${side}`;
    const add = (to, geometry, material, casts) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      mesh.layers.enable(this.ctx.engine.LAYER_REFLECTED);
      to.add(mesh);
      return mesh;
    };
    for (const { geometry, material } of hull.parts) add(g, geometry, material, cast);
    for (const furled of [false, true]) {
      const set = sets[furled] = new THREE.Group(), key = `${kind}:${furled}`, parts = this.rigs[key] || (this.rigs[key] = buildRig(kind, { furled }));
      for (const [k, geo] of Object.entries(parts)) {
        if (!geo) continue;
        if (!geo.userData.scaled) { geo.scale(scale, scale, scale); geo.computeBoundingSphere(); geo.userData.scaled = true; }
        add(set, geo, k === 'emblem' ? this.rigMats[side] : this.rigMats[k], cast && k !== 'rope' && k !== 'ratline');
      }
      g.add(set);
    }
    // one flag at the main truck, a bigger one on the ensign staff
    const { masts, stern } = RIGS[kind], sizes = [[masts[0].x, masts[0].top - 0.9, 2.9, 1.9], [stern[0] - 0.75, stern[1] + 2.4, 3.2, 2.1]];
    const cloths = this.ensigns[kind] || (this.ensigns[kind] = sizes.map(([, , w, h]) => makeFlagGeometry(w * scale, h * scale)));
    for (const [i, [x, y]] of sizes.entries()) {
      const mesh = add(g, cloths[i], this.flags[side], true);
      mesh.position.set(x * scale, y * scale, 0);
      mesh.rotation.y = Math.PI - 0.4;
    }
    g.rotation.order = 'YXZ';
    g.userData.setSails = (on) => { sets[false].visible = on; sets[true].visible = !on; };
    g.userData.setSails(true);
    this.group.add(g);
    return g;
  }

  /** Merge spars and boards into one timber mesh. */
  timbers(geos, name) {
    if (!geos.length) return null;
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), this.timber);
    mesh.geometry.computeBoundingSphere();
    mesh.name = 'harbour-' + name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.layers.enable(this.ctx.engine.LAYER_REFLECTED);
    this.group.add(mesh);
    return mesh;
  }
}

/** `geo` with one colour all over and its UVs in metres: `tile` metres to a repeat of the picture. */
function dressed(geo, spans, tile, rgb = [1, 1, 1]) {
  const { uv } = geo.attributes, colour = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) { const [su, sv] = spans(i); uv.setXY(i, uv.getX(i) * su / tile, uv.getY(i) * sv / tile); colour.set(rgb, i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  return geo;
}
/** BoxGeometry has four corners a side, in the order +X, -X, +Y, -Y, +Z, -Z. */
const box = (w, h, d, tile, rgb) => dressed(new THREE.BoxGeometry(w, h, d), (i) => (i < 8 ? [d, h] : i < 16 ? [w, d] : [w, h]), tile, rgb);
const spar = (top, foot, h, tile, rgb) => dressed(new THREE.CylinderGeometry(top, foot, h, 7), () => [Math.PI * (top + foot), h], tile, rgb);

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Parts are given in a local frame (u right, y up, w front) and land in the world at (x, y, z) turned by `yaw`. They
 * collect in `made`, for Gfx.timbers, and movable things (casks, lanterns) in `props`, for world.props.api.placeSet.
 */
export class Kit {
  constructor(x, y, z, yaw) { Object.assign(this, { made: [], props: [], x, y, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw) }); }

  add(geo, u, v, w) {
    this.made.push(geo.translate(u, v, w).rotateY(this.yaw).translate(this.x, this.y, this.z));
    return this;
  }
  /** A board lying flat on height `v`. */
  board(u, v, w, width, height, depth, rgb) { return this.add(box(width, height, depth, 1.6, rgb), u, v + height / 2, w); }
  /** Squared or round spar between two local points. */
  beam(a, b, t = 0.2, { round = false, rgb } = {}) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), len = p.distanceTo(q);
    const geo = round ? spar(t * 0.42, t * 0.5, len, 1.5, rgb) : box(t, len, t, 1.5, rgb);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, q.clone().sub(p).normalize()));
    return this.add(geo, (p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
  }
  /** One prop, facing local `yaw`. */
  put(kind, u, w, yaw = 0, { v = 0, ...o } = {}) {
    this.props.push({ kind, x: this.x + u * this.c + w * this.s, y: this.y + v, z: this.z - u * this.s + w * this.c, yaw: this.yaw + yaw, ...o });
    return this;
  }
}
