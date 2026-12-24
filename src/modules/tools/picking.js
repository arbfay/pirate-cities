/**
 * tools/picking — resolve the pointer to a city entity through public APIs only.
 *
 * Buildings, service buildings and ships are volumes, so the ray is marched in XZ and tested against the
 * record's oriented box (buildings.api.at is a spatial-hash lookup, services.list is short). Roads,
 * parks, lots and terrain are flat, so the terrain hit point resolves them. The first volume along the ray
 * wins, which gives CS2-like behaviour: a tower in front of a street is picked, not the street.
 */
import * as THREE from 'three';
import { areaAt } from '../../shared/areaKinds.js';
import { inRect } from '../../shared/plots.js';

const _ray = new THREE.Raycaster();
const _p = new THREE.Vector3();

export function createPicker(ctx) {
  const { world, camera } = ctx;

  const inBox = (b, x, y, z) => {
    if (!inRect({ x: b.x, z: b.z, w: b.w || 16, d: b.d || 16, yaw: b.yaw }, x, z, 0.4)) return false;
    const base = b.y != null ? b.y : world.terrain.getHeight(b.x, b.z);
    return y >= base - 2.5 && y <= base + (b.height || 12) + 0.6;
  };

  const TALL = { palm: 8, tree: 6, black: 7, lantern: 3.4, torch: 2.8, stall: 2.8 };
  /**
   * A decoration, or something a park came with, under the cursor: whichever upright the ray passes
   * closest to → { decor } | { park, item } with `t`, metres along the ray, or null.
   */
  function thing(ndc) {
    const api = world.parks && world.parks.api;
    if (!ndc || !api) return null;
    _ray.setFromCamera(ndc, camera);
    const { origin: o, direction: d } = _ray.ray, end = world.terrain.raycast(_ray.ray, _p) ? o.distanceTo(_p) : 1200;
    let best = null, bd = 1;
    const test = (kind, x, z, r, make) => {
      const y0 = world.terrain.getHeight(x, z), top = TALL[kind.split('_')[0]] || 1.6;
      for (const h of [0.2, 0.5, 0.85]) {                          // three points up the upright are plenty at these sizes
        const dx = x - o.x, dy = y0 + top * h - o.y, dz = z - o.z, t = dx * d.x + dy * d.y + dz * d.z;
        if (t < 1 || t > end + 6) continue;
        const wide = Math.max(0.6, r, t * 0.006) + (h > 0.6 && top > 5 ? 1.2 : 0), off = Math.hypot(dx - d.x * t, (dy - d.y * t) * (top > 2 ? 0.5 : 1), dz - d.z * t) / wide;
        if (off < bd) { bd = off; best = { ...make(), x, z, t }; }
      }
    };
    for (const k of api.decor) test(k.prop, k.x, k.z, k.r, () => ({ decor: k }));
    const at = end < 1200 ? api.at(_p.x, _p.z) : null;
    if (at) for (const item of api.itemsOf(at)) if (!item.kind.startsWith('tuft_')) test(item.kind, item.x, item.z, 0.6, () => ({ park: at, item }));
    return best;
  }

  /** Ray → first building / service volume, else the ground entity under the cursor. */
  function pick(ndc, opts = {}) {
    if (!ndc) return null;
    _ray.setFromCamera(ndc, camera);
    const ray = _ray.ray;
    const groundHit = world.terrain.raycast(ray, _p) ? { x: _p.x, y: _p.y, z: _p.z } : null;
    const maxT = groundHit ? ray.origin.distanceTo(_p) : 2600;

    // --- volumes: services first (short list, exact), then buildings (marched hash lookups)
    let best = null, bestT = Infinity;
    const services = world.services && world.services.list;
    if (!opts.skipServices && Array.isArray(services)) {
      for (const b of services) {
        const t = rayBoxT(ray, b, world);
        if (t != null && t < bestT && t <= maxT + 1) { bestT = t; best = { kind: 'service', id: b.id, entity: b }; }
      }
    }
    if (!opts.skipShips && world.harbour) for (const s of world.harbour.api.ships()) {
      for (const part of s.parts) { const t = rayBoxT(ray, part, world); if (t != null && t < bestT) { bestT = t; best = { kind: 'ship', id: s.id, entity: s.ship }; } }
    }
    const bApi = world.buildings && world.buildings.api;
    if (!opts.skipBuildings && bApi && typeof bApi.at === 'function') {
      const step = Math.max(1.6, Math.min(6, maxT / 220));
      const start = Math.max(0, Math.min(bestT, maxT) - 260);
      for (let t = start; t < Math.min(bestT, maxT); t += step) {
        const x = ray.origin.x + ray.direction.x * t;
        const y = ray.origin.y + ray.direction.y * t;
        const z = ray.origin.z + ray.direction.z * t;
        if (y < -60) break;
        const b = bApi.at(x, z);
        if (b && inBox(b, x, y, z)) { bestT = t; best = { kind: 'building', id: b.id, entity: b }; break; }
      }
    }
    const small = opts.things ? thing(ndc) : null;
    if (small && small.t < bestT) {
      const e = small.decor || { ...small.item, id: `${small.park.id}:${small.item.x.toFixed(1)}:${small.item.z.toFixed(1)}` };
      return { kind: small.decor ? 'decor' : 'parkitem', id: e.id, entity: e, thing: small, point: { x: small.x, y: 0, z: small.z }, distance: small.t };
    }
    if (best) {
      const t = bestT;
      best.point = { x: ray.origin.x + ray.direction.x * t, y: ray.origin.y + ray.direction.y * t, z: ray.origin.z + ray.direction.z * t };
      best.distance = t;
      return best;
    }
    if (!groundHit) return null;

    // --- flat entities under the ground point
    const rApi = world.roads && world.roads.api;
    if (!opts.skipRoads && rApi && typeof rApi.nearest === 'function') {
      const hit = rApi.nearest(groundHit.x, groundHit.z, 34);
      if (hit && hit.segment && hit.distance <= (hit.segment.width || 12) / 2 + 2.2) {
        return { kind: 'road', id: hit.segment.id, entity: hit.segment, point: groundHit, distance: maxT, t: hit.t };
      }
    }
    const area = areaAt(world, groundHit.x, groundHit.z);
    if (area) return { kind: area.kind, id: area.entity.id, entity: area.entity, point: groundHit, distance: maxT };
    const zApi = world.zones && world.zones.api;
    if (!opts.skipLots && zApi && typeof zApi.lotAt === 'function') {
      const lot = zApi.lotAt(groundHit.x, groundHit.z);
      if (lot) return { kind: 'lot', id: lot.id, entity: lot, point: groundHit, distance: maxT };
    }
    return { kind: 'terrain', id: null, entity: null, point: groundHit, distance: maxT };
  }

  return { pick, thing, inBox };
}

