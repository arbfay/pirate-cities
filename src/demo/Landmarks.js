/** The haven's own landmarks: the fort, the keep, a beacon tower, the town gate, church, governor's house and the beached hulk. */
import { cyl, Bucket, Kit } from './gfx.js';

const QUOIN = [1.18, 1.14, 1.06];                         // squared stone at the corners, a shade paler than the rubble
const PLASTER = { white: [1.04, 0.99, 0.90], ochre: [1.18, 0.94, 0.62] };
const TARRED = [0.42, 0.38, 0.34];
const RED = [0.22, 0.035, 0.025], TEAL = [0.05, 0.14, 0.14];

export function buildLandmarks(ctx, gfx, g) {
  const { world } = ctx;
  const terrain = world.terrain;
  const b = new Bucket();
  const made = [];
  const reserved = [];
  const yaw = g.yaw;

  /** Level a pad and clear its trees, then return the pad height. */
  const pad = (u, v, r) => {
    const p = g.L(u, v);
    // one of the held-back blocks can fall in a pond: bring the pad up to a dry terrace
    const y = Math.max(terrain.getHeight(p.x, p.z), terrain.waterLevel + 1.6);
    try {
      terrain.api.conformDisc(p.x, p.z, r, y, Math.min(24, r * 0.5));
      terrain.api.clearVegetationCircle(p.x, p.z, r + 6);
    } catch (err) { void err; }
    return y;
  };
    const place = (name, u, v, y, keepOut) => {
    const p = g.L(u, v);
    made.push({ name, u, v, x: p.x, y, z: p.z });
    if (keepOut) reserved.push({ u, v, r: keepOut });
  };

  /** Enter the ground in the land register, so nobody builds a pub in the courtyard. */
  const claim = (name, u, v, r) => {
    const poly = Array.from({ length: 24 }, (_, k) => g.L(u + Math.cos((k / 24) * Math.PI * 2) * r, v + Math.sin((k / 24) * Math.PI * 2) * r));
    world.land.claim('landmark-' + name, { kind: 'landmark', poly, entity: { id: name, name: name[0].toUpperCase() + name.slice(1) } });
  };

  const kit = (u, v, y, turn = 0) => { const p = g.L(u, v); return new Kit(gfx, b, p.x, y, p.z, yaw + turn); };

  // ---------------------------------------------------------------- blocks held back from zoning
  const BUILD = { citadel: keep, watchtower: beacon, gate: townGate, cathedral: church, townhall: governor, hulk };
  for (const [key, kind] of g.LANDMARK) {
    const [i, j] = key.split(',').map(Number);
    if (!(i >= 0 && i < g.COLS.length - 1 && j >= 0 && j < g.ROWS.length - 1)) continue;
    const u = (g.COLS[i] + g.COLS[i + 1]) / 2;
    const v = g.COAST_V + (g.ROWS[j] + g.ROWS[j + 1]) / 2;
    const y = pad(u, v, 34);
    BUILD[kind](kit(u, v, y));
    place(kind, u, v, y);
    claim(kind, u, v, 33);
  }

  // ---------------------------------------------------------------- outlying pieces, wherever the land allows
  for (const [name, u0, v0, r, search, padR, keepOut, build] of [
    ['arena', g.ARENA_U, g.ARENA_V, 88, 150, 80, 108, fort],                 // the fort covers the landward road
    ['observation', g.OBS_U, g.OBS_V, 34, 190, 32, 46, beacon],
  ]) {
    const spot = findPad(ctx, g, u0, v0, r, search);
    if (!spot) continue;
    const y = pad(spot.u, spot.v, padR);
    build(kit(spot.u, spot.v, y));
    place(name, spot.u, spot.v, y, keepOut);
    claim(name, spot.u, spot.v, padR * 0.9);
  }

  b.emit(gfx, { cast: true, receive: true, tag: 'landmark' });
  return { spots: made, reserved };
}

