/**
 * Working out which ground an area the player draws gets: a park, a field. It is a set of 1 m samples of the land
 * register rather than an outline, so it can take any shape and always fits: whatever the player sweeps over,
 * streets, public buildings, other areas, water and lived-in plots are left out and the area closes up round them.
 *
 *   openGround(world, bounds, opts)   the samples an area may use, as a window
 *   sweepRect / sweepBrush / fillBlock → Region | { reason }
 *   regionOf(world, cells, opts), joinRegions(world, a, b, opts)   what is left of one after a street, two made into one
 *   packRegion(region), unpackRegion(world, data)                  as plain data for a saved town, and back
 *
 * opts (all optional): min, max  square metres; noun, for the reasons given; suits(x, z), is this ground any good for
 * it; level, how upright the ground has to be (y of its normal); pocket, square metres of ground that is no good for it which it
 * takes along where it lies right inside; ignore, the id of the area itself; keepZoned, leave plots alone that are zoned but empty
 *
 * Region: { cells (register indices), area, x, z (roomiest spot), room (metres clear round it), window,
 *           inside(x, z), edge(x, z) (metres to the edge, positive inside), outline: [[{x, z}…]…] }
 */
import { inPoly, polyBounds, rectPoly } from './plots.js';
import { packRuns, unpackRuns } from './pack.js';

const MIN = 100, MAX = 16000;
const FILL_REACH = 96;      // how far from the click a block may stretch
const BRIDGE = 3;           // metres: what two regions side by side may leave between them and still become one
const NECK = 2.5;           // metres: gaps narrower than twice this do not let a fill leak through

/** Part of the register, W × H samples from (i0, j0), and where they lie. */
const frame = (N, h, i0, j0, W, H) => ({
  i0, j0, W, H, N, h, x: (i) => i0 + i - h, z: (j) => j0 + j - h,
  at: (x, z) => { const i = Math.round(x + h) - i0, j = Math.round(z + h) - j0; return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; },
});

/** Window of register samples covering `bounds`; `open[i]` is 1 where the area may lie, `free[i]` where nothing but the ground itself is against it. */
export function openGround(world, bounds, { keepZoned = false, ignore = null, suits = null, level = 0.8 } = {}) {
  const land = world.land, { terrain } = world, h = land.half, N = land.N, road = land.syncRoads();
  const i0 = Math.max(1, Math.floor(bounds.x0 + h)), i1 = Math.min(N - 3, Math.ceil(bounds.x1 + h));
  const j0 = Math.max(1, Math.floor(bounds.z0 + h)), j1 = Math.min(N - 3, Math.ceil(bounds.z1 + h));
  const W = Math.max(0, i1 - i0 + 1), H = Math.max(0, j1 - j0 + 1), open = new Uint8Array(W * H), free = new Uint8Array(W * H);
  const win = { ...frame(N, h, i0, j0, W, H), open, free };
  const steep = terrain.getNormal ? (x, z) => terrain.getNormal(x, z).y < level : () => false;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = (j0 + j) * N + i0 + i, x = win.x(i), z = win.z(j);
    if (road[k]) continue;
    const c = land.at(x, z);
    if (c && c.id !== ignore) continue;
    if (terrain.isWater(x, z)) continue;
    free[j * W + i] = 1;
    if (!steep(x, z) && !(suits && !suits(x, z))) open[j * W + i] = 1;
  }
  // somebody's garden is taken; ground that is only zoned is not, unless asked to keep it
  for (const lot of (world.zones && world.zones.lots) || []) {
    if (!lot.poly || (lot.buildingId == null && !keepZoned)) continue;
    const b = polyBounds(lot.poly);
    if (b.x1 < bounds.x0 || b.x0 > bounds.x1 || b.z1 < bounds.z0 || b.z0 > bounds.z1) continue;
    for (let j = Math.max(0, Math.floor(b.z0 + h) - j0); j <= Math.min(H - 1, Math.ceil(b.z1 + h) - j0); j++) {
      for (let i = Math.max(0, Math.floor(b.x0 + h) - i0); i <= Math.min(W - 1, Math.ceil(b.x1 + h) - i0); i++) if (free[j * W + i] && inPoly(lot.poly, win.x(i), win.z(j))) open[j * W + i] = free[j * W + i] = 0;
    }
  }
  return win;
}

