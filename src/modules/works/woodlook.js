/**
 * How woodcutting looks: trees fall from the yard outwards, stumps stay, and what grows back starts small.
 *
 * The trees are the terrain's own (Vegetation): this only says how much of each stands (`resizeTrees`). A tree keeps the
 * rank it was given, also after the crew has left, so a wood that grows back does so tree by tree.
 */
import * as THREE from 'three';
import { ranks, sizeOf } from './layout.js';
import { hash2 } from '../../shared/random.js';

const FAR = 420;                 // metres at which stumps are too small to see
const SHOWS = 0.006;             // a change in what stands worth redrawing

export class WoodLook {
  constructor(ctx, model, group) {
    this.ctx = ctx; this.model = model; this.group = group;
    this.rank = new Map();       // tree index → rank, for every tree a crew has ever had
    this.shown = new Map();      // wood id → { stand, yard, trees: [index…], bounds }
    this.fallow = new Set();     // trees of woods that were given up, still growing back
    this.stumps = null;
    this.dirty = false;
    this.strange = false;        // a saved town came back among other trees than it was saved with
  }

  init() {
    const top = new THREE.CircleGeometry(0.34, 9).rotateX(-Math.PI / 2).translate(0, 0.42, 0), side = new THREE.CylinderGeometry(0.34, 0.46, 0.62, 9, 1, true).translate(0, 0.11, 0);
    const paint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
    paint(top, [0.34, 0.225, 0.12]); paint(side, [0.10, 0.072, 0.048]);
    const g = this.geometry = new THREE.BufferGeometry(), join = (n, k) => new THREE.Float32BufferAttribute([...top.attributes[n].array, ...side.attributes[n].array], k);
    for (const [n, k] of [['position', 3], ['normal', 3], ['color', 3]]) g.setAttribute(n, join(n, k));
    g.setIndex([...top.index.array, ...[...side.index.array].map((i) => i + top.attributes.position.count)]);
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    this.material.name = 'stumps';
    this.ctx.engine.registerMaterial(this.material);
  }

  get trees() { const { api } = this.ctx.world.terrain; return (api && api.trees) || []; }
  _resize(bounds, fn) { const { api } = this.ctx.world.terrain; return api && api.resizeTrees ? api.resizeTrees(bounds, fn) : 0; }

  _in(wood) {
    const mine = [];
    this._resize(wood.region.bounds, (t, i) => { if (wood.region.inside(t.x, t.z)) mine.push(i); return null; });
    return mine;
  }

  /** In which order trees fall, and which are still growing back, for a saved town (core/Save). */
  save() { return { mark: this._mark, order: [...this.rank], fallow: [...this.fallow] }; }
  get _mark() { const { api } = this.ctx.world.terrain; return api ? api.treeMark : null; }
  /** Before its woods come back. Other trees may be planted by now (another graphics setting): then they are put in order anew. */
  load({ mark, order, fallow }) {
    this.strange = mark !== this._mark;
    if (!this.strange) { this.rank = new Map(order); this.fallow = new Set(fallow); }
  }
  opened(wood, yard) {
    if (this.strange) { this.laid(wood, yard); return; }
    this.shown.set(wood.id, { stand: -1, yard, trees: new Set(this._in(wood).filter((i) => this.rank.has(i))), bounds: wood.region.bounds });
    this.show(wood);
  }
  /** After its woods are back: strange trees that grow on ground a crew has left. */
  settle() {
    if (this.strange) this.trees.forEach((t, i) => {
      if (t.horizon || !this.model.leftAt(t.x, t.z)) return;
      this.rank.set(i, (hash2(Math.round(t.x * 10), Math.round(t.z * 10)) & 1023) / 1023);
      this.fallow.add(i);
    });
    this.regrow();
  }