/** Nearest clear, flat, dry, road-free pad of radius `r` around (u,v). */
function findPad(ctx, g, u0, v0, r, search = 160) {
  const { world } = ctx;
  const terrain = world.terrain;
  const roads = world.roads.api;
  const ok = (u, v) => {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const uu = u + Math.cos(a) * r, vv = v + Math.sin(a) * r;
      const p = g.L(uu, vv);
      if (!world.inBounds(p.x, p.z)) return false;
      if (terrain.isWater && terrain.isWater(p.x, p.z)) return false;
      if (roads.surfaceHeight(p.x, p.z) != null) return false;
    }
    const c = g.L(u, v);
    if (roads.surfaceHeight(c.x, c.z) != null) return false;
    // flatness
    const h0 = terrain.getHeight(c.x, c.z);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const p = g.L(u + Math.cos(a) * r * 0.7, v + Math.sin(a) * r * 0.7);
      if (Math.abs(terrain.getHeight(p.x, p.z) - h0) > 9) return false;
    }
    return true;
  };
  if (ok(u0, v0)) return { u: u0, v: v0 };
  for (let ring = 1; ring <= 7; ring++) {
    const rad = (search / 7) * ring;
    for (let k = 0; k < 12; k++) {
      const a = k * 2.399963 + ring;
      const u = u0 + Math.cos(a) * rad, v = v0 + Math.sin(a) * rad;
      if (ok(u, v)) return { u, v };
    }
  }
  return null;
}

// ------------------------------------------------------------------------------------------------

const rect = (w, d, u = 0, z = 0) => [[u - w / 2, z - d / 2], [u + w / 2, z - d / 2], [u + w / 2, z + d / 2], [u - w / 2, z + d / 2]];

/** Four-bastioned coral fort: guns in every embrasure, barracks and a round keep on the platform. */
function fort(k) {
  const A = 40, H = 6.6;
  // one corner: along the curtain, out along the flank, round the salient, back along the other flank
  const corner = [[A - 15, A], [A - 13, A + 7], [A + 13, A + 13], [A + 7, A - 13], [A, A - 15]];
  const pts = [];
  for (let q = 0; q < 4; q++) for (const [x, z] of corner) pts.push([[x, z], [z, -x], [-x, -z], [-z, x]][q]);
  k.mass('coral', pts, -1.5, H + 1.5, { batter: 1.5, top: 'rubble', topTile: 3.6 });
  const rim = pts.map(([x, z]) => [x * 0.982, z * 0.982]);
  for (const gun of k.parapet('coral', rim, H, { inset: 0.9, height: 1.35, bay: 8.5, rgb: QUOIN })) {
    k.put('cannon', gun.u - Math.sin(gun.yaw) * 1.7, gun.w - Math.cos(gun.yaw) * 1.7, gun.yaw, { v: H, s: 1.25 });
  }
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
    k.garita(sx * (A + 10), H + 0.2, sz * (A + 10), 1.5);
    k.put('shot', sx * (A - 2), sz * (A - 2), 0.4, { v: H, s: 1.5 });
    k.put('barrel', sx * (A - 5), sz * (A - 1), 0, { v: H }).put('barrel', sx * (A - 5.9), sz * (A - 1.2), 1, { v: H });
  }
  // gate in the front curtain, with a timber ramp over the ditch
  k.block('coral', 0, 0, A + 0.2, 13, H + 2.2, 4, { rgb: QUOIN });
  k.gable('shakes', 0, H + 2.2, A + 0.2, 14, 2.2, 5.4);
  k.door(0, 0, A + 2.25, 0, 4.4, 4.6);
  k.beam([-2.6, 4.75, A + 2.4], [2.6, 4.75, A + 2.4], 0.5);
  for (const s of [-1, 1]) k.beam([s * 2.45, 0, A + 2.4], [s * 2.45, 4.8, A + 2.4], 0.45);
  for (let i = 0; i < 9; i++) k.block('timber', 0, 0.02 + (i % 2) * 0.02, A + 3.4 + i * 1.1, 5.4, 0.18, 1.02, { tile: 1.6 });
  for (const s of [-1, 1]) k.put('torch', s * 4.4, A + 5.0);

  // round keep with a timber hoarding, and barracks along two curtains
  k.add('coral', cyl(6.6, 7.6, 15, 20, 3.4), -12, H + 7.5, -10);
  hoarding(k, -12, H + 14.6, -10, 8.3);
  k.add('shakes', cyl(0.3, 9.2, 6.2, 20, 3), -12, H + 20.4, -10);
  k.pole(-12, H + 22, -10, 11, 7);
  for (const v of [H + 4, H + 9]) for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.3, r = 7.35 - (v - H) * 0.066; k.window(-12 + Math.sin(a) * r, v, -10 + Math.cos(a) * r, a, { width: 0.6, height: 1.2, shutters: null }); }
  k.door(-12, H, -2.35);
  for (const [u, w, len, ry] of [[14, -28, 34, 0], [27, 6, 26, Math.PI / 2]]) barracks(k, u, H, w, len, ry);
  k.put('palm_b', 6, 14, 0, { v: H }).put('palm_a', -26, 18, 2, { v: H }).put('pillory', 4, 2, 0, { v: H });
  for (const [u, w] of [[-24, 24], [-20, 27], [20, -14]]) k.put('timber_stack', u, w, u, { v: H });
  k.put('cookfire', -4, 20, 0, { v: H });
}

