/**
 * What the land is good for: soil, woods and stone at any spot, and what a whole neighbourhood offers.
 *
 * Pure functions of the seed (Heightmap + GroundControl), so the start screen can show the same land the
 * game will be played on without building it. Nothing here changes when the player builds.
 *
 *   landOf(seed)                      the land of a seed, before (or without) building its map
 *   makeLand(hm, ground)              the same for a map that is there already →
 *     soil(x, z)    0..1  how well a field does: flat, low ground within reach of fresh water is best
 *     woods(x, z)   0..1  how thickly it was wooded when the settlers came
 *     stone(x, z)   0..1  bare rock at or near the surface
 *     ore(x, z)     0..1  copper in that rock: a vein or two on some maps, none on the others
 *     survey(x, z)  { dry, room, soil, woods, stone, sea, quay, copper } for the ground within SURVEY metres:
 *                   shares of the dry land, metres to the sea, to water a ship's boat can reach and to the nearest copper
 *     veins()       where the copper is: [{ x, z, r }]
 *     coast(x)      the z where the open sea begins, before the coves
 *     landings()    the places worth landing at, best first (see findLandings)
 */
import { SimplexNoise } from '../../shared/noise.js';
import { clamp01, smoothstep } from '../../shared/math.js';
import { makeRng, hash2 } from '../../shared/random.js';
import { Heightmap, CoarseGrid } from './Heightmap.js';
import { makeGroundControl } from './GroundControl.js';

/** Radius of a survey, in metres: what a young town has within a short walk. */
export const SURVEY = 300;
/** Soil from here up counts as river soil on the charts and in a survey. */
export const GOOD_SOIL = 0.6;
/** Ground poorer than this is not worth the plough: fields leave it out. */
export const POOR_SOIL = 0.12;
const FRESH = [70, 330];         // metres from the bank: soil is best up to the first, plain from the second
const SALT = [-60, -240];        // metres inland of the coast over which the river turns from salt to fresh
const PLAIN = 0.34;              // what flat, dry ground away from fresh water yields

/**
 * Heights are kept on an 8 m grid of their own: levelling a plot later on does not change its soil, and the start
 * screen, which has no map yet, comes to exactly the same answers as the game.
 */
const GRID = 8, MARGIN = 16;

export function landOf(seed, size = 2048) {
  const hm = new Heightmap({ size, spacing: 2, seed: seed >>> 0 });
  return makeLand(hm, makeGroundControl(hm, seed >>> 0), (x, z) => hm.sampleGen(x, z, 0));
}

