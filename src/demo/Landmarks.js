/** Civic landmarks share batches with the citadel and harbour watchtowers. */
import { bastion } from './Harbour.js';
import { box, cyl, gable, ringPanels, slab, at, lin, Bucket, FACADE_TILE } from './gfx.js';

// Modulation for the albedo-carrying materials (concrete / brick / wood / facade)…
const CONC = [1, 1, 1];
const CONC_D = [0.74, 0.74, 0.72];
const STONE = [1.06, 1.0, 0.90];
const BRICK = [0.95, 0.96, 0.98];
// …and real linear albedo for the colour-carrying ones (metal / paint / glass / markings).
const STEEL = lin('#9a9ea2');
const DARK = lin('#3b3d40');

export function buildLandmarks(ctx, gfx, g) {
  const { world } = ctx;
  const terrain = world.terrain;
  const rng = world.rng.fork(0x1a4d3);
  const b = new Bucket();
  const made = [];
  const reserved = [];
  const yaw = g.yaw;

  /** Level a pad and clear its trees, then return the pad height. */
  const pad = (u, v, r) => {
    const p = g.L(u, v);
    const y = terrain.getHeight(p.x, p.z);
    try {
      terrain.api.conformDisc(p.x, p.z, r, y, Math.min(24, r * 0.5));
      terrain.api.clearVegetationCircle(p.x, p.z, r + 6);
    } catch (err) { void err; }
    return y;
  };
  const W = (u, v) => g.L(u, v);

  const place = (name, u, v, y, keepOut) => {
    const p = W(u, v);
    made.push({ name, u, v, x: p.x, y, z: p.z });
    if (keepOut) reserved.push({ u, v, r: keepOut });
  };

  // ---------------------------------------------------------------- signature towers
  for (const [key, kind] of g.LANDMARK) {
    const [i, j] = key.split(',').map(Number);
    if (!(i >= 0 && i < g.COLS.length - 1 && j >= 0 && j < g.ROWS.length - 1)) continue;
    const u = (g.COLS[i] + g.COLS[i + 1]) / 2;
    const v = g.COAST_V + (g.ROWS[j] + g.ROWS[j + 1]) / 2;
    const y = pad(u, v, 34);
    const p = W(u, v);
    switch (kind) {
      case 'citadel':
      case 'watchtower':
      case 'gate': bastion(b, p.x, y, p.z, yaw, kind); break;
      case 'cathedral': cathedral(b, rng, p.x, y, p.z, yaw); break;
      case 'townhall': townHall(b, gfx, rng, p.x, y, p.z, yaw); break;
      default: break;
    }
    place(kind, u, v, y);
  }

  // ---------------------------------------------------------------- arena on the inland edge
  {
    const spot = findPad(ctx, g, g.ARENA_U, g.ARENA_V, 105, 150);
    if (spot) {
      const y = pad(spot.u, spot.v, 96);
      const p = W(spot.u, spot.v);
      arena(b, rng, p.x, y, p.z, yaw);
      place('arena', spot.u, spot.v, y, 128);
    }
  }

  // ---------------------------------------------------------------- observation tower
  {
    const spot = findPad(ctx, g, g.OBS_U, g.OBS_V, 34, 190);
    if (spot) {
      const y = pad(spot.u, spot.v, 32);
      const p = W(spot.u, spot.v);
      bastion(b, p.x, y, p.z, yaw, 'watchtower');
      place('observation', spot.u, spot.v, y, 46);
    }
  }

  // ---------------------------------------------------------------- waterfront concert hall
  {
    const spot = findPad(ctx, g, g.HALL_U, g.HALL_V, 52, 150);
    if (spot) {
      const y = pad(spot.u, spot.v, 52);
      const p = W(spot.u, spot.v);
      bastion(b, p.x, y, p.z, yaw, 'loggia');
      place('concerthall', spot.u, spot.v, y, 70);
    }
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
// signature towers

function cathedral(b, rng, x, y, z, yaw) {
  const L = 62, Wn = 20, hWall = 17;
  b.push('concrete', at(box(L + 8, 0.8, Wn + 16, 3, STONE), x, y + 0.4, z, yaw));
  b.push('brick', at(box(L, hWall, Wn, 4, BRICK), x, y + hWall / 2, z, yaw));
  b.push('concrete_dark', at(gable(L, 13, Wn + 1.4, 3, [0.86, 0.88, 0.9]), x, y + hWall, z, yaw));
  // transept
  b.push('brick', at(box(20, hWall, Wn + 22, 4, BRICK), x, y + hWall / 2, z, yaw));
  b.push('concrete_dark', at(gable(Wn + 22, 12, 20, 3, [0.86, 0.88, 0.9]), x, y + hWall, z, yaw + Math.PI / 2));
  // buttresses along the nave
  for (let i = -3; i <= 3; i++) {
    for (const s of [-1, 1]) {
      const dx = Math.cos(yaw) * i * 9 + Math.sin(yaw) * (Wn / 2 + 1.2) * s;
      const dz = -Math.sin(yaw) * i * 9 + Math.cos(yaw) * (Wn / 2 + 1.2) * s;
      if (Math.abs(i) <= 1) continue;
      b.push('brick', at(box(2.2, hWall * 0.86, 3.4, 2.5, [0.92, 0.88, 0.85]), x + dx, y + hWall * 0.43, z + dz, yaw));
    }
  }
  // west tower + spire
  const tdx = Math.cos(yaw) * (L / 2 + 5), tdz = -Math.sin(yaw) * (L / 2 + 5);
  b.push('brick', at(box(15, 44, 15, 4, BRICK), x + tdx, y + 22, z + tdz, yaw));
  b.push('window_lit', at(box(3.4, 6.5, 0.4, 2, lin('#20242a')), x + tdx + Math.cos(yaw) * 7.6, y + 34, z + tdz - Math.sin(yaw) * 7.6, yaw));
  b.push('concrete', at(box(17, 1.6, 17, 3, STONE), x + tdx, y + 44.8, z + tdz, yaw));
  b.push('concrete', at(cyl(0.4, 8.2, 26, 8, 4, [0.86, 0.9, 0.88]), x + tdx, y + 58.5, z + tdz, yaw));
  // rose window + doors
  const rose = cyl(3.4, 3.4, 0.6, 16, 2, lin('#2a2f36'));
  rose.rotateX(Math.PI / 2);
  b.push('window_lit', at(rose, x + Math.cos(yaw) * (L / 2 + 0.2), y + 12, z - Math.sin(yaw) * (L / 2 + 0.2), yaw));
  void rng;
}

/** Neoclassical town hall: colonnade, pediment, dome, clock. */
function townHall(b, gfx, rng, x, y, z, yaw) {
  const skin = gfx.facade('stone', 411);
  const W2 = 58, D2 = 30;
  b.push('concrete', at(box(W2 + 14, 1.8, D2 + 16, 3, STONE), x, y + 0.9, z, yaw));
  b.push(skin, at(box(W2, 18, D2, FACADE_TILE, STONE), x, y + 10.5, z, yaw));
  b.push('concrete', at(box(W2 + 2.4, 1.6, D2 + 2.4, 3, STONE), x, y + 20.2, z, yaw));
  // portico
  const px = Math.sin(yaw) * (D2 / 2 + 4.5), pz = Math.cos(yaw) * (D2 / 2 + 4.5);
  b.push('concrete', at(box(26, 1.4, 9, 3, STONE), x + px, y + 19, z + pz, yaw));
  b.push('concrete', at(gable(26, 4.2, 9, 3, STONE), x + px, y + 19.7, z + pz, yaw));
  for (let i = -3; i <= 3; i++) {
    const dx = Math.cos(yaw) * i * 4.0, dz = -Math.sin(yaw) * i * 4.0;
    b.push('concrete', at(cyl(0.85, 1.0, 17.5, 12, 3, STONE), x + px + dx, y + 10.5, z + pz + dz, 0));
  }
  // dome + lantern + clock
  b.push('concrete', at(cyl(9.5, 11, 5, 20, 3, STONE), x, y + 23, z, yaw));
  b.push('metal', at(cyl(4.5, 9.5, 9, 20, 4, lin('#5f7a6c')), x, y + 30, z, yaw));
  b.push('metal', at(cyl(1.2, 3.2, 5, 12, 3, lin('#5f7a6c')), x, y + 37, z, yaw));
  b.push('lamp_glow', at(cyl(2.1, 2.1, 0.5, 16, 2, lin('#ded6c2')), x, y + 26.5, z + 0.0, yaw));
  void rng;
}

// ------------------------------------------------------------------------------------------------
// big civic pieces

/** Arena: elliptical raked stands, a ring roof, floodlights and a pitch. */
function arena(b, rng, x, y, z, yaw) {
  const rx = 92, rz = 74;
  // pitch + track
  b.push('markings', at(slab(rx * 1.25, rz * 1.25, 8, lin('#6d6058')), x, y + 0.06, z, yaw));
  b.push('markings', at(slab(96, 60, 6, lin('#3c6330')), x, y + 0.1, z, yaw));
  // stands
  b.push('concrete', at(ringPanels(rx, rz, 34, 0, 26, 26, 5, CONC), x, y, z, yaw));
  b.push('concrete_dark', at(ringPanels(rx * 0.78, rz * 0.74, 34, 0.4, 12, 16, 4, CONC_D), x, y, z, yaw));
  // roof ring
  b.push('metal', at(ringPanels(rx + 5, rz + 5, 34, 27.5, 30.5, 22, 6, STEEL), x, y, z, yaw));
  // floodlight masts
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const dx = Math.cos(a) * (rx + 4), dz = Math.sin(a) * (rz + 4);
    const wx = x + Math.cos(yaw) * dx + Math.sin(yaw) * dz;
    const wz = z - Math.sin(yaw) * dx + Math.cos(yaw) * dz;
    b.push('metal', at(cyl(0.5, 0.9, 42, 8, 3, STEEL), wx, y + 21, wz, 0));
    b.push('metal', at(box(9, 3.5, 1.6, 2, DARK), wx, y + 43, wz, yaw + a));
    b.push('lamp_glow', at(box(8.4, 2.6, 0.4, 2, lin('#e8e2cc')), wx, y + 43, wz, yaw + a));
  }
  // concourse ring at ground level
  b.push('concrete', at(ringPanels(rx + 14, rz + 14, 34, -0.1, 0.35, 14, 6, [0.88, 0.87, 0.84]), x, y, z, yaw));
  void rng;
}
