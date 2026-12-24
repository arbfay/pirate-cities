import { CIVIC, ROOFS, WALLS } from '../../shared/palette.js';
import { LOCAL_IDS, SERVICE_TYPES } from '../../shared/portServices.js';

/**
 * Illustrative 88×50 SVG thumbnails for the build catalogue (Cities: Skylines II style asset previews).
 *
 * Every tray card, selection-panel header and info-view legend shows one of these little dioramas instead of a
 * glyph: lanes and market streets in perspective, crooked timber-framed houses under thatch and shakes,
 * service buildings with their signature silhouette (well-head, bell tower, watch-house hoarding…),
 * info views as a miniature map overlay. Colours are fixed (they are pictures, not tinted glyphs); a few
 * shared gradients live in one hidden <defs> block that `ensureThumbDefs(root)` injects once.
 */
const W = 88, H = 50, HZ = 23; // horizon
const wrap = (inner, cls = '') => `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" class="fc-thumb-svg ${cls}" aria-hidden="true">${inner}</svg>`;

// ---------- colour helpers ----------
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const rgb = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const [r1, g1, b1] = hex(a), [r2, g2, b2] = hex(b); return rgb(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t); };
const lt = (c, t = 0.3) => mix(c, '#ffffff', t);
const dk = (c, t = 0.3) => mix(c, '#000000', t);

// ---------- primitives ----------
const rect = (x, y, w, h, f, o = 1, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" fill-opacity="${o}"/>`;
const path = (d, f, o = 1) => `<path d="${d}" fill="${f}" fill-opacity="${o}"/>`;
const line = (d, s, w = 1, o = 1, dash = '') => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const circle = (cx, cy, r, f, o = 1) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${f}" fill-opacity="${o}"/>`;
const ellipse = (cx, cy, rx, ry, f, o = 1) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${f}" fill-opacity="${o}"/>`;
const shadow = (cx, cy, rx, ry = rx * 0.32) => ellipse(cx, cy, rx, ry, '#000', 0.28);

/** Sky + ground backdrop. */
const SKY = `<rect width="${W}" height="${H}" fill="url(#fct-sky)"/>`;
const GROUND = rect(0, HZ, W, H - HZ, 'url(#fct-grass)') + rect(0, HZ, W, 3, '#fff', 0.12);
const backdrop = (ground = GROUND) => SKY + ground;
const cloud = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})" fill="#fff" fill-opacity=".75"><circle r="3.2"/><circle cx="3.6" cy=".8" r="2.4"/><circle cx="-3.4" cy="1" r="2.2"/><rect x="-5" y=".8" width="10" height="2.4" rx="1.2"/></g>`;

const palm = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">` + shadow(0, 0.4, 2.4, 0.8) + line('M0 0Q.6 -5 1.8 -9.4', '#7a6146', 1.1) +
  [[-6, 2.6], [-5.4, -1.4], [-1.6, -4], [3.4, -3.6], [6, -0.8], [5, 3]].map(([dx, dy], i) => path(`M1.8 -9.6q${dx * 0.45} ${dy - 2.6} ${dx} ${dy}q${-dx * 0.36} ${-dy * 0.2 - 1.2} ${-dx} ${-dy}z`, i % 2 ? '#4f8a3c' : '#39702f')).join('') + '</g>';
const smoke = (x, y) => circle(x, y, 2.2, '#d9dde2', 0.55) + circle(x + 2.4, y - 2.2, 2.7, '#e6e9ee', 0.5) + circle(x + 5.6, y - 4.6, 3.1, '#eef0f3', 0.42);

// ---------- roads in perspective ----------
const X = (t, u, x0 = 2, w0 = 84, x1 = 35, w1 = 18) => (x0 + w0 * u) * (1 - t) + (x1 + w1 * u) * t; // t: 0 bottom → 1 top
const Y0 = H, Y1 = HZ + 1;
const strip = (u0, u1, f, o = 1) => path(`M${X(0, u0)} ${Y0}L${X(0, u1)} ${Y0}L${X(1, u1)} ${Y1}L${X(1, u0)} ${Y1}z`, f, o);
const mark = (u, dash = '4 3.2', w = 1.1, c = '#f4f7fa', o = 0.95) => line(`M${X(0, u)} ${Y0}L${X(1, u)} ${Y1}`, c, w, o, dash);
/** Boards laid across the walk between u0 and u1. */
const boards = (u0, u1, n = 12) => strip(u0, u1, '#a98a66') + Array.from({ length: n }, (_, i) => {
  const t = 1 - (1 - i / n) ** 2, y = Y0 - (Y0 - Y1) * t;
  return line(`M${X(t, u0)} ${y}L${X(t, u1)} ${y}`, '#5d452d', 0.9 - t * 0.6, 0.75);
}).join('');
function laneRoad() {
  const ruts = [0.36, 0.42, 0.58, 0.64].map((u) => mark(u, '', 1.3, '#4a3621', 0.55)).join('');
  return backdrop() + cloud(20, 8, 0.7) + strip(-0.2, 1.2, '#6f7a3c') + strip(0.2, 0.8, '#8a6a45') + ruts +
    ellipse(36, 45, 6, 1.5, '#5f7f92', 0.75) + ellipse(52, 37, 3.6, 0.9, '#5f7f92', 0.7) + boards(0.02, 0.2) + boards(0.8, 0.98) + palm(8, 34, 1.15) + palm(80, 36, 1.3);
}
function cobbledRoad() {
  let s = backdrop() + cloud(20, 8, 0.7) + strip(-0.2, 1.2, '#7d6a48') + strip(0.1, 0.9, '#a39680');
  for (let i = 0; i < 12; i++) {
    const t = 1 - (1 - i / 12) ** 2, y = Y0 - (Y0 - Y1) * t, d = 3.4 * (1 - t) + 0.8;
    s += line(`M${X(t, 0.1)} ${y}H${X(t, 0.9)}`, '#6b5f4d', 0.8 - 0.5 * t, 0.8, `${d} ${d * 0.28}`);
  }
  const stall = (x, y, k, c) => rect(x, y - 7 * k, 0.8 * k, 7 * k, '#5a4029') + rect(x + 9 * k, y - 7 * k, 0.8 * k, 7 * k, '#5a4029') + rect(x + 0.6 * k, y - 3.4 * k, 8.8 * k, 2 * k, '#7b5936') + path(`M${x - k} ${y - 6 * k}l${1.6 * k} ${-2.6 * k}h${9 * k}l${1.4 * k} ${2.6 * k}z`, c);
  return s + boards(-0.02, 0.1) + boards(0.9, 1.02) + stall(3, 40, 1.25, '#8c3226') + stall(72, 38, 1.15, '#c39a55');
}

