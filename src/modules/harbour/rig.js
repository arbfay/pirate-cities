/**
 * Masts, yards, sails and standing rigging for the scanned hulls.
 *
 * The scans come with every rope modelled, which no real-time budget survives: decimated, the masts broke
 * into dashes at 200 m. So the hull is the scan and everything above the rail is built here, in metres of
 * the model (bow along +X, waterline at y = 0), from the hulls' own mast steps.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from '../../shared/random.js';
import { drawCrown, drawSkull } from '../../shared/flag.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/** `x` mast step, `deck` height there, `top` truck height, `beam` half width at the channels, `w` course width. */
export const RIGS = {
  galleon: {
    masts: [
      { x: -1.0, deck: 5.1, top: 30, beam: 4.2, w: 12.5, emblem: true },
      { x: 9.7, deck: 5.0, top: 26, beam: 3.4, w: 10.5 },
      { x: -9.2, deck: 8.2, top: 22.5, beam: 3.0, w: 9.0, lateen: true },
    ],
    sprit: [[13.5, 5.0], [21.5, 9.6]], stern: [-13.0, 9.6],
  },
  pinnace: {
    masts: [
      { x: -2.0, deck: 5.4, top: 28, beam: 4.4, w: 11.5 },
      { x: 9.3, deck: 5.4, top: 24, beam: 3.9, w: 9.5 },
      { x: -11.7, deck: 6.6, top: 21, beam: 3.6, w: 8.0, lateen: true },
    ],
    sprit: [[14.5, 5.2], [21.5, 9.2]], stern: [-18.0, 8.8],
  },
};

function spar(a, b, r0, r1 = r0, seg = 8) {
  const dir = b.clone().sub(a), len = dir.length(), g = new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len / 1.6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/** Bellied sheet between four corners (top-left, top-right, bottom-right, bottom-left), filling along `lee`. */
function sheet(tl, tr, br, bl, lee, belly) {
  const NU = 10, NV = 8, g = new THREE.PlaneGeometry(1, 1, NU, NV), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = 0.5 - p.getY(i);                    // v runs down from the yard
    const top = tl.clone().lerp(tr, u), foot = bl.clone().lerp(br, u);
    const q = top.lerp(foot, v);
    q.addScaledVector(lee, belly * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 0.86 + 0.02)));
    q.y += 0.10 * belly * Math.pow(v, 6) * Math.sin(Math.PI * u) * 3;                  // the foot arches clear of the deck
    p.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * @param {'galleon'|'pinnace'} kind
 * @param {{furled?:boolean, brace?:number}} o `brace`: how far the yards are hauled round, radians
 * @returns {{wood, rope, sail, emblem, ratline}} merged geometries (any may be null)
 */