  /** A crew has new ground: give its trees their order, those already felled first. */
  laid(wood, yard) {
    const mine = this._in(wood), list = mine.map((i) => this.trees[i]);
    const r = ranks(list, yard), order = mine.map((i, n) => ({ i, v: r[n] + (list[n].size < 0.5 ? 2 : 0) + (Math.hypot(list[n].x - yard.x, list[n].z - yard.z) < yard.r ? 1 : 0) })).sort((a, b) => a.v - b.v);
    order.forEach(({ i }, n) => { this.rank.set(i, order.length > 1 ? n / (order.length - 1) : 1); this.fallow.delete(i); });
    this.shown.set(wood.id, { stand: -1, yard, trees: new Set(mine), bounds: wood.region.bounds });
    this.show(wood);
  }
  /** Draw as many trees as stand now. The yard itself is always clear. */
  show(wood) {
    const v = this.shown.get(wood.id);
    if (!v || Math.abs(v.stand - wood.stand) < SHOWS) return;
    v.stand = wood.stand;
    this._resize(v.bounds, (t, i) => (v.trees.has(i) ? (Math.hypot(t.x - v.yard.x, t.z - v.yard.z) < v.yard.r ? 0 : sizeOf(this.rank.get(i), wood.stand)) : null));
    this.dirty = true;
  }
  gone(id) {
    const v = this.shown.get(id);
    if (!v) return;
    for (const i of v.trees) this.fallow.add(i);
    this.shown.delete(id);
    this.regrow();
    this.dirty = true;
  }
  /** Once a day: what was left alone has grown a little. */
  regrow() {
    if (!this.fallow.size) return;
    const { trees } = this, box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const i of this.fallow) { const t = trees[i]; box.x0 = Math.min(box.x0, t.x); box.x1 = Math.max(box.x1, t.x); box.z0 = Math.min(box.z0, t.z); box.z1 = Math.max(box.z1, t.z); }
    this._resize(box, (t, i) => {
      if (!this.fallow.has(i)) return null;
      const size = sizeOf(this.rank.get(i), this.model.groundAt(t.x, t.z));
      if (size >= 1) this.fallow.delete(i);
      return size;
    });
    this.dirty = true;
  }

  /** A stump wherever a tree is down and nothing was built since. */
  _stumps() {
    const { trees } = this, at = [];
    for (const i of this.rank.keys()) { const t = trees[i]; if (t && t.alive && t.size < 0.5) at.push(t); }
    if (this.stumps && this.stumps.instanceMatrix.count < at.length) { this.group.remove(this.stumps); this.stumps.dispose(); this.stumps = null; }
    if (!at.length) { if (this.stumps) this.stumps.count = 0; return; }
    if (!this.stumps) {
      this.stumps = new THREE.InstancedMesh(this.geometry, this.material, Math.ceil(at.length * 1.4) + 50);
      Object.assign(this.stumps, { name: 'stumps', receiveShadow: true, castShadow: false, matrixAutoUpdate: false, frustumCulled: false });
      this.group.add(this.stumps);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), { terrain } = this.ctx.world;
    let x = 0, z = 0;
    at.forEach((t, k) => { const w = t.sxz * (0.75 + (hash2(Math.round(t.x * 9), 7) & 255) / 512); m.compose(p.set(t.x, terrain.getHeight(t.x, t.z), t.z), q.setFromAxisAngle(up, t.yaw), s.set(w, 0.8 + (hash2(Math.round(t.z * 9), 3) & 255) / 400, w)); this.stumps.setMatrixAt(k, m); x += t.x; z += t.z; });
    this.stumps.count = at.length;
    this.stumps.instanceMatrix.needsUpdate = true;
    this.middle = { x: x / at.length, z: z / at.length };
    this.at = at;
  }

  update() {
    if (this.dirty) { this.dirty = false; this._stumps(); }
    if (this.stumps && this.at) { const c = this.ctx.engine.camera.position; this.stumps.visible = this.stumps.count > 0 && this.at.some((t, k) => k % 37 === 0 && Math.hypot(t.x - c.x, t.z - c.z, t.y - c.y) < FAR); }
  }
  dispose() { if (this.stumps) { this.group.remove(this.stumps); this.stumps.dispose(); } if (this.geometry) this.geometry.dispose(); if (this.material) this.material.dispose(); }
}