const css = (n) => '#' + n.toString(16).padStart(6, '0'), TIMBER = '#3f2c1d', THATCH = lt(css(ROOFS.cottage[0]), 0.1), CIVIL = lt(css(CIVIC.roof), 0.12);
/** The town's own paint for a use: [walls…], [roofs…], a little lighter, as in the sun. */
const paints = (use) => [WALLS[use].map(css), ROOFS[use].map((c) => lt(css(c), 0.12))];
/** Crooked timber-framed house, gable to the street. `lean` pushes the ridge off centre. */
function cottage(x, y, w, h, wall, roof, { lean = 0, storeys = 1, sign = false, hull = false } = {}) {
  const jut = storeys > 1 ? 1.2 : 0, rh = w * 0.62, ex = x - jut, ew = w + jut * 2, e = y - h, rx = x + w / 2 + lean, dx = 7;
  const mid = y - h / storeys;
  let s = shadow(x + w / 2 + 3, y, w * 0.8, 1.6) + path(`M${x} ${y}V${mid}H${x + w}V${y}z`, storeys > 1 ? '#9b8c74' : wall);
  if (storeys > 1) s += path(`M${ex} ${mid}V${e}H${ex + ew}V${mid}z`, wall) + rect(ex, mid - 0.5, ew, 1, TIMBER);
  s += path(`M${ex + ew} ${e}l${dx} -2V${y - 2.6}l${-dx} 2.6z`, dk(wall, 0.35)) + path(`M${ex} ${e}L${rx} ${e - rh}L${ex + ew} ${e}z`, dk(wall, 0.06));
  if (hull) s += path(`M${ex - 1.4} ${e + 1}Q${ex - 1.6} ${e - rh * 1.15} ${rx} ${e - rh * 1.2}l${dx} -1.4Q${ex + ew + dx + 2} ${e - rh * 0.9} ${ex + ew + dx + 1} ${e - 1}L${ex + ew + 1.2} ${e + 1}z`, roof) + path(`M${rx} ${e - rh * 1.2}l${dx} -1.4Q${ex + ew + dx + 2} ${e - rh * 0.9} ${ex + ew + dx + 1} ${e - 1}L${ex + ew + 1.2} ${e + 1}Q${ex + ew + 1.4} ${e - rh * 0.9} ${rx} ${e - rh * 1.2}z`, dk(roof, 0.22)) + line(`M${rx - 1} ${e - rh * 1.2 - 0.4}l${dx + 2} -1.6`, '#f3e6c8', 1.1);
  else s += path(`M${rx - 0.6} ${e - rh - 1}l${dx} -1.6L${ex + ew + dx + 1} ${e - 1}L${ex + ew + 1.2} ${e + 1}z`, roof) + path(`M${ex - 1.4} ${e + 1}L${rx} ${e - rh - 1.2}L${ex + ew + 1.4} ${e + 1}l-1.6 0L${rx} ${e - rh + 1}L${ex + 0.4} ${e + 1}z`, dk(roof, 0.25));
  const foot = storeys > 1 ? mid : y;
  const frame = [`M${ex + 0.5} ${foot}V${e}H${ex + ew - 0.5}V${foot}`, ...(storeys > 1 ? [`M${ex + 0.8} ${foot - 0.6}l${ew * 0.24} ${-(h / storeys) + 1}`, `M${ex + ew - 0.8} ${foot - 0.6}l${-ew * 0.24} ${-(h / storeys) + 1}`] : [])];
  s += frame.map((d) => line(d, TIMBER, 0.8, 0.9)).join('');
  for (let k = 0; k < storeys; k++) {
    const wy = y - (h / storeys) * (k + 0.72);
    for (const u of [0.22, 0.62]) if (k || u < 0.5 || w > 14) s += rect(x + w * u, wy, w * 0.16, h / storeys * 0.34, '#1c1c18', 1, 0.2) + line(`M${x + w * (u + 0.08)} ${wy}v${h / storeys * 0.34}`, '#c9a75a', 0.4, 0.8);
  }
  s += rect(x + w * 0.43, y - Math.min(6, h / storeys * 0.66), w * 0.17, Math.min(6, h / storeys * 0.66), '#2f2117', 1, 0.3);
  if (sign) s += line(`M${ex + ew * 0.86} ${mid + 1}h3.4`, '#1d1712', 0.7) + rect(ex + ew * 0.86 + 1.2, mid + 1.6, 3.2, 3, '#23303c', 1, 0.4) + circle(ex + ew * 0.86 + 2.8, mid + 3.1, 0.8, '#d8ceb2');
  return s;
}
const barrel = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">` + path('M-1.7 0q-.8 -2.2 0 -4.4h3.4q.8 2.2 0 4.4z', '#7b522f') + rect(-2, -3.5, 4, 0.6, '#2b211a') + rect(-2, -1.5, 4, 0.6, '#2b211a') + '</g>';
const roger = (x, y, h = 12, s = 1) => line(`M${x} ${y}v${-h}`, '#4a3524', 1.1) + path(`M${x + 0.5} ${y - h + 0.6}q3 -1.6 5.4 0t${4.6 * s} 0v${5.4 * s}q-2.6 1.4 -4.6 0t-5.4 0z`, '#17140f') + circle(x + 5 * s, y - h + 2.7 * s, 1.35 * s, '#d8ceb2') + line(`M${x + 3 * s} ${y - h + 5.1 * s}l4 -1.4M${x + 3 * s} ${y - h + 3.7 * s}l4 1.4`, '#d8ceb2', 0.55);