export function buildRig(kind, { furled = false, brace = -0.85 } = {}) {
  const spec = RIGS[kind], out = { wood: [], rope: [], sail: [], emblem: [], ratline: [] };
  const yardDir = V(Math.sin(brace), 0, Math.cos(brace)), lee = V(Math.cos(brace), 0, -Math.sin(brace));
  const rope = (a, b, r = 0.045) => out.rope.push(spar(a, b, r, r, 4));

  for (const m of spec.masts) {
    const H = m.top - m.deck, at = (f) => m.deck + H * f, axis = (y) => V(m.x, y, 0);
    // lower mast, topmast and pole overlap at the tops, the way they are fidded
    out.wood.push(spar(axis(m.deck - 1.5), axis(at(0.47)), 0.42, 0.33, 10), spar(V(m.x + 0.34, at(0.40), 0), V(m.x + 0.34, at(0.80), 0), 0.24, 0.18), spar(axis(at(0.74)), axis(m.top), 0.14, 0.07));
    for (const [f, r] of [[0.44, 1.35], [0.77, 0.75]]) {
      const top = new THREE.CylinderGeometry(r, r * 0.72, 0.34, 12); top.translate(m.x + 0.12, at(f), 0); out.wood.push(top);
      const rim = new THREE.CylinderGeometry(r * 1.02, r * 1.02, 0.55, 12, 1, true); rim.translate(m.x + 0.12, at(f) + 0.42, 0); out.wood.push(rim);
    }
    // shrouds: one tarred web each side from the channels to the top, another above it
    for (const s of [-1, 1]) {
      const web = (y0, z0, half0, y1, z1, half1) => {
        const g = new THREE.BufferGeometry(), A = [m.x - half0 - 0.5, y0, z0 * s], B = [m.x + half0 - 0.5, y0, z0 * s], C = [m.x + half1, y1, z1 * s], D = [m.x - half1, y1, z1 * s];
        const h = Math.hypot(y1 - y0, z1 - z0);
        g.setAttribute('position', new THREE.Float32BufferAttribute([...A, ...B, ...C, ...A, ...C, ...D], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, h / 3, 0, 0, 1, h / 3, 0, h / 3], 2));
        g.computeVertexNormals();
        out.ratline.push(g);
      };
      web(m.deck - 0.4, m.beam, 1.5, at(0.43), 0.55, 0.45);
      web(at(0.46), 1.15, 0.55, at(0.76), 0.25, 0.25);
    }
    const yard = (f, width, r) => {
      const c = V(m.x + 0.55, at(f), 0), a = c.clone().addScaledVector(yardDir, -width / 2), b = c.clone().addScaledVector(yardDir, width / 2);
      out.wood.push(spar(c, a, r, r * 0.45, 7), spar(c, b, r, r * 0.45, 7));
      rope(a, axis(at(Math.min(1, f + 0.10)))); rope(b, axis(at(Math.min(1, f + 0.10))));
      return [a, b, c];
    };
    if (m.lateen) {
      // long slanting yard; the sail hangs triangular from it
      const c = V(m.x + 0.3, at(0.62), 0.35), d = V(-0.62, 0.72, 0.10).normalize(), L = H * 0.92;
      const peak = c.clone().addScaledVector(d, L * 0.50), foot = c.clone().addScaledVector(d, -L * 0.52);
      out.wood.push(spar(foot, peak, 0.15, 0.07));
      const clew = V(m.x - m.w * 0.62, m.deck + 2.5, 0.9);
      if (furled) out.sail.push(spar(foot.clone().lerp(peak, 0.06), foot.clone().lerp(peak, 0.94), 0.26, 0.16, 6));
      else out.sail.push(sheet(foot.clone().lerp(peak, 0.04), peak.clone().lerp(foot, 0.04), clew.clone().lerp(peak, 0.02), clew, V(0, 0, 1), 0.8));
      continue;
    }
    const w = m.w, [ya, yb] = yard(0.41, w * 1.12, 0.24), [ta, tb] = yard(0.72, w * 0.80, 0.17), [ga, gb] = yard(0.90, w * 0.52, 0.11);
    const drop = (p, y, k = 1) => { const q = axis(0).lerp(V(p.x, 0, p.z), k); q.y = y; return q; };
    if (furled) {
      for (const [a, b, r] of [[ya, yb, 0.36], [ta, tb, 0.27], [ga, gb, 0.18]]) {
        const mid = a.clone().lerp(b, 0.5); mid.y -= r * 0.4;
        for (const e of [a, b]) { const tip = mid.clone().lerp(e, 0.88); tip.y -= r * 0.3; out.sail.push(spar(mid, tip, r, r * 0.55, 7)); }
      }
    } else {
      const inset = (a, b) => [a.clone().lerp(b, 0.05), b.clone().lerp(a, 0.05)];
      const course = inset(ya, yb), topsail = inset(ta, tb), gallant = inset(ga, gb);
      for (const pair of [course, topsail, gallant]) for (const q of pair) q.y -= 0.18;
      out[m.emblem ? 'emblem' : 'sail'].push(sheet(course[0], course[1], drop(course[1], m.deck + 3.0, 1.04), drop(course[0], m.deck + 3.0, 1.04), lee, w * 0.17));
      out.sail.push(sheet(topsail[0], topsail[1], drop(course[1], at(0.45), 0.96), drop(course[0], at(0.45), 0.96), lee, w * 0.14));
      out.sail.push(sheet(gallant[0], gallant[1], drop(topsail[1], at(0.755), 0.96), drop(topsail[0], at(0.755), 0.96), lee, w * 0.08));
    }
  }

  // bowsprit, stays and headsails
  const [[sx0, sy0], [sx1, sy1]] = spec.sprit, [main, fore, mizzen] = spec.masts;
  const heel = V(sx0, sy0, 0), tip = V(sx1, sy1, 0), top = (m, f) => V(m.x, m.deck + (m.top - m.deck) * f, 0);
  out.wood.push(spar(heel, tip, 0.30, 0.12));
  rope(top(fore, 0.44), heel.clone().lerp(tip, 0.55)); rope(top(fore, 0.78), tip); rope(top(fore, 0.98), tip);
  rope(top(main, 0.44), V(fore.x - 0.6, fore.deck + 0.5, 0)); rope(top(main, 0.78), top(fore, 0.44)); rope(top(main, 0.98), top(fore, 0.78));
  rope(top(mizzen, 0.60), V(main.x - 0.6, main.deck + 0.5, 0));
  rope(top(mizzen, 0.98), V(spec.stern[0], spec.stern[1], 0));
  if (!furled) {
    const a = top(fore, 0.70), head = a.clone().lerp(tip, 0.06), tack = tip.clone().lerp(a, 0.05), clew = V(fore.x + 1.6, fore.deck + 3.2, 0.7);
    out.sail.push(sheet(head, head.clone().lerp(tack, 0.02), tack, clew, V(0, 0, 1), 0.7));
  }
  // ensign staff
  out.wood.push(spar(V(spec.stern[0], spec.stern[1] - 1.4, 0), V(spec.stern[0] - 0.9, spec.stern[1] + 3.6, 0), 0.10, 0.06));

  const merged = {};
  for (const [k, list] of Object.entries(out)) merged[k] = list.length ? mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false) : null;
  return merged;
}

