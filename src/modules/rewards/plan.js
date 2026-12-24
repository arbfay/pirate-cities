/**
 * What flies for which occasion, as lists of particles for effects/Bursts.js. Nothing here knows about the game: a place, how far
 * away the player is, and chance go in. Everything is sized by that distance (`far`, metres from the camera), so a coin over the
 * harbour is as easy to see from the hills as from the quay.
 */
const TAU = Math.PI * 2;
const GOLD = [[1.0, 0.60, 0.02], [1.0, 0.68, 0.05], [0.92, 0.50, 0.012]];
const SPARKS = [[1.0, 0.62, 0.08], [1.0, 0.76, 0.22], [1.0, 0.50, 0.04]];
/** Powder colours: gold and silver, then the flags of everybody who might come and look. */
export const POWDER = { gold: [1.0, 0.58, 0.12], silver: [0.86, 0.92, 1.0], red: [1.0, 0.13, 0.07], sea: [0.10, 0.80, 0.72], blue: [0.18, 0.36, 1.0], violet: [0.62, 0.22, 1.0], green: [0.28, 0.95, 0.22] };
const pairs = [['gold', 'red'], ['sea', 'gold'], ['violet', 'silver'], ['red', 'silver'], ['blue', 'gold'], ['green', 'gold']];

/** How many coins a sum is worth: a few for a little, never a whole chest. */
export const coinsFor = (gold) => Math.round(Math.max(3, Math.min(36, 4 + Math.sqrt(Math.max(0, gold)) * 0.42)));

/** Coins thrown up from a point, a fountain that falls back. `up`: how high, as a part of the distance. */
export function coins(rng, at, n, far, { up = 0.13, wide = 0.075, size = 0.0145, over = 0.35, calm = false } = {}) {
  const rise = 0.62, h = up * far, v = 2 * h / rise, fall = v / rise, out = [];
  for (let i = 0; i < n; i++) {
    const a = rng() * TAU, w = wide * far * (0.25 + 0.75 * rng()), k = 0.72 + 0.4 * rng(), s = size * far * (0.8 + 0.4 * rng());
    out.push({ shape: 'coin', at, v: [Math.cos(a) * w, v * k, Math.sin(a) * w], fall, life: rise * k * 2 + 0.15, delay: over * i / Math.max(1, n), size: [s, s], rgb: rng.pick(GOLD), spin: 7 + 8 * rng(), px: 5 });
  }
  if (!calm) out.push({ shape: 'glow', at, v: [0, h * 0.5, 0], life: 0.5, size: [h * 0.4, h * 1.1], rgb: [1.0, 0.66, 0.24], alpha: 0.35, glow: 0.8 });
  return out;
}

/** One coin or two out of a shop: up over the roof, a turn, and gone. */
export function takings(rng, at, n, far) {
  const out = [], s = 0.011 * far;
  for (let i = 0; i < n; i++) out.push({ shape: 'coin', at: [at[0] + (rng() - 0.5) * s * 2, at[1], at[2] + (rng() - 0.5) * s * 2], v: [(rng() - 0.5) * s * 2, 0.085 * far, (rng() - 0.5) * s * 2], drag: 2.4, life: 1.15, delay: i * 0.16, size: [s * 0.7, s], rgb: GOLD[i % 3], spin: 6 + rng() * 3, px: 5 });
  return out;
}

/** Sparkles round a house that has just been improved: along the eaves first, over the ridge last. */
export function sparkle(rng, { x, y, z, w, d, yaw = 0, height }, far, { level = 2, calm = false } = {}) {
  const out = [], n = calm ? 6 : 9 + level * 2, c = Math.cos(yaw), s = Math.sin(yaw), big = 0.058 * far;
  for (let i = 0; i < n; i++) {
    const t = i / n, a = t * TAU * 1.6 + rng() * 0.6, r = 0.62 - 0.35 * t, lx = Math.cos(a) * w * r, lz = Math.sin(a) * d * r;
    out.push({ shape: 'star', at: [x + lx * c + lz * s, y + height * (0.45 + 0.65 * t), z - lx * s + lz * c], v: [0, 0.018 * far, 0], life: 0.65 + 0.35 * rng(), delay: t * 0.55 + rng() * 0.05, size: [big * (0.7 + 0.6 * rng()), big * 0.6], rgb: rng.pick(SPARKS), spin: 2, glow: 0.35, px: 14 });
  }
  if (!calm) out.push({ shape: 'glow', at: [x, y + height * 0.7, z], v: [0, 0, 0], life: 0.7, size: [Math.max(w, d) * 0.8, Math.max(w, d) * 1.9], rgb: [1.0, 0.76, 0.34], alpha: 0.30, glow: 0.9 });
  return out;
}