/** Cards for the kinds of plot: ground, the row itself, and what is left standing in front of it. */
function row(list, front = '') {
  return backdrop() + cloud(20, 8, 0.7) + cloud(70, 11, 0.6) + rect(0, 37, W, 13, '#9a7a50') + rect(0, 37, W, 1.4, '#6f7a3c') + palm(5, 42, 1.25) + palm(83, 41, 1.05) + list.map((a) => cottage(...a)).join('') + front;
}
/** The same by the water: a beach in front, the sea behind it. */
function shore(list, front = '') {
  return backdrop() + cloud(20, 8, 0.7) + cloud(66, 10, 0.8) + rect(0, HZ, W, 12, '#2f8ea6') + line('M4 27h12M30 26h16M56 28h18M12 31h14M46 32h20', '#e6f2ee', 0.6, 0.5) + path(`M0 34Q24 31 48 35T${W} 34V${H}H0z`, '#cdb27c') + palm(4, 42, 1.2) + list.map((a) => cottage(...a)).join('') + front;
}
const rowboat = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})">` + shadow(0, 0.4, 9, 1.4) + path('M-9 -4.4Q0 -1.6 9 -4.8L6.4 0H-6z', c) + line('M-9 -4.4Q0 -1.6 9 -4.8', '#d8ceb2', 0.9) + line('M-3 -3l-1.5 -3.6M4 -3.2l5 -4', '#6b4a2e', 0.8) + '</g>';
/** A jetty from the side: planks on piles. */
const jetty = (x, y, w) => rect(x, y, w, 2, '#a98a66') + Array.from({ length: Math.floor(w / 5) + 1 }, (_, i) => line(`M${x + 1 + i * 5} ${y + 2}v6`, '#5d452d', 1.2) + line(`M${x + 2.5 + i * 5} ${y}v2`, '#5d452d', 0.5)).join('');
const awning = (x, y, w, c) => Array.from({ length: 6 }, (_, j) => path(`M${x + j * w / 6} ${y}h${w / 6}l1 3.6h${-w / 6}z`, j % 2 ? '#d9c79b' : c)).join('') + line(`M${x + 1.2} ${y + 3.4}v5M${x + w} ${y + 3.4}v5`, TIMBER, 0.7);

function courtyard() {
  return backdrop() + cloud(14, 10) + cloud(73, 16, 0.8) + rect(0, 38, W, 12, '#9a7f58') + palm(10, 43, 1.7) + palm(79, 41, 1.3) + shadow(45, 44, 31, 4);
}
/** Long hall, eaves to the street: stone below, `wall` above, under `roof`. */
function portHall(wall, roof = CIVIL) {
  return courtyard() + rect(18, 34, 46, 10, '#988a72') + path('M64 34l8 -3v10l-8 3z', '#6d6250') + rect(17, 24, 48, 10, wall) + path('M65 24l8 -3v10l-8 3z', dk(wall, 0.35)) +
    path('M14 25L24 11h38l7 13.6z', roof) + path('M62 11l12 10.4-5 3.6z', dk(roof, 0.3)) + [24, 30, 36, 42, 48, 54, 60].map((x) => line(`M${x - 5} 23.5L${x} 12.5`, dk(roof, 0.25), 0.5, 0.6)).join('') +
    line('M17 24.4h48M17 33.8h48M17 24v10M65 24v10M29 24v10M41 24v10M53 24v10', TIMBER, 0.9) + [21, 33, 45, 57].map((x) => rect(x, 26, 4.4, 5.4, '#1c1c18', 1, 0.2) + line(`M${x + 2.2} 26v5.4`, '#c9a75a', 0.4)).join('') +
    rect(37, 36, 7, 8, '#33241a', 1, 0.4);
}

