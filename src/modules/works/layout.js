/**
 * What stands where in a woodcutters' camp and in a quarry. Pure and seeded, so the same place always comes out the same.
 *
 *   yardOf(world, area, r)            the roomiest spot near the street → { x, z, r, yaw (towards the street), road: { x, z } | null }
 *   campItems(area, yard)             a hut, a saw pit and piles, by what is felled
 *   quarryItems(world, area, yard)    a hut, sheerlegs and blocks on the benches; a mine head and heaps where there is ore
 *   ranks(trees, yard)                in which order trees fall: from the yard outwards, with some left out until later
 */
import { makeRng, hash2 } from '../../shared/random.js';

const at = (win, k) => { const i = k % win.N; return { x: i - win.h, z: (k - i) / win.N - win.h }; };

export function yardOf(world, { region }, r) {
  const { cells, window: win } = region, api = world.roads.api, near = api && api.nearest ? (x, z) => api.nearest(x, z, 130) : () => null;
  const { terrain } = world, steep = terrain.getNormal ? (x, z) => 1 - terrain.getNormal(x, z).y : () => 0;
  let best = null, top = Infinity;
  for (let q = 0; q < cells.length; q += 23) {
    const p = at(win, cells[q]), e = region.edge(p.x, p.z);
    if (e < Math.min(r, region.room * 0.6)) continue;
    const hit = near(p.x, p.z), road = hit ? hit.distance : 130, score = road + 260 * steep(p.x, p.z) + 0.02 * Math.hypot(p.x - region.x, p.z - region.z);
    if (score < top) { top = score; best = { ...p, r, hit }; }
  }
  if (!best) best = { x: region.x, z: region.z, r, hit: near(region.x, region.z) };
  const to = best.hit && best.hit.point;
  return { x: best.x, z: best.z, r, yaw: to ? Math.atan2(to.x - best.x, to.z - best.z) : 0, road: to ? { x: to.x, z: to.z } : null };
}

const placer = (yard, items, ok = () => true) => {
  const s = Math.sin(yard.yaw), c = Math.cos(yard.yaw);
  return (kind, u, v, turn = 0, scale = 1) => { const x = yard.x + u * c + v * s, z = yard.z - u * s + v * c; if (ok(x, z)) items.push({ kind, x, z, yaw: yard.yaw + turn, s: scale }); };
};

export function campItems({ use, area, seed, region }, yard) {
  const items = [], rng = makeRng(hash2(seed, 61)), put = placer(yard, items, (x, z) => region.edge(x, z) > 0.3), big = area > 5000;
  put('field_hut', -4.6, -2.4, 0.5);
  if (use === 'timber') {
    put('saw_pit', 3.8, -1.2, 0.12);
    put('log_pile', -1.0, 4.4, 1.45);
    put('timber_stack', 7.8, 0.6, 0.05);
    if (big) { put('log_pile', 4.6, 5.8, 1.62); put('timber_stack', 9.9, -0.4, -0.08); }
  } else {
    put('dye_pile', 2.2, -2.6, 0.1); put('dye_pile', 5.0, -2.2, -0.15); put('dye_pile', 3.4, 0.6, 0.05);
    if (big) { put('dye_pile', 6.4, 1.2, 0.3); put('log_pile', -2.2, 4.8, 1.5); }
    put('barrel', -1.6, -3.4); put('barrel', -0.8, -3.7);
  }
  put('handcart', 1.4 + rng(), 7.6, 2.8 + rng() * 0.6);
  put('sacks', -7.0, 0.4, rng() * 6);
  return items;
}

export function quarryItems(world, { use, area, seed, region }, yard) {
  const items = [], rng = makeRng(hash2(seed, 73)), put = placer(yard, items, (x, z) => region.edge(x, z) > 0.3), { cells, window: win } = region;
  put('field_hut', -5.2, -1.0, 0.4);
  put('handcart', 1.6, 4.6, 2.9);
  put('block_stack', 3.6, 0.6, 0.2);
  if (use === 'ore') { put('ore_heap', 0.2, -2.2); put('ore_heap', 3.4, 4.4, 1); put('barrel', -2.2, 1.8); }
  // further up: what is being worked on, on the level part of the benches and well apart
  const { terrain } = world, flat = (x, z) => (terrain.getNormal ? terrain.getNormal(x, z).y : 1), taken = [{ x: yard.x, z: yard.z, r: 11 }];
  const want = use === 'ore' ? ['mine_head', 'sheerlegs', 'ore_heap'] : ['sheerlegs', 'block_stack', 'block_stack'];
  for (let n = 0; n < Math.min(9, area / 900); n++) want.push(['block_stack', 'sheerlegs', use === 'ore' ? 'ore_heap' : 'block_stack', 'handcart'][n % 4]);
  for (const kind of want) {
    let best = null, top = 0;
    for (let k = 0; k < 40; k++) {
      const p = at(win, cells[(rng() * cells.length) | 0]), e = region.edge(p.x, p.z);
      if (e < 3 || taken.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < t.r)) continue;
      const v = flat(p.x, p.z) + 0.01 * Math.min(8, e);
      if (v > top) { top = v; best = p; }
    }
    if (!best || top < 0.93) continue;
    taken.push({ ...best, r: kind === 'sheerlegs' || kind === 'mine_head' ? 9 : 6 });
    // a mine goes into the hill: its mouth looks downhill
    const n = kind === 'mine_head' && terrain.getNormal ? terrain.getNormal(best.x, best.z) : null;
    items.push({ kind, x: best.x, z: best.z, yaw: n && Math.hypot(n.x, n.z) > 0.02 ? Math.atan2(n.x, n.z) : rng() * 6.283, s: 1 });
  }
  return items;
}

/** 0 for the last to fall, 1 for the first. */
export function ranks(trees, yard) {
  const far = Math.max(1, ...trees.map((t) => Math.hypot(t.x - yard.x, t.z - yard.z)));
  const order = trees.map((t, i) => ({ i, v: 0.62 * (1 - Math.hypot(t.x - yard.x, t.z - yard.z) / far) + 0.38 * ((hash2(Math.round(t.x * 10), Math.round(t.z * 10)) & 1023) / 1023) })).sort((a, b) => a.v - b.v);
  const out = new Float32Array(trees.length);
  order.forEach(({ i }, n) => { out[i] = trees.length > 1 ? n / (trees.length - 1) : 1; });
  return out;
}
/** What is left of a tree of that rank when a share `stand` of the wood stands: whole, felled, or a young one coming up. */
export const sizeOf = (rank, stand) => Math.max(0, Math.min(1, (stand * 1.08 - rank) / 0.08));