/** Metres from every sample to the nearest one where `mask` is 0 (chamfer). Beyond the window counts as 0. */
export function clearance(mask, W, H) {
  const d = new Float32Array(W * H), D = Math.SQRT2;
  const get = (i, j) => (i < 0 || j < 0 || i >= W || j >= H ? 0 : d[j * W + i]);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (mask[j * W + i]) d[j * W + i] = Math.min(1e6, get(i - 1, j) + 1, get(i, j - 1) + 1, get(i - 1, j - 1) + D, get(i + 1, j - 1) + D);
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) if (mask[j * W + i]) d[j * W + i] = Math.min(d[j * W + i], get(i + 1, j) + 1, get(i, j + 1) + 1, get(i + 1, j + 1) + D, get(i - 1, j + 1) + D);
  return d;
}

/** Everything connected to `start` where `ok(index)`; stops early past `limit` samples. */
function flood(start, W, H, ok, limit = Infinity) {
  const seen = new Uint8Array(W * H), out = [start];
  seen[start] = 1;
  for (let q = 0; q < out.length && out.length <= limit; q++) {
    const k = out[q], i = k % W, j = (k - i) / W;
    for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const n = b * W + a;
      if (!seen[n] && ok(n)) { seen[n] = 1; out.push(n); }
    }
  }
  return { cells: out, seen };
}

/** Turn a mask into a region: drop slivers, keep the largest piece, measure it. */
export function toRegion(win, mask, { near = null, min = MIN, max = MAX, noun = 'park', pocket = 0 } = {}) {
  const { W, H } = win;
  // open by 1.2 m: strips too thin to walk along are not worth having
  const thick = clearance(mask, W, H), core = new Uint8Array(W * H);
  for (let k = 0; k < core.length; k++) core[k] = thick[k] > 2 ? 1 : 0;
  const tried = new Uint8Array(W * H);
  let best = null;
  const from = near ? win.at(near.x, near.z) : -1;
  for (let k = 0; k < core.length; k++) {
    if (!core[k] || tried[k]) continue;
    const f = flood(k, W, H, (n) => core[n] === 1);
    for (const c of f.cells) tried[c] = 1;
    const holds = from >= 0 && f.seen[from];
    if (!best || (holds && !best.holds) || (holds === best.holds && f.cells.length > best.cells.length)) best = { ...f, holds };
  }
  if (!best) return { reason: 'there is no room here' };
  const keep = new Uint8Array(W * H);
  let area = 0;
  for (const c of best.cells) for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
    if (a * a + b * b > 5) continue;
    const i = (c % W) + a, j = Math.floor(c / W) + b, n = j * W + i;
    if (i >= 0 && j >= 0 && i < W && j < H && mask[n] && !keep[n]) { keep[n] = 1; area++; }
  }
  // a crag in the middle of it that nobody else has comes along
  if (pocket) for (let k = 0, met = new Uint8Array(W * H); k < keep.length; k++) {
    if (keep[k] || met[k]) continue;
    const { cells } = flood(k, W, H, (n) => !keep[n]);
    for (const c of cells) met[c] = 1;
    if (cells.length <= pocket && cells.every((c) => { const i = c % W; return win.free[c] && i && i < W - 1 && c >= W && c < W * (H - 1); })) { for (const c of cells) keep[c] = 1; area += cells.length; }
  }
  return measure(win, keep, area, { min, max, noun });
}

function measure(win, keep, area, { min, max, noun }) {
  const { W, H } = win, edge = clearance(keep, W, H);
  let top = 0;
  for (let k = 0; k < edge.length; k++) if (edge[k] > edge[top]) top = k;
  const inv = new Uint8Array(W * H);
  for (let k = 0; k < inv.length; k++) inv[k] = keep[k] ? 0 : 1;
  const beyond = clearance(inv, W, H), cells = [];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (keep[j * W + i]) {
    cells.push((win.j0 + j) * win.N + win.i0 + i);
    x0 = Math.min(x0, win.x(i)); x1 = Math.max(x1, win.x(i)); z0 = Math.min(z0, win.z(j)); z1 = Math.max(z1, win.z(j));
  }
  const signed = (i, j) => { const k = Math.max(0, Math.min(H - 1, j)) * W + Math.max(0, Math.min(W - 1, i)); return keep[k] ? edge[k] - 0.5 : 0.5 - beyond[k]; };
  const region = {
    cells, area, window: win, keep, x: win.x(top % W), z: win.z(Math.floor(top / W)), room: edge[top], bounds: { x0, x1, z0, z1 },
    inside: (x, z) => { const k = win.at(x, z); return k >= 0 && keep[k] === 1; },
    edge: (x, z) => {
      const u = x + win.h - win.i0, v = z + win.h - win.j0, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
      return (signed(i, j) * (1 - f) + signed(i + 1, j) * f) * (1 - g) + (signed(i, j + 1) * (1 - f) + signed(i + 1, j + 1) * f) * g;
    },
  };
  region.outline = trace(region);
  if (area < min) region.reason = `too small for a ${noun}`;
  else if (area > max) region.reason = `too large for one ${noun}`;
  return region;
}

