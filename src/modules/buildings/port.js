/**
 * Art layer for a pirate haven of the 1680s. Each zoned lot becomes a cluster of small crooked houses,
 * taverns, sheds or slipways rather than one block, which is what makes a street read as a town that grew
 * out of driftwood and stolen cargo. How many it holds is decided beforehand (levelRecipe.js) and only passed on.
 *
 *   cottage    shanties: plank cottages, thatch, an upturned hull for a roof, a lean-to
 *   lodging    terraces of narrow jettied houses, gables to the street, washing between them
 *   shop       taverns and chandlers: sailcloth awnings, picture signs, casks by the door
 *   trade      merchants with timber galleries and a lookout on the roof; the ones who made it build in stone
 *              and limewash, with a crow's nest on the ridge
 *   craft      smithies and carpenters' yards: a forge stack, a saw trestle, timber stacked to season
 *   curing     low tarred smokehouses, racks of meat and leaf drying in the yard
 *   fishing    huts under old hulls, nets on racks, boats turned over on the ground
 *   wharf      warehouses with hoists, cargo everywhere, now and then a hull on the stocks
 *
 * Parts are in the building's local frame: origin at the lot centre on the ground, +z towards the road.
 * `mass` is always drawn; `detail` streams near the camera (t: 0 = close only, 1 = out to the mid ring).
 */
import { bayLayout, PORT_WALL, STYLE } from './facadeShader.js';

/** Metres per texture tile of each wall set. */
const TILE = { planks: 2.3, limewash: 3.4, stone: 2.6 };
// Tints multiply the scans, which are dark: above 1 is sun-bleached, below 1 is tarred.
const PLANK = [[1.9, 1.95, 2.0], [2.9, 3.1, 3.3], [1.35, 1.2, 1.05], [2.5, 2.35, 2.1], [0.62, 0.62, 0.64],
  [1.1, 1.75, 1.75], [2.3, 1.15, 0.95], [2.7, 2.2, 1.35], [1.05, 1.45, 1.95]];
const WASH = [[2.05, 1.98, 1.86], [1.95, 1.72, 1.36], [1.85, 1.42, 1.0], [1.6, 1.12, 0.92], [1.45, 1.68, 1.62], [2.2, 2.1, 1.9]];
const STONE = [[1.35, 1.3, 1.2], [1.1, 1.05, 0.98], [1.5, 1.38, 1.16], [0.86, 0.84, 0.82]];
const SHAKE = [[1.0, 0.88, 0.76], [0.74, 0.74, 0.76], [0.98, 0.70, 0.50], [1.22, 1.20, 1.20], [0.60, 0.48, 0.42]];
const THATCH = [[1.45, 1.10, 0.66], [1.1, 0.88, 0.60], [1.75, 1.32, 0.74], [0.86, 0.74, 0.60]];
const CLAY = [[1.85, 0.92, 0.62], [1.45, 0.80, 0.60], [2.1, 1.12, 0.70], [1.55, 0.98, 0.78]];
const OAK = [1.0, 0.92, 0.82], TAR = [0.42, 0.40, 0.39], DRIFT = [2.6, 2.5, 2.35], RAW = [3.4, 2.7, 1.9];
const CLOTH = [[0.40, 0.045, 0.03], [0.62, 0.52, 0.36], [0.04, 0.13, 0.15], [0.46, 0.25, 0.05], [0.09, 0.10, 0.17], [0.55, 0.48, 0.38]];
const CANVAS = [0.66, 0.57, 0.42], ROPE = [0.36, 0.26, 0.14], BLACK = [0.018, 0.017, 0.016], BONE = [0.72, 0.66, 0.52];

const pickWeighted = (rng, table) => {
  let r = rng() * table.reduce((sum, [, w]) => sum + w, 0);
  for (const [value, w] of table) if ((r -= w) <= 0) return value;
  return table[0][0];
};