// ---------- thumbnails ----------
export const THUMBS = {
  // ----- roads -----
  local: laneRoad,
  avenue: cobbledRoad,
  path: () => backdrop() + strip(-0.2, 1.2, '#cdb27c') + cloud(72, 8, 0.8) + path('M52 24H88V50H70z', '#2f8ea6', 0.9) + line('M54 25L72 50', '#e6f2ee', 1, 0.7) + boards(0.34, 0.62, 14) +
    palm(12, 40, 1.8) + palm(27, 31, 1) + line('M21 45h8M22.4 45v2.6M27.6 45v2.6', '#5d452d', 1.2) + barrel(33, 48.5, 0.9),

  // Port architecture, with the same thatch, jetties and lookouts as the lots.
  cottage: () => { const [w, r] = paints('cottage'); return row([[14, 43, 17, 9, w[2], r[0], { lean: 1 }], [44, 44, 18, 10, w[3], r[1], { lean: -1.4 }]], line('M8 47h30', '#6b5136', 1, 1, '1 1.2') + barrel(39, 46)); },
  lodging: () => { const [w, r] = paints('lodging'); return row([[12, 44, 15, 19, w[0], r[0], { storeys: 2, lean: 0.8 }], [32, 44, 15, 23, w[1], r[1], { storeys: 2, lean: -0.8 }], [52, 44, 16, 18, w[3], r[2], { storeys: 2, lean: 1 }]], line('M27 28q3 2 7 0', '#d8ceb2', 0.8)); },
  shop: () => { const [w, r] = paints('shop'); return row([[14, 43, 19, 12, w[1], r[0], { lean: 1 }], [46, 43, 19, 13, w[0], r[1], { lean: -1 }]], awning(13, 36, 20, '#cd3e33') + awning(45, 36, 20, '#cd3e33') + barrel(38, 47) + barrel(42, 47.6)); },
  trade: () => { const [w, r] = paints('trade'); return row([[12, 44, 18, 20, w[0], r[1], { storeys: 2, sign: true }], [40, 44, 21, 24, w[1], r[0], { storeys: 2 }]], line('M51 9V1', '#4a3524', 1.2) + path('M47.6 7h6.8l-1 3.4h-4.8z', '#5e4128') + roger(51, 8, 7, 0.55)); },
  craft: () => { const [w, r] = paints('craft'); return row([[12, 44, 21, 12, w[0], r[0], { lean: 1 }]], rect(28, 14, 4, 12, '#8d816d') + smoke(31, 12) + [0, 1, 2, 3].map((i) => line(`M${44 + i * 1.6} ${45 - i * 2.4}h${26 - i * 3.2}`, i % 2 ? '#b98a55' : '#a4743f', 2.2)).join('') + line('M50 35l-4 10M62 35l4 10M49 36h14', TIMBER, 1.2) + line('M55 45l9 -14', '#c9ced2', 1.3) + barrel(38, 46.5)); },
  curing: () => { const [w, r] = paints('curing'); return row([[12, 44, 25, 13, w[1], r[1]]], path('M24 14.500l7 -1.600v-4.400l-7 1.600z', '#2f231c') + path('M22.600 10.600l9.600 -2.300 1.200 -1.700 -9.600 2.200z', '#4e4138') + smoke(22, 12) + smoke(29, 9) + smoke(35, 11) + line('M48 45V31M74 45V31M46.5 32h29M46.5 37.5h29', TIMBER, 1.3) + [0, 1, 2, 3, 4, 5, 6].map((i) => [32.6, 38.1].map((y, j) => path(`M${49.5 + i * 3.6} ${y}q1.5 2.5 0 4.6q-1.5 -2.1 0 -4.6z`, (i + j) % 2 ? '#a5512f' : '#c4794a')).join('')).join('') + barrel(42, 47) + barrel(79, 47)); },
  fishing: () => { const [w, r] = paints('fishing'); return shore([[10, 40, 14, 8, w[1], r[0], { hull: true }], [28, 41, 14, 8, w[2], r[1], { hull: true }]], line('M48 40V29M62 41V29M48 30Q55 36 62 30', TIMBER, 1.1) + line('M49 31l3 7M52 32.5l3 6M55 33l2 6M58 32.5l1.5 7M61 31l-12 8M60 34l-9 6', '#cfc5a6', 0.5, 0.9) + rowboat(66, 45, 1.15, '#8c3226') + rowboat(38, 47.6, 0.9, '#2b4650')); },
  wharf: () => { const [w, r] = paints('wharf'); return shore([[8, 41, 26, 13, w[0], r[1], { lean: 1 }]], jetty(40, 41, 44) + line('M58 41V15M58 17l13 6M58 26l13 -3M71 23v9', TIMBER, 1.5) + rect(68, 32, 6, 5, '#a4743f') + line('M68 34.5h6M71 32v5', TIMBER, 0.6) + barrel(44, 41) + barrel(48.5, 41) + barrel(46.2, 37) + barrel(80, 41)); },

  // ----- services -----
  well: () => courtyard() + ellipse(44, 43, 22, 4.6, '#7f7261') + rect(28, 31, 32, 10, '#9d907a') + ellipse(44, 41, 16, 3.6, '#9d907a') + [32, 38, 44, 50, 56].map((x, i) => rect(x - 2, 33 + (i % 2) * 3, 4.6, 2.6, '#847762', 1, 0.8)).join('') +
    ellipse(44, 31, 16.6, 4.4, '#b7a98f') + ellipse(44, 31, 12.6, 3, '#1f5a5e') + line('M29 31V12M59 31V12', '#5a4029', 2.6) + line('M27 19h36l2 3', '#6b4a2e', 1.6) + line('M43 19v7', '#c2ae82', 0.8) + path('M40 25h6l-.8 4.4h-4.4z', '#7b522f') +
    path('M18 15L36 3h20l14 12z', CIVIL) + path('M18 15l1.4 2.4h49.2L70 15z', dk(CIVIL, 0.35)) + barrel(69, 46, 1.2),
  granary: () => courtyard() + [20, 30, 40, 50, 60].map((x) => rect(x, 39, 3.4, 5, '#8d816d')).join('') + rect(17, 22, 48, 17, '#74512f') + [21, 25, 29, 33, 49, 53, 57, 61].map((x) => line(`M${x} 22v17`, '#4f3520', 0.6)).join('') + path('M65 22l8 -3v17l-8 3z', '#4c331f') +
    path('M13 23L24 8h38l8 14.4z', CIVIL) + path('M62 8l13 11-5 3.6z', dk(CIVIL, 0.3)) + rect(36, 25, 10, 14, '#3f2c1d') + line('M36 25l10 14M46 25L36 39', '#6b4a2e', 0.9) + ellipse(58, 45, 4, 2.8, '#b8a273') + ellipse(65, 45.4, 4, 2.8, '#a8925f') + ellipse(61.4, 41.4, 3.8, 2.6, '#c2ae82') + barrel(24, 47, 1.2) + barrel(29, 47.4, 1.2),
  pub: () => portHall(css(CIVIC.ochre)) + rect(55, 4, 5, 11, '#988a72') + smoke(57, 3) + path('M14 34h53l3 4.4H11z', dk(CIVIL, 0.1)) + line('M13 38v7M31 38v7M50 38v7M68 38v7', TIMBER, 1.2) + rect(30, 37.6, 6, 6, '#7f2c20', 1, 0.5) + path('M31.6 39.2h2.6v3h-2.6zM34.2 40h1v1.4h-1z', '#d9b45c') + barrel(20, 47.6, 1.2) + barrel(60, 47.6, 1.2),
  church: () => courtyard() + rect(18, 27, 34, 17, '#d9ceb2') + path('M14 28L22 14h28l6 14z', CIVIL) + [21, 29, 37, 45].map((x) => rect(x, 31, 2.6, 7, '#1c1c18', 1, 1.3) + rect(x + 4, 33, 2, 11, '#988a72')).join('') + rect(52, 17, 14, 27, '#a3957d') + path('M66 17l5 -2v26l-5 3z', '#756a58') +
    rect(52.6, 8.6, 1.6, 8.4, TIMBER) + rect(63.8, 8.6, 1.6, 8.4, TIMBER) + path('M57 10h4l1.6 5h-7.2z', '#b98a34') + path('M49 9.4L59 1l10 8.4z', CIVIL) + line('M59 1.6v-1.4', '#3f2c1d', 1) + rect(56, 35, 6, 9, '#33241a', 1, 2.6) + line('M8 46v-5M6.4 42.6h3.2', '#5a4029', 1),
  hide: () => courtyard() + path('M9 43l8-18 14-10 19-3 15 8 13 23z', '#7d705c') + path('M31 15l-6 12-16 16 8-18zM50 12l4 12 24 19-13-23z', '#978a73') + path('M12 33 22 14l15-4 15 3 13-1 8 14-21-8-23 5z', '#4a6b38', 0.9) + path('M21 43q23-42 46 0Z', '#17120d') +
    path('M29 33q15 -9 30 0v2H29z', '#6b4527') + rect(29, 36, 30, 9, '#5a3820') + path('M31 36.4q3 -3 6 -1.4t6 -.6 7 .4 7 1.6z', '#e2b445') + line('M35 28.6v16M53 28.6v16', '#2b211a', 1.4) + rect(42, 37.4, 4.4, 4.4, '#c9973a', 1, 0.6) + [[25, 46], [28, 47.4], [62, 46.6], [59, 47.8]].map(([x, y]) => ellipse(x, y, 1.5, 0.7, '#e2b445')).join(''),
  watch: () => courtyard() + path('M28 44l2 -23h24l2 23z', '#a3957d') + path('M54 21l6 -2 3 23-7 2z', '#756a58') + [26, 31, 36, 41].map((y, i) => line(`M${30 + (i % 2) * 5} ${y}h5M${44 + (i % 2) * 4} ${y + 2}h4`, '#7d705c', 0.7)).join('') + rect(25, 13.6, 34, 8, '#74512f') + path('M59 13.6l6 -2v8l-6 2z', '#4c331f') +
    [29, 37, 45, 53].map((x) => rect(x, 15.8, 3.2, 3, '#17120d')).join('') + path('M21 14.4L42 3l25 9-7 2.6z', CIVIL) + roger(43, 4.6, 4.4, 0.62) + rect(38, 34, 8, 10, '#33241a', 1, 0.4) + rect(33, 27, 2, 4, '#17120d') + rect(49, 27, 2, 4, '#17120d'),
  customs: () => portHall(css(CIVIC.white)) + roger(20, 12, 9, 0.9) + line('M15 34.6h53', '#5a4029', 1.4) + [16, 25, 34, 47, 57, 67].map((x) => line(`M${x} 24v21`, '#5a4029', 1)).join('') + line('M15 31h53', '#5a4029', 0.7) + rect(70, 40, 6, 5, '#7b5936') + rect(71, 35.4, 4.4, 4.6, '#8a6440') + barrel(12, 47, 1.1),
  guild: () => portHall(css(CIVIC.white)) + rect(38, 6, 11, 8, '#74512f') + rect(40, 8, 2.6, 3.6, '#e8c26a') + rect(44.6, 8, 2.6, 3.6, '#e8c26a') + line('M35.6 5.6h16', '#4f3520', 1.4) + `<g fill="none" stroke="#d3a23f" stroke-width=".8"><ellipse cx="43.6" cy="1.6" rx="5" ry="4"/><ellipse cx="43.6" cy="1.6" rx="1.8" ry="4"/><path d="M38.8 3.2l9.8 -3.2"/></g>`,

  // ----- info views -----
  ...Object.fromEntries(LOCAL_IDS.map(id => {
    const color = '#' + SERVICE_TYPES[id].color.toString(16).padStart(6, '0');
    return ['view:' + id, () => mapBase('#122433') +
      blocks(Array.from({ length: 12 }, (_, i) => [color, i % 4 === 3 ? 0.1 : 0.42])) +
      mapRoads('#0f1620') + circle(34, 26, 24, color, 0.3) + circle(34, 26, 5, color)];
  })),
  'view:land': () => rect(0, 0, W, H, '#8f8a55') + path('M0 0H88V14L70 20 58 12 40 18 22 10 0 16z', '#9b97a6') + path('M26 0Q34 14 30 26T40 50H72Q64 34 62 24T54 0z', '#cfa521') + path('M0 18q10 -6 18 2t8 16q-10 8 -26 6zM68 16q12 -4 20 4v20q-14 2 -18 -8t-2 -16z', '#2f6b38') + line('M42 0Q48 12 45 24T56 50', '#2f8ea6', 5) + rect(0, 0, W, H, 'url(#fct-vignette)'),
  'view:landvalue': () => mapBase() + blocks([['#1e3a5f', 0.9], ['#2b8ac6', 0.9], ['#6fe08c', 0.9], ['#ffd66b', 0.95], ['#2b8ac6', 0.9], ['#6fe08c', 0.9], ['#ffd66b', 0.95], ['#ffd66b', 1], ['#1e3a5f', 0.9], ['#2b8ac6', 0.9], ['#6fe08c', 0.9], ['#2b8ac6', 0.9]]) + mapRoads('#0f1620') + circle(64, 30, 4, '#fff', 0.9) + path('M64 26l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z', '#1e3a5f'),
  'view:happiness': () => mapBase() + blocks([['#8fd95a', 0.85], ['#2ea86f', 0.85], ['#ffc247', 0.85], ['#8fd95a', 0.85], ['#2ea86f', 0.85], ['#8fd95a', 0.85], ['#ff5252', 0.85], ['#ffc247', 0.85], ['#8fd95a', 0.85], ['#2ea86f', 0.85], ['#8fd95a', 0.85], ['#2ea86f', 0.85]]) + mapRoads('#0f1620') + face(14, 12, '#2ea86f', 1) + face(64, 30, '#ff5252', -1) + face(44, 42, '#ffc247', 0),
  'view:zoning': () => mapBase('#26313d') + blocks([['#8fd95a', 1], ['#8fd95a', 1], ['#62c6ff', 1], ['#2b6fdc', 1], ['#2ea86f', 1], ['#8fd95a', 1], ['#62c6ff', 1], ['#b57cf0', 1], ['#f1b634', 1], ['#f1b634', 1], ['#2ea86f', 1], ['#b57cf0', 1]], true) + mapRoads('#3a4653'),
};

