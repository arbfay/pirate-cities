/** The anchorage: ships riding at their moorings, timber jetties stacked with cargo, and the wreck on the bar. */
import { Bucket, Kit } from './gfx.js';
import { RIGS } from './rig.js';

/** Bow-to-stern samples (fractions of the half length) used to find water deep enough for a hull. */
const KEEL = [-1, -0.6, -0.3, 0, 0.3, 0.6, 1];
const HALF_LENGTH = { galleon: 22, pinnace: 12.5 };

/** Ribs and keel of a wooden ship: a hull in frame on the slip, or what the reef left of one. */
export function hullFrame(k, u, v, w, { length = 24, beam = 7, height = 6, ry = 0, broken = 0, rgb } = {}) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const P = (a, y, b) => [u + a * c + b * s, v + y, w - a * s + b * c];
  const n = Math.round(length / 1.7);
  k.beam(P(-length / 2, 0, 0), P(length / 2, 0, 0), 0.6, { rgb });
  k.beam(P(length / 2, 0, 0), P(length / 2 + 2.6, height * 1.15, 0), 0.5, { rgb });
  k.beam(P(-length / 2, 0, 0), P(-length / 2 - 1.1, height * 1.2, 0), 0.5, { rgb });
  for (let i = 1; i < n; i++) {
    const t = i / n, a = (t - 0.5) * length, B = beam / 2 * Math.pow(Math.sin(Math.PI * Math.min(0.94, t * 0.9 + 0.06)), 0.55);
    const gone = broken * (0.5 + 0.5 * Math.sin(i * 5.1));
    for (const side of [-1, 1]) {
      let q = P(a, 0, 0);
      for (let j = 1; j <= 5; j++) {
        const f = j / 5;
        if (f > 1 - gone * (side > 0 ? 1 : 0.55)) break;
        const r = P(a, height * Math.pow(f, 1.6), side * B * Math.sin(f * 1.75) / Math.sin(1.75));
        k.beam(q, r, 0.34 - 0.03 * j, { rgb });
        q = r;
      }
    }
  }
  if (!broken) for (const side of [-1, 1]) for (const f of [0.45, 0.8]) {
    let q = null;
    for (let i = 1; i < n; i++) {
      const t = i / n, B = beam / 2 * Math.pow(Math.sin(Math.PI * Math.min(0.94, t * 0.9 + 0.06)), 0.55);
      const r = P((t - 0.5) * length, height * Math.pow(f, 1.6), side * (B * Math.sin(f * 1.75) / Math.sin(1.75) + 0.14));
      if (q) k.beam(q, r, 0.2, { rgb });
      q = r;
    }
  }
}