/** Sailcloth: vertical seams, a few patches and tide marks. The main course carries a skull on black, or the crown. */
export function makeSailTexture(emblem = null) {
  const black = emblem === 'skull';
  const N = 512, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), rng = makeRng(black ? 71 : 70);
  const ground = black ? '#1a1714' : '#c9b48c';
  g.fillStyle = ground; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 90; i++) {                                         // weather stains, running down
    const x = rng() * N, y = rng() * N, r = 20 + rng() * 90, a = g.createRadialGradient(x, y, 0, x, y, r);
    a.addColorStop(0, black ? `rgba(92,82,68,${0.05 + rng() * 0.07})` : `rgba(${rng() < 0.6 ? '92,70,40' : '236,222,190'},${0.05 + rng() * 0.10})`); a.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = a; g.save(); g.translate(0, y); g.scale(1, 1.8); g.translate(0, -y); g.fillRect(x - r, y - r, 2 * r, 2 * r); g.restore();
  }
  if (black) drawSkull(g, N / 2, N * 0.47, 1.7, ground, '#cfc4a6');
  if (emblem === 'crown') drawCrown(g, N / 2, N * 0.52, 1.6, '#93261f');
  for (let i = 0; i <= 11; i++) {                                        // cloths, sewn edge to edge
    const x = i * N / 11;
    g.fillStyle = black ? 'rgba(120,108,90,0.20)' : 'rgba(74,54,30,0.30)'; g.fillRect(x - 1, 0, 2, N);
    g.fillStyle = 'rgba(255,245,220,0.10)'; g.fillRect(x + 1, 0, 2, N);
  }
  for (const y of [0.16, 0.30]) {                                        // reef bands with their points
    g.fillStyle = black ? 'rgba(110,98,80,0.16)' : 'rgba(84,62,36,0.20)'; g.fillRect(0, y * N - 5, N, 10);
    for (let i = 0; i < 22; i++) { g.fillStyle = 'rgba(40,28,14,0.55)'; g.fillRect((i + 0.5) * N / 22, y * N, 2, 20); }
  }
  for (let i = 0; i < 6; i++) {                                          // patches
    const x = rng() * N * 0.85, y = N * (0.34 + rng() * 0.55), w = 26 + rng() * 40, h = 24 + rng() * 34;
    if (emblem && Math.hypot(x - N / 2, y - N / 2) < 170) continue;
    g.fillStyle = black ? '#2a2620' : ['#b59a6c', '#d6c6a2', '#a98f6a'][i % 3]; g.fillRect(x, y, w, h);
    g.setLineDash([4, 4]); g.strokeStyle = 'rgba(40,28,14,0.6)'; g.strokeRect(x + 3, y + 3, w - 6, h - 6); g.setLineDash([]);
  }
  g.strokeStyle = 'rgba(50,36,18,0.75)'; g.lineWidth = 9; g.strokeRect(2, 2, N - 4, N - 4);     // bolt rope
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Shrouds and ratlines on alpha: 6 shrouds across, a rung every 38 cm. Repeats up the web. */
export function makeRatlineTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = '#2b2118';
  g.lineWidth = 5; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(6 + i * 23.2, 0); g.lineTo(6 + i * 23.2, 256); g.stroke(); }
  g.lineWidth = 3.5; for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(0, 16 + i * 32); g.lineTo(128, 16 + i * 32); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
