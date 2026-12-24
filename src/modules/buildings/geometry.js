/**
 * Unit geometries for the instanced building parts. Every geometry has its base at y = 0 and spans
 * [-0.5, 0.5] on x/z so an instance matrix of scale (w, h, d) yields a w × h × d metre part.
 */
import * as THREE from 'three';

function tri(pos, nrm, uv, a, b, c, n, ua, ub, uc) {
  pos.push(...a, ...b, ...c);
  nrm.push(...n, ...n, ...n);
  uv.push(...ua, ...ub, ...uc);
}
function quad(pos, nrm, uv, a, b, c, d, n, ua, ub, uc, ud) {
  tri(pos, nrm, uv, a, b, c, n, ua, ub, uc);
  tri(pos, nrm, uv, a, c, d, n, ua, uc, ud);
}
function faceNormal(a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
function build(pos, nrm, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** Four slopes to a point, at y = 1. */
function hipGeometry() {
  const pos = [], nrm = [], uv = [];
  const A = [-0.5, 0, 0.5], B = [0.5, 0, 0.5], E = [0.5, 0, -0.5], F = [-0.5, 0, -0.5], T = [0, 1, 0];
  for (const [p, q] of [[A, B], [E, F], [B, E], [F, A]]) tri(pos, nrm, uv, p, q, T, faceNormal(p, q, T), [0, 0], [1, 0], [0.5, 1]);
  quad(pos, nrm, uv, F, E, B, A, [0, -1, 0], [0, 0], [1, 0], [1, 1], [0, 1]);
  return build(pos, nrm, uv);
}

/** Wedge (awning / shed roof): full height at z = -0.5 sloping to 0 at z = +0.5. */
function wedgeGeometry() {
  const pos = [], nrm = [], uv = [];
  const A = [-0.5, 0, 0.5], B = [0.5, 0, 0.5], E = [0.5, 0, -0.5], F = [-0.5, 0, -0.5];
  const G = [0.5, 1, -0.5], H = [-0.5, 1, -0.5];
  quad(pos, nrm, uv, A, B, G, H, faceNormal(A, B, G), [0, 0], [1, 0], [1, 1], [0, 1]);   // slope
  quad(pos, nrm, uv, E, F, H, G, [0, 0, -1], [0, 0], [1, 0], [1, 1], [0, 1]);            // back
  tri(pos, nrm, uv, B, E, G, [1, 0, 0], [0, 0], [1, 0], [1, 1]);
  tri(pos, nrm, uv, F, A, H, [-1, 0, 0], [0, 0], [1, 0], [0, 1]);
  quad(pos, nrm, uv, F, E, B, A, [0, -1, 0], [0, 0], [1, 0], [1, 1], [0, 1]);
  return build(pos, nrm, uv);
}

/**
 * Weather-beaten gable roof: a slab with real thickness, a ridge that sags in the middle and eaves that
 * kick out. Ridge along x at y = 1, eaves at z = ±0.5, and the gable ends are open so the wall below shows its own
 * material. `round` swells the slope and softens the ridge for thatch.
 */
function saggingRoofGeometry({ cols, sag, thick, kick, round = 0 }) {
  const pos = [], nrm = [], uv = [];
  const rows = round ? [0, 0.34, 0.72, 0.92, 1] : [0, 0.45, 1];
  const top = (i, r, s) => {
    const x = i / cols, v = rows[r];
    const dip = sag * 4 * x * (1 - x);
    // the half-width shrinks up the slope; thatch bulges outwards, boards droop a little
    const out = 0.5 * (1 - v) + (round ? round * Math.sin(Math.PI * v) : -0.018 * Math.sin(Math.PI * v));
    const y = v * (1 - dip) + (r === 0 ? -kick : 0) + (round && r === rows.length - 1 ? -0.03 : 0);
    return [x - 0.5, y, s * Math.max(0, out)];
  };
  const low = (i, r, s) => { const p = top(i, r, s); return [p[0], p[1] - thick * (round ? 1.35 : 1), p[2] * (round ? 0.93 : 0.985)]; };
  const add = (a, b, c, d, ua, ub, uc, ud) => quad(pos, nrm, uv, a, b, c, d, faceNormal(a, b, c), ua, ub, uc, ud);
  for (const s of [1, -1]) {
    // walk x forwards on the +z slope and backwards on -z so both wind outwards
    const X = (i) => (s > 0 ? i : cols - i);
    for (let i = 0; i < cols; i++) {
      const a = X(i), b = X(i + 1), ua = a / cols, ub = b / cols;
      for (let r = 0; r < rows.length - 1; r++) {
        add(top(a, r, s), top(b, r, s), top(b, r + 1, s), top(a, r + 1, s),
          [ua, rows[r]], [ub, rows[r]], [ub, rows[r + 1]], [ua, rows[r + 1]]);
      }
      add(low(a, 0, s), low(b, 0, s), top(b, 0, s), top(a, 0, s), [ua, 0], [ub, 0], [ub, 0.04], [ua, 0.04]);   // butt edge
      const R = rows.length - 1;
      add(low(b, 0, s), low(a, 0, s), low(a, R, s), low(b, R, s), [ub, 0], [ua, 0], [ua, 1], [ub, 1]);          // underside
    }
    for (const e of [0, cols]) {   // verge: the slab's cut end
      for (let r = 0; r < rows.length - 1; r++) {
        const q = [low(e, r, s), top(e, r, s), top(e, r + 1, s), low(e, r + 1, s)];
        if ((e === 0) === (s > 0)) q.reverse();
        add(q[0], q[1], q[2], q[3], [0, rows[r]], [0.03, rows[r]], [0.03, rows[r + 1]], [0, rows[r + 1]]);
      }
    }
  }
  const g = build(pos, nrm, uv);
  if (round) smoothSlopes(g);
  return g;
}

/** Just the two triangular walls under a gable, so a sagging roof never lets the wall show through it. */
function gableEndsGeometry() {
  const pos = [], nrm = [], uv = [];
  tri(pos, nrm, uv, [0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, 1, 0], [1, 0, 0], [0, 0], [1, 0], [0.5, 1]);
  tri(pos, nrm, uv, [-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, 1, 0], [-1, 0, 0], [0, 0], [1, 0], [0.5, 1]);
  return build(pos, nrm, uv);
}

/** Average normals of coincident vertices that face within ~50 degrees, so thatch reads as one soft skin. */
function smoothSlopes(g) {
  const p = g.attributes.position, n = g.attributes.normal, cells = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e4)).join();
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  }
  const src = n.array.slice();
  for (const ids of cells.values()) for (const i of ids) {
    let x = 0, y = 0, z = 0;
    for (const j of ids) {
      if (src[i * 3] * src[j * 3] + src[i * 3 + 1] * src[j * 3 + 1] + src[i * 3 + 2] * src[j * 3 + 2] < 0.64) continue;
      x += src[j * 3]; y += src[j * 3 + 1]; z += src[j * 3 + 2];
    }
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(i, x / l, y / l, z / l);
  }
}

