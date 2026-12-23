/**
 * Demo city generator — builds a lived-in coastal city on start so that screenshots and critics
 * always see a populated scene. Uses ONLY the public module APIs (terrain / roads / zones /
 * buildings / services / traffic / props / simulation); it never reaches into a module's internals.
 *
 * The city is laid out in a LOCAL FRAME aligned to the coastline that the site picker found:
 *   +v points out to sea, +u runs along the shore (right-handed with +v).
 * Everything below is written in (u, v) metres and mapped to world XZ by `L(u, v)`.
 *
 *   v = SHORE …            open water
 *   v = shore(u) − 16      waterfront promenade (pedestrian path following the real shoreline)
 *   v = COAST_V            coastal boulevard (avenue) + downtown grid begins
 *   v = CORE_V             cross avenue through the middle of downtown
 *   … inland …            mid-rise ring → suburbs (curved crescents) → business park
 *   v = HW_V               inland trade route
 *                          industry sits between the interchange and the city, downwind to +u
 *
 * Everything is deterministic for a given `?seed`.
 */
import { ZONE_IDS, isHome, otherUse, capacityOf } from '../shared/zoneCatalog.js';
import { DEG2RAD, clamp, lerp } from '../shared/math.js';
import { Gfx } from './gfx.js';
import { buildDistrictGround } from './DistrictGround.js';
import { buildLandmarks } from './Landmarks.js';
import { buildHarbour } from './Harbour.js';
import { registerPresets } from './presets.js';

// ------------------------------------------------------------------------------------------------
// layout constants (metres, local frame)

// Block pitch. Zoning reaches 4 cells (32 m) back from each kerb, and at a block corner the deep
// cells are lost to the perpendicular street, so a *short* block is all corner and yields shallow
// 2-deep parcels. 96 m gives twelve frontages per edge, six of them full 4-cell depth — CS2-sized
// lots with room for real towers — and leaves a ~20 m green core of back gardens.
const DT = 88;

// column (u) grid lines. 0 is the avenue spine; 13 lines → 12 blocks across.
const COLS = Array.from({ length: 13 }, (_, i) => (i - 6) * DT);
// row (v) offsets below COAST_V. index 0 is the coastal boulevard; 8 lines → 7 blocks deep.
const ROWS = Array.from({ length: 8 }, (_, j) => -j * DT);
const AVENUE_COLS = new Set([-3 * DT, 0, 3 * DT]);  // u values built as avenues
const AVENUE_ROWS = new Set([0, 2]);          // ROWS indices built as avenues

const GRID_U0 = COLS[0], GRID_U1 = COLS[COLS.length - 1];
const GRID_V0 = ROWS[ROWS.length - 1];   // inland edge of the grid (most negative v)