/** The scaffolding is down: a ring of dust, and one wink from the roof. */
export function finished(rng, { x, y, z, w, d, height }, far) {
  const out = [], r = Math.hypot(w, d) * 0.42;
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * TAU + rng() * 0.4, c = Math.cos(a), s = Math.sin(a);
    out.push({ shape: 'smoke', at: [x + c * r, y + 0.8, z + s * r], v: [c * 7, 2.2, s * 7], drag: 2.4, life: 1.2 + 0.5 * rng(), size: [3.0, 8.5], rgb: [0.95, 0.88, 0.74], alpha: 0.75, spin: 0.5 });
  }
  for (let i = 0; i < 3; i++) out.push({ shape: 'star', at: [x + (i - 1) * w * 0.25, y + height * (1 + 0.05 * i), z], v: [0, 0.012 * far, 0], life: 0.7, delay: 0.12 + i * 0.12, size: [0.050 * far, 0.030 * far], rgb: SPARKS[1], spin: 2, glow: 0.35, px: 12 });
  return out;
}

/** A gun goes off, pointing along (dx, dz): fire, then a cloud that drifts away. */
export function shot(rng, at, [dx, dz], far, { calm = false } = {}) {
  const out = [], k = Math.max(1, 0.0042 * far);
  if (!calm) out.push({ shape: 'glow', at: [at[0] + dx * k, at[1], at[2] + dz * k], v: [dx * 6, 0, dz * 6], life: 0.22, size: [5 * k, 9 * k], rgb: [1.0, 0.56, 0.20], alpha: 1, glow: 0.9 });
  for (let i = 0; i < 14; i++) {
    const fast = (6 + 26 * rng()) * k, side = (rng() - 0.5) * 0.45;
    out.push({ shape: 'smoke', at, v: [(dx - dz * side) * fast, (0.6 + rng() * 2.4) * k, (dz + dx * side) * fast], drag: 2.8, fall: -0.5, life: 2.0 + 1.6 * rng(), delay: 0.02 + i * 0.012, size: [1.1 * k, (4.5 + 4 * rng()) * k], rgb: [0.88, 0.86, 0.82], alpha: 0.72, spin: 0.5 * (rng() - 0.5) });
  }
  return out;
}

/**
 * One rocket: it climbs for `climb` seconds, and bursts at `at` when they are over. `far` is how far away that is.
 * → particles, starting `delay` from now
 */