/** Slab test against an axis-aligned box in the record's local (yaw-rotated) frame. */
function rayBoxT(ray, b, world) {
  // Service recipes use THREE's +Y rotation, opposite to the tools' XZ convention.
  const yaw = -(b.yaw || 0);
  const c = Math.cos(-yaw), s = Math.sin(-yaw);
  const ox = ray.origin.x - b.x, oz = ray.origin.z - b.z;
  const lox = ox * c - oz * s, loz = ox * s + oz * c;
  const ldx = ray.direction.x * c - ray.direction.z * s;
  const ldz = ray.direction.x * s + ray.direction.z * c;
  const base = b.y != null ? b.y : world.terrain.getHeight(b.x, b.z);
  const mn = [-(b.w || 16) / 2, base - 0.5, -(b.d || 16) / 2];
  const mx = [(b.w || 16) / 2, base + (b.height || 12), (b.d || 16) / 2];
  const o = [lox, ray.origin.y, loz];
  const d = [ldx, ray.direction.y, ldz];
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-6) { if (o[i] < mn[i] || o[i] > mx[i]) return null; continue; }
    let a = (mn[i] - o[i]) / d[i], bb = (mx[i] - o[i]) / d[i];
    if (a > bb) { const tmp = a; a = bb; bb = tmp; }
    t0 = Math.max(t0, a); t1 = Math.min(t1, bb);
    if (t0 > t1) return null;
  }
  return t0;
}

/** Footprint description used by the highlight renderer. */
export function footprintOf(hit, world) {
  if (!hit || !hit.entity) return null;
  const e = hit.entity;
  // the overlay layer draws in the XZ plane, where THREE's +Y rotation runs the other way round
  if (hit.kind === 'building' || hit.kind === 'service') {
    return { x: e.x, z: e.z, w: e.w || 16, d: e.d || 16, yaw: -(e.yaw || 0), height: e.height || 10, y: e.y != null ? e.y : world.terrain.getHeight(e.x, e.z) };
  }
  if (hit.kind === 'ship') {
    const b = world.harbour && world.harbour.api.boxOf(hit.id);
    return b && { ...b, yaw: -b.yaw, y: b.y + 1.15, height: b.height * 0.4, afloat: true };
  }
  if (hit.kind === 'lot') {
    return { x: e.x, z: e.z, w: e.w || 16, d: e.d || 16, yaw: -(e.yaw || 0), height: 0, y: world.terrain.getHeight(e.x, e.z), poly: e.poly };
  }
  return null;
}