export async function buildDemoCity(ctx) {
  const { world, config, events } = ctx;
  const roads = world.roads && world.roads.api;
  if (!roads || typeof roads.build !== 'function') {
    console.warn('[demo] roads api not available yet — skipping demo city');
    return;
  }
  const t0 = performance.now();
  // The demo fabricates months of history in a few hundred ms; the resulting milestone / budget /
  // service toasts would otherwise cover a quarter of the first screenshots.
  const unmute = events.mute ? events.mute('notification') : () => {};
  // Freeze the clock while we build: the demo awaits real frames between phases, and a running
  // simulation would make the final population depend on wall-clock speed rather than on ?seed.
  const speed0 = world.time.speed, paused0 = world.time.paused;
  world.time.speed = 0; world.time.paused = true;
  events.emit('time:speed', 0);

  const rng = world.rng.fork(0xde30c1);
  const terrain = world.terrain;
  // The demo's own PBR sets and the ships' hulls start loading now and are awaited
  // after the road network is built, so the decode overlaps the ~1.4 s of road meshing.
  const gfx = new Gfx(ctx);
  const gfxReady = gfx.load().catch((err) => { console.error('[demo] gfx load failed', err); return null; });
  const phase = {};
  let tMark = performance.now();
  const mark = (name) => { const n = performance.now(); phase[name] = Math.round(n - tMark); tMark = n; };

  // ------------------------------------------------------------------ 1. site + local frame
  const site = pickSite(terrain, world);
  mark('site');
  const { cx, cz, ux, uz, vx, vz } = site;
  /** local (u,v) → world {x,z} */
  const L = (u, v) => ({ x: cx + ux * u + vx * v, z: cz + uz * u + vz * v });
  /** world (x,z) → local {u,v} */
  const toLocal = (x, z) => {
    const dx = x - cx, dz = z - cz;
    return { u: dx * ux + dz * uz, v: dx * vx + dz * vz };
  };
  const heightAt = (u, v) => { const p = L(u, v); return terrain.getHeight(p.x, p.z); };

  // shoreline profile in the local frame: shore(u) = v where the water starts (Infinity inland)
  const shore = shoreProfile(terrain, world, L, site.shoreDist);
  mark('shore');
  const COAST_V = Math.round(clamp(shore.minV - 54, -220, 620));
  const CORE_V = COAST_V + ROWS[2];
  const HW_V = COAST_V + GRID_V0 - 300;             // trade route, well inland of the last grid row
  const IND_U0 = 190, IND_U1 = 720;                 // industry: downwind side, by the interchange
  const IND_V0 = HW_V + 96, IND_V1 = HW_V + 300;

  // ------------------------------------------------------------------ 1b. district plan
  // Blocks are addressed by (i, j) = (column gap, row gap) of the main grid. Some are held back from
  // zoning: civic blocks take a public building on one street front, park blocks are laid out whole, landmark
  // blocks are built by the demo itself, and one is zoned last so there is a live building site.
  // Place pubs near the wells that supply their kitchens.
  const CIVIC = new Map([
    ['4,1', 'well'], ['8,4', 'pub'], ['3,3', 'church'], ['9,2', 'guild'],
    ['1,5', 'granary'], ['6,5', 'well'], ['10,0', 'well'], ['2,1', 'pub'], ['7,3', 'watch'],
    ['5,6', 'guild'], ['11,4', 'granary'], ['0,2', 'watch'],
    ['1,0', 'customs'], ['10,6', 'well'],
  ]);
  // Reserve plots near the workshops and scattered outlying settlements.
  const UTIL = [
    { t: 'granary', u: IND_U1 - 40, v: IND_V0 + 34 },
    { t: 'granary', u: -310, v: COAST_V + GRID_V0 - 96 },
    { t: 'customs', u: IND_U0 - 130, v: IND_V0 + 18 },
    { t: 'customs', u: -300, v: HW_V + 150 },
    { t: 'hide', u: 470, v: HW_V + 58 },
    { t: 'watch', u: IND_U0 + 200, v: IND_V1 - 34 },
    { t: 'church', u: GRID_U0 - 300, v: COAST_V + ROWS[4] + 30 },
    { t: 'well', u: GRID_U0 - 170, v: COAST_V + ROWS[4] + 158 },
    { t: 'well', u: GRID_U1 + 190, v: COAST_V + ROWS[3] - 120 },
    // sailors want a pub near the boats, and the watch wants to be near the pub
    { t: 'pub', u: -250, v: COAST_V + ROWS[1] }, { t: 'pub', u: 130, v: COAST_V + ROWS[1] }, { t: 'pub', u: 420, v: COAST_V + ROWS[2] }, { t: 'pub', u: -60, v: COAST_V + ROWS[5] },
    { t: 'well', u: -210, v: COAST_V + ROWS[3] }, { t: 'watch', u: 250, v: COAST_V + ROWS[1] }, { t: 'church', u: -330, v: COAST_V + ROWS[2] },
  ];
  const PARKS = new Map([['8,2', 'market'], ['2,3', 'grove'], ['9,5', 'garden']]);
  const SITE_BLOCK = '2,2';   // zoned last -> visible construction
  // Signature silhouettes the buildings module cannot grow out of a 32 m lot.
  const LANDMARK = new Map([
    ['6,1', 'citadel'], ['5,2', 'gate'], ['7,2', 'watchtower'],
    ['4,2', 'townhall'], ['6,4', 'cathedral'], ['5,1', 'hulk'],
  ]);
  const colOf = (u) => { for (let i = 0; i < COLS.length - 1; i++) if (u >= COLS[i] && u < COLS[i + 1]) return i; return -1; };
  const rowOf = (v) => { const t = v - COAST_V; for (let j = 0; j < ROWS.length - 1; j++) if (t <= ROWS[j] && t > ROWS[j + 1]) return j; return -1; };
  const blockTypes = new Map();
  const blockType = (i, j) => {
    const key = `${i},${j}`;
    let t = blockTypes.get(key);
    if (t === undefined) {
      const u = (COLS[i] + COLS[i + 1]) / 2, v = COAST_V + (ROWS[j] + ROWS[j + 1]) / 2;
      t = zoneFor(u, v - CORE_V, world.rng.fork(0x51de + i * 977 + j * 31));
      if (CIVIC.has(key) && j < 4 && isHome(t)) t = (i + j) % 2 ? 'trade' : 'shop';   // trade gathers round a public building
      blockTypes.set(key, t);
    }
    return t;
  };
  // Yaw of the city frame in world space: demo geometry laid along local +u uses this rotation.
  const cityYaw = Math.atan2(-uz, ux);
  const gset = {
    L, toLocal, COLS, ROWS, COAST_V, CORE_V, HW_V, GRID_U0, GRID_U1, GRID_V0, DT,
    IND_U0, IND_U1, IND_V0, IND_V1, PARKS, CIVIC, LANDMARK, blockType, yaw: cityYaw, shore, site,
    ARENA_U: GRID_U0 - 150, ARENA_V: COAST_V + GRID_V0 - 165,
    OBS_U: GRID_U1 + 215, OBS_V: COAST_V + ROWS[5] + 40,
  };

  // ------------------------------------------------------------------ 1c. grade the blocks
  // Real cities grade their blocks; ours were letting the raw hillside run through them, which cost
  // lots (zoning drops steep cells, so a hilly seed produced half the population of a flat one) and
  // left grass berms and cut faces between the kerb and the buildings. Level each block to a
  // SMOOTHED version of its own ground height before the roads are built, so the streets become the
  // ramps between terraces and the blocks themselves are flat, buildable ground.
  const gradeBlocks = () => {
    if (!terrain.api || typeof terrain.api.conformPath !== 'function') return 0;
    const nI = COLS.length - 1, nJ = ROWS.length - 1;
    const H = new Float64Array(nI * nJ), wet = new Uint8Array(nI * nJ);
    const wl = terrain.waterLevel != null ? terrain.waterLevel : -Infinity;
    for (let i = 0; i < nI; i++) {
      for (let j = 0; j < nJ; j++) {
        const u0 = COLS[i], u1 = COLS[i + 1], v0 = COAST_V + ROWS[j + 1], v1 = COAST_V + ROWS[j];
        const hs = [];
        let nWet = 0, n = 0;
        for (let a = 0; a <= 2; a++) {
          for (let b = 0; b <= 2; b++) {
            const p = L(u0 + (u1 - u0) * (a / 2), v0 + (v1 - v0) * (b / 2));
            if (!world.inBounds(p.x, p.z)) { nWet++; n++; continue; }
            if (terrain.isWater && terrain.isWater(p.x, p.z)) nWet++;
            hs.push(terrain.getHeight(p.x, p.z));
            n++;
          }
        }
        hs.sort((a, b) => a - b);
        H[i * nJ + j] = hs.length ? hs[hs.length >> 1] : wl + 2;
        wet[i * nJ + j] = nWet > n * 0.34 ? 1 : 0;
      }
    }
    // smooth so neighbouring terraces step gently instead of forming walls
    for (let pass = 0; pass < 2; pass++) {
      const src = H.slice();
      for (let i = 0; i < nI; i++) {
        for (let j = 0; j < nJ; j++) {
          let sum = 0, w = 0;
          for (let di = -1; di <= 1; di++) {
            for (let dj = -1; dj <= 1; dj++) {
              const ii = i + di, jj = j + dj;
              if (ii < 0 || ii >= nI || jj < 0 || jj >= nJ) continue;
              const k = di === 0 && dj === 0 ? 3 : 1;
              sum += src[ii * nJ + jj] * k; w += k;
            }
          }
          H[i * nJ + j] = sum / w;
        }
      }
    }
    let graded = 0;
    for (let i = 0; i < nI; i++) {
      for (let j = 0; j < nJ; j++) {
        if (wet[i * nJ + j]) continue;
        const y = Math.max(H[i * nJ + j], wl + 1.4);
        const vc = COAST_V + (ROWS[j] + ROWS[j + 1]) / 2;
        const a = L(COLS[i] + 10, vc), b = L(COLS[i + 1] - 10, vc);
        terrain.api.conformPath([{ x: a.x, y, z: a.z }, { x: b.x, y, z: b.z }], DT - 30, 20);
        graded++;
      }
    }
    return graded;
  };
  let gradedBlocks = 0;
  try { gradedBlocks = gradeBlocks(); } catch (err) { console.error('[demo] block grading failed', err); }
  // the wood that stood here went into the houses: a town this size has cleared its own ground
  if (terrain.api && terrain.api.clearVegetationPolygon) terrain.api.clearVegetationPolygon([[GRID_U0, GRID_V0], [GRID_U1, GRID_V0], [GRID_U1, 0], [GRID_U0, 0]].map(([u, v]) => L(u, COAST_V + v)), 18);
  mark('grade');

  // ------------------------------------------------------------------ 2. street network
  const M = 48;   // keep road ends off the map border
  const inside = (p) => p.x > -world.half + M && p.x < world.half - M && p.z > -world.half + M && p.z < world.half - M;
  /** Build a polyline given in local (u,v); clipped to the longest run of in-bounds points. */
  const build = (pts, type, opts) => {
    try {
      const w3 = pts.map((p) => (p.u !== undefined ? L(p.u, p.v) : p));
      let bs = -1, bl = 0, s = -1;
      for (let i = 0; i <= w3.length; i++) {
        if (i < w3.length && inside(w3[i])) { if (s < 0) s = i; continue; }
        if (s >= 0 && i - s > bl) { bl = i - s; bs = s; }
        s = -1;
      }
      if (bl < 2) return null;
      return roads.build(w3.slice(bs, bs + bl), type, opts);
    } catch (err) { console.error('[demo] road build failed', err); return null; }
  };
  const bez = { curve: 'bezier' };

  try {
    // A winding inland trade route meets the market road at the town gate.
    build([{ u: -620, v: HW_V - 26 }, { u: -322, v: HW_V + 38 },
      { u: 0, v: HW_V }, { u: 168, v: HW_V + 4 }, { u: 480, v: HW_V - 34 },
      { u: 760, v: HW_V - 6 }], 'local', bez);
    build([{ u: 0, v: HW_V }, { u: 0, v: HW_V + 210 }], 'local');
    build([{ u: 0, v: HW_V + 210 }, { u: 0, v: COAST_V }], 'avenue');

    // --- the main grid ----------------------------------------------------------------
    for (let j = 0; j < ROWS.length; j++) {
      const v = COAST_V + ROWS[j];
      const type = AVENUE_ROWS.has(j) ? 'avenue' : 'local';
      const pad = AVENUE_ROWS.has(j) ? 108 : 0;   // avenues run past the grid into the outskirts
      build([{ u: GRID_U0 - pad, v }, { u: 0, v }, { u: GRID_U1 + pad, v }], type);
    }
    for (let i = 0; i < COLS.length; i++) {
      const u = COLS[i];
      if (AVENUE_COLS.has(u)) continue;                 // the spine is already built
      // outer columns stop short of the coast where the land narrows
      const vTop = COAST_V + (Math.abs(u) > 380 ? ROWS[1] : ROWS[0]);
      build([{ u, v: vTop }, { u, v: COAST_V + GRID_V0 }], 'local');
    }

    // --- coastal boulevard continues along the shore past the grid, curving with the bay
    const promW = [], boulE = [], boulW = [];
    for (let u = GRID_U0 - 108; u >= GRID_U0 - 430; u -= 108) boulW.push({ u, v: COAST_V - 8 - (GRID_U0 - 108 - u) * 0.06 });
    for (let u = GRID_U1 + 108; u <= GRID_U1 + 430; u += 108) boulE.push({ u, v: COAST_V - 8 - (u - GRID_U1 - 108) * 0.06 });
    if (boulW.length) build([{ u: GRID_U0 - 108, v: COAST_V }, ...boulW], 'avenue', bez);
    if (boulE.length) build([{ u: GRID_U1 + 108, v: COAST_V }, ...boulE], 'avenue', bez);

    // --- esplanade: an avenue that follows the real shoreline, so the strip between the straight
    // boulevard and the water becomes waterfront blocks instead of an empty lawn.
    const esplV = (u) => {
      const sv = shore.at(u);
      return Number.isFinite(sv) ? Math.min(sv - 48, COAST_V + 300) : NaN;
    };
    let espl = [];
    const flushEspl = () => { if (espl.length > 2) build(espl, 'avenue', bez); espl = []; };
    for (let u = GRID_U0 - 70; u <= GRID_U1 + 70; u += 64) {
      const ev = esplV(u);
      if (!Number.isFinite(ev) || ev < COAST_V + 76) { flushEspl(); continue; }
      espl.push({ u, v: ev });
    }
    flushEspl();
    // cross streets tying the boulevard to the esplanade → real waterfront blocks
    for (let u = GRID_U0 + DT; u <= GRID_U1; u += DT) {
      const ev = esplV(u);
      if (!Number.isFinite(ev) || ev < COAST_V + 76) continue;
      build([{ u, v: COAST_V }, { u, v: ev }], 'local');
    }

    // --- waterfront promenade: a pedestrian path right at the water's edge
    for (let u = GRID_U0 - 60; u <= GRID_U1 + 60; u += 44) {
      const sv = shore.at(u);
      if (!Number.isFinite(sv)) { if (promW.length > 3) { build(promW.slice(), 'path', bez); } promW.length = 0; continue; }
      promW.push({ u, v: Math.min(sv - 14, COAST_V + 330) });
    }
    if (promW.length > 3) build(promW, 'path', bez);
    // short links from the esplanade down to the promenade
    for (let u = GRID_U0 + 96; u <= GRID_U1; u += 3 * DT) {
      const sv = shore.at(u), ev = esplV(u);
      if (!Number.isFinite(sv) || !Number.isFinite(ev) || sv - ev < 26) continue;
      build([{ u, v: ev }, { u: u + 10, v: (ev + sv) * 0.5 }, { u, v: sv - 14 }], 'path', bez);
    }

    // --- suburban crescents: two curved loops on the inland-west side of the grid
    const subCU = GRID_U0 - 170, subCV = COAST_V + ROWS[4] - 20;
    for (const [rad, a0, a1] of [[152, -80, 96], [238, -68, 88]]) {
      const pts = [];
      for (let k = 0; k <= 9; k++) {
        const a = lerp(a0, a1, k / 9) * DEG2RAD;
        pts.push({ u: subCU + Math.sin(a) * rad, v: subCV + Math.cos(a) * rad });
      }
      build(pts, 'local', bez);
    }
    // radials tying the crescents to the grid + two cul-de-sac stubs
    for (const a of [-58, 0, 58]) {
      const r0 = 112, r1 = 288, ar = a * DEG2RAD;
      build([
        { u: subCU + Math.sin(ar) * r0, v: subCV + Math.cos(ar) * r0 },
        { u: subCU + Math.sin(ar) * r1, v: subCV + Math.cos(ar) * r1 },
      ], 'local');
    }
    build([{ u: GRID_U0, v: subCV + 96 }, { u: subCU + 120, v: subCV + 124 }], 'local', bez);
    build([{ u: GRID_U0, v: subCV - 130 }, { u: subCU + 118, v: subCV - 158 }], 'local', bez);

    // --- eastern hillside suburb: one crescent hooked onto the grid
    const eCU = GRID_U1 + 190, eCV = COAST_V + ROWS[3] + 30;
    const ePts = [];
    for (let k = 0; k <= 8; k++) {
      const a = lerp(112, 250, k / 8) * DEG2RAD;
      ePts.push({ u: eCU + Math.sin(a) * 176, v: eCV + Math.cos(a) * 176 });
    }
    build(ePts, 'local', bez);
    build([{ u: GRID_U1, v: eCV + 40 }, { u: eCU - 96, v: eCV + 86 }], 'local', bez);
    build([{ u: GRID_U1, v: eCV - 152 }, { u: eCU - 74, v: eCV - 178 }], 'local', bez);

    // --- workshops + freight link to the country lane
    build([{ u: IND_U0 - 190, v: IND_V1 + 40 }, { u: IND_U0 - 30, v: IND_V1 + 6 }, { u: IND_U1, v: IND_V1 - 10 }], 'avenue', bez);
    for (let u = IND_U0 - 30; u <= IND_U1; u += 112) build([{ u, v: IND_V1 + 6 }, { u: u + 14, v: IND_V0 }], 'local', bez);
    for (let v = IND_V0 + 96; v < IND_V1 - 30; v += 96) build([{ u: IND_U0 - 30, v }, { u: IND_U1, v }], 'local');
    build([{ u: 168, v: HW_V + 4 }, { u: 220, v: IND_V0 - 30 }, { u: IND_U0 - 30, v: IND_V0 }], 'local', bez);
    // spine → industry connector so coaches reach town
    build([{ u: 0, v: COAST_V + GRID_V0 }, { u: 180, v: COAST_V + GRID_V0 - 60 }, { u: IND_U0 - 30, v: IND_V1 + 6 }], 'avenue', bez);

    // --- a couple of country lanes so the city does not end at a hard rectangle
    build([{ u: GRID_U1 + 96, v: COAST_V + ROWS[6] }, { u: GRID_U1 + 260, v: COAST_V + ROWS[6] - 130 }, { u: GRID_U1 + 300, v: HW_V + 230 }], 'local', bez);

    roads.flush?.();
  } catch (err) {
    console.error('[demo] road network failed', err);
  }
  await frames(ctx, 3);
  mark('roads');

  // ------------------------------------------------------------------ 2b. landmarks
  // Sited and levelled BEFORE zoning, so their pads exist when lots are cut and the ground they
  // reserve is excluded from the land-use field.
  let landmarks = { spots: [], reserved: [] };
  let port = null;
  try {
    await gfxReady;
    landmarks = buildLandmarks(ctx, gfx, gset);
  } catch (err) {
    console.error('[demo] landmarks failed', err);
  }
  mark('landmarks');

  // ------------------------------------------------------------------ 2c. infrastructure
  try {
    port = buildHarbour(ctx, gfx, gset);

  } catch (err) {
    console.error('[demo] infrastructure failed', err);
  }
  mark('infra');

  // ------------------------------------------------------------------ 3. districts
  // Land use is a FIELD over the local frame, evaluated on the zoning module's own cells: walking
  // its cells (rather than painting world-axis rectangles) is the only way to cover a road grid that
  // is rotated against the world axes — a "cell centre inside my quad" test drops the kerb cell of
  // every other column, and a column whose kerb cell is unzoned is discarded whole.
  // Blocks are addressed by (i, j) = (column gap, row gap) of the main grid. A few are held back:
  // landmark and park blocks, and one that is zoned last so there is a live construction site. Public
  // buildings share their block: they take a plot on the street and the houses fill the rest.
  const zones = world.zones && world.zones.api;
  const buckets = new Map();  // zoneType -> [{cx,cz}]
  const push = (type, cell) => {
    let a = buckets.get(type);
    if (!a) buckets.set(type, (a = []));
    a.push(cell);
  };
  /** Land use at a point in the local frame; null = leave unzoned. */
  const landUse = (u, v) => {
    const i = colOf(u), j = rowOf(v);
    if (i >= 0 && j >= 0) {
      const key = `${i},${j}`;
      if (PARKS.has(key) || LANDMARK.has(key) || key === SITE_BLOCK) return null;
      return blockType(i, j);
    }
    for (const q of landmarks.reserved) { const du = u - q.u, dv2 = v - q.v; if (du * du + dv2 * dv2 < q.r * q.r) return null; }
    if (v < HW_V + 44) return null;                                  // country verges stay green
    if (u > IND_U0 - 150 && u < IND_U1 + 90 && v > IND_V0 - 70 && v < IND_V1 + 70) return u < (IND_U0 + IND_U1) / 2 ? 'craft' : 'curing';
    if (v > COAST_V) return Math.abs(u) < 200 ? 'shop' : 'lodging';
    // Outskirts: terraces close to the grid softening into detached houses further out. The patch
    // size matters more than the mix — zoning discards a whole frontage column whose kerb cell has a
    // different type from the cells behind it, so a fine-grained mix costs lots (and therefore
    // population) on any seed whose streets do not line up with the patch grid.
    const edge = Math.max(0, Math.max(Math.abs(u) - GRID_U1, (COAST_V + GRID_V0) - v));
    const r = world.rng.fork(0x9a17 + Math.round(u / 224) * 613 + Math.round(v / 224) * 17);
    if (r.chance(0.04)) return 'shop';
    return r.chance(edge < 200 ? 0.2 : edge < 380 ? 0.1 : 0.03) ? 'lodging' : 'cottage';
  };

  let siteCells = null;
  /** Walk every zoning cell in the map, classify it with the land-use field and paint it. */
  const paintZones = async () => {
    if (!zones || typeof zones.cellsInRect !== 'function') return;
    siteCells = [];
    buckets.clear();
    for (const c of zones.cellsInRect(-world.half, -world.half, world.half, world.half)) {
      const l = toLocal(c.x, c.z);
      const i = colOf(l.u), j = rowOf(l.v);
      if (i >= 0 && j >= 0 && `${i},${j}` === SITE_BLOCK) { siteCells.push(c); continue; }
      const t = landUse(l.u, l.v);
      if (t) push(t, c);
    }
    for (const [type, cells] of buckets) zones.paint(cells, type);
    // every plot that lies by the water goes to the boats: warehouses off the middle of town, fishermen beyond
    const quays = { wharf: [], fishing: [] };
    for (const lot of world.zones.lots) {
      if (!lot.cells.every((c) => zones.allows(c, 'wharf'))) continue;
      const u = Math.abs(toLocal(lot.x, lot.z).u);
      quays[u < 420 ? 'wharf' : 'fishing'].push(...lot.cells);
    }
    for (const type in quays) if (quays[type].length) zones.paint(quays[type], type);
    // How much work and how many homes a site yields differs from map to map. Match them: cottages in the middle of town
    // are let out by the room where hands are short, lodging houses at the edge become cottages where work is.
    const held = (home) => world.zones.lots.reduce((n, l) => n + (isHome(l.type) === home ? capacityOf(l.type, l.cells.length, 4) : 0), 0);
    const middle = (l) => { const p = toLocal(l.x, l.z); return Math.hypot(p.u, p.v - CORE_V); }, turn = [];
    let short = held(false) / 0.57 - held(true);
    const from = short > 0 ? 'cottage' : 'lodging', to = otherUse(from), side = Math.sign(short);
    for (const l of world.zones.lots.filter((q) => q.type === from).sort((a, b) => side * (middle(a) - middle(b)))) {
      if (short * side <= 0) break;
      short -= capacityOf(to, l.cells.length, 4) - capacityOf(from, l.cells.length, 4);
      turn.push(...l.cells);
    }
    if (turn.length) zones.paint(turn, to);
    await frames(ctx, 2);
  };
  try {
    await paintZones();
  } catch (err) {
    console.error('[demo] zoning failed', err);
  }
  mark('zoning');
  const lots = (world.zones.lots || []).length;

  // ------------------------------------------------------------------ 4. city services
  const svc = world.services && world.services.api;
  let placed = 0, refused = 0;
  /** Give a public building a plot on the street front nearest (u, v), or the next best one round about. */
  const tryPlace = (type, u, v, spread = 0) => {
    if (!svc || typeof svc.place !== 'function') return false;
    const N = spread ? 30 : 0;
    for (let k = 0; k <= N; k++) {
      const a = k * 2.399963, r = spread * 1.5 * Math.sqrt(k / Math.max(1, N));
      const c = L(u + Math.cos(a) * r, v + Math.sin(a) * r);
      if (!world.inBounds(c.x, c.z)) continue;
      if (svc.place(type, c.x, c.z, { free: true, silent: true })) { placed++; return true; }
    }
    refused++;
    if (config.debug) console.warn(`[demo] service ${type} refused: ${svc.lastError}`);
    return false;
  };
  try {
    if (svc) {
      for (const [key, type] of CIVIC) {
        const [i, j] = key.split(',').map(Number);
        tryPlace(type, (COLS[i] + COLS[i + 1]) / 2, COAST_V + ROWS[j] - 26, 40);   // mid-block, facing the seaward street
      }
      for (const q of UTIL) tryPlace(q.t, q.u, q.v, 90);
      await frames(ctx, 2);
    }
  } catch (err) {
    console.error('[demo] services failed', err);
  }
  roads.clearBeds?.();          // the landmarks' pads blend out over the streets round them
  mark('services');

  // ------------------------------------------------------------------ 4b. parks
  // Laid out through the same calls the player's tool makes, before the houses grow round them.
  const parks = world.parks && world.parks.api;
  let green = 0;
  try {
    if (parks) {
      const free = { free: true, silent: true };
      const lay = (shape, style) => { const p = parks.create(shape, style, free); if (p) green++; else if (config.debug) console.warn(`[demo] ${style} refused: ${parks.lastError}`); return !!p; };
      for (const [key, style] of PARKS) {
        const [i, j] = key.split(',').map(Number), c = L((COLS[i] + COLS[i + 1]) / 2, COAST_V + (ROWS[j] + ROWS[j + 1]) / 2);
        // the block if streets close it on every side, else its own half of a double one
        lay({ x: c.x, z: c.z }, style) || lay({ a: L(COLS[i], COAST_V + ROWS[j]), b: L(COLS[i + 1], COAST_V + ROWS[j + 1]) }, style);
      }
      // guns on the point where the boulevard leaves the grid, and a common among the crescents
      let armed = false;
      for (const [u, v, w, d, style] of [[GRID_U1 + 30, COAST_V + 46, 64, 44, 'battery'], [GRID_U0 - 40, COAST_V + 46, 56, 44, 'battery'], [GRID_U0 - 170, COAST_V + ROWS[4] + 26, 70, 60, 'grove'], [GRID_U1 + 190, COAST_V + ROWS[3] + 30, 80, 60, 'grove']]) {
        if (style === 'battery' && armed) continue;                          // one is enough
        if (lay({ a: L(u - w / 2, v - d / 2), b: L(u + w / 2, v + d / 2) }, style) && style === 'battery') armed = true;
      }
      await frames(ctx, 1);
    }
  } catch (err) {
    console.error('[demo] parks failed', err);
  }
  mark('parks');

  // ------------------------------------------------------------------ 4c. fields
  // Outside the plots, along streets that are there already, on the best soil the site has to offer.
  const farms = world.farms && world.farms.api;
  let sown = 0;
  try {
    if (farms) {
      const spots = [], W = 118, D = 96, taken = (x, z) => world.land.at(x, z) || (world.zones.api.lotAt && world.zones.api.lotAt(x, z));
      for (const seg of world.roads.segments.values()) {
        const pts = seg.points, step = Math.max(1, Math.round(pts.length / Math.max(1, Math.round(seg.length / 60))));
        for (let i = Math.floor(step / 2); i < pts.length - 1; i += step) for (const side of [-1, 1]) {
          const p = pts[i], q = pts[i + 1], l = Math.hypot(q.x - p.x, q.z - p.z) || 1, tx = (q.x - p.x) / l, tz = (q.z - p.z) / l, nx = -tz * side, nz = tx * side, off = seg.width / 2 + 4;
          const at = (a, b) => ({ x: p.x + tx * a + nx * (off + b), z: p.z + tz * a + nz * (off + b) });
          let soil = 0, n = 0, free = true;
          for (let a = -2; a <= 2 && free; a++) for (let b = 0; b <= 4 && free; b++) { const c = at(a * W / 4.4, 6 + b * (D - 12) / 4); free = !taken(c.x, c.z); soil += farms.soilAt(c.x, c.z); n++; }
          if (free && soil / n > 0.24) spots.push({ a: at(-W / 2, 0), b: at(W / 2, D), c: at(0, D / 2), soil: soil / n });
        }
      }
      spots.sort((p, q) => q.soil - p.soil || p.c.x - q.c.x);
      const laid = [];
      for (const s of spots) {
        if (laid.length >= 8) break;
        if (laid.some((o) => Math.hypot(o.c.x - s.c.x, o.c.z - s.c.z) < 104)) continue;
        const plan = farms.survey(s, 'crops', { free: true });
        if (!plan.ok || !plan.reached || plan.joins || plan.area < W * D * 0.6) continue;
        if (farms.create(s, laid.length % 3 === 1 ? 'tobacco' : 'crops', { free: true, silent: true })) laid.push(s);
      }
      sown = laid.length;
      await frames(ctx, 1);
    }
  } catch (err) {
    console.error('[demo] fields failed', err);
  }
  mark('fields');

  // ------------------------------------------------------------------ 4d. woodcutting and quarries
  // Where a street that is there already comes near thick woods or bare rock, and nobody lives.
  try {
    const near = (W, D, back, good, least) => {
      const spots = [], taken = (x, z) => world.land.at(x, z) || (world.zones.api.lotAt && world.zones.api.lotAt(x, z));
      for (const seg of world.roads.segments.values()) {
        const pts = seg.points, step = Math.max(1, Math.round(pts.length / Math.max(1, Math.round(seg.length / 45))));
        for (let i = Math.floor(step / 2); i < pts.length - 1; i += step) for (const side of [-1, 1]) for (const off of back) {
          const p = pts[i], q = pts[i + 1], l = Math.hypot(q.x - p.x, q.z - p.z) || 1, tx = (q.x - p.x) / l, tz = (q.z - p.z) / l, nx = -tz * side, nz = tx * side, o = seg.width / 2 + off;
          const at = (a, b) => ({ x: p.x + tx * a + nx * (o + b), z: p.z + tz * a + nz * (o + b) });
          let sum = 0, n = 0;
          for (let a = -2; a <= 2; a++) for (let b = 0; b <= 3; b++) { const c = at(a * W / 4.4, 5 + b * (D - 10) / 3); n++; if (!taken(c.x, c.z)) sum += good(c.x, c.z); }
          if (sum / n > least) spots.push({ a: at(-W / 2, 0), b: at(W / 2, D), c: at(0, D / 2), v: sum / n });
        }
      }
      return spots.sort((p, q) => q.v - p.v || p.c.x - q.c.x);
    };
    const open = (api, spots, uses, apart) => {
      const laid = [];
      for (const s of spots) {
        if (laid.length >= uses.length) break;
        if (laid.some((o) => Math.hypot(o.x - s.c.x, o.z - s.c.z) < apart)) continue;
        const use = uses[laid.length], plan = api.survey(s, use, { free: true });
        if (plan.ok && plan.reached && !plan.joins && plan.area > 2600 && api.create(s, use, { free: true, silent: true })) laid.push(s.c);
      }
    };
    const { woods, quarries } = world, off = [4, 16, 30];
    if (woods.api) open(woods.api, near(104, 84, off, woods.api.thickAt, 0.45), ['timber', 'dyewood', 'timber'], 170);
    if (quarries.api) open(quarries.api, near(84, 70, [6, 24, 45], quarries.api.oreAt, 0.2), ['ore'], 200);
    if (quarries.api) open(quarries.api, near(84, 70, [6, 24, 45], quarries.api.rockAt, 0.4), ['stone'], 200);
    await frames(ctx, 1);
  } catch (err) {
    console.error('[demo] woods and quarries failed', err);
  }
  mark('works');
  // a town built in an afternoon does not wait for ships
  if (world.economy.stock) Object.assign(world.economy.stock, { timber: 1e6, stone: 1e6 });

  // ------------------------------------------------------------------ 5. grow the city
  const buildings = world.buildings && world.buildings.api;
  try {
    if (lots && buildings && typeof buildings.fastForward === 'function') {
      buildings.fastForward(60 * 60 * 24 * 60); await frames(ctx, 1);
    }
  } catch (err) {
    console.error('[demo] buildings failed', err);
  }
  mark('grow');

  // ------------------------------------------------------------------ 5b. district ground
  // Dense blocks get paved courts and market stalls. Suburbs keep their gardens.
  let ground = null;
  try {
    await gfxReady;
    ground = buildDistrictGround(ctx, gfx, gset);
  } catch (err) {
    console.error('[demo] district ground failed', err);
  }
  mark('ground');

  // ------------------------------------------------------------------ 6. populate
  // Buildings exist but nobody has moved in yet (residents arrive per game hour), so run the
  // economy forward. The clock hour is restored afterwards: `?time=` must still hold.
  try {
    const sim = ctx.modules.simulation && ctx.modules.simulation.api;
    if (sim && typeof sim.fastForward === 'function') {
      for (const z of ZONE_IDS) sim.setTax?.(z, 0.085);
      // The fast-forward ages the city by roughly a year, which walks the calendar into late
      // November — where the sun never climbs past 20 deg and 17:00 is already night. LOOK_TARGET's
      // measured sun band (22-34 deg elevation at hour 15.6-16.6) assumes the start date, so put the
      // calendar back where it was and keep the beauty hours meaningful.
      const t0date = {
        hour: world.time.hour, minute: world.time.minute, day: world.time.day, weekday: world.time.weekday,
        month: world.time.month, year: world.time.year, totalDays: world.time.totalDays,
      };
      const hour = t0date.hour;
      // Residential CAPACITY is what the population converges to, and it depends on how much of the
      // grid the terrain let us zone — which varies by seed. Top the levels up between passes so
      // every seed becomes a town of a few thousand instead of only the friendly ones.
      const capacity = () => {
        let cap = 0;
        for (const b of world.buildings.list) if (isHome(b.type)) cap += b.residents || 0;
        return cap;
      };
      const topUp = (want) => {
        let cap = capacity();
        if (cap >= want) return cap;
        const list = world.buildings.list
          .filter((b) => isHome(b.type) && b.level < 5)
          .sort((a, x) => (x.residents || 0) - (a.residents || 0) || a.id - x.id);
        for (const b of list) {
          if (cap >= want) break;
          const before = b.residents || 0;
          const nb = buildings.setLevel?.(b.id, Math.min(5, b.level + 1));
          if (nb) cap += (nb.residents || 0) - before;
        }
        return cap;
      };
      // Capacity first, then let the whole fast-forward fill it: occupancy converges slowly, so a
      // late top-up buys height but no citizens.
      const cap0 = capacity();
      const cap1 = topUp(5200);
      phase.cap = `${Math.round(cap0)}->${Math.round(cap1)}`;
      for (let pass = 0; pass < 2; pass++) {
        sim.fastForward(60 * 60 * 24 * 7 * 17);       // seventeen game weeks
        await frames(ctx, 1);
        buildings?.fastForward?.(60 * 60 * 24 * 30);  // demand moved on — let lots catch up / level up
        await frames(ctx, 1);
      }
      // Still short? That is a seed whose site yielded far fewer lots (a broken shoreline halves the
      // count). Occupancy, not capacity, is the brake there: cut taxes so happiness and the move-in
      // rate recover, add height, and give it more weeks.
      if (world.economy.population < 3600) {
        for (const z of ZONE_IDS) sim.setTax?.(z, 0.055);
      }
      for (let extra = 0; extra < 2 && world.economy.population < 3600; extra++) {
        topUp(5200 + extra * 1300);
        sim.fastForward(60 * 60 * 24 * 7 * 12);
        await frames(ctx, 1);
        buildings?.fastForward?.(60 * 60 * 24 * 30);
        await frames(ctx, 1);
      }
      // a year of tobacco has worn its fields right out; somebody has been resting them
      for (const f of (farms && farms.list) || []) f.worn = Math.min(f.worn, 0.3);
      // and the woodcutters are some way in
      (world.woods.list || []).forEach((w, i) => { w.stand = [0.62, 0.74, 0.55][i % 3]; });
      (world.quarries.list || []).forEach((q) => { q.vein = 0.7; });                    // the town grew on it for weeks
      Object.assign(world.time, t0date);
      events.emit('time:set', hour);
      // the block held back: zoned last so its lots are still scaffolding
      if (siteCells && zones && buildings) {
        zones.paint(siteCells, 'lodging');
        for (const l of world.zones.lots) if (l.buildingId == null && l.type === 'lodging') buildings.spawn(l, { level: 2 });
        buildings.fastForward(60 * 60);
      }
      await frames(ctx, 1);
    }
  } catch (err) {
    console.error('[demo] simulation fast-forward failed', err);
  }
  if (world.economy.stock) Object.assign(world.economy.stock, { timber: 460, stone: 190 });
  mark('economy');

  // ------------------------------------------------------------------ 7. traffic + props
  try {
    world.props.api?.refresh?.();
    // a town whose streets stand empty at noon looks abandoned: run the roads full.
    world.traffic.api?.setDensity?.(2);
    world.traffic.api?.spawnBurst?.(420);
  } catch (err) {
    console.error('[demo] traffic failed', err);
  }
  await frames(ctx, 2);
  mark('traffic');

  world.time.speed = speed0; world.time.paused = paused0;
  events.emit('time:speed', speed0);
  unmute();

  // ------------------------------------------------------------------ 8. camera presets
  // Frame the district presets on what actually got built rather than on where it was planned:
  // the terrain decides which suburb crescent or row of workshops survived.
  const cluster = (types, bin = 130, pref = null) => {
    const bins = new Map();
    for (const b of world.buildings.list) {
      if (!types.includes(b.type)) continue;
      const l = toLocal(b.x, b.z);
      const k = `${Math.round(l.u / bin)},${Math.round(l.v / bin)}`;
      let e = bins.get(k);
      if (!e) bins.set(k, (e = { n: 0, u: 0, v: 0 }));
      e.n++; e.u += l.u; e.v += l.v;
    }
    let best = null, bestScore = -Infinity;
    for (const e of bins.values()) {
      const u = e.u / e.n, v = e.v / e.n;
      const sc = e.n - (pref ? Math.hypot(u - pref.u, v - pref.v) / 260 : 0);
      if (sc > bestScore) { bestScore = sc; best = { u, v, n: e.n }; }
    }
    return best;
  };
  const subSpot = cluster(['cottage'], 150, { u: GRID_U0 - 170, v: COAST_V + ROWS[4] }) || { u: GRID_U0 - 170, v: COAST_V + ROWS[4] };
  const indSpot = cluster(['craft', 'curing'], 150) || { u: (IND_U0 + IND_U1) / 2, v: (IND_V0 + IND_V1) / 2 };
  // A hilltop neighbourhood seen across its back gardens is half empty grass; put the camera on the
  // crescent itself, looking along the kerb line towards town, so the street fills the frame.
  let subView = null;
  try {
    const p = L(subSpot.u, subSpot.v), core = L(0, CORE_V);
    const hit = roads.nearest(p.x, p.z, 140);
    if (hit && hit.point && hit.tangent) {
      let tx = hit.tangent.x, tz = hit.tangent.z;
      if (tx * (core.x - hit.point.x) + tz * (core.z - hit.point.z) < 0) { tx = -tx; tz = -tz; }
      subView = { target: { x: hit.point.x, y: hit.point.y, z: hit.point.z }, yaw: Math.atan2(-tx, -tz) };
    }
  } catch (err) { void err; }
  registerPresets(ctx, {
    ...gset, heightAt, subU: subSpot.u, subV: subSpot.v, indU: indSpot.u, indV: indSpot.v, subView,
    landmarks: landmarks.spots, port,
  });

  const bstats = buildings?.stats?.() || {};
  console.info(`[demo] coastal city @(${cx.toFixed(0)}, ${cz.toFixed(0)}) shore ${Math.round(site.shoreDist)} m — ` +
    `${world.roads.segments.size} segments, ${lots} lots, ${world.buildings.list.length} buildings ` +
    `(${bstats.construction || 0} building), ${placed} services${refused ? ` (${refused} refused)` : ''}, ${green} parks, ` +
    `pop ${world.economy.population}, ${gradedBlocks} graded, ${landmarks.spots.length} landmarks, ${port?.ships.length || 0} ships, ` +
    `ground ${ground ? ground.cells + " cells/" + ground.meshes + " meshes" : "-"} in ${Math.round(performance.now() - t0)} ms ` + JSON.stringify(phase));
}