/** Boards on piles, running out along local +w from the beach, with a head to lie alongside. */
function jetty(k, length, { head = 13, crane = false } = {}) {
  const deck = 1.55, wide = 4.2, board = 0.46;
  for (let i = 0, w = 0; w < length; i++, w += board) {
    k.block('timber', Math.sin(i * 12.9) * 0.09, deck - 0.1 + Math.sin(i * 4.1) * 0.012, w, wide + Math.sin(i * 7.7) * 0.22, 0.1, board - 0.05, { tile: 1.6, rgb: [0.9 + 0.16 * Math.sin(i * 3.3), 0.9 + 0.14 * Math.sin(i * 3.3), 0.88 + 0.12 * Math.sin(i * 2.9)] });
  }
  for (let i = 0, u = -head / 2; u < head / 2; i++, u += board) k.block('timber', u, deck - 0.08 + Math.sin(i * 5.3) * 0.012, length + 1.9, board - 0.05, 0.1, 5.2, { tile: 1.6, rgb: [0.95 + 0.12 * Math.sin(i * 2.1), 0.94, 0.9] });
  for (const s of [-1, 1]) k.beam([s * 1.7, deck - 0.25, -0.6], [s * 1.7, deck - 0.25, length + 0.4], 0.26);
  for (const w of [-0.4, 4.1]) k.beam([-head / 2 - 0.2, deck - 0.25, length + w], [head / 2 + 0.2, deck - 0.25, length + w], 0.26);
  const pile = (u, w, up) => k.beam([u, -8, w], [u, up, w], 0.52, { round: true, rgb: [0.6, 0.6, 0.58] });
  for (let w = 0.5; w < length; w += 4.4) {
    const tall = Math.round(w / 4.4) % 2 === 0;
    for (const s of [-1, 1]) pile(s * 2.05, w, deck + (tall ? 0.95 : 0.1));
    k.beam([-2.2, deck - 0.5, w], [2.2, deck - 0.5, w], 0.24);
    k.beam([-2.0, -1.4, w], [2.0, deck - 0.6, w], 0.17);
  }
  for (let u = -head / 2 + 0.3; u <= head / 2; u += (head - 0.6) / 4) for (const w of [-0.3, 4.2]) pile(u, length + w, deck + 1.0);
  const put = (kind, u, w, yaw = 0, o = {}) => k.put(kind, u, w, yaw, { v: deck, ...o });
  put('lantern_post', -1.6, 3, Math.PI / 2); put('lantern_post', head / 2 - 1, length + 3.4, -Math.PI / 2);
  for (const [kind, u, w, yaw] of [['barrel', 1.4, 6.0, 0], ['barrel', 1.3, 6.9, 1], ['crate_b', 1.2, 8.6, 0.1], ['rope_coil', -1.4, 10, 0], ['barrel', -head / 2 + 1.0, length + 1.0, 0],
    ['barrel', -head / 2 + 1.9, length + 0.8, 2], ['barrel', -head / 2 + 1.2, length + 1.9, 1], ['crate_a', -head / 2 + 3.2, length + 1.2, 0.2], ['sacks', -head / 2 + 2.3, length + 3.2, 0.6],
    ['rope_coil', head / 2 - 2.6, length + 3.5, 1], ['bucket', 1.5, length - 3, 0], ['crate_b', -1.2, length - 5, 1.5]]) put(kind, u, w, yaw);
  if (crane) {
    // sheerlegs with a cask on the hook
    k.beam([2.2, deck, length + 0.4], [4.2, deck + 6.4, length + 3.4], 0.3, { round: true }).beam([5.6, deck, length + 0.4], [4.2, deck + 6.4, length + 3.4], 0.3, { round: true });
    k.beam([3.9, deck, length - 2.2 + 2.4], [4.2, deck + 6.3, length + 3.4], 0.07, { rgb: [0.6, 0.5, 0.35] }).beam([4.2, deck + 6.3, length + 3.4], [4.2, deck + 2.5, length + 3.6], 0.06, { rgb: [0.6, 0.5, 0.35] });
    put('barrel', 4.2, length + 3.6, 0, { v: deck + 1.5 });
  }
  for (const [u, w, yaw] of [[4.1, 8, 0.1], [-4.0, 14, 3.0], [3.9, 15.5, -0.15]]) if (w < length - 1) k.put('rowboat', u, w, yaw, { v: -0.28 });
}