function barracks(k, u, y, w, len, ry) {
  const c = Math.cos(ry), s = Math.sin(ry), at = (a, d) => [u + a * c + d * s, w - a * s + d * c];
  k.block('plaster', u, y, w, len, 4.6, 7.5, { ry, rgb: PLASTER.white });
  k.gable('shakes', u, y + 4.6, w, len + 1.4, 3.4, 9.4, { ry });
  for (let a = -len / 2 + 2.6; a < len / 2 - 1.6; a += 4.6) {
    const [x, z] = at(a, 3.78);
    k.window(x, y + 2.2, z, ry, { shutters: TEAL });
  }
  const [dx, dz] = at(0.4, 3.78);
  k.door(dx, y, dz, ry);
  for (let a = -len / 2; a <= len / 2 + 0.1; a += len / 6) { const [x, z] = at(a, 6.0); k.beam([x, y, z], [x, y + 3.5, z], 0.22); }
  const [ax, az] = at(0, 4.9);
  k.block('shakes', ax, y + 3.5, az, len + 0.6, 0.14, 2.9, { ry });
}

/** Overhanging timber gallery round a tower top. */
function hoarding(k, u, y, w, r, n = 16) {
  k.add('timber', cyl(r, r, 0.3, n, 1.8), u, y, w);
  k.add('planks', cyl(r, r, 1.5, n, 2.2, undefined, true), u, y + 0.85, w);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
    k.beam([u + x * r * 0.97, y - 0.1, w + z * r * 0.97], [u + x * r * 0.97, y + 3.0, w + z * r * 0.97], 0.2);
    if (i % 2) k.beam([u + x * r * 0.80, y - 2.2, w + z * r * 0.80], [u + x * r * 0.98, y - 0.1, w + z * r * 0.98], 0.2);
  }
}

/** Square battered keep with guns on the leads and a tiled range at its foot. */
function keep(k) {
  const S = 9, H = 21;
  k.mass('coral', rect(34, 30), -1.2, 3.6, { batter: 0.8, top: 'rubble', topTile: 3.6 });
  const court = k.parapet('coral', rect(32.4, 28.4), 2.4, { height: 1.1, bay: 8, rgb: QUOIN });
  for (const g of court) if (g.w > 5) k.put('cannon', g.u - Math.sin(g.yaw) * 1.5, g.w - Math.cos(g.yaw) * 1.5, g.yaw, { v: 2.4, s: 1.15 });
  k.mass('coral', rect(2 * S, 2 * S, -5, -3), 2.4, H, { batter: 1.5 });
  const top = 2.4 + H, T = S - 1.5;
  for (const v of [2.4 + 7, 2.4 + 14]) k.block('coral', -5, v, -3, 2 * S - 1.0 - (v / H) * 1.8, 0.5, 2 * S - 1.0 - (v / H) * 1.8, { rgb: QUOIN });
  // machicolated crown
  k.block('coral', -5, top, -3, 2 * T + 2.2, 0.7, 2 * T + 2.2, { rgb: QUOIN });
  for (let i = -3; i <= 3; i++) for (const [x, z] of [[i * 2.3, T + 0.75], [i * 2.3, -T - 0.75], [T + 0.75, i * 2.3], [-T - 0.75, i * 2.3]]) k.block('coral', -5 + x, top - 0.8, -3 + z, 0.6, 0.8, 0.6, { rgb: QUOIN });
  for (const g of k.parapet('coral', rect(2 * T + 2.2, 2 * T + 2.2, -5, -3), top + 0.7, { inset: 0.5, height: 1.5, bay: 4.6, rgb: QUOIN })) k.put('cannon', g.u - Math.sin(g.yaw) * 1.6, g.w - Math.cos(g.yaw) * 1.6, g.yaw, { v: top + 0.7 });
  for (const sx of [-1, 1]) k.garita(-5 + sx * (T + 0.9), top + 1.4, -3 + T + 0.9, 1.3);
  k.pole(-5, top + 0.7, -3, 13, 7);
  for (const v of [7.5, 13, 18.5]) for (const [ry, du] of [[0, 2.4], [0, -2.4], [Math.PI / 2, 0], [-Math.PI / 2, 0], [Math.PI, 0]]) {
    const r = S - 1.5 * ((v - 2.4) / H) + 0.02;
    k.window(-5 + Math.sin(ry) * r + Math.cos(ry) * du, v, -3 + Math.cos(ry) * r - Math.sin(ry) * du, ry, { width: 0.8, height: 1.5, shutters: null });
  }
  k.door(-5, 2.4, -3 + S, 0, 1.8, 2.8);
  // range of stores
  k.block('plaster', 10, 2.4, -4, 8, 4.4, 17, { rgb: PLASTER.ochre });
  k.gable('tiles', 10, 6.8, -4, 18.4, 3.4, 9.4, { ry: Math.PI / 2, tile: 2.6 });
  for (const w of [-9, -4, 1]) k.window(6 - 0.02, 4.8, w, -Math.PI / 2, { shutters: TARRED });
  for (let i = 0; i < 7; i++) k.block('coral', 0, 0, 14.9 + i * 0.55, 5, 2.4 - i * 0.34, 0.56, { rgb: QUOIN });
  for (const s of [-1, 1]) k.put('torch', s * 3.6, 18.6);
  k.put('palm_a', -13, 9, 0, { v: 2.4 }).put('chest', 3, 6, 0.4, { v: 2.4 });
  for (const [u, w] of [[-11, 10], [-10.1, 10.3], [-10.6, 9.4], [2.6, -12]]) k.put('barrel', u, w, u, { v: 2.4 });
}