// ---------- parks and the things that stand in them ----------
const bench = (x, y, k = 1) => line(`M${x} ${y}h${11 * k}`, '#8a6a45', 2 * k) + line(`M${x + 1.6 * k} ${y}v${3.4 * k}M${x + 9.4 * k} ${y}v${3.4 * k}`, '#5a4029', 1.2 * k);
const booth = (x, y, k, c) => rect(x, y - 9 * k, 0.9 * k, 9 * k, '#5a4029') + rect(x + 13 * k, y - 9 * k, 0.9 * k, 9 * k, '#5a4029') + rect(x + 0.6 * k, y - 4.4 * k, 12.6 * k, 2.4 * k, '#7b5936') + circle(x + 4 * k, y - 5 * k, 1.1 * k, '#d8752f') + circle(x + 7 * k, y - 5 * k, 1.1 * k, '#a8bf3f') + circle(x + 10 * k, y - 5 * k, 1.1 * k, '#c23c2c') + path(`M${x - 1.4 * k} ${y - 8 * k}l${2 * k} ${-3.6 * k}h${12.8 * k}l${1.8 * k} ${3.6 * k}z`, c);
const crown = (x, y, r, c) => circle(x - r * 0.6, y, r * 0.8, dk(c, 0.18)) + circle(x + r * 0.6, y + 0.4, r * 0.8, dk(c, 0.1)) + circle(x, y - r * 0.45, r, c) + circle(x - r * 0.3, y - r * 0.7, r * 0.42, lt(c, 0.22), 0.7);
const bigGun = (x, y, k = 1) => shadow(x + 9 * k, y, 11 * k, 2 * k) + path(`M${x} ${y - 10 * k}l${20 * k} ${-4 * k}l${1.2 * k} ${4.4 * k}l${-20 * k} ${5 * k}q${-3 * k} ${-1.6 * k} ${-1.2 * k} ${-5.4 * k}z`, '#2b2d30') + line(`M${x + 1} ${y - 9.4 * k}l${18.6 * k} ${-3.8 * k}`, '#7f868e', 0.8 * k, 0.8) + path(`M${x - 2 * k} ${y - 3 * k}h${14 * k}l${-2 * k} ${-4 * k}h${-10 * k}z`, '#6b4a2e') + circle(x + 1 * k, y - 2 * k, 2.2 * k, '#4a3321') + circle(x + 9 * k, y - 2 * k, 2.2 * k, '#4a3321');
const on = (inner, ground = GROUND) => SKY + ground + inner;
const SAND = rect(0, HZ, W, H - HZ, '#c8ae7c') + rect(0, HZ, W, 2, '#fff', 0.15), STONES = rect(0, HZ, W, H - HZ, '#a79a82') + Array.from({ length: 26 }, (_, i) => line(`M${(i * 17) % 88} ${26 + (i * 7) % 23}h3.4`, '#7a6e59', 0.7, 0.6)).join('');
/** Rows of a crop running to the horizon, with a roof at the end of them. */
function field(plant, roof) {
  const rows = Array.from({ length: 9 }, (_, i) => { const u = (i - 4) / 4; return path(`M${44 + u * 16} ${HZ + 5}L${44 + u * 62 - 5} ${H}h9L${44 + u * 16 + 1.6} ${HZ + 5}z`, '#5e4029'); }).join('');
  const crop = [[29, 0.55], [34, 0.8], [40.5, 1.1], [49, 1.5]].map(([y, k]) => Array.from({ length: 9 }, (_, i) => { const u = (i - 4) / 4, t = (y - HZ - 5) / (H - HZ - 5); return plant(44 + u * (16 + 46 * t) + 1, y, k); }).join('')).join('');
  return backdrop() + cloud(20, 8, 0.8) + rect(0, HZ + 5, W, H - HZ - 5, '#8a6a45') + rows + roof + crop;
}
const maize = (x, y, k) => line(`M${x} ${y}v${-6.4 * k}`, '#4f8a3c', 1 * k) + line(`M${x} ${y - 2 * k}q${-2 * k} ${-2.6 * k} ${-3 * k} ${-1 * k}M${x} ${y - 3 * k}q${2 * k} ${-2.6 * k} ${3 * k} ${-1 * k}`, '#5d9a45', 0.9 * k) + ellipse(x, y - 6.6 * k, 0.9 * k, 1.5 * k, '#e2b445');
const leafy = (x, y, k) => [[-2.6, -1.4], [2.6, -1.6], [-1.8, -3.4], [1.9, -3.6]].map(([dx, dy], i) => ellipse(x + dx * k * 0.7, y + dy * k, 2.1 * k, 1.1 * k, i % 2 ? '#86a83a' : '#6d8f2f')).join('') + circle(x, y - 4.9 * k, 0.9 * k, '#e8b4bd');
Object.assign(THUMBS, {
  'farm:crops': () => field(maize, cottage(64, 31, 11, 6, '#8a5a3c', THATCH, { lean: 0.6 })),
  'farm:tobacco': () => field(leafy, path('M56 24L62 17h18l6 7z', THATCH) + line('M59 24v6M66 24v6M73 24v6M83 24v6', TIMBER, 1) + [61, 64, 68, 71, 75, 78].map((x) => path(`M${x} 24.4l1.2 4.4h-2.4z`, '#6f4a22')).join('')),
  'wood:timber': () => { const log = (x, y, r) => circle(x, y, r, '#8a5f3a') + circle(x, y, r * 0.74, '#dcb27a') + circle(x, y, r * 0.3, '#b98a55', 0.8); return backdrop() + cloud(68, 8, 0.8) + [[8, 30], [20, 27], [33, 26], [70, 27], [82, 30]].map(([x, y], i) => line(`M${x} ${y + 9}V${y}`, '#5a4029', 1.6) + crown(x, y - 3, 5.6, i % 2 ? '#3f7a34' : '#4f8a3c')).join('') + [[46, 41], [54, 44]].map(([x, y]) => rect(x - 2.2, y - 2.6, 4.4, 3, '#6b4a2e') + ellipse(x, y - 2.6, 2.2, 0.9, '#d9ae78')).join('') + shadow(22, 47, 18, 2.4) + log(12, 43, 4.4) + log(21.4, 43, 4.4) + log(30.8, 43, 4.4) + log(16.7, 35.4, 4.4) + log(26, 35.4, 4.4) + log(21.4, 28, 4.4) + line('M66 47V31', '#7a5a38', 1.8) + path('M66 30l9 1.6q1.6 3.4 -0.6 6.6L66 35z', '#b9c3cc'); },
  'wood:dyewood': () => { const billet = (x, y) => circle(x, y, 2.7, '#7d5a3c') + circle(x, y, 2.05, '#c04a3e') + circle(x - 0.5, y - 0.5, 0.8, '#e08a72', 0.8); return backdrop() + cloud(18, 8, 0.8) + [[62, 27], [73, 26], [84, 29]].map(([x, y], i) => line(`M${x} ${y + 9}V${y}`, '#5a4029', 1.6) + crown(x, y - 3, 5.4, i % 2 ? '#3f7a34' : '#4f8a3c')).join('') + shadow(30, 47, 24, 2.6) + [0, 1, 2, 3, 4].map((r) => Array.from({ length: 8 - (r === 4 ? 2 : 0) }, (_, i) => billet(11 + i * 5.4 + (r % 2) * 2.4 + (r === 4 ? 4 : 0), 44 - r * 4.8)).join('')).join('') + line('M6 47V22M55 47V22', '#6b4a2e', 1.8) + barrel(66, 46, 1.3); },
  'quarry:stone': () => { const block = (x, y, w, h, c) => rect(x, y, w, h, c, 1, 0.5) + rect(x, y, w, h * 0.24, '#fff', 0.28) + rect(x, y + h * 0.82, w, h * 0.18, '#000', 0.14); return backdrop() + cloud(20, 7, 0.8) + path(`M30 ${H}V30h12v-9h14v-8h14V6h18V${H}z`, '#b7ae9c') + path('M30 30h12v3H30zM42 21h14v3H42zM56 13h14v3H56zM70 6h18v3H70z', '#d8d0be') + line('M46 30v16M52 26v20M60 20v26M66 18v28M76 12v34M83 12v34M42 38h46', '#8f8674', 0.8, 0.7) + line('M8 45L19 14M30 45L19 14M19 45V14', '#6b4a2e', 1.6) + line('M19 14v15', '#4a3a28', 0.8) + block(14.5, 29, 9, 6, '#cfc7b6') + block(4, 41, 12, 7.5, '#bfb7a6') + block(17, 42, 11, 7, '#d3cbba'); },
  'quarry:ore': () => { const lump = (x, y, r, c) => path(`M${x - r} ${y}l${r * 0.4} ${-r * 1.1}l${r * 0.8} ${-r * 0.2}l${r * 0.8} ${r * 0.9}l${-r * 0.3} ${r * 0.5}z`, c); return backdrop() + path(`M0 ${H}V26l16 -12 14 4 12 -10 18 3 14 9 14 -2V${H}z`, '#938b7c') + line('M52 10q-4 12 4 20M66 16q3 10 -3 16', '#4f9e86', 2, 0.85) + rect(18, 22, 20, 24, '#14110e') + line('M17 47V21M39 47V21', '#7a5a38', 3) + line('M14.500 20.500h27', '#8a6a45', 3.4) + line('M20 47l-6 4M36 47l6 4', '#6b4a2e', 1.4) + shadow(64, 47, 16, 2.4) + [[52, 46, 5, '#3c7f6b'], [60, 46, 6, '#4f9e86'], [70, 46, 5.4, '#7a7466'], [56, 40, 5, '#5fb097'], [65, 40, 5.4, '#4f9e86'], [61, 34.6, 4.6, '#c77b45'], [76, 47, 4, '#4f9e86']].map((a) => lump(...a)).join(''); },
  'park:grove': () => backdrop() + cloud(70, 9, 0.8) + line('M30 50Q38 40 48 37T64 25', '#c4a672', 5) + palm(14, 38, 1.9) + palm(27, 32, 1.2) + palm(72, 41, 2.1) + palm(60, 31, 1.1) + crown(43, 28, 3.6, '#4f8a3c') + bench(40, 44, 0.9) + circle(20, 46, 0.8, '#fff') + circle(24, 45, 0.8, '#ffd66b') + circle(80, 47, 0.8, '#fff'),
  'park:market': () => on(cloud(18, 8, 0.8) + booth(6, 38, 1.25, '#b3402e') + booth(33, 34, 1.05, '#d9c79b') + booth(58, 39, 1.3, '#3f7f9c') + barrel(29, 43, 1.1) + barrel(33, 44, 1.1) + palm(52, 33, 1.3), STONES),
  'park:garden': () => backdrop() + cloud(66, 9, 0.8) + [[8, 30, 20, 5], [36, 30, 18, 5], [62, 30, 20, 5], [2, 40, 24, 7], [33, 40, 22, 7], [62, 40, 24, 7]].map(([x, y, w, h], i) => rect(x, y, w, h, '#5e4029', 1, 1) + Array.from({ length: 6 }, (_, j) => circle(x + 2.4 + j * (w - 4) / 5, y + 0.6, 1.5, ['#e58fb0', '#7cc05a', '#ffd66b'][i % 3]) + circle(x + 2.4 + j * (w - 4) / 5, y + h - 1.6, 1.4, '#5aa045')).join('')).join('') + palm(30, 30, 1.2),
  'park:battery': () => on(rect(0, HZ, W, 8, '#2f8ea6') + rect(0, HZ + 8, W, H - HZ - 8, '#a98a60') + bigGun(6, 46, 1.05) + bigGun(38, 44, 1.05) + roger(76, 46, 26, 1.5) + barrel(68, 47, 1.1)),
  'decor:palm': () => on(palm(42, 44, 3.3)),
  'decor:tree': () => on(shadow(44, 45, 13, 2.6) + line('M44 45V28', '#6b4a2e', 3) + crown(44, 21, 9.5, '#4f8a3c')),
  'decor:shrub': () => on([28, 44, 60].map((x, i) => shadow(x, 42, 8, 1.8) + crown(x, 37, 5.4, i % 2 ? '#5d9a45' : '#477d36')).join('')),
  'decor:flowers': () => on([[26, 38], [36, 43], [45, 36], [54, 43], [63, 38], [40, 32], [58, 31]].map(([x, y], i) => line(`M${x} ${y + 5}v-5`, '#3f7a30', 1) + circle(x, y, 2.6, ['#fff3f6', '#e58fb0', '#ffd66b'][i % 3]) + circle(x, y, 0.9, '#d79a2b')).join('')),
  'decor:bench': () => on(shadow(44, 45, 19, 2.6) + bench(27, 37, 3.1)),
  'decor:lantern': () => on(shadow(42, 46, 6, 1.4) + rect(40.6, 12, 2.8, 34, '#5a4029') + line('M42 14h11', '#5a4029', 2) + circle(53, 21, 9, '#ffc25a', 0.3) + rect(49.800, 16, 6.400, 8.600, '#ffd27a', 1, 1) + line('M49.800 16h6.400M49.800 24.600h6.400', '#2b211a', 1.200)),
  'decor:torch': () => on(shadow(44, 46, 6, 1.4) + line('M44 46V22', '#5a4029', 3) + circle(44, 16, 10, '#ff8a2a', 0.25) + path('M38.500 21q-2 -8 5.500 -15q1 5 4 7q3 4 1.500 8z', '#ff8a2a') + path('M41.500 21q-.500 -5 2.800 -8q2.800 4 2.600 8z', '#ffd66b')),
  'decor:stall': () => on(shadow(44, 46, 20, 2.6) + booth(24, 46, 2.7, '#b3402e')),
  'decor:casks': () => on(shadow(44, 45, 20, 3) + barrel(33, 45, 3.2) + rect(43, 34, 12, 11, '#9a7146') + line('M43 34l12 11M43 45l12 -11', '#6b4a2e', 1) + barrel(61, 45, 2.7) + rect(37, 24, 10, 8, '#a87d4f')),
  'decor:fence': () => on(line('M16 34L72 32M16 40L72 39', '#7b5936', 2) + Array.from({ length: 10 }, (_, i) => rect(17 + i * 5.700, 26 + ((i * 7) % 4), 3.600, 19 - ((i * 7) % 4), i % 2 ? '#a58c6a' : '#8f7552', 1, 0.8)).join('')),
  'decor:cannon': () => on(bigGun(28, 45, 1.7)),
  'decor:anchor': () => on(shadow(44, 46, 13, 2.2) + circle(44, 14, 3, '#4a4f55') + circle(44, 14, 1.4, '#8ec6ee') + line('M44 17V43M37 21h14M31 33q1 10 13 11q12 -1 13 -11', '#3a3f45', 3)),
  'decor:boat': () => on(shadow(44, 45, 25, 3) + path('M18 32q26 7 52 0q-6 13 -26 13t-26 -13z', '#7f5a3a') + path('M18 32q26 7 52 0q-26 4 -52 0z', '#3a281b') + line('M30 30L62 40M58 29L28 41', '#c9a877', 1.6), SAND),
  'decor:flag': () => on(shadow(34, 46, 6, 1.4) + roger(34, 46, 38, 3.2)),
  'decor:fire': () => on(shadow(44, 45, 13, 2.4) + line('M32 45L44 16L56 45', '#5a4029', 2) + circle(44, 31, 5.6, '#2b2d30') + rect(38.400, 26.500, 11.200, 2, '#44484d') + path('M37 45q0 -8 7 -10q7 3 7 10z', '#ff8a2a') + path('M41 45q0 -5 3 -6q3.500 2 3 6z', '#ffd66b')),
});