/** Find deep moorings rather than putting hulls at fixed coordinates on every seed. */
export function buildHarbour(ctx, gfx, g) {
  const { terrain, half } = ctx.world;
  const water = terrain.waterLevel;
  const bucket = new Bucket();
  const ships = [], afloat = [];
  for (const u of [0, -86, 93, -178, 185, 275, -305]) {
    const coast = g.shore.at(u);
    if (!Number.isFinite(coast) || ships.length > 4) continue;
    const kind = ships.length ? 'pinnace' : 'galleon';
    const L = HALF_LENGTH[kind], beam = kind === 'galleon' ? 6 : 3.6;
    const angle = Math.sin(u) * 0.38 - 0.18;
    const c = Math.cos(angle), s = Math.sin(angle);
    // The narrow estuary on seed 1337 has less than 45 m of navigable water.
    // Sample along the actual keel and both rails, working back from open water.
    for (let offset = ships.length ? 46 : 74; offset >= 8; offset -= 4) {
      const v = coast + offset;
      const clear = KEEL.every((i) => [-beam, 0, beam].every((j) => {
        const { x, z } = g.L(u + i * L * c + j * s, v + j * c - i * L * s);
        return Math.max(Math.abs(x), Math.abs(z)) < half && terrain.getHeight(x, z) < water - 1;
      }));
      if (!clear) continue;
      const hull = gfx.ship(kind, { cast: kind === 'galleon', furled: ships.length % 2 === 1 });
      if (hull) {
        const p = g.L(u, v);
        hull.position.set(p.x, water, p.z);
        hull.rotation.order = 'YXZ';
        hull.rotation.y = g.yaw + angle;
        // black flag at the main truck, a bigger one on the ensign staff
        const { masts, stern } = RIGS[kind], k = hull.userData.scale;
        gfx.flag(masts[0].x * k, (masts[0].top - 0.9) * k, 0, Math.PI - 0.4, 2.9 * k, 1.9 * k, hull);
        gfx.flag((stern[0] - 0.75) * k, (stern[1] + 2.4) * k, 0, Math.PI - 0.4, 3.2 * k, 2.1 * k, hull);
        afloat.push({ hull, phase: u * 0.37, big: kind === 'galleon' });
      }
      ships.push({ u, v, coast });
      break;
    }
  }
  // Moored ships are never still: a slow roll, a slower pitch, a hand's breadth of heave.
  if (afloat.length) ctx.engine.onUpdate(() => {
    const t = ctx.engine.globalUniforms.uTime.value;
    for (const { hull, phase, big } of afloat) {
      const k = big ? 0.6 : 1;
      hull.rotation.x = 0.022 * k * Math.sin(t * 0.62 * k + phase);
      hull.rotation.z = 0.009 * k * Math.sin(t * 0.41 + phase * 1.7);
      hull.position.y = water + 0.10 * k * Math.sin(t * 0.5 + phase);
    }
  });

  // A jetty reaches from dry ground into the channel between moorings.
  // A kit's local +w is the city frame's +v, so jetties laid along +w point out to sea.
  const kitAt = (u, v) => { const p = g.L(u, v); return new Kit(gfx, bucket, p.x, water, p.z, g.yaw); };
  let jetties = 0;
  for (const { u, coast } of ships.slice(0, 4)) {
    const pierU = u + 41;
    for (let v = coast - 40; v < coast + 32; v += 2) {
      const land = g.L(pierU, v), end = g.L(pierU, v + 24);
      const y = terrain.getHeight(land.x, land.z);
      if (y < water + 0.3 || y > water + 1.9 || terrain.getHeight(end.x, end.z) > water - 1) continue;
      jetty(kitAt(pierU, v), jetties % 2 ? 22 : 29, { crane: jetties % 2 === 0, head: jetties % 2 ? 9 : 14 });
      jetties++;
      break;
    }
  }

  // The wreck: somewhere along the shore where a keel would touch, well clear of the anchorage.
  for (const u of [-250, 330, -360, 400, 240]) {
    const coast = g.shore.at(u);
    if (!Number.isFinite(coast) || ships.some((s) => Math.abs(s.u - u) < 48)) continue;
    let v = coast;
    while (v < coast + 40) { const p = g.L(u, v); if (terrain.getHeight(p.x, p.z) < water - 1.1) break; v += 2; }
    const p = g.L(u, v), depth = water - terrain.getHeight(p.x, p.z);
    if (depth < 0.6 || depth > 4 || Math.max(Math.abs(p.x), Math.abs(p.z)) > half - 30) continue;
    const k = kitAt(u, v);
    const old = [0.55, 0.60, 0.56];
    hullFrame(k, 0, -depth - 0.2, 0, { length: 23, beam: 8, height: 6.5, ry: 0.7, broken: 0.75, rgb: old });
    k.beam([-3, -depth, 1], [3.5, 7.5, -4], 0.6, { round: true, rgb: old }).beam([-0.5, 3.6, -5.5], [2.6, 4.6, 1.8], 0.26, { round: true, rgb: old });
    break;
  }

  bucket.emit(gfx, { tag: 'harbour' });
  return ships.length ? { ships } : null;
}
