// One instanced mesh per model and detail level, shared contact shadows and pedestrians.
import * as THREE from 'three';
import { VEHICLE_SPECS, VEHICLE_IDS, PAINT_COLOURS, BOX_COLOURS, buildVehicleGeometry, buildShadowProxyGeometry } from './VehicleModels.js';
import { buildPedestrianGeometry } from './PedestrianModel.js';
import { createVehicleMaterial, createPedestrianMaterial, createPedestrianDepthMaterial, createContactShadowMaterial, createVehicleDepthMaterial } from './materials.js';

const NEAR_LOD = 50;
const MAX_CONTACT = 900;    // grounding decals: every visible vehicle and pedestrian gets one

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _sc = new THREE.Vector3();
function palette(list) {
  const c = new THREE.Color();
  return list.map((hex) => { c.setHex(hex, THREE.SRGBColorSpace); return [c.r, c.g, c.b]; });
}
/** 256-entry weighted lookup so a vehicle's paint is a single array index. */
function weightedTable(pairs) {
  const cols = palette(pairs.map((p) => p[1]));
  const table = new Uint8Array(256);
  let acc = 0, k = 0;
  const total = pairs.reduce((s, p) => s + p[0], 0);
  for (let i = 0; i < 256; i++) {
    const t = (i + 0.5) / 256 * total;
    while (k < pairs.length - 1 && t > acc + pairs[k][0]) { acc += pairs[k][0]; k++; }
    table[i] = k;
  }
  return { cols, table };
}

/** Madder, indigo, walnut, weld and a lot of unbleached linen: what the dyer's vat could do in 1680. */
const SHIRTS = palette([0xcdbf9e, 0x7a3024, 0x2d3d52, 0xbda982, 0x56402c, 0x3d4a38, 0xd8cbab, 0x8a5a2e,
  0x5c2030, 0x39515a, 0xc4b591, 0x6b5136, 0x41302a, 0xa7802f, 0xb7a682, 0x27303a]);
const PANTS = palette([0x5b4a36, 0x3a3128, 0x8a7a5c, 0x2c3442, 0x6b3a28, 0x4a4a40, 0xa08e6a, 0x2a231d]);

function instAttr(geom, name, size, capacity, fill) {
  const arr = new Float32Array(size * capacity);
  if (fill) for (let i = 0; i < arr.length; i++) arr[i] = fill[i % size];
  const a = new THREE.InstancedBufferAttribute(arr, size);
  a.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute(name, a);
  return a;
}