// ---------- info-view map helpers ----------
function mapBase(c = '#17212d') { return rect(0, 0, W, H, c) + rect(0, 0, W, H, 'url(#fct-vignette)'); }
function mapRoads(c) { return line('M4 18H84M4 40H84M24 4V50M54 4V50', c, 3.2) + line('M4 18H84M4 40H84M24 4V50M54 4V50', lt(c, 0.25), 0.5, 0.6, '2 2'); }
function dots(list) { return list.map(([x, y, c]) => rect(x - 1.4, y - 0.9, 2.8, 1.8, c, 0.9, 0.5)).join(''); }
function blocks(colors, grid = false) {
  const cells = [[6, 6, 16, 10], [26, 6, 26, 10], [56, 6, 26, 10], [6, 20, 16, 18], [26, 20, 26, 18], [56, 20, 26, 18], [6, 42, 16, 6], [26, 42, 26, 6], [56, 42, 26, 6], [76, 6, 8, 10], [76, 20, 8, 18], [76, 42, 8, 6]];
  return cells.map(([x, y, w, h], i) => {
    const [c, o] = colors[i % colors.length];
    let s = rect(x, y, w, h, c, o, 1.2);
    if (grid) for (let gx = x + 4; gx < x + w; gx += 4) s += line(`M${gx} ${y}V${y + h}`, '#000', 0.4, 0.2);
    if (grid) for (let gy = y + 4; gy < y + h; gy += 4) s += line(`M${x} ${gy}H${x + w}`, '#000', 0.4, 0.2);
    return s;
  }).join('');
}
function face(x, y, c, mood) {
  const mouth = mood > 0 ? `M${x - 2.4} ${y + 1.2}q2.4 2.6 4.8 0` : mood < 0 ? `M${x - 2.4} ${y + 2.6}q2.4 -2.6 4.8 0` : `M${x - 2.2} ${y + 2}h4.4`;
  return circle(x, y, 5, c) + circle(x, y, 5, '#fff', 0.15) + circle(x - 1.8, y - 1.2, 0.8, '#1a1206', 0.8) + circle(x + 1.8, y - 1.2, 0.8, '#1a1206', 0.8) + line(mouth, '#1a1206', 1, 0.85);
}