export function makeLand(hm, ground, heightAt = (x, z) => hm.getHeight(x, z)) {
  const half = hm.size / 2, wl = hm.waterLevel || 0, patchy = new SimplexNoise(hm.seed * 7 + 61);
  const rim = half + MARGIN, inMap = (v) => Math.max(-half, Math.min(half, v));
  const found = new CoarseGrid(GRID, rim).fill((x, z) => heightAt(inMap(x), inMap(z))), height = (x, z) => found.getHeight(x, z);
  const slopeAt = ((x, z) => { const e = 6, gx = (height(x + e, z) - height(x - e, z)) / (2 * e), gz = (height(x, z + e) - height(x, z - e)) / (2 * e); return 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz); });

  const soilOf = (x, z, h, s) => {
    const up = h - wl;
    if (up < 0.9) return 0;
    const inland = z - hm.coastZ(x), bank = hm.riverDistance(x, z) - hm.riverHalfWidth(z);
    const fresh = smoothstep(FRESH[1], FRESH[0], bank) * smoothstep(SALT[0], SALT[1], inland) * smoothstep(24, 12, up);
    const flat = smoothstep(0.022, 0.006, s), beach = smoothstep(-30, -75, inland) * smoothstep(0.9, 2.0, up);
    const luck = 0.12 * patchy.fbm2D(x / 170, z / 170, 2);
    return clamp01((PLAIN + (1 - PLAIN) * fresh + luck) * flat * beach * smoothstep(70, 34, up));
  };
  const stoneOf = (x, z, h, s) => {
    const up = h - wl;
    if (up < 1) return 0;
    const crag = hm.relief(x, z, 1).ridge;
    return clamp01(Math.max(smoothstep(0.045, 0.11, s), smoothstep(70, 112, up) * 0.9, smoothstep(0.62, 0.85, crag) * smoothstep(18, 40, up) * smoothstep(0.012, 0.04, s)));
  };
  const at = (fn) => (x, z) => fn(x, z, height(x, z), slopeAt(x, z));
  const soil = at(soilOf), stone = at(stoneOf);
  const woods = (x, z) => { const h = height(x, z); return h - wl < 1.6 ? 0 : ground.forestMask(x, z, h, slopeAt(x, z)); };
  /** Metres to the sea or to a river wide enough for a boat, along the straight line. */
  const quay = (x, z) => Math.max(0, Math.min(hm.coastZ(x) - z, hm.riverDistance(x, z) - hm.riverHalfWidth(z)));

  function survey(x, z, r = SURVEY, step = 40) {
    let all = 0, dry = 0, room = 0, good = 0, wood = 0, rock = 0;
    for (let dz = -r; dz <= r; dz += step) for (let dx = -r; dx <= r; dx += step) {
      if (dx * dx + dz * dz > r * r) continue;
      const px = x + dx, pz = z + dz;
      all++;
      if (Math.abs(px) > half || Math.abs(pz) > half) continue;
      const h = height(px, pz);
      if (h - wl < 0.9) continue;
      const s = slopeAt(px, pz);
      dry++;
      if (s < 0.02) room++;
      if (soilOf(px, pz, h, s) >= GOOD_SOIL) good++;
      if (ground.forestMask(px, pz, h, s) > 0.45) wood++;
      if (stoneOf(px, pz, h, s) > 0.4) rock++;
    }
    const n = Math.max(1, dry), near = veins().reduce((d, v) => Math.min(d, Math.hypot(v.x - x, v.z - z)), Infinity);
    return { dry: dry / all, room: room / Math.max(1, all), soil: good / n, woods: wood / n, stone: rock / n, sea: Math.max(0, hm.coastZ(x) - z), quay: quay(x, z), copper: near };
  }

  let copper = null;
  const veins = () => (copper = copper || findVeins({ seed: hm.seed, half, stone, slope: slopeAt, dry: (x, z) => height(x, z) - wl > 0.9 }));
  const ore = (x, z) => {
    let best = 0;
    for (const v of veins()) { const d = Math.hypot(x - v.x, z - v.z) / v.r; if (d < 1.25) best = Math.max(best, smoothstep(1.1, 0.35, d + 0.3 * patchy.fbm2D(x / 30 + 9, z / 30 - 5, 2))); }
    return best > 0 && stone(x, z) >= 0.3 ? best : 0;
  };

  const land = { seed: hm.seed, soil, woods, stone, ore, veins, quay, coast: (x) => hm.coastZ(x), survey, half, waterLevel: wl, height, slope: slopeAt, dry: (x, z) => height(x, z) - wl > 0.9 };
  let flags = null;
  land.landings = () => (flags = flags || findLandings(land));
  return land;
}

const VEINS = [0.42, 0.85];      // below the first: no copper on this map; above the second: two veins
/**
 * Where the copper is. A vein lies in the rock, but where a cart can get to it: near ground a street can climb.
 */
function findVeins({ seed, half, stone, slope, dry }) {
  const rng = makeRng(hash2(seed, 2903)), luck = rng(), out = [], R = half * 0.86;
  for (let want = luck < VEINS[0] ? 0 : luck < VEINS[1] ? 1 : 2; want > 0; want--) {
    let best = null, top = 0;
    for (let n = 0; n < 260; n++) {
      const x = (rng() * 2 - 1) * R, z = (rng() * 2 - 1) * R;
      if (stone(x, z) < 0.6 || out.some((v) => Math.hypot(v.x - x, v.z - z) < 600)) continue;
      let rock = 0, way = 0;
      for (let k = 0; k < 12; k++) {
        const a = k / 12 * Math.PI * 2, sx = Math.sin(a), cz = Math.cos(a);
        if (stone(x + sx * 34, z + cz * 34) >= 0.4) rock++;
        if (dry(x + sx * 85, z + cz * 85) && slope(x + sx * 85, z + cz * 85) < 0.014) way++;
      }
      const v = Math.min(rock, 9) / 9 * Math.min(way, 3) / 3 * (0.8 + 0.2 * rng());
      if (v > top) { top = v; best = { x, z, r: 46 + 26 * rng() }; }
    }
    if (best && top > 0.4) out.push(best);
  }
  return out;
}