/** Limewashed beacon tower: a fire on the top that ships steer home by. */
function beacon(k) {
  const H = 25;
  k.mass('coral', Array.from({ length: 10 }, (_, i) => { const a = -(i / 10) * Math.PI * 2; return [Math.cos(a) * 8.5, Math.sin(a) * 8.5]; }), -1, 4.4, { batter: 0.9, top: 'rubble' });
  k.add('plaster', cyl(3.6, 5.4, H, 18, 4, PLASTER.white), 0, 3.4 + H / 2, 0);
  for (const v of [9, 16.5]) { const r = 5.4 - 1.8 * (v / H) + 0.55; k.add('coral', cyl(r, r, 0.5, 18, 3, QUOIN), 0, v + 0.6, 0); }
  const top = 3.4 + H;
  hoarding(k, 0, top, 0, 5.2, 12);
  k.add('coral', cyl(1.6, 1.9, 1.7, 10, 2.4), 0, top + 1.0, 0);
  k.add('fire', cyl(0.15, 1.2, 2.0, 8, 2), 0, top + 2.8, 0);
  for (let i = 0; i < 6; i++) { const a = i * 1.047; k.beam([Math.sin(a) * 3.4, top, Math.cos(a) * 3.4], [Math.sin(a) * 3.1, top + 4.6, Math.cos(a) * 3.1], 0.24); }
  k.add('shakes', cyl(0.9, 4.9, 2.6, 12, 3), 0, top + 5.9, 0);
  for (let i = 0; i < 6; i++) { const v = 7 + i * 3.4, a = i * 1.7, r = 5.4 - 1.8 * ((v - 3.4) / H) - 0.05; k.window(Math.sin(a) * r, v, Math.cos(a) * r, a, { width: 0.7, height: 1.2, shutters: null }); }
  k.door(0, 3.4, 5.35, 0, 1.4, 2.4);
  for (let i = 0; i < 9; i++) k.block('coral', 0, 0, 7.7 + i * 0.5, 3, 3.4 - i * 0.37, 0.5, { rgb: QUOIN });
  // the keeper's cottage and his wood pile
  k.block('coral', -14, 0, -3, 8, 3, 5.5);
  k.gable('shakes', -14, 3, -3, 9.2, 3, 7);
  k.window(-15.6, 1.7, -0.22).door(-12.8, 0, -0.22);
  k.pole(12, 0, 4, 11, 4.6);
  k.put('timber_stack', -14, 4, 0.2).put('cannon', 8, 12, 0.5).put('cannon', 11, 10.5, 0.5).put('shot', 8.5, 8.6).put('palm_b', 14, -8);
}