/** Upturned ship's hull used as a roof: keel along x, bow at +x, transom stern at -x. */
function hullRoofGeometry() {
  const pos = [], nrm = [], uv = [];
  const N = 8, M = 6;
  const at = (i, j) => {
    const t = i / N, a = (j / M) * Math.PI;                 // j sweeps gunwale -> keel -> gunwale
    const beam = 0.5 * (t < 0.55 ? 0.80 + 0.20 * Math.sin((t / 0.55) * Math.PI / 2) : Math.cos(((t - 0.55) / 0.45) * Math.PI / 2 * 0.97));
    const rise = 0.86 + 0.14 * Math.sin(t * Math.PI);
    const c = Math.cos(a), s = Math.sin(a);
    return [t - 0.5 + 0.035 * s * t, Math.pow(s, 0.72) * rise, Math.sign(c) * Math.pow(Math.abs(c), 0.72) * Math.max(0.004, beam)];
  };
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
    quad(pos, nrm, uv, a, b, c, d, faceNormal(a, b, c), [i / N, j / M], [(i + 1) / N, j / M], [(i + 1) / N, (j + 1) / M], [i / N, (j + 1) / M]);
  }
  for (let j = 1; j < M - 1; j++) tri(pos, nrm, uv, at(0, 0), at(0, j), at(0, j + 1), [-1, 0, 0], [0, 0], [0.2, j / M], [0.2, (j + 1) / M]);
  const g = build(pos, nrm, uv);
  // the winding above faces inwards on this parametrisation: flip once here instead of per face
  const P = g.attributes.position.array, Q = g.attributes.normal.array, U = g.attributes.uv.array;
  for (let f = 0; f < P.length / 9; f++) {
    const e1 = [0, 1, 2].map((k) => P[f * 9 + 3 + k] - P[f * 9 + k]), e2 = [0, 1, 2].map((k) => P[f * 9 + 6 + k] - P[f * 9 + k]);
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const cx = (P[f * 9] + P[f * 9 + 3] + P[f * 9 + 6]) / 3, cy = (P[f * 9 + 1] + P[f * 9 + 4] + P[f * 9 + 7]) / 3, cz = (P[f * 9 + 2] + P[f * 9 + 5] + P[f * 9 + 8]) / 3;
    const flip = nx * cx * 0.4 + ny * cy + nz * cz < 0;
    if (flip) for (const [arr, k] of [[P, 3], [U, 2]]) for (let c = 0; c < k; c++) {
      const i1 = (f * 3 + 1) * k + c, i2 = (f * 3 + 2) * k + c, t = arr[i1]; arr[i1] = arr[i2]; arr[i2] = t;
    }
    const l = Math.hypot(nx, ny, nz) || 1, s = flip ? -1 : 1;
    for (let v = 0; v < 3; v++) { Q[(f * 3 + v) * 3] = (s * nx) / l; Q[(f * 3 + v) * 3 + 1] = (s * ny) / l; Q[(f * 3 + v) * 3 + 2] = (s * nz) / l; }
  }
  smoothSlopes(g);
  return g;
}