// ------------------------------------------------------------------------------------------------
// zoning mix

/** Land use as a function of position relative to the downtown core (u across, dv inland/seaward). */
function zoneFor(u, dv, rng) {
  const r = Math.hypot(u * 0.80, dv * 1.06);
  const pick = (...mix) => { let x = rng(); for (const [use, share] of mix) if ((x -= share) < 0) return use; return mix[0][0]; };
  if (r < 150) return pick(['trade', 0.7], ['shop', 0.3]);                                            // merchants round the square
  if (r < 285) return pick(['lodging', 0.45], ['trade', 0.4], ['shop', 0.15]);
  if (r < 430) return pick(['cottage', 0.55], ['lodging', 0.37], ['shop', 0.08]);
  if (r < 560) return pick(['cottage', 0.7], ['lodging', 0.18], ['craft', 0.12]);
  return pick(['cottage', 0.87], ['lodging', 0.08], ['shop', 0.05]);                                    // the edge of town
}


// ------------------------------------------------------------------------------------------------
// helpers

/** Wait for `n` rendered frames so modules can process the events we just emitted. */
function frames(ctx, n) {
  const engine = ctx.engine;
  return new Promise((resolve) => {
    const start = engine.frame;
    const step = () => (engine.frame - start >= n ? resolve() : requestAnimationFrame(step));
    step();
  });
}