export function portArchitecture(b, lot, recipe, rng) {
  const mass = [], detail = [], stacks = [], prints = [];
  const type = b.type;
  const loose = type === 'cottage' || type === 'fishing', span = lot.w - (loose ? 2.4 : 1.0);
  const front = lot.d / 2 - (loose ? 3.2 : 1.6);
  const reach = Math.max(3.5, front + lot.d / 2 - 1.2);           // from the frontage to the back fence
  const bounds = { x0: 0, x1: 0, z0: front, h: 0 };
  let height = 0, floors = 1;

  // ------------------------------------------------------------------------------ part helpers
  const put = (list, geo, mat, x, y, z, w, h, d, o = {}) => {
    const part = { geo, mat, x, y, z, w, h, d, ...o };
    list.push(part);
    return part;
  };
  const near = (geo, mat, x, y, z, w, h, d, o) => put(detail, geo, mat, x, y, z, w, h, d, { t: 0, ...o });
  const mid = (geo, mat, x, y, z, w, h, d, o) => put(detail, geo, mat, x, y, z, w, h, d, { t: 1, ...o });
  /** A straight timber between two points in the x/y plane (rails, braces, barge boards). */
  const strut = (list, x0, y0, x1, y1, z, thick, deep, o = {}) => {
    const len = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
    // geometry stands on its base, so shift from the bar's centre to the middle of its lower face
    const mx = (x0 + x1) / 2 + Math.sin(a) * thick / 2, my = (y0 + y1) / 2 - Math.cos(a) * thick / 2;
    return put(list, 'box', 'timber', mx, my, z, len, thick, deep, { rz: a, color: OAK, t: 1, ...o });
  };
  const wall = (mat, x, y, z, w, h, d, storey, kind, o = {}) => put(mass, 'box', mat, x, y, z, w, h, d, {
    color: rng.pick(mat === 'planks' ? PLANK : mat === 'stone' ? STONE : WASH),
    p1: [storey, STYLE.HOUSE, rng(), storey], p2: [o.bay || rng.range(2.2, 2.9), kind, o.lit ?? 0.72, TILE[mat]], ...o.part });
  const barrel = (x, z, y = 0, s = 1) => near('barrel', 'barrel', x, y, z, 0.66 * s, 0.92 * s, 0.66 * s, { ry: rng() * 6, color: rng.pick([[1, 1, 1], [0.7, 0.66, 0.62], [1.25, 1.15, 1]]) });
  const crate = (x, z, y = 0, s = 0.9) => near('box', 'timber', x, y, z, s, s * 0.86, s, { ry: rng.range(-0.4, 0.4), color: rng.pick([RAW, DRIFT, [1.9, 1.6, 1.2]]) });
  const lantern = (x, y, z) => {
    mid('box', 'lamp', x, y, z, 0.20, 0.30, 0.20);
    near('box', 'iron', x, y + 0.30, z, 0.26, 0.06, 0.26);
    near('box', 'iron', x, y + 0.42, z - 0.18, 0.05, 0.05, 0.42);
  };
  const flag = (x, y, z, pirate) => {
    mid('cylLow', 'timber', x, y, z, 0.13, 4.6, 0.13, { color: TAR });
    const cloth = pirate ? BLACK : rng.pick(CLOTH);
    mid('box', 'fabric', x + 1.05, y + 3.15, z, 2.0, 1.2, 0.04, { color: cloth, ry: 0.12 });
    if (!pirate) return;
    for (const s of [-1, 1]) {
      const face = z + s * 0.045;
      near('box', 'fabric', x + 1.05, y + 3.68, face, 0.36, 0.34, 0.03, { color: BONE, ry: 0.12 });
      near('box', 'fabric', x + 1.05, y + 3.54, face, 0.22, 0.16, 0.03, { color: BONE, ry: 0.12 });
      for (const k of [-1, 1]) near('box', 'fabric', x + 1.05, y + 3.42, face, 0.9, 0.08, 0.03, { color: BONE, ry: 0.12, rz: k * 0.42 });
    }
  };
  const grow = (x, w, z, d, top) => {
    bounds.x0 = Math.min(bounds.x0, x - w / 2); bounds.x1 = Math.max(bounds.x1, x + w / 2);
    bounds.z0 = Math.min(bounds.z0, z - d / 2); bounds.h = Math.max(bounds.h, top); height = Math.max(height, top);
  };

  /** Roof over a w x d plan. `gableOut` turns the gable to the street. Returns the ridge height. */
  const roof = (kind, x, y, z, w, d, pitch, gableOut, wallMat, color) => {
    const along = gableOut ? d : w, across = gableOut ? w : d;
    const rise = across / 2 * pitch, ry = gableOut ? Math.PI / 2 : 0;
    const over = kind === 'thatch' ? 0.55 : 0.38;
    const geo = kind === 'hull' ? 'hull' : kind === 'thatch' ? 'roofThatch' : 'roofSag';
    const mat = kind === 'hull' ? 'planks' : kind;
    const tint = kind === 'hull' ? rng.pick([TAR.map((c) => c * 2), [1.3, 1.1, 0.9], [2.2, 2.2, 2.2]])
      : rng.pick(kind === 'thatch' ? THATCH : kind === 'shakes' ? SHAKE : CLAY);
    if (kind === 'hull') {
      put(mass, geo, mat, x, y - 0.10, z, along + 1.5, rise + 0.5, across + 0.7, { ry: ry + (rng() < 0.5 ? Math.PI : 0), color: tint, p1: [3, 0, rng(), 3], p2: [3, 0, 0, 2.3] });
      mid('box', 'timber', x, y + rise + 0.32, z, gableOut ? 0.2 : along + 1, 0.2, gableOut ? along + 1 : 0.2, { color: TAR });      // her keel, now the ridge
      return y + rise + 0.6;
    }
    // the gable wall itself, then the covering with its overhang continuing the same slope
    put(mass, 'gableEnds', wallMat, x, y - 0.01, z, along - 0.06, rise, across - 0.06, { ry, color, p1: [3, 0, rng(), 3], p2: [3, 0, 0, TILE[wallMat]] });
    const f = (across / 2 + over) / (across / 2);
    put(mass, geo, mat, x, y - rise * (f - 1) + rise * f * 0.055 + 0.12, z, along + over * 1.7, rise * f + 0.06, across * f, { ry, color: tint });
    return y + rise + 0.2;
  };

  /** One house. Returns { top, eave, z, d } so callers can hang things on it. */
  const house = (x, w, d, z, storeys, o = {}) => {
    const ground = o.ground || rng.range(2.55, 2.95), storey = rng.range(2.35, 2.7);
    const lean = rng.range(-0.012, 0.012);
    const base = o.base || pickWeighted(rng, [['stone', 3], ['planks', 4], ['limewash', 3]]);
    const upper = o.upper || pickWeighted(rng, [['limewash', 5], ['planks', 5]]);
    const zc = z - d / 2;
    const first = wall(base, x, 0, zc, w, ground + 0.12, d, ground, base === 'limewash' && rng() < 0.5 ? PORT_WALL.FRAMED : PORT_WALL.BARE, { lit: o.lit });
    let y = ground, ww = w, dd = d, zz = zc, top = first;
    for (let f = 1; f < storeys; f++) {
      const jut = rng.range(0.18, 0.42);
      ww = Math.min(ww + 0.22, w + 0.5); dd += jut; zz += jut / 2;
      top = wall(upper, x, y, zz, ww, storey + 0.06, dd, storey, upper === 'limewash' && rng() < 0.82 ? PORT_WALL.UPPER_FRAMED : PORT_WALL.UPPER, { lit: o.lit, part: { rz: lean * f } });
      if (f > 1) top.color = mass[mass.length - 2].color;
      // the bressumer carries the jetty; its joist ends show underneath
      mid('box', 'timber', x, y - 0.16, zz + dd / 2 - 0.10, ww + 0.10, 0.24, 0.30, { color: OAK });
      const joists = Math.floor(ww / 0.75);
      for (let i = 0; i <= joists; i++) near('box', 'timber', x + (i / joists - 0.5) * (ww - 0.2), y - 0.34, zz + dd / 2 - 0.22, 0.13, 0.18, 0.62, { color: OAK });
      y += storey;
    }
    const gableOut = o.gableOut ?? (ww <= dd * 1.05 && rng() < 0.78);
    const kind = o.roof || pickWeighted(rng, [['shakes', 4], ['terracotta', 5], ['thatch', storeys < 3 ? 3 : 0]]);
    const ridge = roof(kind, x, y, zz, ww, dd, o.pitch || (kind === 'thatch' ? rng.range(0.95, 1.2) : rng.range(0.78, 1.15)), gableOut, top.mat, top.color);
    const face = zz + dd / 2;
    if (!o.back) grow(x, ww + 0.8, zz, dd + 0.8, ridge);
    else height = Math.max(height, ridge);
    prints.push({ x, z: zz, w: ww, d: dd });
    floors = Math.max(floors, storeys);

    // corner posts, barge boards, a hatch in the gable
    for (const s of [-1, 1]) mid('box', 'timber', x + s * (w / 2 - 0.04), 0, z + 0.02, 0.20, ground, 0.20, { color: OAK });
    if (gableOut && kind !== 'hull') {
      const e = ww / 2 + 0.34, over = kind === 'thatch' ? 0.46 : 0.30, drop = (ridge - y) * 0.34 / (ww / 2);
      if (kind !== 'thatch') for (const s of [-1, 1]) strut(detail, x + s * e, y - drop + 0.10, x, ridge + 0.02, face + over, 0.22, 0.07, { color: TAR });
      if (ridge - y > 1.9) {
        mid('box', 'timber', x, y + 0.42, face, 0.92, 1.05, 0.10, { color: TAR });
        near('box', 'timber', x, y + 0.36, face + 0.02, 1.1, 0.08, 0.16, { color: OAK });
        if (rng() < (o.hoist ?? 0.22)) {
          mid('box', 'timber', x, y + 1.65, face + 0.55, 0.17, 0.19, 1.5, { color: OAK });
          near('cylLow', 'fabric', x, y - 0.7, face + 1.15, 0.05, 2.35, 0.05, { color: ROPE });
          near('box', 'iron', x, y - 0.9, face + 1.15, 0.16, 0.22, 0.10);
        }
      }
    }
    // a chimney that has been mended more than once
    if (rng() < (o.chimney ?? 0.55)) {
      const cx = x + (gableOut ? rng.pick([-1, 1]) * ww * 0.27 : ww * rng.range(-0.38, 0.38)), cz = zz - dd * rng.range(0.05, 0.3);
      const ch = ridge + rng.range(0.25, 0.8) - y;
      put(mass, 'box', 'stone', cx, y, cz, 0.72, ch, 0.66, { rz: rng.range(-0.03, 0.03), color: rng.pick(STONE), p1: [3, 0, rng(), 3], p2: [3, 0, 0, 1.5] });
      near('box', 'stone', cx, y + ch, cz, 0.90, 0.13, 0.84, { color: STONE[3], p1: [3, 0, 0, 3], p2: [3, 0, 0, 1.5] });
      height = Math.max(height, y + ch + 0.13);
      stacks.push({ x: cx, y: y + ch + 0.13, z: cz });
    }
    // the door the wall shader cut: threshold, lintel, light
    const { nB, bay, x0 } = bayLayout(w, first.p2[0]);
    const door = x + x0 + (Math.floor(nB / 2) + 0.5) * bay;
    near('box', 'stone', door, -0.02, z + 0.28, 1.5, 0.17, 0.62, { color: STONE[1], p1: [3, 0, 0, 3], p2: [3, 0, 0, 1.5] });
    mid('box', 'timber', door, 2.10, z + 0.03, 1.46, 0.20, 0.16, { color: OAK });
    if (rng() < 0.7) lantern(door + 0.86, 1.72, z + 0.26);
    // driftwood patches nailed over the worst of it
    for (let i = rng.int(0, 2); i > 0; i--) near('box', 'timber', x + rng.range(-0.4, 0.4) * w, rng.range(0.4, 2.0), z + 0.04, rng.range(0.7, 1.5), 0.19, 0.05, { rz: rng.range(-0.22, 0.22), color: rng.pick([DRIFT, RAW, OAK]) });
    return { x, w: ww, top: ridge, eave: y, z: face, zc: zz, d: dd, door, groundZ: z, ground };
  };

  /** Posts, deck and rail across a facade. */
  const gallery = (x, w, y, z, deep, covered) => {
    const n = Math.max(2, Math.round(w / 2.6));
    put(mass, 'box', 'timber', x, y - 0.14, z + deep / 2, w, 0.16, deep, { color: DRIFT });
    for (let i = 0; i <= n; i++) {
      const px = x + (i / n - 0.5) * (w - 0.24);
      mid('box', 'timber', px, 0, z + deep - 0.14, 0.17, covered ? y + 2.35 : y + 0.95, 0.17, { color: OAK });
    }
    mid('box', 'timber', x, y + 0.86, z + deep - 0.14, w, 0.10, 0.12, { color: OAK });
    mid('box', 'timber', x, y + 0.42, z + deep - 0.14, w, 0.07, 0.07, { color: OAK });
    for (let i = 0; i <= w * 2.2; i++) near('box', 'timber', x + (i / Math.floor(w * 2.2) - 0.5) * (w - 0.3), y, z + deep - 0.14, 0.055, 0.88, 0.055, { color: OAK });
    if (covered) put(mass, 'wedge', 'shakes', x, y + 2.30, z + deep / 2 + 0.1, w + 0.5, 0.75, deep + 0.7, { color: rng.pick(SHAKE) });
  };
  /** Sailcloth stretched off the wall on two poles, striped or patched. */
  const awning = (x, w, y, z, deep) => {
    const cloth = rng.pick(CLOTH), strips = Math.max(3, Math.round(w / 0.75));
    for (let i = 0; i < strips; i++) mid('wedge', 'fabric', x + ((i + 0.5) / strips - 0.5) * w, y - 0.55, z + deep / 2, w / strips, 0.55, deep, { color: i % 2 ? CANVAS : cloth });
    for (const s of [-1, 1]) mid('cylLow', 'timber', x + s * (w / 2 - 0.1), 0, z + deep - 0.08, 0.10, y - 0.5, 0.10, { color: OAK });
  };
  /** A picture sign on an iron arm at right angles to the street. */
  const hangingSign = (x, y, z, emblem) => {
    mid('box', 'iron', x, y + 0.92, z + 0.55, 0.06, 0.07, 1.15);
    mid('box', 'sign', x, y, z + 0.62, 0.07, 0.82, 0.82, { variant: emblem });
  };
  const washing = (x0, x1, y, z) => {
    near('box', 'fabric', (x0 + x1) / 2, y, z, Math.abs(x1 - x0), 0.025, 0.025, { color: ROPE });
    for (let x = Math.min(x0, x1) + 0.5; x < Math.max(x0, x1) - 0.4; x += rng.range(0.6, 0.95)) {
      const h = rng.range(0.45, 0.9);
      near('box', 'fabric', x, y - h, z, rng.range(0.4, 0.62), h, 0.02, { color: rng.pick([CANVAS, BONE, ...CLOTH]), ry: rng.range(-0.12, 0.12) });
    }
  };
  /** A net hung out to dry between two posts, corks along the top. */
  const netRack = (x, z, w) => {
    for (const k of [-1, 1]) mid('cylLow', 'timber', x + k * w / 2, 0, z, 0.12, 2.0, 0.12, { color: DRIFT });
    mid('box', 'timber', x, 1.86, z, w + 0.3, 0.09, 0.09, { color: OAK });
    mid('panel', 'net', x, 0.35, z + 0.03, w * 0.94, 1.5, 1, {});
  };
  /** A rowing boat turned over on the ground for the winter, or for a new coat of tar. */
  const boat = (x, z, turn) => {
    const L = rng.range(4, 5.2);
    put(mass, 'hull', 'planks', x, 0.02, z, L, 0.85, 1.7, { ry: turn, color: rng.pick([PLANK[4], PLANK[1], PLANK[6], PLANK[5]]), p1: [3, 0, rng(), 3], p2: [3, 0, 0, 1.3] });
  };
  /** Rails of split meat and tobacco leaf, out in the wind. */
  const dryingRack = (x, z, w) => {
    for (const k of [-1, 0, 1]) mid('box', 'timber', x + k * w / 2, 0, z, 0.11, 1.9, 0.11, { color: OAK });
    for (const y of [1.2, 1.82]) {
      mid('box', 'timber', x, y, z, w + 0.2, 0.07, 0.07, { color: OAK });
      const leaf = rng() < 0.5;
      for (let i = -w / 2 + 0.25; i < w / 2 - 0.15; i += rng.range(0.24, 0.36)) near('box', 'fabric', x + i, y - 0.5, z + 0.02, leaf ? 0.2 : 0.14, 0.5, 0.05, { color: leaf ? rng.pick([[0.20, 0.14, 0.05], [0.28, 0.19, 0.07], [0.16, 0.16, 0.05]]) : rng.pick([[0.24, 0.07, 0.05], [0.30, 0.12, 0.08]]), ry: rng.range(-0.3, 0.3) });
    }
  };
  /** Split a frontage into house widths between lo and hi, with an alley here and there. */
  const row = (total, lo, hi) => {
    const n = Math.max(1, Math.round(total / rng.range(lo + 0.6, hi - 0.4)));
    const cut = Array.from({ length: n }, () => rng.range(0.8, 1.2)), sum = cut.reduce((a, c) => a + c, 0);
    let x = -total / 2;
    return cut.map((c) => { const w = (c / sum) * total; x += w; return { x: x - w / 2, w }; });
  };
  /** A plank shed under a lean-to roof, door towards `face` (+1 street, -1 garden). */
  const shed = (x, z, w, d, face = 1) => {
    const h = rng.range(1.9, 2.4), slope = rng.range(0.6, 1.0);
    put(mass, 'box', 'planks', x, 0, z, w, h, d, { color: rng.pick(PLANK), p1: [3, 0, rng(), 3], p2: [3, 0, 0, TILE.planks] });
    put(mass, 'wedge', 'shakes', x, h - 0.05, z, w + 0.5, slope, d + 0.5, { ry: face > 0 ? 0 : Math.PI, color: rng.pick(SHAKE) });
    mid('box', 'timber', x + w * rng.range(-0.2, 0.2), 0, z + face * (d / 2 + 0.03), 0.95, 1.7, 0.07, { color: rng.pick([TAR, OAK, DRIFT]) });
    prints.push({ x, z, w, d });
  };
  /**
   * What stands behind the street front: plots are deep, and nobody leaves good ground empty. `kinds` is a
   * weighted table of 'shed' | 'house' | 'store' | null; each unit of width gets its own roll. The ground
   * between is garden or yard (zoning paints it, props dress it).
   */
  const rear = (units, kinds) => {
    const end = -lot.d / 2 + 0.9;
    for (const u of units) {
      const near = Math.min(front, ...prints.filter((p) => Math.abs(p.x - u.x) < (p.w + u.w) / 2 - 0.3).map((p) => p.z - p.d / 2)), room = near - end;
      if (room < 6.5) continue;
      const kind = pickWeighted(rng, kinds), side = rng() < 0.5 ? -1 : 1;
      if ((kind === 'house' || kind === 'store') && room > 11.5 && u.w > 5.4) {
        const w = Math.min(u.w - 0.8, rng.range(5.2, kind === 'store' ? 9 : 7)), d = Math.min(room - 4.5, rng.range(5.5, kind === 'store' ? 10 : 7.5));
        house(u.x + side * (u.w - w) / 2 * 0.8, w, d, end + d, kind === 'store' || rng() < 0.7 ? 1 : 2, kind === 'store'
          ? { back: true, base: 'planks', upper: 'planks', roof: 'shakes', gableOut: true, chimney: 0, lit: 0.15, hoist: 0.7 }
          : { back: true, base: pickWeighted(rng, [['planks', 6], ['limewash', 3], ['stone', 1]]), chimney: 0.5, lit: 0.5 });
      } else if (kind) {
        const w = Math.min(u.w - 1, rng.range(2.4, 4.6)), d = rng.range(2.0, 3.2);
        shed(u.x + side * Math.max(0, (u.w - w) / 2 - 0.4), end + d / 2 + rng() * Math.max(0, Math.min(2.5, room - d - 4)), w, d);
        if (rng() < 0.6) barrel(u.x + side * (u.w / 2 - w - 0.9), end + 0.8);
      }
    }
  };
  /** Storeys within a range: more with every level, give or take. */
  const tall = (lo, hi) => Math.max(lo, Math.min(hi, Math.round(lo + (hi - lo) * recipe.rise + rng.range(-0.45, 0.45))));

  // ------------------------------------------------------------------------------ building types
  if (type === 'cottage') {
    const plots = span > 17 ? row(span, 9, 13) : [{ x: 0, w: span }];
    for (const plot of plots) {
      const w = Math.min(rng.range(5.6, 8.2), plot.w - 0.6), d = Math.min(rng.range(6, 9.5), reach - 1);
      const x = plot.x + rng.range(-0.5, 0.5) * Math.max(0, plot.w - w - 2.6), z = front - rng.range(0, Math.max(0.1, reach - d - 1)) * 0.3;
      const h = house(x, w, d, z, tall(1, 2), {
        base: pickWeighted(rng, [['planks', 7], ['limewash', 2], ['stone', 1]]), upper: 'planks',
        roof: pickWeighted(rng, [['thatch', 6], ['shakes', 3], ['hull', 2]]), gableOut: rng() < 0.45, chimney: 0.45, lit: 0.6 });
      const s = x > plot.x ? -1 : 1, room = plot.w / 2 + Math.abs(x - plot.x) - w / 2;
      if (room > 1.5 && rng() < 0.6) {                       // lean-to against the free side
        const lw = Math.min(room - 0.2, 2.6), ld = d * rng.range(0.45, 0.7), lx = x + s * (w / 2 + lw / 2), lz = h.groundZ - d + ld / 2 + 0.4;
        put(mass, 'box', 'planks', lx, 0, lz, lw, 1.9, ld, { color: rng.pick(PLANK), p1: [3, 0, rng(), 3], p2: [3, 0, 0, TILE.planks] });
        put(mass, 'wedge', 'shakes', lx + s * 0.12, 1.85, lz, ld + 0.5, 0.85, lw + 0.5, { ry: s * Math.PI / 2, color: rng.pick(SHAKE) });
      }
      if (rng() < 0.5) {                                     // porch on driftwood posts
        const pw = Math.min(w * 0.8, 4.4);
        put(mass, 'wedge', 'shakes', x, 2.12, h.groundZ + 0.85, pw + 0.4, 0.55, 1.9, { color: rng.pick(SHAKE) });
        for (const k of [-1, 1]) mid('cylLow', 'timber', x + k * pw / 2, 0, h.groundZ + 1.6, 0.16, 2.2, 0.16, { color: DRIFT, rz: k * 0.03 });
        near('box', 'timber', x, 0.02, h.groundZ + 0.85, pw + 0.2, 0.14, 1.7, { color: DRIFT });
      }
      if (rng() < 0.4) near('panel', 'net', x + s * w * 0.24, 0.5, h.groundZ + 0.07, w * 0.4, 1.7, 1, {});
      if (rng() < 0.6) barrel(x - s * (w / 2 + 0.5), h.groundZ - 0.4);
      if (rng() < 0.45) washing(x + s * w / 2, x + s * (w / 2 + 2.6), 2.0, h.groundZ - d * 0.4);
    }
    rear(plots, [['shed', 6], ['house', 3], [null, 2]]);
  } else if (type === 'lodging') {
    let prev = null;
    for (const plot of row(span, 5.2, 8.4)) {
      const w = plot.w - rng.pick([0.06, 0.06, 0.5, 1.1]), d = Math.min(rng.range(8, 13), reach);
      const h = house(plot.x, w, d, front - rng.range(0, 0.9), tall(2, 3), {});
      if (rng() < 0.34) {                                    // a balcony somebody added later
        const bw = Math.min(w * 0.55, 3), y = h.ground + 0.02, bx = h.x + rng.range(-0.2, 0.2) * w;
        mid('box', 'timber', bx, y - 0.1, h.z + 0.45, bw, 0.12, 0.95, { color: DRIFT });
        for (const [dx, dz, bwid, bdep] of [[0, 0.88, bw, 0.07], [-bw / 2, 0.45, 0.07, 0.9], [bw / 2, 0.45, 0.07, 0.9]]) near('box', 'timber', bx + dx, y + 0.80, h.z + dz, bwid, 0.08, bdep, { color: OAK });
        for (let i = 0; i <= 8; i++) near('box', 'timber', bx + (i / 8 - 0.5) * bw, y, h.z + 0.88, 0.05, 0.82, 0.05, { color: OAK });
      }
      if (prev && rng() < 0.55) washing(prev.x + prev.w * 0.3, h.x - h.w * 0.3, Math.min(prev.eave, h.eave) - 0.35, Math.max(prev.z, h.z) + 0.55);
      if (rng() < 0.5) barrel(plot.x + w * 0.38, front + 0.5);
      if (rng() < 0.3) crate(plot.x - w * 0.36, front + 0.6);
      prev = h;
    }
    rear(row(span, 6.5, 11), [['house', 6], ['shed', 4], [null, 1]]);
  } else if (type === 'shop') {
    const units = row(span, 6.4, 10);
    units.forEach((plot, i) => {
      const w = plot.w - 0.12, d = Math.min(rng.range(9, 14), reach);
      const h = house(plot.x, w, d, front - rng.range(0, 0.5), tall(1, 3), { ground: rng.range(2.9, 3.25), lit: 0.9, chimney: 0.7, hoist: 0.35 });
      if (rng() < 0.45 && h.eave > 4.5) gallery(plot.x, w - 0.4, h.ground, h.groundZ, 1.7, true);
      else awning(plot.x, w - 0.8, 2.75, h.groundZ + 0.02, rng.range(1.5, 2.1));
      hangingSign(plot.x - w * 0.42, 2.7, h.z, (i * 3 + rng.int(0, 7)) % 8);
      const bx = plot.x + w * 0.34;
      barrel(bx, front + 0.8); barrel(bx - 0.75, front + 0.95); if (rng() < 0.6) barrel(bx - 0.36, front + 0.86, 0.92);
      if (rng() < 0.6) crate(plot.x - w * 0.25, front + 0.85);
      if (rng() < 0.35) flag(plot.x + w * 0.3, h.top - 0.6, h.zc, rng() < 0.6);
    });
    rear(row(span, 7, 12), [['store', 6], ['shed', 4], [null, 1]]);
  } else if (type === 'trade' && recipe.rise < 0.5) {
    const main = Math.min(span, rng.range(12, 16)), rest = span - main;
    const s = rng() < 0.5 ? -1 : 1, x = s * rest / 2, d = Math.min(rng.range(11, 15), reach);
    const h = house(x, main - 0.2, d, front - 1.6, tall(2, 4), { ground: 3.3, base: 'stone', gableOut: false, roof: pickWeighted(rng, [['terracotta', 6], ['shakes', 3]]), pitch: rng.range(0.7, 0.9), lit: 0.9, chimney: 0.9 });
    gallery(x, main - 0.4, h.ground, h.groundZ, 1.9, h.eave < h.ground + 3.2);
    if (h.eave > h.ground + 3.2) gallery(x, main - 0.4, h.ground + 2.55, h.groundZ, 1.9, true);
    hangingSign(x - main * 0.4, h.ground - 0.75, h.groundZ + 1.9, rng.int(0, 7));
    // lookout: from here the owner counts masts
    const cy = h.top - 0.9;
    put(mass, 'box', 'planks', x, cy, h.zc, 2.7, 2.3, 2.7, { color: rng.pick(PLANK), p1: [2.3, STYLE.HOUSE, rng(), 2.3], p2: [1.4, PORT_WALL.UPPER, 0.9, TILE.planks] });
    put(mass, 'hip50', 'shakes', x, cy + 2.25, h.zc, 3.5, 1.5, 3.5, { color: rng.pick(SHAKE) });
    flag(x, cy + 3.5, h.zc, rng() < 0.7);
    height = Math.max(height, cy + 3.75);
    if (rest > 5) for (const plot of row(rest, 5.4, 9)) {
      const side = house(-s * main / 2 + plot.x, plot.w - 0.15, Math.min(rng.range(9, 12), reach), front - rng.range(0, 0.6), tall(2, 3), { lit: 0.9 });
      awning(side.x, plot.w - 1, 2.7, side.groundZ + 0.02, 1.6);
      hangingSign(side.x + plot.w * 0.4, 2.7, side.z, rng.int(0, 7));
    }
    for (let i = 0; i < 4; i++) barrel(x + (i - 2) * 0.8 * s, front + 0.7);
    rear(row(span, 8, 13), [['store', 6], ['house', 3], [null, 1]]);
  } else if (type === 'trade') {
    for (const plot of row(span, 10, 15)) {
      const w = plot.w - 0.5, d = Math.min(rng.range(9, 13), reach);
      const h = house(plot.x, w, d, front - rng.range(0.2, 1.2), tall(2, 3), { ground: 3.1, base: 'stone', upper: 'limewash', gableOut: false, roof: pickWeighted(rng, [['terracotta', 6], ['shakes', 3]]), pitch: rng.range(0.62, 0.85), chimney: 0.95, lit: 0.8 });
      hangingSign(plot.x + w * 0.36, 2.5, h.z, rng.pick([2, 5, 6, 0]));
      if (rng() < 0.55) {                                    // a mast stepped through the roof, crow's nest and all
        const mx = plot.x + w * rng.range(-0.25, 0.25), my = h.top - 1.2, mh = rng.range(6.5, 10);
        put(mass, 'cylLow', 'timber', mx, my, h.zc, 0.34, mh, 0.34, { color: OAK });
        put(mass, 'cyl', 'planks', mx, my + mh * 0.66, h.zc, 1.75, 0.95, 1.75, { color: [1.5, 1.3, 1.05], p1: [3, 0, 0, 3], p2: [3, 0, 0, 1.6] });
        put(mass, 'box', 'timber', mx, my + mh * 0.52, h.zc, 3.6, 0.16, 0.16, { color: OAK });
        for (const k of [-1, 1]) strut(detail, mx + k * 1.7, my + 1.1, mx, my + mh * 0.66, h.zc, 0.05, 0.05, { color: TAR });
        flag(mx, my + mh - 0.4, h.zc, rng() < 0.55);
        height = Math.max(height, my + mh + 4.2);
      }
    }
    rear(row(span, 7, 12), [['house', 4], ['shed', 4], ['store', 2]]);
  } else if (type === 'fishing') {
    const plots = span > 17 ? row(span, 8.5, 12) : [{ x: 0, w: span }];
    for (const plot of plots) {
      const w = Math.min(rng.range(5, 7), plot.w - 1.6), d = Math.min(rng.range(5.5, 8), reach - 1), s = rng() < 0.5 ? -1 : 1;
      const h = house(plot.x + s * Math.max(0, plot.w - w) * 0.28, w, d, front - rng.range(0.6, 2.4), tall(1, 2), {
        base: 'planks', upper: 'planks', roof: pickWeighted(rng, [['hull', 5], ['thatch', 5], ['shakes', 2]]), gableOut: rng() < 0.6, chimney: 0.35, lit: 0.55 });
      netRack(plot.x - s * plot.w * 0.24, h.groundZ + rng.range(0.4, 1.2), Math.min(3.4, plot.w * 0.42));
      if (rng() < 0.75) boat(plot.x - s * plot.w * 0.27, h.groundZ - rng.range(3, 5), rng.range(1.2, 1.9));
      barrel(h.x + w * 0.4, h.groundZ + 0.6); if (rng() < 0.6) barrel(h.x + w * 0.4 - 0.72, h.groundZ + 0.75);
      if (rng() < 0.5) crate(h.x - w * 0.4, h.groundZ + 0.6, 0, 0.7);
    }
    rear(plots, [['shed', 7], ['house', 2], [null, 3]]);
  } else if (type === 'curing') {
    row(span, 6.5, 9.5).forEach((plot, i) => {
      const w = plot.w - rng.range(0.6, 1.4), d = Math.min(rng.range(9, 15), reach - 2);
      const h = house(plot.x, w, d, front - rng.range(2.6, 3.6), tall(1, 2), { ground: rng.range(2.6, 3.1), base: 'planks', upper: 'planks', gableOut: true, roof: 'shakes', pitch: rng.range(0.85, 1.1), hoist: 0.3, chimney: 0, lit: 0.2 });
      // the smoke finds its way out through a louvre along the ridge, and a stack on every other one
      put(mass, 'box', 'planks', plot.x, h.top - 0.35, h.zc, 1.1, 0.75, h.d * 0.6, { color: PLANK[4], p1: [3, 0, rng(), 3], p2: [3, 0, 0, TILE.planks] });
      put(mass, 'box', 'timber', plot.x, h.top + 0.40, h.zc, 1.5, 0.12, h.d * 0.66, { color: TAR });
      stacks.push({ x: plot.x, y: h.top + 0.55, z: h.zc + (i % 2 ? 1.5 : -1.5) });
      height = Math.max(height, h.top + 0.55);
      dryingRack(plot.x, front - 0.9, w * 0.8);
      for (let k = 0; k < 3; k++) barrel(plot.x + rng.range(-0.46, 0.46) * w, front + rng.range(0, 0.9));
    });
    rear(row(span, 8, 12), [['store', 5], ['shed', 5], [null, 1]]);
  } else {
    // builders' yards and warehouses: big sheds with barn doors
    const wharf = type === 'wharf', slip = wharf && lot.d > 18 && span > 13 && rng() < 0.45;
    const sheds = slip ? [{ x: -span * 0.27, w: span * 0.44 }] : row(span, 9.5, 15);
    sheds.forEach((plot, i) => {
      const w = plot.w - 0.5, d = Math.min(rng.range(13, 22), reach);
      const h = house(plot.x, w, d, front - rng.range(0.5, 2), wharf ? tall(1, 3) : tall(1, 2), { ground: rng.range(3.6, 4.6), base: pickWeighted(rng, wharf ? [['planks', 5], ['stone', 5]] : [['planks', 8], ['stone', 3]]), upper: 'planks', gableOut: true, roof: pickWeighted(rng, wharf ? [['shakes', 6], ['terracotta', 5]] : [['shakes', 7], ['terracotta', 2], ['thatch', 1]]), pitch: rng.range(0.7, 0.95), hoist: wharf ? 1 : 0.6, chimney: 0, lit: 0.4 });
      const dw = Math.min(3.6, w * 0.42);                    // barn doors, one leaf standing open
      mid('box', 'timber', h.door, 0, h.groundZ + 0.05, dw, 3.0, 0.10, { color: TAR });
      for (const k of [-1, 1]) mid('box', 'timber', h.door + k * dw * (k > 0 ? 0.74 : 0.25), 0.05, h.groundZ + (k > 0 ? 0.42 : 0.13), dw / 2, 2.9, 0.09, { ry: k > 0 ? 0.9 : 0, color: rng.pick([OAK, DRIFT, [2.3, 1.15, 0.95]]) });
      if (i === 0 && !wharf) {                               // forge stack at the back: the effects module smokes it
        const cx = plot.x + w * 0.32, cz = h.zc - h.d * 0.28, top = h.top + rng.range(1.2, 2.4);
        put(mass, 'box', 'stone', cx, 0, cz, 1.7, h.eave + 0.6, 1.6, { color: STONE[1], p1: [3, 0, rng(), 3], p2: [3, 0, 0, TILE.stone] });
        put(mass, 'box', 'stone', cx, h.eave + 0.5, cz, 1.1, top - h.eave - 0.5, 1.0, { color: STONE[3], p1: [3, 0, rng(), 3], p2: [3, 0, 0, TILE.stone] });
        stacks.push({ x: cx, y: top, z: cz });
        height = Math.max(height, top);
      }
      if (wharf) for (let k = 0; k < 7; k++) { const cx = plot.x + rng.range(-0.46, 0.46) * w, cz = front + rng.range(0.1, 1.1); (rng() < 0.4 ? barrel : crate)(cx, cz); if (rng() < 0.35) crate(cx + 0.1, cz, 0.78, 0.75); }
      else if (i % 2) for (let k = 0; k < 4; k++) mid('box', 'timber', plot.x - w * 0.28, k * 0.22, front + 0.55, Math.min(4.6, w * 0.4), 0.2, 0.9 - (k % 2) * 0.16, { color: k % 2 ? RAW : DRIFT });      // seasoning
      else {                                                 // a log on the saw trestles
        const x = plot.x - w * 0.26, z = front + 0.6;
        for (const k of [-1, 1]) for (const lean of [-1, 1]) near('box', 'timber', x + k * 1.1, 0, z + lean * 0.28, 0.1, 1.05, 0.1, { rx: lean * 0.3, color: OAK });
        mid('cylLow', 'timber', x + 1.7, 1.12, z, 0.38, 3.4, 0.38, { rz: Math.PI / 2, color: DRIFT });
      }
    });
    if (slip) {
      const L = Math.min(reach - 1, rng.range(15, 21)), beam = Math.min(span * 0.34, 5.6), sx = span * 0.26, zm = front - L / 2 - 0.4;
      put(mass, 'box', 'timber', sx, 0.55, zm, 0.42, 0.45, L, { color: OAK });
      const n = Math.round(L / 1.35);
      for (let i = 0; i <= n; i++) {
        const t = i / n, k = Math.pow(Math.sin(Math.PI * (0.10 + 0.82 * t)), 0.55);
        put(mass, 'rib', 'timber', sx, 0.9, zm + (0.5 - t) * (L - 0.8), beam * k + 0.5, 3.4 + 0.9 * Math.pow(Math.abs(t - 0.5) * 2, 2), 0.24, { color: i % 3 ? RAW : DRIFT });
      }
      for (const s of [-1, 1]) {
        for (const [y, spread] of [[2.0, 0.44], [3.0, 0.5]]) mid('box', 'timber', sx + s * beam * spread, y, zm, 0.09, 0.26, L * 0.72, { color: RAW });
        for (let i = 0; i < 5; i++) mid('box', 'timber', sx + s * (beam * 0.5 + 0.9), 0, zm + (i / 4 - 0.5) * L * 0.8, 0.15, 3.0, 0.15, { rz: s * 0.42, color: OAK });
      }
      put(mass, 'box', 'timber', sx, 0.9, front - 0.5, 0.36, 4.6, 0.4, { rx: 0.28, color: OAK });
      for (let k = 0; k < 4; k++) mid('box', 'timber', sx + beam * 0.5 + 1.9, k * 0.24, zm + 2, 0.9 - (k % 2) * 0.2, 0.22, 5.2, { color: RAW });
      grow(sx, beam + 3, zm, L, 5.2);
    }
  }

  return { mass, detail, stacks, prints, vents: [], height, floors,
    main: { x: (bounds.x0 + bounds.x1) / 2, z: (bounds.z0 + front) / 2, w: Math.max(3, bounds.x1 - bounds.x0), d: Math.max(3, front - bounds.z0), h: Math.max(3, bounds.h) },
    residents: recipe.residents, jobs: recipe.jobs };
}