/** Outline loops (outer edge and holes), smoothed. */
function trace({ window: win, keep }) {
  const { W, H } = win, on = (i, j) => i >= 0 && j >= 0 && i < W && j < H && keep[j * W + i] === 1;
  const next = new Map(), key = (i, j) => j * (W + 2) + i;
  const link = (a, b, c, d) => { const k = key(a, b), l = next.get(k); if (l) l.push([c, d]); else next.set(k, [[c, d]]); };
  // sample (i, j) owns the unit square centred on it; walk its open sides with the area on the left
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (on(i, j)) {
    if (!on(i, j - 1)) link(i, j, i + 1, j);
    if (!on(i + 1, j)) link(i + 1, j, i + 1, j + 1);
    if (!on(i, j + 1)) link(i + 1, j + 1, i, j + 1);
    if (!on(i - 1, j)) link(i, j + 1, i, j);
  }
  const loops = [];
  while (next.size) {
    const [k0] = next.keys();
    const loop = [];
    let k = k0, i = k0 % (W + 2), j = Math.floor(k0 / (W + 2));
    while (next.has(k)) {
      loop.push({ x: win.x(i) - 0.5, z: win.z(j) - 0.5 });
      const l = next.get(k), [a, b] = l.pop();
      if (!l.length) next.delete(k);
      i = a; j = b; k = key(i, j);
    }
    if (loop.length < 12) continue;
    let pts = loop;
    for (let pass = 0; pass < 4; pass++) pts = pts.map((p, q) => { const a = pts[(q + pts.length - 1) % pts.length], b = pts[(q + 1) % pts.length]; return { x: (a.x + 2 * p.x + b.x) / 4, z: (a.z + 2 * p.z + b.z) / 4 }; });
    loops.push(pts.filter((_, q) => q % 2 === 0));
  }
  return loops.sort((a, b) => b.length - a.length);
}

/** Pad a set of bounds so distance fields have somewhere to fall off. */
const pad = (b, m = 6) => ({ x0: b.x0 - m, x1: b.x1 + m, z0: b.z0 - m, z1: b.z1 + m });

const sweep = (world, bounds, wanted, opts) => {
  const win = openGround(world, pad(bounds), opts), mask = new Uint8Array(win.W * win.H);
  for (let j = 0; j < win.H; j++) for (let i = 0; i < win.W; i++) { const k = j * win.W + i; if (win.open[k] && wanted(win.x(i), win.z(j))) mask[k] = 1; }
  return toRegion(win, mask, opts);
};

/** A rectangle dragged from `a` to `b`, square to the nearest street. */
export function sweepRect(world, a, b, opts = {}) {
  const poly = dragRect(world, a, b), { max = MAX, noun = 'park' } = opts, across = Math.hypot(poly[1].x - poly[0].x, poly[1].z - poly[0].z), along = Math.hypot(poly[2].x - poly[1].x, poly[2].z - poly[1].z);
  // no need to survey half the map to know that it is too much; whatever is in the way takes up less than this
  if (across * along > max * 5) return { reason: `too large for one ${noun}` };
  return sweep(world, polyBounds(poly), (x, z) => inPoly(poly, x, z), { near: a, ...opts });
}
/** The rectangle itself, for drawing while the mouse is down. */
export function dragRect(world, a, b) {
  const roads = world.roads && world.roads.api, hit = roads && roads.nearest ? roads.nearest(a.x, a.z, 60) : null;
  const yaw = hit && hit.tangent ? Math.atan2(hit.tangent.x, hit.tangent.z) : 0, s = Math.sin(yaw), c = Math.cos(yaw);
  const dx = b.x - a.x, dz = b.z - a.z, fwd = dx * s + dz * c, across = dx * c - dz * s;
  return rectPoly((a.x + b.x) / 2, (a.z + b.z) / 2, Math.abs(across), Math.abs(fwd), yaw);
}

/** Everything within `r` metres of a freehand stroke. */
export function sweepBrush(world, points, r, opts = {}) {
  const win = openGround(world, pad(polyBounds(points, r)), opts), mask = new Uint8Array(win.W * win.H), R = Math.ceil(r), r2 = r * r;
  for (const p of points) {
    const pi = Math.round(p.x + win.h) - win.i0, pj = Math.round(p.z + win.h) - win.j0;
    for (let j = Math.max(0, pj - R); j <= Math.min(win.H - 1, pj + R); j++) for (let i = Math.max(0, pi - R); i <= Math.min(win.W - 1, pi + R); i++) {
      const k = j * win.W + i;
      if (win.open[k] && !mask[k] && (p.x - win.x(i)) ** 2 + (p.z - win.z(j)) ** 2 <= r2) mask[k] = 1;
    }
  }
  return toRegion(win, mask, { near: points[0], ...opts });
}

