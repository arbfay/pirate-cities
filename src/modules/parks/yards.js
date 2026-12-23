/**
 * The yard a public building stands in: trodden ground out to the edge of its plot, a fence on the sides that
 * need one, and whatever its trade leaves lying about. Pure and seeded by the building's id.
 *
 *   yardOf(service) → { edge, path, items }
 */
import { edgeDistance, fromLocal, inPoly, inRect } from '../../shared/plots.js';
import { makeRng, hashString } from '../../shared/random.js';

const TRADES = {
  well: { fence: null, big: ['handcart'], small: ['bucket', 'bucket', 'barrel'], green: 2, seat: 1 },
  granary: { fence: 'fence_drift', big: ['handcart', 'timber_stack'], small: ['sacks', 'sacks', 'crate_a', 'barrel', 'basket'], green: 1 },
  pub: { fence: 'fence_drift', big: ['cookfire'], small: ['barrel', 'barrel', 'barrel', 'crate_b', 'bucket'], green: 1, seat: 3, light: 'torch' },
  church: { fence: 'fence_drift', big: [], small: ['tuft_flower', 'tuft_flower', 'bush_a', 'bush_b'], green: 4, seat: 2 },
  hide: { fence: 'palisade', big: ['net_rack', 'rowboat'], small: ['rope_coil', 'crate_a', 'barrel', 'rock_small'], green: 2, light: null },
  watch: { fence: 'palisade', big: ['cannon', 'cannon', 'pillory'], small: ['shot', 'barrel', 'crate_b'], green: 0, seat: 1, light: 'torch' },
  customs: { fence: 'palisade', big: ['handcart', 'timber_stack', 'anchor'], small: ['crate_a', 'crate_b', 'barrel', 'barrel', 'sacks', 'chest', 'rope_coil'], green: 0 },
  guild: { fence: 'fence_drift', big: ['rowboat', 'anchor'], small: ['rope_coil', 'barrel', 'crate_a'], green: 2, seat: 2 },
};
const SIZE = { handcart: 1.7, timber_stack: 2.3, cannon: 1.4, pillory: 1.2, net_rack: 2.0, rowboat: 2.5, anchor: 0.9, cookfire: 1.1, plank_bench: 1.0, palm_a: 1.0, palm_b: 1.0, palm_c: 1.0, tree_small: 1.4 };

export function yardOf(rec) {
  const { poly, front, back } = rec.plot, trade = TRADES[rec.type] || TRADES.well, rng = makeRng(hashString('yard:' + rec.id + rec.type));
  const edge = (x, z) => (inPoly(poly, x, z) ? 1 : -1) * edgeDistance(poly, x, z);
  const items = [], taken = [], pick = (l) => l[(rng() * l.length) | 0];
  const free = (p, r) => edge(p.x, p.z) > r * 0.7 + 0.3 && !inRect(rec, p.x, p.z, r + 0.25) && !taken.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < t.r + r)
    && !(Math.abs(across(p)) < 2.2 && forward(p) > rec.d / 2);         // leave the way to the door clear
  const local = (p) => { const c = Math.cos(rec.yaw), s = Math.sin(rec.yaw), dx = p.x - rec.x, dz = p.z - rec.z; return [dx * c - dz * s, dx * s + dz * c]; };
  const across = (p) => local(p)[0], forward = (p) => local(p)[1];
  const put = (kind, p, yaw, r, s) => { items.push({ kind, x: p.x, z: p.z, yaw, s }); taken.push({ ...p, r }); };
  const u = Math.max(rec.plot.w / 2, rec.w / 2 + 1), v = rec.plot.d;
  /** Try spots all over the plot, preferring the ones against the walls or the fence. */
  const place = (kind, yaw, { behind = false, s } = {}) => {
    const r = SIZE[kind] || 0.55;
    for (let n = 0; n < 40; n++) {
      const p = fromLocal(rec.x, rec.z, rec.yaw, (rng() * 2 - 1) * u, rec.d / 2 + 2.5 - rng() * v);
      if (behind && forward(p) > rec.d / 2 - 2) continue;
      if (free(p, r)) { put(kind, p, yaw != null ? yaw : rec.yaw + (rng() - 0.5) * 0.8, r, s); return p; }
    }
    return null;
  };

  if (trade.fence) {
    const n = back.length - 1, runs = [[front[0], back[0]], [front[front.length - 1], back[n]], ...back.slice(1).map((p, i) => [back[i], p])];
    runs.forEach(([a, b], q) => {
      const l = Math.hypot(b.x - a.x, b.z - a.z), m = Math.max(1, Math.round(l / 2.1)), yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
      for (let i = q < 2 ? 1 : 0; i < m; i++) {                 // the first length off the street stays open
        const t = (i + 0.5) / m, p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        if (inRect(rec, p.x, p.z, 0.3)) continue;
        items.push({ kind: trade.fence === 'fence_drift' && rng() < 0.5 ? 'fence_drift_b' : trade.fence, x: p.x, z: p.z, yaw, s: 1, sx: l / m / 2 });
      }
    });
  }
  for (const kind of trade.big) place(kind, undefined, { behind: rec.plot.d - rec.d > 8 && kind !== 'cannon' });
  if (trade.light !== null) {
    const p = fromLocal(rec.x, rec.z, rec.yaw, -rec.w / 2 + 0.6, rec.d / 2 + 1.1);
    if (edge(p.x, p.z) > 0.2) put(trade.light || 'lantern_post', p, rec.yaw, 0.5);
  }
  for (let i = 0; i < (trade.seat || 0); i++) {
    const side = i % 2 ? 1 : -1, p = fromLocal(rec.x, rec.z, rec.yaw, side * (rec.w / 2 - 2.2 - i * 0.6), rec.d / 2 + 0.75);
    if (i < 2 && free(p, 0.4)) put('plank_bench', p, rec.yaw, 1.0); else place('plank_bench');
  }
  for (let i = 0; i < trade.green; i++) place(pick(['palm_a', 'palm_b', 'palm_c', 'tree_small']), rng() * 6.28, { behind: i > 0, s: 0.85 + rng() * 0.25 });
  // small things stand together, the way they are put down
  for (let heap = 0; heap < 3; heap++) {
    const at = place(pick(trade.small), rng() * 6.28);
    if (!at) continue;
    for (let i = 0; i < 2 + rng() * 3; i++) { const a = rng() * 6.28, p = { x: at.x + Math.cos(a) * (0.9 + rng() * 0.5), z: at.z + Math.sin(a) * (0.9 + rng() * 0.5) }; if (free(p, 0.3)) put(pick(trade.small), p, rng() * 6.28, 0.4); }
  }
  // the walk from the street to the door
  const door = fromLocal(rec.x, rec.z, rec.yaw, 0, rec.d / 2 - 0.5), gate = fromLocal(rec.x, rec.z, rec.yaw, 0, rec.d / 2 + 4.5);
  return { edge, items, paths: [{ pts: [door, gate], w: rec.type === 'well' ? 2.4 : 3.2 }] };
}
