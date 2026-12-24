/**
 * Where ships can lie and where jetties can go. Works on `world.terrain` alone (heights, the water level and the line of
 * the coast), so it runs in node for the tests.
 */
/** Half the length and half the beam of the largest hull, with a little to spare. */
const LENGTH = 25, BEAM = 8;
const DRAUGHT = 1.4, APART = 72;
const CELL = 8;
/** Room a ship wants round her at anchor, what she makes do with, and what she needs under way: metres to where she would touch. */
const AMPLE = 44, SNUG = 18, PASSAGE = 12;
/** Metres between two ships that pass, middle to middle. */
const ABREAST = 24;
/** Nobody watches a sail further off than this. */
const HORIZON = 1200;

const depthAt = ({ terrain }, x, z) => terrain.waterLevel - terrain.getHeight(x, z);
const coastAt = ({ terrain }, x) => (terrain.api && terrain.api.land ? terrain.api.land.coast(x) : 0);

/**
 * How much room there is on the water: `clear(x, z)` is the distance in metres to the nearest spot where a keel touches,
 * 0 there and on land. The open sea lies along the edge at +z; the rivers of all maps run into it.
 */
export function soundings(world) {
  const { half } = world, n = Math.ceil(half * 2 / CELL), d = new Float32Array(n * n), pos = (i) => -half + (i + 0.5) * CELL;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) d[j * n + i] = depthAt(world, pos(i), pos(j)) > DRAUGHT ? 1e6 : 0;
  // two sweeps of a chamfer transform: within a few per cent of the true distance
  const a = CELL, b = CELL * Math.SQRT2, relax = (k, i, j, di, dj, w) => { const p = i + di, q = j + dj; if (p >= 0 && q >= 0 && p < n && q < n) d[k] = Math.min(d[k], d[q * n + p] + w); };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; relax(k, i, j, -1, 0, a); relax(k, i, j, 0, -1, a); relax(k, i, j, -1, -1, b); relax(k, i, j, 1, -1, b); }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const k = j * n + i; relax(k, i, j, 1, 0, a); relax(k, i, j, 0, 1, a); relax(k, i, j, 1, 1, b); relax(k, i, j, -1, 1, b); }
  const cell = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + half) / CELL)));
  const water = { n, d, half, pos, cell, clear: (x, z) => d[cell(z) * n + cell(x)], open: null };
  // where a ship can come from the sea at all
  const open = water.open = new Uint8Array(n * n), todo = [];
  const visit = (i, j) => { const k = j * n + i; if (i >= 0 && j >= 0 && i < n && j < n && !open[k] && d[k] >= PASSAGE) { open[k] = 1; todo.push(k); } };
  for (let i = 0; i < n; i++) visit(i, n - 1);
  while (todo.length) { const k = todo.pop(), i = k % n, j = (k - i) / n; visit(i - 1, j); visit(i + 1, j); visit(i, j - 1); visit(i, j + 1); }
  return water;
}

/** Half the width of the water at every cell: the most room there is within some 25 m. */
function channel({ n, d }) {
  const R = 3, across = new Float32Array(n * n), out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let m = 0; for (let p = Math.max(0, i - R); p <= Math.min(n - 1, i + R); p++) m = Math.max(m, d[j * n + p]); across[j * n + i] = m; }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let m = 0; for (let q = Math.max(0, j - R); q <= Math.min(n - 1, j + R); q++) m = Math.max(m, across[q * n + i]); out[j * n + i] = m; }
  return out;
}

/**
 * Where up to `n` ships can lie, as near to `centre` as they fit, in the river or off the coast: [{ x, z, yaw }]. They lie
 * along the channel or the shore, the bow along `yaw`. `avoid` lists what is in the way: [{ x, z, r }].
 */