/** Town gate: two squat towers, a guardroom slung between them, and a boom of iron teeth. */
function townGate(k) {
  for (const s of [-1, 1]) {
    k.mass('coral', rect(9, 9, s * 9.5), -1, 14, { batter: 0.9 });
    k.block('timber', s * 9.5, 13, 0, 9.2, 0.35, 9.2, { tile: 1.8 });
    k.block('planks', s * 9.5, 13.3, 0, 8.7, 2.7, 8.7, { tile: 2.6 });
    k.hip('shakes', s * 9.5, 16, 0, 10.6, 4.6, 10.6, { ridge: 0.4 });
    for (const ry of [0, Math.PI]) k.window(s * 9.5, 14.7, Math.cos(ry) * 4.36, ry, { width: 1.0, height: 1.0, shutters: RED });
    for (const v of [4.5, 9]) k.window(s * 9.5, v, 4.4 - v * 0.064, 0, { width: 0.5, height: 1.3, shutters: null });
    // stub of the old town wall
    k.mass('coral', rect(14, 3.4, s * 20.5), -1, 7.2, { batter: 0.4 });
    k.parapet('coral', rect(13.2, 2.6, s * 20.5), 6.2, { inset: 0.3, height: 1.1, bay: 4.4, rgb: QUOIN });
    k.pole(s * 9.5, 20.2, 0, 6, 3.6);
    k.put('torch', s * 5.6, 7).put('cannon', s * 14, 7.5, 0);
  }
  k.block('timber', 0, 7.4, 0, 11.6, 0.5, 6, { tile: 1.8 });
  k.block('planks', 0, 7.9, 0, 11.2, 3.1, 5.4, { tile: 2.6 });
  k.gable('shakes', 0, 11, 0, 11.4, 2.8, 7);
  for (const u of [-3, 0, 3]) k.window(u, 9.6, 2.72, 0, { shutters: RED }).window(u, 9.6, -2.72, Math.PI, { shutters: RED });
  for (let i = -5; i <= 5; i++) k.beam([i * 0.9, 3.6, 1.6], [i * 0.9, 7.5, 1.6], 0.14, { mat: 'iron' });
  for (const v of [4.3, 5.6, 6.8]) k.beam([-5, v, 1.6], [5, v, 1.6], 0.12, { mat: 'iron' });
  k.put('pillory', 0, 13).put('fingerpost', 6.5, 13);
  for (const [u, w] of [[-13, 7], [-12, 7.6], [-14.4, 8]]) k.put('barrel', u, w);
  k.put('crate_b', 12, 6.4, 0.3).put('sacks', 16.5, 6.6);
}

/** Weathered mission church with a bell-cote and a yard full of drowned men. */
function church(k) {
  const L = 34, D = 12, H = 9.5;
  k.mass('coral', rect(L + 5, D + 6), -1, 1.5, { batter: 0.2, top: 'rubble' });
  k.block('plaster', 0, 0.5, 0, L, H, D, { tile: 4, rgb: PLASTER.white });
  k.gable('tiles', 0, H + 0.5, 0, L + 1, 6, D + 1.6, { tile: 2.6 });
  for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) {
    const u = i * 5;
    k.mass('coral', rect(1.5, 2.6, u, s * (D / 2 + 0.9)), 0, 7.6, { batter: 0.45 });
    if (i < 3) k.window(u + 2.5, 5.6, s * (D / 2 + 0.02), s > 0 ? 0 : Math.PI, { width: 1.0, height: 3.0, shutters: null });
  }
  // west front: a shouldered wall with three bells hung in it
  const W = L / 2 + 0.7;
  k.block('plaster', W, 0.5, 0, 1.6, 13.5, D + 2.4, { tile: 4, rgb: PLASTER.white });
  k.block('plaster', W, 14, 0, 1.6, 5.4, 7, { tile: 4, rgb: PLASTER.white });
  k.gable('tiles', W, 19.4, 0, 8.4, 2.4, 2.8, { ry: Math.PI / 2, tile: 2.6 });
  for (const s of [-1, 1]) { k.block('coral', W, 14, s * (D / 2 + 0.4), 1.9, 2.0, 1.4, { rgb: QUOIN }); k.add('coral', cyl(0.05, 0.9, 1.8, 4, 2, QUOIN), W, 16.9, s * (D / 2 + 0.4)); }
  for (const w of [-1.7, 1.7]) { k.block('window_lit', W + 0.8, 15, w, 0.06, 2.6, 1.7); k.add('iron', cyl(0.28, 0.72, 1.0, 10), W + 1.0, 16.2, w); }
  k.beam([W, 21.6, 0], [W, 25, 0], 0.26).beam([W, 23.7, -0.9], [W, 23.7, 0.9], 0.24);
  k.door(W + 0.8, 0.5, 0, Math.PI / 2, 2.6, 4);
  k.window(W + 0.8, 8.6, 0, Math.PI / 2, { width: 1.9, height: 1.9, shutters: null });
  // graves
  for (let i = 0; i < 16; i++) {
    const u = -15 + (i % 8) * 3.1 + (i > 7 ? 1.2 : 0), w = 13.5 + (i > 7 ? 3.6 : 0), lean = Math.sin(i * 7.3) * 0.14;
    k.beam([u, -0.2, w], [u + lean, 1.3, w], 0.13).beam([u - 0.4 + lean, 0.95, w], [u + 0.4 + lean, 0.95 + lean, w], 0.11);
    k.block('earth', u, 0, w + 1.2, 0.9, 0.22, 1.9, { ry: lean });
  }
  k.put('tree_broad', -20, 12).put('palm_a', 20, 10).put('palm_c', 12, -13).put('plank_bench', 22, 4, Math.PI / 2);
  for (const s of [-1, 1]) k.put('lantern_post', W + 4, s * 4, Math.PI / 2);
}

