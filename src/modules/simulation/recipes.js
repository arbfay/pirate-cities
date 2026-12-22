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

/** The parts every plot is put together from. */
function lot(P, def) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  /** Box by its centre. Timber is given its grain along the longest side. */
  const block = (key, x, y, z, w, h, d, { ry = 0, rx = 0, rz = 0, tile = 2.4 } = {}) => {
    const g = box(w, h, d, tile);
    if (key === 'oak' && h < Math.max(w, d)) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i)); }
    return P.add(key, place(g, x, y, z, ry, rx, rz));
  };
  const round = (key, x, y, z, r, h, bottom = r, { rx = 0, seg = 12, tile = 2.4 } = {}) => P.add(key, place(cylinder(r, bottom, h, tile, seg), x, y, z, 0, rx));
  const beam = (a, b, t = 0.2, key = 'oak') => {
    const p = V(...a), q = V(...b), len = p.distanceTo(q), g = box(t, len, t, 2.4);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), q.clone().sub(p).normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    return P.add(key, g);
  };
  /** Pitched roof over w × d with its ridge along x (or z when `turn`), bargeboards and boarded gables. */
  function gable(key, x, y, z, w, d, rise, { turn = false, over = 0.55, wall = 'planks' } = {}) {
    const span = (turn ? w : d) / 2, len = (turn ? d : w) + over * 2, run = span + over, pitch = Math.atan2(rise, span), slope = run / Math.cos(pitch) + 0.1;
    const put = (g, lx, ly, lz, rx) => { place(g, lx, ly, lz, 0, rx); if (turn) g.rotateY(Math.PI / 2); g.translate(x, y, z); return g; };
    for (const s of [-1, 1]) {
      P.add(key, put(box(len, 0.2, slope, 2.8), 0, rise - run * Math.tan(pitch) / 2 + 0.12, s * run / 2, s * pitch));
      for (const e of [-1, 1]) P.add('oak', put(box(0.14, 0.3, slope, 2.4), e * (len / 2 - 0.02), rise - run * Math.tan(pitch) / 2 + 0.06, s * run / 2, s * pitch));
    }
    P.add('oak', put(box(len + 0.1, 0.18, 0.34, 2.4), 0, rise + 0.26, 0, 0));
    const tri = new THREE.BufferGeometry(), L = (turn ? d : w) / 2 - 0.06, pos = [], uv = [];
    for (const e of [-1, 1]) for (const [a, b] of (e > 0 ? [[span, 0], [-span, 0], [0, rise]] : [[-span, 0], [span, 0], [0, rise]])) { pos.push(e * L, b, a); uv.push(a / 2.4, b / 2.4); }
    tri.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    tri.computeVertexNormals();
    if (turn) tri.rotateY(Math.PI / 2);
    P.add(wall, tri.translate(x, y, z));
  }
  /** Four-sided lid. */
  function hip(key, x, y, z, w, h, d) {
    const g = new THREE.CylinderGeometry(0.10, 1, h, 4).rotateY(Math.PI / 4), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w + d) / 1.4, uv.getY(i) * Math.hypot(h, Math.min(w, d) / 2) / 2.8);
    P.add(key, place(g.toNonIndexed().scale(w / Math.SQRT2, 1, d / Math.SQRT2), x, y + h / 2, z));
    block('oak', x, y - 0.06, z, w - 0.1, 0.16, d - 0.1);
  }
  /** Leaded casement with plank shutters. `ry` turns its face from +z. */
  function casement(x, y, z, ry = 0, { w = 0.95, h = 1.35, shutter = 'blue' } = {}) {
    const n = [Math.sin(ry), Math.cos(ry)], t = [Math.cos(ry), -Math.sin(ry)];
    const at = (key, a, dy, o, W, H, D) => block(key, x + t[0] * a + n[0] * o, y + dy, z + t[1] * a + n[1] * o, W, H, D, { ry });
    at('glass', 0, 0, 0.02, w, h, 0.08);
    at('oak', 0, 0, 0.05, 0.07, h, 0.07); at('oak', 0, 0, 0.05, w, 0.07, 0.07);
    at('oak', 0, h / 2 + 0.08, 0.06, w + 0.3, 0.16, 0.18); at('oak', 0, -h / 2 - 0.07, 0.10, w + 0.4, 0.14, 0.28);
    if (shutter) for (const s of [-1, 1]) at(shutter, s * (w * 0.76 + 0.06), 0, 0.05, w * 0.5, h, 0.07);
  }
  function door(x, y, z, ry = 0, w = 1.3, h = 2.2) {
    const n = [Math.sin(ry), Math.cos(ry)];
    block('oak', x + n[0] * 0.04, y + h / 2, z + n[1] * 0.04, w, h, 0.12, { ry, tile: 1.7 });
    for (const k of [0.25, 0.75]) block('dark', x + n[0] * 0.12, y + h * k, z + n[1] * 0.12, w * 0.9, 0.09, 0.04, { ry });
    block('oak', x + n[0] * 0.07, y + h + 0.12, z + n[1] * 0.07, w + 0.5, 0.24, 0.24, { ry });
  }
  /** Lantern on a bracket, with the light it throws. */
  function lantern(x, y, z, r = 4) {
    block('lamp', x, y, z, 0.24, 0.36, 0.24); block('dark', x, y + 0.23, z, 0.34, 0.07, 0.34); block('dark', x, y - 0.21, z, 0.30, 0.06, 0.30);
    P.pool(x, z + 0.6, r);
  }
  /** Timber-framed box of wall: corner posts, plates and a run of braces on the street side. */
  function hall(key, x, z, w, h, d, { base = 0.7, frame = true } = {}) {
    block(key, x, h / 2, z, w, h, d);
    if (base) block('stone', x, base / 2, z, w + 0.3, base, d + 0.3);
    if (!frame) return;
    const X = w / 2, Z = d / 2;
    for (const s of [-1, 1]) for (const e of [-1, 1]) block('oak', x + s * X, h / 2, z + e * Z, 0.3, h, 0.3);
    for (const e of [-1, 1]) { block('oak', x, h - 0.12, z + e * Z, w, 0.26, 0.24); block('oak', x, base + 0.1, z + e * Z, w, 0.2, 0.2); }
    for (const s of [-1, 1]) { block('oak', x + s * X, h - 0.12, z, 0.24, 0.26, d); block('oak', x + s * X, base + 0.1, z, 0.2, 0.2, d); }
    const n = Math.max(2, Math.round(w / 2.6));
    for (let i = 1; i < n; i++) for (const e of [-1, 1]) block('oak', x - X + w * i / n, h / 2, z + e * (Z + 0.01), 0.18, h - 0.4, 0.16);
    for (const s of [-1, 1]) for (const e of [-1, 1]) beam([x + s * (X - 0.1), h - 0.3, z + e * (Z + 0.02)], [x + s * (X - w / n), base + 0.2, z + e * (Z + 0.02)], 0.16);
  }
  function barrel(x, z, y = 0.18) {
    round('oak', x, y + 0.24, z, 0.41, 0.48, 0.33); round('oak', x, y + 0.72, z, 0.33, 0.48, 0.41);
    for (const [v, r] of [[0.14, 0.375], [0.40, 0.42], [0.60, 0.42], [0.84, 0.375]]) round('dark', x, y + v, z, r, 0.06);
  }
  function sack(x, z, y = 0.18, ry = 0) {
    P.add('sail', place(new THREE.SphereGeometry(0.42, 8, 6).scale(1.15, 0.72, 0.85), x, y + 0.27, z, ry));
  }
  function crate(x, z, y = 0.18, r = 0.9, ry = 0) {
    block('planks', x, y + r / 2, z, r, r, r, { ry, tile: 1.6 });
    for (const v of [0.08, 0.92]) block('oak', x, y + r * v, z, r + 0.07, 0.11, r + 0.07, { ry });
  }
  /** Black flag. The cloth stops short of a right angle so it reads as blown, not nailed. */
  function flag(x, y, z, h = 3.6, key = 'roger') {
    round('oak', x, y + h / 2, z, 0.05, h, 0.09, { seg: 6 });
    const g = new THREE.PlaneGeometry(1.9, 1.25, 8, 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 1.9 + 0.5; p.setXYZ(i, u * 1.8 + 0.05, p.getY(i) - 0.14 * u * u, Math.sin(u * 7) * 0.14 * u); }
    g.computeVertexNormals();
    P.add(key, place(g, x, y + h - 0.7, z, 0.35));
  }
  /** Hanging board on an iron arm. */
  function sign(x, y, z, key = 'red') {
    beam([x, y + 0.7, z], [x, y + 0.7, z + 1.35], 0.08, 'dark');
    block('oak', x, y, z + 0.75, 0.07, 0.85, 1.0); block(key, x, y, z + 0.75, 0.09, 0.62, 0.76); block('gold', x, y, z + 0.75, 0.11, 0.30, 0.30);
  }
  const flags = def.id === 'hide' ? null : [def.w, def.d];
  if (flags) {
    block('paving', 0, -P.skirt / 2, 0, def.w, P.skirt + 0.36, def.d, { tile: 3.4 });
    P.drive(def.id === 'church' ? -2 : 0, def.d / 2, 3.5);
  } else {
    round('kerb', 0, -P.skirt / 2, 0, 5.9, P.skirt + 0.36, 6.3);
  }
  return { block, round, beam, gable, hip, hall, casement, door, lantern, barrel, sack, crate, flag, sign };
}