export function moorings(world, centre, { n = 5, water = soundings(world), avoid = [] } = {}) {
  const spots = [], { clear, pos } = water, wide = channel(water);
  for (let j = 1; j < water.n - 1; j++) for (let i = 1; i < water.n - 1; i++) {
    const k = j * water.n + i, room = water.d[k];
    if (!water.open[k] || room < SNUG) continue;
    const x = pos(i), z = pos(j), far = Math.hypot(x - centre.x, z - centre.z);
    if (z > water.half - 60 || Math.abs(x) > water.half - 60 || avoid.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + LENGTH)) continue;
    // in a river she lies to one side, so that others get past; where they cannot, only if there is nowhere else
    const lane = 2 * wide[k] - ABREAST - PASSAGE, want = Math.max(SNUG, Math.min(AMPLE, lane));
    spots.push({ x, z, room, open: wide[k] >= 60, cost: far + 5 * Math.abs(Math.min(room, AMPLE) - want) + (lane < SNUG ? 200 : 0) });
  }
  spots.sort((a, b) => a.cost - b.cost);
  const out = [];
  for (const s of spots) {
    if (out.length >= n) break;
    if (out.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < APART)) continue;
    // in a river she lies the way that leaves most room before the bow and behind the stern; on open water broadside to the
    // town, so that everybody sees whose sails they are, and no two quite the same way
    let yaw = 0, best = -Infinity, room = 0;
    const l = Math.hypot(s.x - centre.x, s.z - centre.z) || 1, bx = (s.x - centre.x) / l, bz = (s.z - centre.z) / l, lie = 0.3 * Math.sin(s.x) - 0.1;
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 16 + (s.open ? lie : 0), c = Math.cos(a), q = -Math.sin(a), r = Math.min(clear(s.x + c * LENGTH, s.z + q * LENGTH), clear(s.x - c * LENGTH, s.z - q * LENGTH));
      const score = s.open && r >= SNUG ? 1000 - 100 * Math.abs(Math.cos(a - lie) * bx - Math.sin(a - lie) * bz) : r;
      if (score > best + 0.5) { best = score; yaw = a; room = r; }
    }
    if (room < BEAM) continue;
    if (yaw > Math.PI / 2) yaw -= Math.PI;
    out.push({ x: s.x, z: s.z, yaw });
  }
  return out;
}

/**
 * The way between a mooring and the open sea: down the middle of the river if she lies in one, round the shoals, and clear of
 * the other moorings and of whatever else is in `avoid`. → { pts: [{ x, z, s }], length, yaw } from the mooring outwards, `s`
 * metres along it, or null. `side` (±1) is where on the horizon she comes from; `yaw` is how she lies at anchor, her bow the
 * way she came.
 */
export function course(world, m, { side = 1, water = soundings(world), avoid = [] } = {}) {
  const others = avoid.filter((o) => Math.hypot(o.x - m.x, o.z - m.z) > 1), near = (x, z) => others.reduce((r, o) => Math.min(r, Math.hypot(o.x - x, o.z - z) / o.r), 1);
  const { n, d, pos, cell } = water, cost = new Map(), from = new Map(), heap = [], start = cell(m.z) * n + cell(m.x);
  const push = (c, k) => { let i = heap.length; heap.push([c, k]); while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; for (let i = 0; ;) { let q = 2 * i + 1; if (q >= heap.length) break; if (q + 1 < heap.length && heap[q + 1][0] < heap[q][0]) q++; if (heap[i][0] <= heap[q][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } } return top; };
  const toll = (k) => {
    const x = pos(k % n), z = pos(Math.floor(k / n)), tight = Math.max(0, AMPLE - d[k]) / AMPLE;
    let t = 1 + 5 * tight * tight;
    for (const o of others) { const r = Math.hypot(o.x - x, o.z - z); if (r < o.r) t += 90 * (1 - r / o.r); }      // in a narrow river there is no getting out of her way, only a better and a worse side
    return t;
  };
  cost.set(start, 0); push(0, start);
  let end = -1;
  while (heap.length) {
    const [c, k] = pop(), i = k % n, j = (k - i) / n;
    if (c > cost.get(k)) continue;
    if (j >= n - 2) { end = k; break; }
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const p = i + di, q = j + dj, to = q * n + p;
      if ((!di && !dj) || p < 0 || q < 0 || p >= n || q >= n || !water.open[to]) continue;
      const next = c + CELL * Math.hypot(di, dj) * toll(to);
      if (next < (cost.has(to) ? cost.get(to) : Infinity)) { cost.set(to, next); from.set(to, k); push(next, to); }
    }
  }
  if (end < 0) return null;
  let line = [];
  for (let k = end; k !== undefined; k = from.get(k)) line.push({ x: pos(k % n), z: pos(Math.floor(k / n)) });
  line.reverse();
  line = line.filter((p, i) => i % 3 === 0 || i === line.length - 1);
  line[0] = { x: m.x, z: m.z };
  const last = line[line.length - 1];
  for (let i = 1; i <= 40; i++) line.push({ x: last.x + side * 0.28 * CELL * 3 * i, z: last.z + CELL * 3 * i });
  // the grid leaves corners: pull them out, but never on to a shoal
  for (let round = 0; round < 12; round++) for (let i = 1; i < line.length - 1; i++) {
    const a = line[i - 1], b = line[i], c = line[i + 1], x = (a.x + 2 * b.x + c.x) / 4, z = (a.z + 2 * b.z + c.z) / 4;
    if (z > water.half || (water.clear(x, z) >= Math.min(PASSAGE + 4, water.clear(b.x, b.z)) && near(x, z) >= Math.min(0.75, near(b.x, b.z)))) { b.x = x; b.z = z; }
  }
  const pts = [{ ...line[0], s: 0 }];
  for (const p of line.slice(1)) {
    const q = pts[pts.length - 1], l = Math.hypot(p.x - q.x, p.z - q.z);
    if (l < 1) continue;
    pts.push({ x: p.x, z: p.z, s: q.s + l });
    if (q.s + l > HORIZON) break;
  }
  const way = { pts, length: pts[pts.length - 1].s, yaw: m.yaw };
  if (Math.cos(heading(way, SWING, false) - m.yaw) < 0) way.yaw += Math.PI;
  return way;
}
function spotOn({ pts, length }, s) {
  s = Math.max(0, Math.min(length, s));
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid].s <= s) lo = mid; else hi = mid; }
  const a = pts[lo], b = pts[hi], t = (s - a.s) / (b.s - a.s || 1);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}
