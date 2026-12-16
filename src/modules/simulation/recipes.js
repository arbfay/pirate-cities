/**
 * Procedural architecture for the eight city services. Each recipe fills a builder with
 * geometry parts keyed by material, plus vehicle placements, light pools and smoke sources.
 * Local space: origin at the footprint centre on the pad, +Z = street side (front), +Y up.
 * All UVs are in metres so the PBR sets tile at a physical scale.
 */
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();

// ---------------------------------------------------------------------------------------------
// geometry primitives
// ---------------------------------------------------------------------------------------------
/** Box with per-face UVs so one texture tile = `su` m (u) × `sv` m (v). */
export function box(w, h, d, su = 2, sv = su, uOff = 0, vOff = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [du, dv] = dims[f];
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * du / su + uOff, uv.getY(k) * dv / sv + vOff);
    }
  }
  return g;
}
export function cylinder(rTop, rBottom, h, scale = 2, seg = 24, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
  const uv = g.attributes.uv;
  const circ = Math.PI * (rTop + rBottom);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ / scale, uv.getY(i) * h / scale);
  return g;
}
export function place(g, x, y, z, ry = 0, rx = 0, rz = 0) {
  _q.setFromEuler(_e.set(rx, ry, rz));
  _m.compose(_v.set(x, y, z), _q, _s);
  g.applyMatrix4(_m);
  return g;
}
export function makeBuilder(skirt = 0) {
  return {
    list: [], vehicles: [], smoke: [], access: [], skirt,
    add(key, geo) { this.list.push({ key, geo }); return geo; },
    /** Vehicle access: a driveway is built from (x, z) in direction (dx, dz) to the nearest road. */
    drive(x, z, w = 7, dx = 0, dz = 1) { this.access.push({ x, z, w, dx, dz }); },
    vehicle(model, x, z, yaw = 0, opts = {}) { this.vehicles.push({ model, x, z, yaw, ...opts }); },
    smokeSource(kind, x, y, z, opts = {}) { this.smoke.push({ kind, x, y, z, ...opts }); },
    /** Additive light pool on the ground. r = radius, sx = elongation along the aim direction (ry). */
    pool(x, z, r, opts = {}) {
      const g = new THREE.PlaneGeometry(r * 2 * (opts.sx || 1), r * 2);
      g.rotateX(-Math.PI / 2);
      this.add(opts.key || 'pool', place(g, x, opts.y ?? 0.24, z, opts.ry || 0));
    },
  };
}

function lot(P, def) {
  const block = (key, x, y, z, w, h, d, tilt = 0) => P.add(key, place(box(w, h, d), x, y, z, 0, tilt));
  const round = (key, x, y, z, r, h, bottom = r, tilt = 0) =>
    P.add(key, place(cylinder(r, bottom, h, 2, 12), x, y, z, 0, tilt));
  function roof(x, y, z, w, h, d, key = 'roof') {
    const g = new THREE.CylinderGeometry(0.14, 1, h, 4).rotateY(Math.PI / 4);
    P.add(key, place(g.scale(w / Math.SQRT2, 1, d / Math.SQRT2), x, y + h / 2, z));
    block('oak', x, y - 0.12, z, w, 0.25, d);
  }
  function hall(key, x, z, w, h, d, roofH = 3) {
    block(key, x, h / 2, z, w, h, d);
    block('kerb', x, 0.49, z, w + 0.4, 0.65, d + 0.4);
    if (roofH) roof(x, h, z, w + 1, roofH, d + 1);
    for (const sign of [-1, 1]) {
      const n = Math.floor(d / 3);
      for (let i = 0; i < n; i++) {
        const wz = z + (i + 0.5 - n / 2) * d / n;
        block('glass', x + sign * w / 2, h - 1.9, wz, 0.16, 1.9, 1.1);
        block('sail', x + sign * w / 2, h - 2.9, wz, 0.45, 0.18, 1.45);
      }
      for (let i = -Math.floor(w / 6); i <= w / 6; i++) {
        if (!i && (h < 6 || (def.id === 'church' && sign > 0))) continue;
        const wx = x + i * 3, wz = z + sign * d / 2;
        block('glass', wx, h - 1.9, wz, 1, 1.8, 0.2);
        for (const side of [-1, 1]) block('blue', wx + side * 0.76, h - 1.9, wz, 0.45, 1.8, 0.17);
        block('sail', wx, h - 2.88, wz, 1.3, 0.16, 0.46);
      }
    }
    const front = z + d / 2;
    block('dark', x, 1.75, front, 2.7, 3.5, 0.5);
    for (const s of [-1, 1]) {
      block('oak', x + s * 0.56, 1.6, front + 0.26, 1.06, 3.2, 0.12);
      block('lamp', x + s * 1.75, 2.6, front + 0.14, 0.35, 0.55, 0.35);
    }
    P.pool(x, front + 1, 4);
  }
  function barrel(x, z) {
    round('oak', x, 0.88, z, 0.54, 1.42);
    for (const y of [0.46, 1.28]) round('dark', x, y, z, 0.57, 0.13);
  }
  function flag(x, y, z) {
    round('oak', x, y + 2.1, z, 0.11, 4.5);
    block('red', x + 1.4, y + 3.2, z, 2.8, 1.7, 0.12);
    block('gold', x + 1.4, y + 3.2, z, 0.7, 0.7, 0.15);
  }
  if (def.id === 'hide') {
    round('kerb', 0, -P.skirt / 2, 0, 5.9, P.skirt + 0.36, 6.3);
  } else {
    block('paving', 0, -P.skirt / 2, 0, def.w, P.skirt + 0.36, def.d);
    P.drive(def.id === 'church' ? -2 : 0, def.d / 2, 3.5);
  }
  return { block, round, roof, hall, barrel, flag };
}