/** The governor's house: two storeys of galleries under a hipped roof, paid for by looking the other way. */
function governor(k) {
  const L = 26, D = 13, F = 4.4;
  k.mass('coral', rect(L + 9, D + 9), -1, 2.2, { batter: 0.35, top: 'rubble' });
  k.block('plaster', 0, 1.2, 0, L, 2 * F, D, { tile: 4, rgb: PLASTER.ochre });
  for (const su of [-1, 1]) for (const sw of [-1, 1]) for (let i = 0; i < 9; i++) k.block('coral', su * (L / 2 - 0.35 + (i % 2) * 0.16), 1.2 + i * 0.97, sw * (D / 2 - 0.35 + ((i + 1) % 2) * 0.16), 1.1, 0.86, 1.1, { rgb: QUOIN });
  for (const [f, y] of [[0, 1.2], [1, 1.2 + F]]) {
    // galleries on both long sides
    for (const s of [-1, 1]) {
      const out = s * (D / 2 + 3.2);
      if (f) k.block('timber', 0, y - 0.2, s * (D / 2 + 1.7), L + 4, 0.22, 3.4, { tile: 1.8 });
      for (let i = 0; i <= 8; i++) {
        const u = -L / 2 - 1.6 + i * (L + 3.2) / 8;
        k.beam([u, y, out], [u, y + F - 0.2, out], 0.26);
        if (i < 8 && (f || i !== 3 && i !== 4)) {
          const u1 = u + (L + 3.2) / 8;
          k.beam([u, y + 1.05, out], [u1, y + 1.05, out], 0.12).beam([u, y + 0.25, out], [u1, y + 0.25, out], 0.09);
          for (let j = 1; j < 7; j++) k.beam([u + (u1 - u) * j / 7, y + 0.25, out], [u + (u1 - u) * j / 7, y + 1.05, out], 0.06);
        }
      }
      for (let i = -3; i <= 3; i++) if (f || i) k.window(i * 3.6, y + 2.1, s * D / 2, s > 0 ? 0 : Math.PI, { width: 1.2, height: 2.0, shutters: TEAL });
    }
    for (const s of [-1, 1]) for (const w of [-3, 3]) k.window(s * L / 2, y + 2.1, w, s * Math.PI / 2, { width: 1.2, height: 2.0, shutters: TEAL });
  }
  const eave = 1.2 + 2 * F;
  k.hip('shakes', 0, eave, 0, L + 5.6, 6.4, D + 8.4);
  // cupola with a spyglass in it
  k.block('planks', 0, eave + 5.4, 0, 3.6, 2.8, 3.6, { tile: 2.4 });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; k.window(Math.sin(a) * 1.8, eave + 7.0, Math.cos(a) * 1.8, a, { width: 1.5, height: 1.3, shutters: null }); }
  k.hip('tiles', 0, eave + 8.2, 0, 4.8, 2.2, 4.8, { ridge: 0.2, tile: 2.6 });
  k.pole(0, eave + 10.2, 0, 7, 4.4);
  for (const u of [-9, 9]) { k.block('coral', u, eave + 1, -2.5, 1.5, 7, 1.5, { rgb: QUOIN }); }
  k.door(0, 1.2, D / 2, 0, 1.9, 2.9);
  for (let i = 0; i < 4; i++) k.block('coral', 0, 0, D / 2 + 4.6 + i * 0.6, 7, 1.2 - i * 0.3, 0.6, { rgb: QUOIN });
  for (const s of [-1, 1]) {
    k.put('cannon', s * 6.2, D / 2 + 8, 0).put('lantern_post', s * 4.4, D / 2 + 7, 0).put('palm_b', s * 15, D / 2 + 9).put('palm_a', s * 21, 3).put('tree_small', s * 11, D / 2 + 10.5);
    k.put('barrel', s * 12, D / 2 + 3.9).put('plank_bench', s * 8.4, D / 2 + 1.0, 0, { v: 1.2 });
  }
}