/** One frame of a ship on the stocks: a U-shaped timber in the x/y plane, 1 wide, 1 tall. */
function ribGeometry() {
  const pos = [], nrm = [], uv = [];
  const N = 8, T = 0.055, D = 0.5;
  const at = (i, r) => {
    const a = Math.PI + (i / N) * Math.PI;
    const c = Math.cos(a), s = Math.sin(a);
    return [Math.sign(c) * Math.pow(Math.abs(c), 0.7) * (0.5 - r), 1 + Math.sign(s) * Math.pow(Math.abs(s), 0.62) * (1 - r)];
  };
  for (let i = 0; i < N; i++) {
    const a = at(i, 0), b = at(i + 1, 0), c = at(i + 1, T), d = at(i, T);
    const V = (p, z) => [p[0], p[1], z];
    const face = (p, q, r, s) => quad(pos, nrm, uv, p, q, r, s, faceNormal(p, q, r), [0, 0], [1, 0], [1, 1], [0, 1]);
    face(V(a, D), V(b, D), V(c, D), V(d, D));
    face(V(b, -D), V(a, -D), V(d, -D), V(c, -D));
    face(V(b, D), V(a, D), V(a, -D), V(b, -D));
    face(V(d, D), V(c, D), V(c, -D), V(d, -D));
  }
  return build(pos, nrm, uv);
}

/** Coopered barrel: bulged staves. The hoops are painted by the cooperage texture (see materials.js). */
function barrelGeometry() {
  const pts = [[0, 0], [0.41, 0], [0.48, 0.26], [0.5, 0.5], [0.48, 0.74], [0.41, 1], [0, 0.97]];
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 8).toNonIndexed();
}

export function makeGeometries() {
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1);
  cyl.translate(0, 0.5, 0);
  const cylLow = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1);
  cylLow.translate(0, 0.5, 0);
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.rotateX(-Math.PI / 2);
  const panel = new THREE.PlaneGeometry(1, 1); // vertical, facing +z, base at y = 0
  panel.translate(0, 0.5, 0);
  return {
    box, cyl, cylLow, plane, panel,
    hip: hipGeometry(), wedge: wedgeGeometry(),
    // port town: roofs with age in them, a hull for a roof, ship frames and cooperage
    gableEnds: gableEndsGeometry(),
    roofSag: saggingRoofGeometry({ cols: 6, sag: 0.22, thick: 0.13, kick: 0.07 }),
    roofThatch: saggingRoofGeometry({ cols: 6, sag: 0.16, thick: 0.19, round: 0.07, kick: 0.05 }),
    hull: hullRoofGeometry(), rib: ribGeometry(), barrel: barrelGeometry(),
  };
}