export const RECIPES = {
  well(P, def) {
    const { block, round, roof, barrel } = lot(P, def);
    round('kerb', 0, 0.32, 0, 3.65, 0.3);
    round('stone', 0, 0.93, 0, 2.15, 1.15);
    round('water', 0, 1.52, 0, 2, 0.05);
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      P.add('kerb', place(box(0.78, 0.44, 0.54), 2 * Math.sin(a), 1.68, 2 * Math.cos(a), a));
    }
    for (const x of [-2.5, 2.5]) block('oak', x, 2.38, 0, 0.45, 4.6, 0.45);
    block('dark', 0, 3.55, 0, 6, 0.28, 0.28);
    round('sail', 0.45, 2.94, 0, 0.055, 1.2);
    round('oak', 0.45, 2.3, 0, 0.4, 0.6, 0.3);
    roof(0, 4.6, 0, 6.8, 1.6, 4.6);
    barrel(-4, 2);
    barrel(-4.5, 0.7);
    block('lamp', -2.5, 3.5, 0.42, 0.4, 0.65, 0.4);
    P.pool(-2, 1, 4);
  },
  granary(P, def) {
    const { hall, block, roof, barrel } = lot(P, def);
    hall('ochre', 0, -2, 20, 6.5, 11);
    block('oak', 0, 9.5, -2, 4, 1.6, 2.5);
    roof(0, 10.3, -2, 5, 1.1, 3.5);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) barrel(s * (4 + i * 1.3), 4.5);
      for (let i = 0; i < 5; i++) {
        const g = new THREE.SphereGeometry(0.72, 8, 5).scale(1, 0.85, 1.2);
        P.add('sail', place(g, s * (5 + i % 3 * 1.4 + (i >= 3 ? 0.7 : 0)), i >= 3 ? 1.8 : 0.78, 6.1));
      }
    }
    P.vehicle('chariot', 0, 7, Math.PI / 2);
  },
  pub(P, def) {
    const { hall, block, round, barrel } = lot(P, def);
    hall('ochre', 0, -2.6, 15, 6.4, 9);
    block('stone', 5, 8, -3, 1.2, 4.4, 1.2);
    block('roof', 5, 10.1, -3, 1.6, 0.45, 1.6);
    P.smokeSource('steam', 5, 10.35, -3, { scale: 0.35, density: 0.3 });
    for (let i = -6; i <= 6; i++) {
      const key = i % 2 ? 'red' : 'sail';
      block(key, i, 3.58, 3.4, 1, 0.14, 3.3, 0.22);
      block(key, i, 3, 5, 1, 0.45, 0.12);
    }
    for (const x of [-6, 6]) {
      block('oak', x, 1.65, 4.9, 0.18, 3, 0.18);
      barrel(x * 1.3, 3.6);
      round('oak', x * 0.65, 1.1, 6, 1.15, 0.2);
      round('dark', x * 0.65, 0.6, 6, 0.22, 0.9);
      for (const s of [-1, 1]) {
        round('oak', x * 0.65 + s * 1.5, 0.5, 6, 0.4, 0.65);
        round('gold', x * 0.65 + s * 0.45, 1.4, 6, 0.16, 0.4);
      }
    }
  },
  church(P, def) {
    const { hall, block, round, roof } = lot(P, def);
    hall('white', -2, -1, 12, 9.5, 22, 4.5);
    round('sail', -2, 6.65, 10.2, 1.75, 0.3, 1.75, Math.PI / 2);
    round('blue', -2, 6.65, 10.4, 1.36, 0.22, 1.36, Math.PI / 2);
    block('gold', -2, 6.65, 10.55, 0.18, 2.65, 0.1);
    block('gold', -2, 6.65, 10.55, 2.65, 0.18, 0.1);
    block('stone', 6.7, 6.75, 6, 5.4, 13.5, 5.4);
    for (const s of [-1, 1]) for (const t of [-1, 1])
      block('white', 6.7 + s * 2.15, 15.5, 6 + t * 2.15, 1, 4.3, 1);
    block('sail', 6.7, 13.5, 6, 5.9, 0.5, 5.9);
    round('gold', 6.7, 16, 6, 0.48, 2.5, 1.38);
    roof(6.7, 17.7, 6, 6.3, 3.2, 6.3);
    block('gold', 6.7, 22, 6, 0.24, 2.6, 0.24);
    block('gold', 6.7, 22.4, 6, 1.7, 0.24, 0.24);
  },
  hide(P, def, rng) {
    const { block } = lot(P, def);
    for (let i = -4; i <= 4; i++) {
      const a = i * 0.55;
      const g = new THREE.DodecahedronGeometry(1.8 + rng() * 0.5).scale(1, 1.3, 1);
      P.add(i % 2 ? 'leaves' : 'kerb', place(g, 4.4 * Math.sin(a), 1.3 + rng(), -3.9 * Math.cos(a), a));
    }
    block('dark', 0, 1.65, -1, 5, 3.3, 2);
    block('oak', 0, 3.4, 0, 5.4, 0.42, 1.1);
    for (const x of [-2.2, 2.2]) block('oak', x, 1.65, 0, 0.44, 3.3, 0.6);
    block('oak', 0, 1, 1, 3.3, 1.6, 1.8);
    block('dark', 0, 1.45, 1, 3.4, 0.12, 1.9);
    for (const x of [-1.15, 1.15]) block('gold', x, 1, 1, 0.23, 1.73, 1.96);
    block('gold', 0, 1.37, 2, 0.5, 0.56, 0.1);
  },
  watch(P, def) {
    const { hall, block, flag } = lot(P, def);
    hall('stone', 0, -2, 9, 13, 9, 0);
    block('kerb', 0, 13, -2, 10, 1, 10);
    for (const s of [-1, 1]) for (let i = -2; i <= 2; i++) {
      block('stone', i * 2.25, 14.1, -2 + s * 4.5, 1, 1.3, 1);
      if (Math.abs(i) < 2) block('stone', s * 4.5, 14.1, -2 + i * 2.25, 1, 1.3, 1);
    }
    for (const x of [-3, 3]) block('red', x, 7.7, 2.6, 1.35, 4, 0.2);
    flag(0, 13.5, -2);
    P.vehicle('horse', 4, 5, -1);
  },
  customs(P, def) {
    const { hall, block, round, flag, barrel } = lot(P, def);
    hall('white', 0, -3.5, 23, 7, 11, 2.5);
    block('sail', 0, 4.05, 3.7, 23.5, 0.6, 4.2);
    block('blue', 0, 4.45, 3.7, 23.6, 0.22, 4.3);
    for (let i = -3; i <= 3; i++) {
      if (!i) continue;
      round('white', i * 3.55, 2, 5, 0.37, 3.7, 0.49);
      block('kerb', i * 3.55, 3.62, 5, 1.1, 0.4, 1.1);
    }
    flag(0, 9.2, -3.5);
    for (let i = 0; i < 4; i++) barrel(-10 + i * 1.4, 7);
    P.vehicle('coach', 6, 7.6, Math.PI / 2);
  },
  guild(P, def) {
    const { hall, round } = lot(P, def);
    hall('white', 0, -1, 19, 7.4, 15);
    round('sail', 0, 9.6, -1, 4.5, 3);
    round('gold', 0, 11, -1, 4.8, 0.4);
    const dome = new THREE.SphereGeometry(4.65, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    P.add('blue', place(dome.scale(1, 0.8, 1), 0, 11.2, -1));
    round('gold', 0, 15.8, -1, 0.18, 2.4);
    for (const angle of [0, Math.PI / 2])
      P.add('gold', place(new THREE.TorusGeometry(1.35, 0.14, 5, 16), 0, 16.2, -1, angle, 0.45));
  },
};