/** Metres from her mooring over which she swings from the way she lies to the way she sails. */
const SWING = 90;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function heading(way, s, out) { const a = spotOn(way, s - 14), b = spotOn(way, Math.max(s, 1) + 14), k = out ? 1 : -1; return Math.atan2(-(b.z - a.z) * k, (b.x - a.x) * k); }
/** Where a ship is, `s` metres from her mooring on her way in or `out`: { x, z, yaw }. At 0 she lies as she lies at anchor. */
export function sailing(way, s, out) {
  const now = heading(way, s, out);
  if (s >= SWING) return { ...spotOn(way, s), yaw: now };
  // she always turns the same way, also where the river bends meanwhile
  const then = heading(way, SWING, out), turn = wrap(then - way.yaw) + wrap(now - then), t = Math.max(0, s / SWING);
  return { ...spotOn(way, s), yaw: way.yaw + turn * t * t * (3 - 2 * t) };
}

/** How many jetties a port with so many warehouses has. */
export const jettiesFor = (warehouses) => (warehouses ? Math.min(4, 1 + Math.floor(warehouses / 3)) : 0);
const LONG = 30, GAP = 46;
/**
 * Where a jetty can run out from the beach by a warehouse: { x, z, yaw, length }, or null. It starts on dry sand just
 * above the water and ends where a boat can lie; `free(x, z)` says whether the ground is anybody's (a street counts), `others`
 * keep their distance.
 */
export function jettyFits(world, { x, z, yaw, length }, free = () => true) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw), at = (u, w) => [x + dx * w + dz * u, z + dz * w - dx * u];
  for (let w = -1.5; w <= length + 5; w += 1.5) {
    const wide = w > length ? 7.5 : 2.8;
    for (const u of [-wide, 0, wide]) if (!free(...at(u, w)) || (w > 14 && depthAt(world, ...at(u, w)) < 0.1)) return false;
  }
  return true;
}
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
      if (up < 0.2 || up > 1.9) continue;
      const length = [LONG, 24].find((n) => depthAt(world, x + dx * n, z + dz * n) > 1 && depthAt(world, x + dx * (n + 5), z + dz * (n + 5)) > 1);
      if (!length || others.some((o) => Math.hypot(o.x - x, o.z - z) < GAP)) continue;
      const spot = { x, z, yaw: Math.atan2(dx, dz), length: length - 1 };
      if (jettyFits(world, spot, free)) return spot;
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