export class TrafficRenderer {
  constructor(ctx, capacity, pedCapacity) {
    const { engine, scene } = ctx;
    this.engine = engine;
    this.capacity = capacity;
    this.group = new THREE.Group();
    this.group.name = 'traffic';
    scene.add(this.group);

    this.paint = weightedTable(PAINT_COLOURS);
    this.box = { cols: palette(BOX_COLOURS) };
    this.material = createVehicleMaterial(engine);
    this.vehicleDepth = createVehicleDepthMaterial();
    this.pedMaterial = createPedestrianMaterial(engine);
    this.pedDepth = createPedestrianDepthMaterial();

    // --- vehicle bodies
    this.bodies = {};
    for (const id of VEHICLE_IDS) {
      const perType = Math.max(24, Math.ceil(capacity * Math.min(1, VEHICLE_SPECS[id].weight * 2.4 + 0.12)));
      this.bodies[id] = [0, 1].map((lod) => {
        const geom = buildVehicleGeometry(id, lod);
        const mesh = new THREE.InstancedMesh(geom, this.material, perType);
        instAttr(geom, 'aPaint', 3, perType);
        instAttr(geom, 'aPaint2', 3, perType);
        instAttr(geom, 'aGait', 3, perType);
        mesh.customDepthMaterial = this.vehicleDepth;
        // The normal pre-pass would draw the legs in their rest pose, leaving phantom hooves.
        mesh.layers.set(engine.LAYER_NO_AO);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // The near shell casts its real silhouette; the far shell hands shadow duty to the box
        // proxy below. Before this pass NOTHING past 50 m cast a sun shadow at all.
        mesh.castShadow = lod === 0;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.name = `traffic-${id}-lod${lod}`;
        this.group.add(mesh);
        return mesh;
      });
    }

    // --- shadow-only proxies for the far LOD.
    //     colorWrite off means these draw nothing in the beauty pass; they exist purely so every
    //     vehicle out to the draw distance lands a shadow on the road for ~0.4% of the triangles
    //     the real shell would cost across four cascades. They share the far LOD's instanceMatrix,
    //     so positioning them is free.
    this.proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.proxyMat.name = 'traffic/shadow_proxy';
    this.shadowProxy = {};
    for (const id of VEHICLE_IDS) {
      const far = this.bodies[id][1];
      const mesh = new THREE.InstancedMesh(buildShadowProxyGeometry(far.geometry), this.proxyMat, far.instanceMatrix.count);
      mesh.instanceMatrix = far.instanceMatrix;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = -1;
      mesh.count = 0;
      mesh.layers.set(engine.LAYER_NO_AO);
      mesh.name = `traffic-${id}-shadow`;
      this.group.add(mesh);
      this.shadowProxy[id] = mesh;
    }

    // --- pedestrians
    this.pedCap = Math.max(64, pedCapacity || Math.ceil(capacity * 1.5));
    this.peds = [0, 1].map((lod) => {
      const geom = buildPedestrianGeometry(lod);
      const mesh = new THREE.InstancedMesh(geom, this.pedMaterial, this.pedCap);
      this[`pedPaint${lod}`] = instAttr(geom, 'aPaint', 3, this.pedCap);
      this[`pedPaint2${lod}`] = instAttr(geom, 'aPaint2', 3, this.pedCap);
      this[`pedWalk${lod}`] = instAttr(geom, 'aWalk', 3, this.pedCap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.customDepthMaterial = this.pedDepth;
      mesh.count = 0;
      mesh.name = `traffic-peds-lod${lod}`;
      this.group.add(mesh);
      return mesh;
    });

    // --- contact shadows: one multiply-blended footprint decal per visible agent
    const contactGeom = new THREE.PlaneGeometry(1, 1);
    this.contactMat = createContactShadowMaterial();
    this.contact = new THREE.InstancedMesh(contactGeom, this.contactMat, MAX_CONTACT);
    this.contactD = instAttr(contactGeom, 'aDark', 1, MAX_CONTACT);
    this.contact.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.contact.frustumCulled = false;
    this.contact.count = 0;
    this.contact.renderOrder = 8;
    this.contact.layers.set(engine.LAYER_NO_AO);
    this.contact.name = 'traffic-contact-shadows';
    this.group.add(this.contact);

    this._counts = {};
  }

  paintOf(seed) {
    const t = this.paint;
    return t.cols[t.table[seed & 255]];
  }
  boxOf(seed) { return this.box.cols[(seed >> 3) % this.box.cols.length]; }

  /** Rebuild every instance buffer from the current agent state. */
  sync(vehicles, peds, camera, opts) {
    const drawDist = opts.drawDistance;
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    for (const id of VEHICLE_IDS) { this._counts[id] = [0, 0]; }
    // Contact shadows lean away from the sun so they merge into the cast shadow rather than
    // fighting it; with the sun overhead they stay centred under the body.
    const sd = opts.sunDir;
    let shx = 0, shz = 0;
    if (sd) {
      const hl = Math.hypot(sd.x, sd.z);
      const lean = Math.min(0.55, (hl / Math.max(0.08, -sd.y)) * 0.16);
      if (hl > 1e-4) { shx = (sd.x / hl) * lean; shz = (sd.z / hl) * lean; }
    }
    const contactDark = opts.contact === undefined ? 1 : opts.contact;
    let ci = 0;
    const contactArr = this.contactD.array;
    for (let i = 0; i < vehicles.length; i++) {
      const veh = vehicles[i];
      const dx = veh.x - cx, dz = veh.z - cz, dy = veh.y - cy;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > drawDist * drawDist) continue;
      const d = Math.sqrt(d2);
      // Density LOD: past 245 m a vehicle is a dozen pixels wide, so thin the fleet out on a
      // stable per-vehicle key (never a frame counter — that would make distant traffic flicker).
      if (d > 245 && (veh.id & 1)) continue;
      if (d > 400 && (veh.id & 3)) continue;
      const lod = d < NEAR_LOD ? 0 : 1;
      const meshes = this.bodies[veh.type];
      const mesh = meshes[lod];
      const n = this._counts[veh.type][lod];
      if (n >= mesh.instanceMatrix.count) continue;

      _e.set(veh.pitch, veh.yaw, 0, 'YXZ');
      _q.setFromEuler(_e);
      _v.set(veh.x, veh.y, veh.z);
      _sc.set(veh.sw, veh.sh, veh.sl).multiplyScalar(1.2);
      _m.compose(_v, _q, _sc);
      mesh.setMatrixAt(n, _m);
      const paint = this.paintOf(veh.paint);
      const box = this.boxOf(veh.box);
      const ap = mesh.geometry.attributes.aPaint.array;
      ap[n * 3] = paint[0]; ap[n * 3 + 1] = paint[1]; ap[n * 3 + 2] = paint[2];
      const ap2 = mesh.geometry.attributes.aPaint2.array;
      ap2[n * 3] = box[0]; ap2[n * 3 + 1] = box[1]; ap2[n * 3 + 2] = box[2];
      // Phase follows distance, so pausing the simulation also freezes legs and wheels.
      mesh.geometry.attributes.aGait.setXYZ(n, veh.dist * 2.65 + veh.seed * 6.28,
        Math.min(1, veh.v / 1.8), veh.spec.wheelR ? veh.dist / (veh.spec.wheelR * veh.sh) : 0);
      this._counts[veh.type][lod] = n + 1;

      if (ci < MAX_CONTACT && d < 400) {
        const spc = veh.spec;
        const cw = spc.wid * veh.sw * 1.70, cl = spc.len * veh.sl * 1.26;
        _e.set(Math.PI * 0.5, veh.yaw, 0, 'YXZ');
        _q2.setFromEuler(_e);
        _v.set(veh.x + shx * spc.wid, veh.y + 0.030, veh.z + shz * spc.wid);
        _sc.set(cw, cl, 1);
        _m.compose(_v, _q2, _sc);
        this.contact.setMatrixAt(ci, _m);
        // Occlusion under a horse is ambient, not direct: it must not fade when the sun drops, or
        // a vehicle standing in building shade reads as pasted onto the road.
        contactArr[ci] = contactDark * 0.95 * (1 - Math.min(1, Math.max(0, (d - 260) / 140)));
        ci++;
      }

    }

    for (const id of VEHICLE_IDS) {
      for (let lod = 0; lod < 2; lod++) {
        const mesh = this.bodies[id][lod];
        const n = this._counts[id][lod];
        mesh.count = n;
        mesh.visible = n > 0;
        if (lod === 1) { const p = this.shadowProxy[id]; p.count = n; p.visible = n > 0; }
        if (n > 0) {
          mesh.instanceMatrix.needsUpdate = true;
          mesh.geometry.attributes.aPaint.needsUpdate = true;
          mesh.geometry.attributes.aPaint2.needsUpdate = true;
          mesh.geometry.attributes.aGait.needsUpdate = true;
        }
      }
    }

    ci = this._syncPeds(peds, cx, cy, cz, drawDist, ci, contactArr, contactDark, shx, shz);
    this.contact.count = ci;
    this.contact.visible = ci > 0 && contactDark > 0.01;
    if (ci > 0) { this.contact.instanceMatrix.needsUpdate = true; this.contactD.needsUpdate = true; }
  }