export const RECIPES = {
  /** Coral well-head under a shake lid, windlass and all. */
  well(P, def) {
    const { block, round, beam, gable, lantern, barrel } = lot(P, def);
    round('kerb', 0, 0.28, 0, 3.4, 0.24, 3.6, { seg: 16 });
    round('stone', 0, 0.85, 0, 1.75, 1.1, 1.95, { seg: 18 });
    round('water', 0, 1.42, 0, 1.38, 0.05, 1.38, { seg: 18 });
    for (let i = 0; i < 14; i++) { const a = i * Math.PI / 7; P.add('kerb', place(box(0.76, 0.24, 0.52), 1.6 * Math.sin(a), 1.5, 1.6 * Math.cos(a), a + Math.sin(i * 9) * 0.05)); }
    for (const x of [-2.1, 2.1]) {
      beam([x, 0.1, -0.12], [x * 0.97, 4.2, 0], 0.32);
      for (const z of [-1, 1]) beam([x, 3.1, 0], [x, 4.05, z * 1.1], 0.18);
    }
    gable('shakes', 0, 4.05, 0, 5.4, 2.6, 1.5);
    beam([-2.5, 2.9, 0], [2.7, 2.9, 0], 0.26); beam([2.7, 2.9, 0], [2.7, 2.2, 0.35], 0.1, 'dark');
    round('sail', 0.3, 2.45, 0, 0.035, 0.9, 0.035, { seg: 5 });
    round('oak', 0.3, 1.85, 0, 0.30, 0.46, 0.24);
    round('dark', 0.3, 1.98, 0, 0.31, 0.06);
    barrel(-3.7, 2.3); barrel(-4.4, 1.6); barrel(-4.1, 3.0);
    block('oak', 3.7, 0.52, 2.0, 2.3, 0.42, 0.8); block('water', 3.7, 0.71, 2.0, 2.1, 0.06, 0.6);   // trough
    lantern(-2.1, 3.2, 0.42);
  },
  /** Tithe barn on staddle stones: boarded, shaked, sacks to the hoist door. */
  granary(P, def) {
    const { block, round, beam, gable, casement, door, lantern, barrel, sack, crate } = lot(P, def);
    for (let i = 0; i < 6; i++) for (const z of [-7.2, -2, 3.2]) round('stone', -8.6 + i * 3.44, 0.5, z, 0.42, 0.8, 0.55, { seg: 8 });
    block('oak', 0, 1.0, -2, 19.6, 0.28, 11.2);
    block('planks', 0, 3.6, -2, 19, 5, 10.4, { tile: 2.6 });
    for (let i = 0; i <= 6; i++) for (const z of [3.22, -7.22]) block('oak', -9.5 + i * 19 / 6, 3.6, z, 0.26, 5, 0.2);
    gable('shakes', 0, 6.1, -2, 19, 10.4, 4.5, { over: 0.7 });
    door(-0.0, 1.14, 3.24, 0, 3, 3.4);
    for (const x of [-6.4, 6.4]) casement(x, 4.3, 3.24, 0, { shutter: 'red' });
    // hoist door and beam in the gable end, and a loading ramp
    block('oak', 9.56, 7.6, -2, 0.12, 1.9, 1.7, { tile: 1.6 }); beam([9.4, 9.2, -2], [11.4, 9.2, -2], 0.24); round('sail', 11.2, 7.9, -2, 0.03, 2.5, 0.03, { seg: 5 }); sack(11.1, -2, 6.0);
    block('oak', 0, 0.62, 4.7, 3.4, 0.14, 3.0, { rx: 0.30 });
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) barrel(s * (4.2 + i * 0.86), 4.6);
      for (let i = 0; i < 2; i++) barrel(s * (4.6 + i * 0.86), 4.6, 1.14);
      for (let i = 0; i < 5; i++) sack(s * (7.6 + (i % 3) * 0.95 + (i > 2 ? 0.45 : 0)), 5.6, i > 2 ? 0.66 : 0.18, i);
    }
    crate(10.4, 3.4); crate(10.5, 3.3, 1.08, 0.7, 0.4);
    lantern(2.2, 3.4, 3.4);
    P.vehicle('chariot', 0, 7.7, Math.PI / 2);
  },
  /** The Dockside: jettied, crooked, and leaning on its own porch. */
  pub(P, def) {
    const { hall, block, round, beam, gable, casement, door, lantern, barrel, sign } = lot(P, def);
    const W = 14, Z = -2.8;
    hall('stone', 0, Z, W, 2.9, 7.6, { base: 0, frame: false });
    P.list.push(...shift(P, () => hall('ochre', 0, Z + 0.25, W + 0.8, 2.7, 8.5, { base: 0 }), 2.9));
    gable('shakes', 0, 5.6, Z + 0.25, W + 0.8, 8.5, 3.9, { wall: 'ochre' });
    for (let i = 0; i < 9; i++) block('oak', -W / 2 + 0.4 + i * (W - 0.8) / 8, 2.82, Z + 0.3, 0.2, 0.2, 9.0);      // jetty joists
    for (const x of [-5, -1.7, 1.7, 5]) casement(x, 4.3, Z + 4.52, 0, { shutter: 'red' });
    for (const x of [-4.6, 4.6]) casement(x, 1.7, Z + 3.82, 0, { w: 1.6, h: 1.2, shutter: null });
    door(0, 0.1, Z + 3.82, 0, 1.5, 2.3);
    block('stone', 5.4, 7.6, Z - 2, 1.3, 4.4, 1.3); block('kerb', 5.4, 9.85, Z - 2, 1.6, 0.24, 1.6);
    P.smokeSource('steam', 5.4, 10.1, Z - 2, { scale: 0.35, density: 0.3 });
    // porch on posts, benches, casks sawn into tables
    block('shakes', 0, 2.62, 3.1, W + 1.4, 0.14, 3.9, { rx: 0.20, tile: 2.8 });
    for (const x of [-7, -3.5, 3.5, 7]) { beam([x, 0.15, 4.8], [x, 2.35, 4.8], 0.2); beam([x, 1.7, 4.8], [x * 0.93, 2.3, 4.8], 0.12); }
    beam([-7.3, 2.32, 4.8], [7.3, 2.32, 4.8], 0.22);
    for (const x of [-6.2, 6.2]) {
      barrel(x, 6.7); round('oak', x, 1.22, 6.7, 0.75, 0.09);
      for (const a of [0.4, 2.3, 4.4]) round('oak', x + Math.sin(a) * 1.35, 0.42, 6.7 + Math.cos(a) * 1.25, 0.26, 0.48, 0.3, { seg: 8 });
      for (const a of [1, 3.6]) round('gold', x + Math.sin(a) * 0.34, 1.37, 6.7 + Math.cos(a) * 0.34, 0.08, 0.2, 0.08, { seg: 8 });
    }
    for (let i = 0; i < 4; i++) barrel(-8.6, -5.6 + i * 0.9); for (let i = 0; i < 3; i++) barrel(-8.6, -5.15 + i * 0.9, 1.14);
    sign(2.2, 3.55, 1.85); lantern(-1.5, 2.1, 1.25, 5); lantern(7.15, 1.95, 5.0, 4);
  },
  /** Mission church: buttressed limewash, tiles, and a bell nobody rings for pirates. */
  church(P, def) {
    const { block, round, beam, gable, hip, casement, door, lantern } = lot(P, def);
    const X = -2, Z = -1.4, L = 22, D = 10.4, H = 7.6;
    block('white', X, H / 2, Z, D, H, L, { tile: 3.4 });
    block('stone', X, 0.5, Z, D + 0.4, 1, L + 0.4);
    gable('tiles', X, H, Z, D, L, 5.2, { turn: true, wall: 'white', over: 0.5 });
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
      const z = Z - L / 2 + 2 + i * 4.5;
      block('stone', X + s * (D / 2 + 0.6), 2.5, z, 1.3, 5, 1.0); block('stone', X + s * (D / 2 + 0.35), 5.5, z, 0.8, 1.6, 0.9);
      if (i < 4) casement(X + s * D / 2, 4.6, z + 2.25, s * Math.PI / 2, { w: 0.85, h: 2.6, shutter: null });
    }
    const F = Z + L / 2;
    door(X, 0.1, F + 0.02, 0, 2.2, 3.5);
    round('glass', X, 8.2, F + 0.06, 1.15, 0.14, 1.15, { rx: Math.PI / 2, seg: 16 });
    for (let i = 0; i < 4; i++) beam([X + Math.cos(i * 0.785) * 1.15, 8.2 + Math.sin(i * 0.785) * 1.15, F + 0.16], [X - Math.cos(i * 0.785) * 1.15, 8.2 - Math.sin(i * 0.785) * 1.15, F + 0.16], 0.1);
    lantern(X - 1.9, 2.9, F + 0.3, 5); lantern(X + 1.9, 2.9, F + 0.3, 5);
    // bell tower: coral below, open timber above
    const T = 7.0, U = 5.6;
    block('stone', T, 6.4, U, 5.0, 12.8, 5.0); block('kerb', T, 12.9, U, 5.5, 0.4, 5.5);
    for (const v of [4.4, 8.8]) block('kerb', T, v, U, 5.2, 0.3, 5.2);
    casement(T, 7.0, U + 2.52, 0, { w: 0.6, h: 1.5, shutter: null }); casement(T, 11, U + 2.52, 0, { w: 0.6, h: 1.5, shutter: null });
    for (const s of [-1, 1]) for (const t of [-1, 1]) block('oak', T + s * 2.05, 14.7, U + t * 2.05, 0.42, 3.5, 0.42);
    for (const t of [-1, 1]) { block('planks', T, 13.5, U + t * 2.05, 4.1, 0.9, 0.12); block('planks', T + t * 2.05, 13.5, U, 0.12, 0.9, 4.1); beam([T - 2, 16.2, U + t * 2.05], [T + 2, 16.2, U + t * 2.05], 0.3); }
    beam([T, 16.0, U - 2.1], [T, 16.0, U + 2.1], 0.26);
    round('gold', T, 15.0, U, 0.34, 1.5, 0.92, { seg: 14 }); round('dark', T, 14.1, U, 0.13, 0.5);
    hip('shakes', T, 16.5, U, 5.7, 3.6, 5.7);
    beam([T, 19.9, U], [T, 22.6, U], 0.2); beam([T - 0.75, 21.7, U], [T + 0.75, 21.7, U], 0.18);
    for (let i = 0; i < 6; i++) { const x = 5.4 + (i % 3) * 2, z = -7.5 + Math.floor(i / 3) * 3.4, k = Math.sin(i * 5) * 0.12; beam([x, 0.1, z], [x + k, 1.35, z], 0.13); beam([x - 0.36 + k, 1.02, z], [x + 0.36 + k, 1.02 + k, z], 0.11); }
  },
  /** A sea cave with the door left open. */
  hide(P, def, rng) {
    const { block, beam, round, barrel, lantern } = lot(P, def);
    for (let i = -5; i <= 5; i++) {
      const a = i * 0.48, r = 1.55 + rng() * 0.55;
      const g = new THREE.DodecahedronGeometry(r).scale(1.05, 1.15, 1), uv = g.attributes.uv, p = g.attributes.position;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (p.getX(k) + p.getZ(k)) / 2.4, p.getY(k) / 2.4);
      P.add(i % 3 ? 'stone' : 'leaves', place(g, 4.3 * Math.sin(a), 1.1 + rng() * 0.7, -3.7 * Math.cos(a), a));
    }
    block('dark', 0, 1.65, -1.4, 4.6, 3.3, 1.8);
    for (const x of [-2.2, 2.2]) beam([x, 0, 0], [x * 0.93, 3.3, -0.1], 0.42);
    beam([-2.7, 3.35, 0], [2.7, 3.5, 0], 0.44);
    for (let i = 0; i < 4; i++) beam([-1.9 + i * 0.34, 3.2, -0.1], [-2.0 + i * 0.36, 0.6 + (i % 2) * 0.5, 0.0], 0.24, 'planks');       // boards half torn away
    // the chest, open, and what would not fit in it
    block('oak', 0, 0.62, 1.2, 2.1, 0.86, 1.25); block('gold', 0, 1.08, 1.2, 1.86, 0.16, 1.0);
    const lid = cylinder(0.62, 0.62, 2.1, 2, 12); P.add('oak', place(lid, 0, 1.42, 0.42, 0, 0, Math.PI / 2));
    for (const x of [-0.8, 0.8]) { block('dark', x, 0.62, 1.2, 0.14, 0.9, 1.32); }
    block('gold', 0, 0.86, 1.86, 0.34, 0.38, 0.08);
    for (let i = 0; i < 26; i++) { const a = rng() * 6.283, r = 0.3 + rng() * 1.6; round('gold', Math.cos(a) * r, 0.22 + rng() * 0.03, 2.0 + Math.sin(a) * r * 0.55, 0.10, 0.035, 0.10, { seg: 7 }); }
    for (let i = 0; i < 9; i++) round('gold', (rng() - 0.5) * 1.5, 1.18 + rng() * 0.12, 1.2 + (rng() - 0.5) * 0.7, 0.12, 0.05, 0.12, { rx: rng(), seg: 7 });
    barrel(-3.1, 2.5); barrel(3.0, 2.2); barrel(3.4, 3.0);
    P.add('bone', place(new THREE.SphereGeometry(0.24, 10, 8), 1.9, 0.44, 2.9)); block('bone', 1.9, 0.27, 3.03, 0.25, 0.18, 0.2);
    for (const s of [-1, 1]) round('dark', 1.9 + s * 0.09, 0.45, 3.11, 0.06, 0.05, 0.06, { rx: Math.PI / 2, seg: 7 });
    lantern(-1.75, 2.5, 0.35, 4);
  },
  /** Watch house: a stubby coral tower wearing a timber hoarding. */
  watch(P, def) {
    const { block, round, beam, gable, hip, casement, door, lantern, barrel, flag } = lot(P, def);
    const Z = -2.6;
    P.add('stone', place(new THREE.CylinderGeometry(4.35 * Math.SQRT2, 5.1 * Math.SQRT2, 9.6, 4).rotateY(Math.PI / 4).toNonIndexed(), 0, 4.8, Z));
    retile(P, 7.4, 9.6, 2.8);
    for (const v of [3.4, 7.0]) block('kerb', 0, v, Z, 9.9 - v * 0.14, 0.28, 9.9 - v * 0.14);
    // hoarding: joists, boards, a run of loops, the lid
    for (let i = -2; i <= 2; i++) { block('oak', i * 2.1, 9.6, Z, 0.26, 0.3, 11.2); block('oak', 0, 9.62, Z + i * 2.1, 11.2, 0.3, 0.26); }
    block('planks', 0, 11.0, Z, 10.6, 2.5, 10.6, { tile: 2.6 });
    for (const s of [-1, 1]) for (const t of [-1, 1]) { block('oak', s * 5.3, 11.0, Z + t * 5.3, 0.3, 2.6, 0.3); beam([s * 4.4, 8.2, Z + t * 4.4], [s * 5.2, 9.6, Z + t * 5.2], 0.24); }
    for (let i = -1; i <= 1; i++) for (const [x, z, r] of [[i * 3, 5.31, 0], [i * 3, -5.31, Math.PI], [5.31, i * 3, Math.PI / 2], [-5.31, i * 3, -Math.PI / 2]]) casement(x, 11.2, Z + z, r, { w: 0.8, h: 0.8, shutter: null });
    hip('shakes', 0, 12.3, Z, 12, 3.8, 12);
    flag(0, 15.6, Z, 4.0);
    for (const v of [2.3, 5.4]) for (const x of [-2.2, 2.2]) casement(x, v + 0.4, Z + 5.12 - v * 0.078, 0, { w: 0.5, h: 1.1, shutter: null });
    door(0, 0.1, Z + 5.12, 0, 1.6, 2.6);
    lantern(-1.4, 2.5, Z + 5.3, 5); lantern(1.4, 2.5, Z + 5.3, 5);
    // lock-up against the side, and an armoury rack
    block('planks', 6.9, 1.4, 0.2, 3.2, 2.8, 5, { tile: 2.6 }); block('shakes', 6.9, 3.0, 0.2, 3.9, 0.16, 5.6, { rz: -0.16, tile: 2.8 });
    casement(6.9, 1.6, 2.72, 0, { w: 1.0, h: 0.7, shutter: null }); for (let i = -2; i <= 2; i++) round('dark', 6.9 + i * 0.2, 1.6, 2.86, 0.03, 0.8, 0.03, { seg: 5 });
    beam([-7.6, 1.2, 4.6], [-4.6, 1.2, 4.6], 0.12); for (const x of [-7.5, -4.7]) beam([x, 0.1, 4.6], [x, 1.35, 4.6], 0.14);
    for (let i = 0; i < 6; i++) { beam([-7.2 + i * 0.44, 0.2, 5.0], [-7.2 + i * 0.44, 1.7, 4.5], 0.05); beam([-7.2 + i * 0.44, 1.7, 4.5], [-7.2 + i * 0.44, 2.15, 4.35], 0.04, 'dark'); }
    barrel(-7.8, 2.8); barrel(-7.0, 2.6);
    P.vehicle('horse', 4.6, 6.2, -1);
  },
  /** Customs house: respectable from the front, and that is all anybody asks of it. */
  customs(P, def) {
    const { hall, block, beam, gable, casement, door, lantern, barrel, crate, sack, flag, sign } = lot(P, def);
    const W = 22, Z = -4.2, D = 9.5;
    hall('stone', 0, Z, W, 3.6, D, { base: 0, frame: false });
    P.list.push(...shift(P, () => hall('white', 0, Z, W, 3.2, D, { base: 0 }), 3.6));
    gable('shakes', 0, 6.8, Z, W, D, 4.0, { wall: 'white' });
    // arcade of posts carrying a gallery across the front
    const G = Z + D / 2 + 1.6;
    block('oak', 0, 3.62, G, W + 0.6, 0.2, 3.4, { tile: 1.8 });
    for (let i = 0; i <= 8; i++) {
      const x = -W / 2 + i * W / 8;
      beam([x, 0.1, G + 1.55], [x, 6.3, G + 1.55], 0.24);
      if (i < 8) { beam([x, 4.7, G + 1.55], [x + W / 8, 4.7, G + 1.55], 0.12); for (let j = 1; j < 6; j++) beam([x + j * W / 48, 3.7, G + 1.55], [x + j * W / 48, 4.7, G + 1.55], 0.05); }
    }
    block('shakes', 0, 6.55, G + 0.25, W + 1.2, 0.14, 4.0, { rx: 0.16, tile: 2.8 });
    for (let i = -3; i <= 3; i++) { casement(i * 3, 5.2, Z + D / 2 + 0.02, 0, { h: 1.6 }); if (i) casement(i * 3, 1.9, Z + D / 2 + 0.02, 0, { h: 1.4, shutter: 'oak' }); }
    door(0, 0.1, Z + D / 2 + 0.02, 0, 2.0, 2.8);
    flag(-W / 2 + 0.4, 9.4, Z, 3.4); flag(W / 2 - 0.4, 9.4, Z, 3.4, 'red');
    sign(-1.9, 2.75, Z + D / 2 + 0.1, 'blue');
    lantern(1.7, 2.7, Z + D / 2 + 0.35, 5); lantern(-7, 2.9, G + 1.75, 4); lantern(7, 2.9, G + 1.75, 4);
    // seized goods, and a beam scale to argue over
    for (let i = 0; i < 4; i++) barrel(-12.4 + i * 0.88, 6.6); for (let i = 0; i < 3; i++) barrel(-11.96 + i * 0.88, 6.6, 1.14);
    crate(-8.0, 6.7); crate(-7.0, 6.4, 0.18, 0.8, 0.3); crate(-7.6, 6.5, 1.08, 0.7, 0.7); for (let i = 0; i < 4; i++) sack(9.4 + (i % 2) * 0.95, 6.9 + (i > 1 ? 0.7 : 0), 0.18, i);
    beam([11.6, 0.1, 5.4], [11.6, 2.9, 5.4], 0.18); beam([10.4, 2.7, 5.4], [12.8, 2.55, 5.4], 0.12); for (const [x, y] of [[10.45, 2.65], [12.75, 2.5]]) { beam([x, y, 5.4], [x, y - 1.2, 5.4], 0.03, 'dark'); block('gold', x, y - 1.25, 5.4, 0.7, 0.06, 0.7); }
    P.vehicle('coach', 5.4, 8.6, Math.PI / 2);
  },
  /** Navigators' Guild: chart room below, a stargazing deck and an armillary sphere on the ridge. */
  guild(P, def) {
    const { hall, block, round, beam, gable, casement, door, lantern, barrel, flag, sign } = lot(P, def);
    const W = 18, Z = -2.6, D = 11;
    hall('stone', 0, Z, W, 3.6, D, { base: 0, frame: false });
    P.list.push(...shift(P, () => hall('white', 0, Z, W + 0.7, 3.3, D + 0.7, { base: 0 }), 3.6));
    gable('shakes', 0, 6.9, Z, W + 0.7, D + 0.7, 4.7, { wall: 'white' });
    for (const x of [-6.6, -3.3, 0, 3.3, 6.6]) casement(x, 5.3, Z + D / 2 + 0.37, 0, { h: 1.5, w: 1.1 });
    for (const x of [-6, 6]) casement(x, 1.9, Z + D / 2 + 0.02, 0, { w: 2.2, h: 1.7, shutter: null });
    door(0, 0.1, Z + D / 2 + 0.02, 0, 1.8, 2.7);
    // observatory: an octagonal lantern through the roof, with the sphere on its deck
    round('planks', 0, 11.2, Z, 2.5, 3.4, 2.7, { seg: 8, tile: 2.6 });
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; casement(Math.sin(a) * 2.42, 11.8, Z + Math.cos(a) * 2.42, a, { w: 0.85, h: 1.3, shutter: null }); }
    round('oak', 0, 13.0, Z, 3.0, 0.24, 3.0, { seg: 8 });
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, b = a + Math.PI / 4, q = (t, y) => [Math.sin(t) * 2.85, y, Z + Math.cos(t) * 2.85]; beam(q(a, 13.1), q(a, 14.0), 0.12); beam(q(a, 14.0), q(b, 14.0), 0.1); }
    round('dark', 0, 13.7, Z, 0.1, 1.2, 0.16, { seg: 6 });
    for (const [ry, rx] of [[0, 0], [Math.PI / 2, 0], [0.5, 1.15], [0, Math.PI / 2]]) P.add('gold', place(new THREE.TorusGeometry(1.35, 0.06, 5, 22), 0, 15.6, Z, ry, rx));
    round('gold', 0, 15.6, Z, 0.05, 3.2, 0.05, { rx: 0.4, seg: 5 }); P.add('blue', place(new THREE.SphereGeometry(0.42, 12, 8), 0, 15.6, Z));
    // forecourt: a compass rose set in the stones, a mast to practise knots on
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? 1.5 : 2.4; block(i % 2 ? 'blue' : 'red', Math.sin(a) * r / 2, 0.2, 6.6 + Math.cos(a) * r / 2, 0.34, 0.05, r, { ry: a }); }
    round('gold', 0, 0.21, 6.6, 0.4, 0.07, 0.4, { seg: 12 });
    round('oak', 8.6, 4.2, 6.2, 0.12, 8, 0.24, { seg: 8 }); beam([6.6, 6.0, 6.2], [10.6, 6.2, 6.2], 0.16);
    for (const x of [7.1, 10.1]) beam([x, 0.2, 6.2], [8.6, 7.4, 6.2], 0.04, 'dark');
    flag(-W / 2, 9.8, Z, 3.4); sign(2.0, 2.75, Z + D / 2 + 0.1, 'blue'); lantern(-1.6, 2.7, Z + D / 2 + 0.35, 5);
    barrel(-8.4, 5.4); barrel(-9.3, 5.1);
  },
};

/** Run `fn`, then lift whatever it added by `dy` (upper storeys). Returns the lifted parts. */
function shift(P, fn, dy) {
  const from = P.list.length;
  fn();
  const added = P.list.splice(from);
  for (const { geo } of added) geo.translate(0, dy, 0);
  return added;
}
/** Metres per tile for the last part, when it was not built from `box` or `cylinder`. */
function retile(P, width, height, tile) {
  const uv = P.list[P.list.length - 1].geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width * 4 / tile, uv.getY(i) * height / tile);
}