/** One hidden <defs> block per document — the thumbnails reference these gradients by id. */
let defsInjected = false;
export function ensureThumbDefs(root) {
  if (defsInjected || !root) return;
  defsInjected = true;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('width', '0'); s.setAttribute('height', '0'); s.setAttribute('aria-hidden', 'true');
  s.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  s.innerHTML = `<defs>
    <linearGradient id="fct-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3f8fd6"/><stop offset=".55" stop-color="#8ec6ee"/><stop offset="1" stop-color="#d9ecf7"/></linearGradient>
    <linearGradient id="fct-grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cba54"/><stop offset="1" stop-color="#56993a"/></linearGradient>
    <linearGradient id="fct-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dff3ff" stop-opacity=".85"/><stop offset=".45" stop-color="#5f9ed6" stop-opacity=".3"/><stop offset="1" stop-color="#1d3d5a" stop-opacity=".6"/></linearGradient>
    <linearGradient id="fct-tank" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>
    <radialGradient id="fct-vignette"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient>
    <radialGradient id="fct-haze"><stop offset="0" stop-color="#b58cff" stop-opacity=".75"/><stop offset="1" stop-color="#5d2e8c" stop-opacity="0"/></radialGradient>
  </defs>`;
  root.appendChild(s);
}

/** Thumbnail markup for a catalogue id ('local', 'lodging', 'well', …) or null when none exists. */
export function thumb(id) {
  const fn = THUMBS[id];
  return fn ? wrap(fn(), 'is-' + String(id).replace(':', '-')) : null;
}
export const hasThumb = (id) => !!THUMBS[id];
/** Info-view map thumbnail ('land', 'well', …) — namespaced so it never collides with a service id. */
export const viewThumb = (view) => thumb('view:' + view);
