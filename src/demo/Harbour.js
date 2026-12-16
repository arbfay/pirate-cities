import * as THREE from 'three';
import { Bucket, box, cyl, gable } from './gfx.js';

// All scenery shares one vertex-coloured batch, including the sails and rigging.
const STONE = [0.82, 0.62, 0.37], LIGHT = [0.98, 0.86, 0.65], CLAY = [0.54, 0.124, 0.04];
const OAK = [0.115, 0.05, 0.021], TAR = [0.026, 0.021, 0.018], BRASS = [0.93, 0.50, 0.09];
const RED = [0.69, 0.035, 0.012], LINEN = [0.93, 0.76, 0.47];

function model(bucket, x, y, z, yaw, scale = 1) {
  function part(geo, color, u, v, w) {
    geo.translate(u, v, w).scale(scale, scale, scale);
    bucket.add('markings', geo, x, y, z, yaw, color);
  }
  function block(color, u, v, w, width, height, depth) {
    part(box(width, height, depth), color, u, v, w);
  }
  function beam(color, p, q, thickness) {
    const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q);
    const m = a.clone().lerp(b, 0.5);
    const geo = box(thickness, a.distanceTo(b), thickness);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize()));
    part(geo, color, m.x, m.y, m.z);
  }
  return { part, block, beam };
}

/** Citadels, coastal signal towers and the merchants' loggia. */
export function bastion(bucket, x, y, z, yaw, kind) {
  const { part, block } = model(bucket, x, y, z, yaw);
  const round = kind === 'watchtower';
  const twin = kind === 'gate';
  const wide = kind === 'citadel' || twin;
  block(STONE, 0, 0.25, 0, 46, 1.4, 42);
  block(STONE, 0, 7, 0, 39, 13, 31);
  block(LIGHT, 0, 13.6, 0, 40, 0.9, 32);
  for (const side of [-1, 1]) {
    for (let i = -4; i <= 4; i++) {
      block(OAK, i * 3.9, 5.3, side * 15.55, 2.3, 8.6, 0.25);
      block(LIGHT, i * 3.9, 9.3, side * 15.8, 2.8, 0.5, 0.9);
    }
  }
  part(gable(41, 5, 33), CLAY, 0, 14, 0);
  const h = twin ? 32 : round ? 43 : wide ? 51 : 36;
  for (const u of twin ? [-14, 14] : [0]) {
    if (round) {
      part(cyl(6, 9, h, 18), LIGHT, u, h / 2, 0);
      part(cyl(7, 7, 1.8, 18), STONE, u, h, 0);
      part(cyl(0.3, 7, 8, 18), CLAY, u, h + 4.8, 0);
    } else {
      block(LIGHT, u, h / 2, 0, 12, h, 12);
      for (const k of [21, h - 9, h]) block(STONE, u, k, 0, 13.4, 1.3, 13.4);
      for (const s of [-1, 1]) for (const d of [-2, 2]) {
        block(TAR, u + d, h - 4.5, s * 6, 2.4, 6, 0.2);
        block(TAR, u + s * 6, h - 4.5, d, 0.2, 6, 2.4);
      }
      if (wide) {
        for (let i = -3; i <= 3; i++) for (const side of [-1, 1]) {
          block(LIGHT, u + i * 2, h + 1.3, side * 6, 1.2, 1.8, 1.2);
          if (Math.abs(i) < 3) block(LIGHT, u + side * 6, h + 1.3, i * 2, 1.2, 1.8, 1.2);
        }
      } else {
        part(new THREE.SphereGeometry(6.6, 16, 8), CLAY, u, h, 0);
      }
    }
    block(OAK, u, h + 7, 0, 0.34, 14, 0.34);
    block(RED, u + 4, h + 12, 0, 8, 3.5, 0.16);
  }
}