/** The open ground round a point, up to the streets, houses and water that close it in. */
export function fillBlock(world, x, z, opts = {}) {
  const { max = MAX, noun = 'park' } = opts;
  const win = openGround(world, { x0: x - FILL_REACH, x1: x + FILL_REACH, z0: z - FILL_REACH, z1: z + FILL_REACH }, { keepZoned: true, ...opts });
  const start = win.at(x, z);
  if (start < 0 || !win.open[start]) return { reason: 'this ground is taken' };
  const { W, H } = win, d = clearance(win.open, W, H);
  // start from the nearest spot wide enough to walk through, so a click near a wall still works
  let seed = start;
  for (let r = 0; d[seed] <= NECK && r < 6; r++) {
    const i = seed % W, j = Math.floor(seed / W);
    for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) if (a >= 0 && b >= 0 && a < W && b < H && d[b * W + a] > d[seed]) seed = b * W + a;
  }
  if (d[seed] <= NECK) return { reason: 'there is no room here' };
  const f = flood(seed, W, H, (n) => d[n] > NECK, max * 1.3);
  if (f.cells.some((k) => { const i = k % W, j = Math.floor(k / W); return i < 3 || j < 3 || i > W - 4 || j > H - 4; })) return { reason: `this ground is too open to fill. Drag out a ${noun} instead` };
  if (f.cells.length > max * 1.2) return { reason: 'this ground is too open to fill in one go. Drag out part of it' };
  const mask = new Uint8Array(W * H), R = Math.ceil(NECK);
  for (const c of f.cells) for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) {
    const i = (c % W) + a, j = Math.floor(c / W) + b;
    if (a * a + b * b <= R * R + 1 && i >= 0 && j >= 0 && i < W && j < H && win.open[j * W + i]) mask[j * W + i] = 1;
  }
  return toRegion(win, mask, { ...opts, near: { x, z } });
}

/** Rebuild a region from register samples: an area after a street was cut through it, or two joined. */
export function regionOf(world, cells, opts = {}) {
  const N = world.land.N, h = world.land.half, b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const k of cells) { const i = k % N, x = i - h, z = (k - i) / N - h; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z); }
  const want = new Set(cells), win = openGround(world, pad(b), opts), mask = new Uint8Array(win.W * win.H);
  for (let j = 0; j < win.H; j++) for (let i = 0; i < win.W; i++) { const k = j * win.W + i; if (win.open[k] && want.has((win.j0 + j) * N + win.i0 + i)) mask[k] = 1; }
  return toRegion(win, mask, opts);
}

/** A region as plain data, for saved towns, and back: just the same one, whatever stands beside it by now. */
export function packRegion({ cells, window: { i0, j0, W, H } }) { return [i0, j0, W, H, packRuns(cells)]; }
export function unpackRegion(world, [i0, j0, W, H, text]) {
  const { N, half: h } = world.land, win = frame(N, h, i0, j0, W, H), keep = new Uint8Array(W * H), cells = unpackRuns(text);
  for (const c of cells) { const i = c % N; keep[((c - i) / N - j0) * W + i - i0] = 1; }
  return measure(win, keep, cells.length, { min: 0, max: Infinity });
}

/**
 * One region of two that lie side by side: `a`, which the area holds, and `b`, the ground added to it. A gap too narrow
 * to see between them (BRIDGE metres) is closed. → null if they still come out in pieces, so nothing is ever left behind
 */
export function joinRegions(world, a, b, opts = {}) {
  const N = world.land.N, box = (k) => Math.min(a.bounds[k], b.bounds[k]), top = (k) => Math.max(a.bounds[k], b.bounds[k]);
  const win = openGround(world, pad({ x0: box('x0'), x1: top('x1'), z0: box('z0'), z1: top('z1') }), opts), { W, H } = win;
  const far = [a, b].map((r) => {
    const off = new Uint8Array(W * H).fill(1);
    for (const c of r.cells) { const i = c % N; off[((c - i) / N - win.j0) * W + i - win.i0] = 0; }
    return clearance(off, W, H);
  });
  const mask = new Uint8Array(W * H);
  let whole = 0;
  for (let k = 0; k < mask.length; k++) if (win.open[k]) {
    const own = !far[0][k] || !far[1][k];
    if (own || (far[0][k] <= BRIDGE && far[1][k] <= BRIDGE)) mask[k] = 1;
    if (own) whole++;
  }
  const region = toRegion(win, mask, opts);
  return region.cells && region.area >= whole * 0.99 ? region : null;
}