export function rocket(rng, at, ground, far, { delay = 0, climb = 0.9, rich = 1, calm = false, eye = null, day = false } = {}) {
  const out = [], R = 0.20 * far, rise = Math.min(Math.max(at[1] - ground, 1), R * 1.8), from = [at[0] + (rng() - 0.5) * R * 0.3, at[1] - rise, at[2] + (rng() - 0.5) * R * 0.3];
  const up = [(at[0] - from[0]) / climb, rise / climb, (at[2] - from[2]) / climb], [one, two] = rng.pick(pairs).map((c) => POWDER[c]);
  out.push({ shape: 'streak', at: from, v: up, life: climb, delay, size: [0.010 * far, 0.007 * far], rgb: POWDER.gold, glow: 0.4, px: 3 });
  for (let i = 1; i < 12; i++) {                                      // the sparks it leaves on its way
    const t = i / 12;
    out.push({ shape: 'glow', at: from.map((f, j) => f + up[j] * climb * t), v: [0, 0, 0], fall: R * 0.12, life: 0.45, delay: delay + climb * t, size: [0.010 * far, 0.004 * far], rgb: POWDER.gold, alpha: 0.9, glow: 0.5, px: 2 });
  }
  const t0 = delay + climb, kind = calm ? 'willow' : rng.pick(['round', 'round', 'ring', 'willow']), n = Math.round((kind === 'ring' ? 48 : 96) * rich * (calm ? 0.6 : 1));
  if (!calm) out.push({ shape: 'glow', at, v: [0, 0, 0], life: 0.35, delay: t0, size: [R * 0.5, R * 1.5], rgb: [1.0, 0.86, 0.66], alpha: 0.55, glow: 0.8 });
  // by day the powder smoke is half of what there is to see, and it takes the colour
  if (day) for (let i = 0; i < 9; i++) {
    const a = rng() * TAU, y = rng() * 2 - 1, r = Math.sqrt(1 - y * y), c = kind === 'willow' ? POWDER.gold : i % 3 ? one : two;
    out.push({ shape: 'smoke', at, v: [Math.cos(a) * r, y, Math.sin(a) * r].map((k) => k * R * 1.15), drag: 2.4, fall: -R * 0.02, life: 2.1 + 0.6 * rng(), delay: t0, size: [R * 0.16, R * (0.6 + 0.3 * rng())], rgb: c.map((k) => 0.16 + 0.80 * k), alpha: 0.62, spin: 0.4 });
  }
  // a ring turns its face to whoever is watching, more or less
  const facing = eye ? Math.atan2(eye[0] - at[0], eye[2] - at[2]) : 0, tilt = facing + (rng() - 0.5) * 1.5, nod = (rng() - 0.5) * 1.1;
  for (let i = 0; i < n; i++) {
    let d;
    if (kind === 'ring') { const a = i / n * TAU, x = Math.cos(a), y = Math.sin(a) * Math.cos(nod), z = Math.sin(a) * Math.sin(nod); d = [x * Math.cos(tilt) + z * Math.sin(tilt), y, z * Math.cos(tilt) - x * Math.sin(tilt)]; } else {
      const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996, r = Math.sqrt(1 - y * y);            // evenly over a ball
      d = [Math.cos(a) * r, y, Math.sin(a) * r];
    }
    const willow = kind === 'willow', inner = kind === 'round' && i % 3 === 0, drag = willow ? 1.7 : 2.3, fast = R * drag * (inner ? 0.55 : 1) * (0.92 + 0.16 * rng());
    out.push({ shape: 'streak', at, v: d.map((c) => c * fast), drag, fall: R * (willow ? 0.75 : 0.42), life: (willow ? 2.2 : 1.5) + 0.35 * rng(), delay: t0, size: [(day ? 0.019 : 0.0135) * far, (day ? 0.012 : 0.007) * far], rgb: willow ? POWDER.gold : inner ? two : one, glow: 0.35, px: 3 });
  }
  if (kind !== 'willow' && !calm) for (let i = 0; i < 12 * rich; i++) {                   // a last twinkle where the stars went out
    const a = rng() * TAU, y = rng() * 2 - 1, r = Math.sqrt(1 - y * y) * R * 0.9;
    out.push({ shape: 'star', at: [at[0] + Math.cos(a) * r, at[1] + y * R * 0.9 - R * 0.25, at[2] + Math.sin(a) * r], v: [0, -R * 0.1, 0], life: 0.4 + 0.3 * rng(), delay: t0 + 0.95 + rng() * 0.6, size: [0.026 * far, 0.014 * far], rgb: POWDER.silver, spin: 2, glow: 0.5, px: 8 });
  }
  return out;
}

/**
 * A place in the sky the player is looking at, whatever way that is, clear of the ground by its own burst, and left (-1) or right
 * (1) of the banner that hangs in the middle.
 * `ray(x, y)` → a unit direction through the screen (-1..1, up is +1); `ground(x, z)` → height. → { at, ground, far }
 */
export function inTheSky(rng, { eye, ray, ground, distance, side = 1 }) {
  const dir = ray(side * (0.36 + 0.36 * rng()), 0.05 + 0.60 * rng());
  let far = Math.max(70, Math.min(900, distance * (0.8 + 0.3 * rng()))), at, low;
  for (let i = 0; i < 12; i++, far *= 0.82) {
    at = eye.map((e, j) => e + dir[j] * far);
    low = ground(at[0], at[2]);
    if (at[1] - low > far * 0.14) break;
  }
  return { at, ground: low, far };
}