/** What a place is called and why one would land there, by what it has most of. `of` is 1 for a fine example, `least` the minimum. */
const CHARACTER = [
  { id: 'soil', name: 'River Meadows', says: 'Rich soil by fresh water. Fields could feed a town here, if houses do not take the ground first.', of: (s) => s.soil / 0.42, least: 0.85 },
  { id: 'woods', name: 'Timber Shore', says: 'Woods on every side. The ground has to be cleared as the town grows.', of: (s) => s.woods / 0.48, least: 0.75 },
  { id: 'stone', name: 'Stony Point', says: 'Rock close by and hills to look out from, but not much level ground.', of: (s) => s.stone / 0.32, least: 0.75 },
  { id: 'strand', name: 'Open Strand', says: 'Wide level ground by the sea. Easy to build on, with little to farm: food will have to come by boat.', of: (s) => (s.sea < 260 && s.soil < 0.2 ? s.room / 0.72 : 0), least: 0.8 },
  { id: 'river', name: 'Upriver Landing', says: 'A long way from the open sea, with the river for a road.', of: (s) => (s.sea - 300) / 600, least: 0.8 },
];
const QUIET = { id: 'quiet', name: 'Quiet Ground', says: 'A little of everything and not much of anything.' };
const MOST = 5, APART = 380, ROOM = 0.36, BESIDE = 90;
/** 0, or how good an example of its kind a spot is: `least`..1.5. */
const example = (c, survey) => { const v = c.of(survey); return v < c.least ? 0 : Math.min(1.5, v); };
/** Room to build and a place near the middle of the map count as well. */
const merit = (land, c, p) => (!example(c, p.survey) ? 0 : example(c, p.survey) * (0.55 + 0.45 * Math.min(1, p.survey.room / 0.62)) - 0.12 * (Math.hypot(p.x, p.z) / land.half));

/**
 * Places a ship's boat can reach with room for a town, each the best of its kind and well away from the others.
 * → [{ id, name, says, x, z, survey }]
 */
export function findLandings(land) {
  const R = land.half * 0.78, STEP = 64, spots = [], out = [];
  for (let z = -R; z <= R; z += STEP) for (let x = -R; x <= R; x += STEP) {
    const q = land.quay(x, z);
    if (q < 36 || q > 130 || !land.dry(x, z) || land.slope(x, z) > 0.012) continue;
    const survey = land.survey(x, z);
    if (survey.room >= ROOM) spots.push({ x, z, survey });       // half of a circle by the shore is water
  }
  for (const c of CHARACTER) {
    let best = null, top = 0;
    for (const p of spots) {
      if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < APART)) continue;
      const v = merit(land, c, p);
      if (v > top) { top = v; best = p; }
    }
    if (best && out.length < MOST) out.push({ id: c.id, name: c.name, says: c.says, ...best });
  }
  // nothing to recommend anywhere: the roomiest spot by the water, so there is always somewhere to go
  if (!out.length && spots.length) out.push({ ...QUIET, ...spots.reduce((a, b) => (b.survey.room > a.survey.room ? b : a)) });
  return out;
}

/** The same card for a spot the player picked. `ok` is false, with the reason, where nobody could start a town. */
export function describeLanding(land, x, z) {
  const survey = land.survey(x, z), no = (reason) => ({ ok: false, reason, x, z, survey });
  if (Math.abs(x) > land.half * 0.94 || Math.abs(z) > land.half * 0.94) return no('That is off the edge of the map.');
  if (!land.dry(x, z)) return no('That is open water.');
  if (survey.room < 0.18) return no('Too steep to start a town.');
  // beside a flag it is the place the flag says it is; most places are good for more than one thing
  let c = land.landings().find((p) => Math.hypot(p.x - x, p.z - z) < BESIDE) || QUIET, top = c === QUIET ? 0 : Infinity;
  for (const k of CHARACTER) { const v = example(k, survey); if (v > top) { top = v; c = k; } }
  return { ok: true, id: c.id, name: c.name, says: c.says, x, z, survey };
}