function corsair(bucket, p, water, yaw, scale, flagship) {
  const { part, block, beam } = model(bucket, p.x, water, p.z, yaw, scale);
  // Tapered hull, raised stern, rubbing strakes, bowsprit and stays.
  for (const [y, length, width, height, color] of [
    [0.9, 38, 11, 4.4, OAK], [3.1, 38, 11.2, 0.33, BRASS],
    [3.9, 38, 11, 1.5, TAR], [4.7, 38, 11.2, 0.28, LINEN],
  ]) part(cyl(0.5, 0.46, height, 16).scale(length, 1, width), color, 0, y, 0);
  part(cyl(0.5, 0.5, 0.16, 16).scale(37, 1, 10), [0.42, 0.22, 0.09], 0, 4.9, 0);
  for (const s of [-1, 1]) {
    for (let i = -3; i <= 3; i++) {
      const edge = 5.15 * Math.sqrt(1 - (i * 4 / 18) ** 2) * s;
      block(OAK, i * 4, 5.45, edge, 0.22, 1.35, 0.22);
      if (i > -3) {
        const last = 5.15 * Math.sqrt(1 - ((i - 1) * 4 / 18) ** 2) * s;
        beam(OAK, [(i - 1) * 4, 6, last], [i * 4, 6, edge], 0.22);
      }
    }
    for (const u of [-6, 2, 5]) block(OAK, u, 5.7, s * 2.3, 1.8, 1.45, 1.8);
  }
  block(OAK, -12, 6, 0, 10, 3, 7.3);
  block(BRASS, -12, 7.6, 0, 10.5, 0.4, 7.8);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) block(BRASS, -15.5 + i * 2.2, 6.3, s * 3.7, 1.3, 1.45, 0.15);
  beam(OAK, [13, 4, 0], [27, 10, 0], 0.47);
  beam(TAR, [27, 10, 0], [10, 28, 0], 0.11);
  beam(TAR, [-17, 7, 0], [-4, 35, 0], 0.13);
  beam(TAR, [-4, 35, 0], [10, 28, 0], 0.12);
  for (const [x, top, width] of [[-4, 35, 14], [10, 28, 10]]) {
    block(OAK, x, top / 2, 0, 0.58, top, 0.58);
    block(RED, x + 3.5, top - 1, 0, 7, 2, 0.12);
    for (const s of [-1, 1]) beam(TAR, [x, top - 5, 0], [x - 3, 4.8, 4.5 * s], 0.12);
    for (const upper of [false, true]) {
      const w = width * (upper ? 0.78 : 1), h = (top - 12) * (upper ? 0.4 : 0.56);
      const high = top - 3 - (upper ? 0 : (top - 12) * 0.4 + 0.8);
      const black = flagship && x < 0 && !upper;
      block(OAK, x, high, 0, w + 1.2, 0.35, 0.36);
      const sail = new THREE.PlaneGeometry(w, h, 8, 6);
      const pos = sail.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i) / w, v = pos.getY(i) / h;
        pos.setXYZ(i, u * w * (1.07 - 0.14 * v), v * h + u * u * (0.5 - v) * 3,
          2 * Math.cos(v * Math.PI) * (1 - 2 * u * u));
      }
      sail.computeVertexNormals();
      // Give both faces proper normals without a separate double-sided material.
      const back = sail.clone();
      back.index.array.reverse();
      back.computeVertexNormals();
      part(back, black ? TAR : LINEN, x, high - h / 2, 0.12);
      part(sail, black ? TAR : LINEN, x, high - h / 2, 0.12);
      if (black) {
        const cy = high - h / 2;
        const z = 2.3;
        part(cyl(2, 2, 0.18, 12).rotateX(Math.PI / 2), LIGHT, x, cy + 1, z);
        block(LIGHT, x, cy - 0.65, z, 2.5, 1.5, 0.2);
        for (const s of [-1, 1]) {
          block(TAR, x + s * 0.84, cy + 0.8, z + 0.14, 0.86, 0.85, 0.15);
          beam(LIGHT, [x - 3.2, cy - 2 + s * 1.4, z], [x + 3.2, cy - 2 - s * 1.4, z], 0.45);
        }
      }
    }
  }
}

/** Find deep moorings rather than putting hulls at fixed coordinates on every seed. */
export function buildHarbour(ctx, gfx, g) {
  const { terrain, half } = ctx.world;
  const water = terrain.waterLevel;
  const bucket = new Bucket();
  const ships = [];
  for (const u of [0, -86, 93, -178, 185, 275, -305]) {
    const coast = g.shore.at(u);
    if (!Number.isFinite(coast)) continue;
    const scale = ships.length ? 0.45 + (ships.length % 3) * 0.13 : 1.45;
    const angle = Math.sin(u) * 0.38 - 0.18;
    const c = Math.cos(angle), s = Math.sin(angle);
    // The narrow estuary on seed 1337 has less than 45 m of navigable water.
    // Sample along the actual keel and both rails, working back from open water.
    for (let offset = ships.length ? 46 : 74; offset >= 8; offset -= 4) {
      const v = coast + offset;
      const clear = [-19, -12, -6, 0, 6, 12, 19].every(i => [-5, 0, 5].every(j => {
        const { x, z } = g.L(u + (i * c + j * s) * scale, v + (j * c - i * s) * scale);
        return Math.max(Math.abs(x), Math.abs(z)) < half && terrain.getHeight(x, z) < water - 1;
      }));
      if (!clear) continue;
      corsair(bucket, g.L(u, v), water, g.yaw + angle, scale, !ships.length);
      ships.push({ u, v, coast });
      break;
    }
  }
  // A timber landing reaches from dry ground into the channel between moorings.
  for (const {u, coast} of ships.slice(0, 4)) {
    const pierU = u + 41;
    for (let v = coast - 40; v < coast + 32; v += 2) {
      const land = g.L(pierU, v), end = g.L(pierU, v + 24);
      const y = terrain.getHeight(land.x, land.z);
      if (y < water + 0.3 || y > water + 1.9 || terrain.getHeight(end.x, end.z) > water - 1) continue;
      const { block, part } = model(bucket, land.x, water, land.z, g.yaw);
      block([0.35, 0.18, 0.07], 0, 1.24, 10, 7, 0.76, 30);
      for (const side of [-1, 1]) for (let j = 0; j <= 24; j += 6) {
        part(cyl(0.38, 0.43, 12, 7), OAK, 3.35 * side, -3.4, j);
      }
      for (const j of [4, 7, 18, 20]) {
        block([0.46, 0.24, 0.09], -1.7, 2.5, j, 1.7, 1.8, 1.8);
        part(cyl(0.68, 0.68, 1.65, 9), OAK, 1.9, 2.4, j);
      }
      break;
    }
  }
  bucket.emit(gfx, { tag: 'corsairs' });
  return ships.length ? { ships } : null;
}