/** An old Dutchman hauled up the slip into town, canvas furled for good and full of drinkers. */
function hulk(k) {
  const ship = k.gfx.ship('galleon', { furled: true });
  if (ship) {
    ship.position.set(k.x, k.y + 1.35, k.z);
    ship.rotation.set(0.055, k.yaw, 0.018, 'YXZ');
  }
  // shores against the hull, and a cradle of old spars
  for (const s of [-1, 1]) for (const u of [-13, -7, 0, 7, 12]) {
    k.beam([u, -0.3, s * 9.5], [u, 3.4, s * 4.9], 0.42, { round: true });
    k.block('timber', u, 0, s * 9.5, 1.6, 0.35, 1.2);
  }
  // lean-to taproom built from her own decking, against the sunny side
  for (let i = 0; i <= 5; i++) { const u = -10 + i * 4; k.beam([u, 0, 11.5], [u, 3.0, 11.5], 0.24).beam([u, 0, 6.6], [u, 4.6, 6.6], 0.24).beam([u, 3.0, 11.7], [u, 4.7, 6.2], 0.16); }
  for (let i = 0; i < 8; i++) k.block('planks', 0, 4.55 - i * 0.235, 6.4 + i * 0.8, 21.6, 0.1, 0.86, { tile: 2.2 });
  k.block('planks', -7, 0, 6.7, 7, 3.4, 0.16, { tile: 2.4 }).block('planks', 7, 0, 6.7, 7, 3.4, 0.16, { tile: 2.4 });
  for (const u of [-7, 7]) k.window(u, 1.9, 6.8, 0, { shutters: RED });
  for (let i = 0; i < 3; i++) k.block('timber', -6 + i * 6, 0.85, 9.4, 2.8, 0.1, 0.9).block('timber', -6 + i * 6, 0, 9.4, 0.5, 0.85, 0.5);
  // gangway up to the waist
  for (let i = 0; i < 13; i++) k.block('timber', 13 + i * 0.05, 0.2 + i * 0.42, 17 - i * 0.92, 2.0, 0.12, 0.9);
  for (const du of [-1, 1]) k.beam([13 + du, 1.1, 17.4], [13.6 + du, 6.3, 5.6], 0.1);
  for (const [kind, u, w, r] of [['barrel', -12.4, 12.6, 0], ['barrel', -13.2, 12.1, 1], ['barrel', -12.9, 13.2, 2], ['crate_a', 11.6, 12.8, 0.3], ['crate_b', 12.4, 14.4, 1.2],
    ['plank_bench', -6, 11.0, 0], ['plank_bench', 0, 11.0, 0], ['plank_bench', 6, 11.0, 0], ['rowboat', -19, 13, 0.6], ['anchor', 17.5, 9, 0.4], ['cookfire', 0, 17, 0],
    ['torch', -14.5, 16, 0], ['torch', 9.4, 18, 0], ['lantern_post', -3, 13.4, 0], ['net_rack', -20, 4, 1.2], ['rope_coil', 16, 13, 0], ['palm_a', 21, -4, 0], ['palm_b', -23, -5, 1], ['palm_c', 24, 6, 2]]) k.put(kind, u, w, r);
}