/**
 * Pick the town site: flat, dry, inside the map, and with a coastline 250–700 m away so the city
 * gets a real waterfront. Returns the centre plus a local frame whose +v axis points out to sea and
 * whose +u axis runs along the (least-squares fitted) shoreline.
 */
function pickSite(terrain, world) {
  const fallback = { cx: 0, cz: 0, ux: 1, uz: 0, vx: 0, vz: 1, shoreDist: 600 };
  if (!terrain || !terrain.ready) return fallback;
  const R = Math.min(700, world.half * 0.70);
  let best = -Infinity, bestSite = null;
  for (let x = -R; x <= R; x += 104) {
    for (let z = -R; z <= R; z += 104) {
      const s = scoreSite(terrain, world, x, z);
      if (s && s.score > best) { best = s.score; bestSite = s; }
    }
  }
  if (!bestSite) return fallback;
  // local refinement
  for (let x = bestSite.cx - 78; x <= bestSite.cx + 78; x += 39) {
    for (let z = bestSite.cz - 78; z <= bestSite.cz + 78; z += 39) {
      const s = scoreSite(terrain, world, x, z);
      if (s && s.score > best) { best = s.score; bestSite = s; }
    }
  }
  return bestSite;
}

function scoreSite(terrain, world, x, z) {
  if (!world.inBounds(x, z)) return null;
  const nw = nearestWater(terrain, world, x, z, 1150, 40);
  let vx, vz, shoreDist;
  if (nw) { vx = nw.dx; vz = nw.dz; shoreDist = nw.dist; } else { vx = 0; vz = 1; shoreDist = 1400; }
  // level the frame against the local shoreline so the coast runs along +u
  if (nw) {
    const ux0 = vz, uz0 = -vx;
    let n = 0, su = 0, sd = 0, suu = 0, sud = 0;
    for (let u = -420; u <= 420; u += 84) {
      const ox = x + ux0 * u, oz = z + uz0 * u;
      const d = marchToWater(terrain, world, ox, oz, vx, vz, 1150, 24);
      if (d == null) continue;
      n++; su += u; sd += d; suu += u * u; sud += u * d;
    }
    if (n >= 4) {
      const den = n * suu - su * su;
      const slope = Math.abs(den) > 1e-6 ? (n * sud - su * sd) / den : 0;
      const a = Math.atan(clamp(slope, -1.2, 1.2));
      const c = Math.cos(a), s = Math.sin(a);
      const nvx = vx * c - vz * s, nvz = vx * s + vz * c;
      vx = nvx; vz = nvz;
      shoreDist = (sd / n) * Math.cos(a);
    }
  }
  const len = Math.hypot(vx, vz) || 1; vx /= len; vz /= len;
  const ux = vz, uz = -vx;

  // Sample the whole city footprint in the local frame. What actually decides the population is how
  // much of it zoning can turn into lots, so score BUILDABLE area directly (in bounds, dry, gentle)
  // rather than a blend of roughness and wetness — those two traded one seed for another.
  let rough = 0, wet = 0, oob = 0, n = 0, wsum = 0, good = 0;
  const vTop = Math.min(shoreDist - 60, 620);
  for (let u = -820; u <= 820; u += 100) {
    for (let v = -1080; v <= vTop; v += 100) {
      const px = x + ux * u + vx * v, pz = z + uz * u + vz * v;
      // the dense core matters most
      const w = (Math.abs(u) < 560 && v > -740 && v < vTop) ? 2.4 : 1;
      n++; wsum += w;
      if (!world.inBounds(px, pz)) { oob++; continue; }
      const h = terrain.getHeight(px, pz);
      const dh = Math.abs(terrain.getHeight(px + 34, pz) - h) + Math.abs(terrain.getHeight(px, pz + 34) - h);
      rough += dh * w;
      const isWet = terrain.isWater && terrain.isWater(px, pz);
      if (isWet) { wet += w; continue; }
      if (dh < 2.6) good += w;
    }
  }
  const shorePref = shoreDist > 1200 ? -70 : -Math.abs(shoreDist - 430) * 0.055;
  // Out-of-bounds is the expensive one: `build()` silently clips a road run that leaves the map, so a
  // site near the edge loses whole districts and leaves a village where a port was meant to be (seeds 1,
  // 12 and 42 all went that way). Weight it an order of magnitude above roughness.
  const score = -(rough / n) * 3.4 - (wet / n) * 900 - (oob / n) * 2600 + shorePref - Math.hypot(x, z) / 1400;
  void good; void wsum;
  return { cx: x, cz: z, ux, uz, vx, vz, shoreDist, score };
}