  _syncPeds(peds, cx, cy, cz, drawDist, ci, contactArr, contactDark, shx, shz) {
    const counts = [0, 0];
    const dist = Math.min(drawDist, 330);
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      const dx = p.x - cx, dz = p.z - cz, dy = p.y - cy;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > dist * dist) continue;
      const lod = d2 < 44 * 44 ? 0 : 1;
      if (d2 > 150 * 150 && (p.id & 1)) continue;
      const mesh = this.peds[lod];
      const n = counts[lod];
      if (n >= this.pedCap) continue;
      _e.set(0, p.yaw, 0, 'YXZ');
      _q.setFromEuler(_e);
      _v.set(p.x, p.y, p.z);
      // stature: 1.58 m to 1.90 m equivalent, with build varying independently of height
      const hs = 0.925 + 0.155 * p.seed;
      const bs = 0.93 + 0.16 * (1 - p.seed) + 0.06 * ((p.shirt & 7) / 7);
      _sc.set(bs, hs, bs).multiplyScalar(1.4);
      _m.compose(_v, _q, _sc);
      mesh.setMatrixAt(n, _m);
      const shirt = SHIRTS[p.shirt % SHIRTS.length];
      const pants = PANTS[(p.pants >> 2) % PANTS.length];
      const a = mesh.geometry.attributes.aPaint.array;
      a[n * 3] = shirt[0]; a[n * 3 + 1] = shirt[1]; a[n * 3 + 2] = shirt[2];
      const b = mesh.geometry.attributes.aPaint2.array;
      b[n * 3] = pants[0]; b[n * 3 + 1] = pants[1]; b[n * 3 + 2] = pants[2];
      const w = mesh.geometry.attributes.aWalk.array;
      w[n * 3] = p.phase;
      w[n * 3 + 1] = Math.min(1, p.v / 1.35);
      w[n * 3 + 2] = p.seed;
      counts[lod] = n + 1;
      if (ci < MAX_CONTACT && d2 < 200 * 200) {
        _e.set(Math.PI * 0.5, p.yaw, 0, 'YXZ');
        _q.setFromEuler(_e);
        _v.set(p.x + shx * 0.35, p.y + 0.026, p.z + shz * 0.35);
        _sc.set(0.74, 0.74, 1);
        _m.compose(_v, _q, _sc);
        this.contact.setMatrixAt(ci, _m);
        contactArr[ci] = contactDark * 0.80;
        ci++;
      }
    }
    for (let lod = 0; lod < 2; lod++) {
      const mesh = this.peds[lod];
      mesh.count = counts[lod];
      mesh.visible = counts[lod] > 0;
      if (counts[lod] > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.geometry.attributes.aPaint.needsUpdate = true;
        mesh.geometry.attributes.aPaint2.needsUpdate = true;
        mesh.geometry.attributes.aWalk.needsUpdate = true;
      }
    }
    return ci;
  }

  dispose() {
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.material.dispose();
    this.vehicleDepth.dispose();
    this.pedMaterial.dispose();
    this.contactMat.dispose();
    this.proxyMat.dispose();
    this.pedDepth.dispose();
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
