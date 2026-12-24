/**
 * Where ships can lie and where jetties can go. Works on `world.terrain` alone (heights, the water level and the line of
 * the coast), so it runs in node for the tests.
 */
/** Half the length and half the beam of the largest hull, with room to swing. */
const LENGTH = 25, BEAM = 8;
const KEEL = [-1, -0.6, -0.3, 0, 0.3, 0.6, 1];
const DRAUGHT = 1.4, APART = 72;

const depthAt = ({ terrain }, x, z) => terrain.waterLevel - terrain.getHeight(x, z);
const coastAt = ({ terrain }, x) => (terrain.api && terrain.api.land ? terrain.api.land.coast(x) : 0);

/** Deep water off the town for up to `n` ships, nearest first: [{ x, z, yaw, sea }]. The bow points along `yaw`; `sea` is the way out. */
export function moorings(world, centre, n = 5) {
  const out = [], edge = world.half - 70;
  for (const du of [0, -78, 78, -156, 156, -234, 234, -312, 312, -390, 390]) {
    if (out.length >= n) break;
    const x = Math.max(-edge, Math.min(edge, centre.x + du)), slope = (coastAt(world, x + 40) - coastAt(world, x - 40)) / 80, yaw = Math.atan2(-slope, 1) + Math.sin(x) * 0.34 - 0.15;
    const l = Math.hypot(1, slope), sea = { x: -slope / l, z: 1 / l }, c = Math.cos(yaw), s = Math.sin(yaw);
    const clear = (px, pz) => KEEL.every((i) => [-1, 0, 1].every((j) => depthAt(world, px + i * LENGTH * c + j * BEAM * s, pz - i * LENGTH * s + j * BEAM * c) > DRAUGHT));
    for (let far = -30; far < 260; far += 6) {
      const px = x + sea.x * far, pz = coastAt(world, x) + sea.z * far;
      if (!clear(px, pz)) continue;
      // not right on the edge of the shoal
      const spot = clear(px + sea.x * 24, pz + sea.z * 24) ? { x: px + sea.x * 24, z: pz + sea.z * 24 } : { x: px, z: pz };
      if (out.every((o) => Math.hypot(o.x - spot.x, o.z - spot.z) >= APART)) out.push({ ...spot, yaw, sea });
      break;
    }
  }
  return out;
}

/** The way in or out: a curve from `a` past `b` to the mooring or back, as three points. It meets the mooring along the ship's own line. */
export function course(world, m, out, side = 1) {
  const bow = { x: Math.cos(m.yaw), z: -Math.sin(m.yaw) }, k = out ? 1 : -1, far = { x: m.x + m.sea.x * 950 + bow.x * 260 * side, z: m.z + m.sea.z * 950 + bow.z * 260 * side };
  let via = null;
  for (let off = 140; off < 420; off += 40) { via = { x: m.x + bow.x * 130 * k + m.sea.x * off, z: m.z + bow.z * 130 * k + m.sea.z * off }; if (depthAt(world, via.x, via.z) > DRAUGHT) break; }
  return out ? [{ x: m.x, z: m.z }, via, far] : [far, via, { x: m.x, z: m.z }];
}
export function along([a, b, c], t) {
  const s = 1 - t;
  return { x: s * s * a.x + 2 * s * t * b.x + t * t * c.x, z: s * s * a.z + 2 * s * t * b.z + t * t * c.z, dx: 2 * s * (b.x - a.x) + 2 * t * (c.x - b.x), dz: 2 * s * (b.z - a.z) + 2 * t * (c.z - b.z) };
}

/** How many jetties a port with so many warehouses has. */
export const jettiesFor = (warehouses) => (warehouses ? Math.min(4, 1 + Math.floor(warehouses / 3)) : 0);
const LONG = 30, GAP = 46;
/**
 * Where a jetty can run out from the beach by a warehouse: { x, z, yaw, length }, or null. It starts on dry sand just
 * above the water and ends where a boat can lie; `free(x, z)` says whether the ground is anybody's, `others` keep their distance.
 */
export function jettySpot(world, quay, others, free = () => true) {
  const wet = (x, z) => depthAt(world, x, z) > 0;
  // which way the water is: the middle of all the ways that are about as short as the shortest
  const ways = [];
  for (let i = 0; i < 32; i++) {
    const a = i * Math.PI / 16, dx = Math.sin(a), dz = Math.cos(a);
    for (let r = 6; r <= 120; r += 3) if (wet(quay.x + dx * r, quay.z + dz * r)) { ways.push({ dx, dz, r }); break; }
  }
  if (!ways.length) return null;
  const least = Math.min(...ways.map((w) => w.r)), near = ways.filter((w) => w.r <= least * 1.25 + 4), sx = near.reduce((n, w) => n + w.dx, 0), sz = near.reduce((n, w) => n + w.dz, 0), l = Math.hypot(sx, sz) || 1, dx = sx / l, dz = sz / l;
  for (const shift of [0, 14, -14, 28, -28, 42, -42]) {
    const ox = quay.x + dz * shift, oz = quay.z - dx * shift;
    for (let r = 4; r <= 130; r += 2) {
      const x = ox + dx * r, z = oz + dz * r, up = -depthAt(world, x, z);
      if (up < 0.3 || up > 1.9) continue;
      const length = [LONG, 24].find((n) => depthAt(world, x + dx * n, z + dz * n) > 1 && depthAt(world, x + dx * (n + 5), z + dz * (n + 5)) > 1);
      if (!length || !free(x, z) || others.some((o) => Math.hypot(o.x - x, o.z - z) < GAP)) continue;
      return { x, z, yaw: Math.atan2(dx, dz), length: length - 1 };
    }
  }
  return null;
}

/** Somewhere along the coast where a keel would touch, well away from `busy`: { x, z, depth } or null. */
export function reef(world, rng, busy) {
  for (let i = 0; i < 40; i++) {
    const x = (rng() * 2 - 1) * (world.half - 120);
    if (busy && Math.abs(x - busy.x) < 170) continue;
    for (let z = coastAt(world, x) - 20; z < coastAt(world, x) + 80; z += 2) { const depth = depthAt(world, x, z); if (depth > 1.1) { if (depth < 2.6 && z < world.half - 40) return { x, z, depth }; break; } }
  }
  return null;
}