function marchToWater(terrain, world, x, z, dx, dz, maxR, step) {
  if (!terrain.isWater) return null;
  for (let r = step; r <= maxR; r += step) {
    const px = x + dx * r, pz = z + dz * r;
    if (!world.inBounds(px, pz)) return null;
    if (terrain.isWater(px, pz)) return r;
  }
  return null;
}

function nearestWater(terrain, world, x, z, maxR, step) {
  if (!terrain.isWater) return null;
  let best = Infinity, bdx = 0, bdz = 0;
  for (let a = 0; a < 32; a++) {
    const th = (a / 32) * Math.PI * 2, dx = Math.cos(th), dz = Math.sin(th);
    const d = marchToWater(terrain, world, x, z, dx, dz, maxR, step);
    if (d != null && d < best) { best = d; bdx = dx; bdz = dz; }
  }
  return best === Infinity ? null : { dist: best, dx: bdx, dz: bdz };
}

/**
 * Shoreline in the local frame: `at(u)` → the v where water starts (Infinity if the ray never hits
 * water inside the map). Smoothed so the promenade is a graceful curve rather than a saw.
 */
function shoreProfile(terrain, world, L, shoreDist) {
  const U0 = -1000, U1 = 1000, STEP = 25;
  const n = Math.round((U1 - U0) / STEP) + 1;
  const raw = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const u = U0 + i * STEP;
    let hit = Infinity;
    for (let v = Math.max(60, shoreDist - 420); v <= shoreDist + 620; v += 10) {
      const p = L(u, v);
      if (!world.inBounds(p.x, p.z)) break;
      if (terrain.isWater && terrain.isWater(p.x, p.z)) { hit = v; break; }
    }
    raw[i] = hit;
  }
  // 5-tap smoothing over finite samples
  const sm = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    let s = 0, w = 0;
    for (let k = -2; k <= 2; k++) {
      const j = i + k;
      if (j < 0 || j >= n || !Number.isFinite(raw[j])) continue;
      const wk = 1 / (1 + Math.abs(k));
      s += raw[j] * wk; w += wk;
    }
    if (w > 0 && Number.isFinite(raw[i])) sm[i] = s / w;
  }
  let minV = Infinity;
  for (let i = 0; i < n; i++) {
    const u = U0 + i * STEP;
    if (u < -560 || u > 560) continue;
    if (Number.isFinite(sm[i])) minV = Math.min(minV, sm[i]);
  }
  if (!Number.isFinite(minV)) minV = Number.isFinite(shoreDist) ? shoreDist : 600;
  return {
    minV,
    at(u) {
      const f = (u - U0) / STEP;
      const i = Math.round(f);
      if (i < 0 || i >= n) return Infinity;
      return sm[i];
    },
  };
}
