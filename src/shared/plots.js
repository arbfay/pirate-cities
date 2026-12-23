/**
 * Plane geometry for plots of land. Points are { x, z } in world metres, polygons are arrays of points
 * (either winding, not repeated at the end). `yaw` is always a rotation about +Y as THREE applies it, so
 * a plot's local +Z — the way its building faces — points along (sin yaw, cos yaw) in the world.
 *
 * Everything that has to agree on "which way round is this rectangle" goes through here: placement,
 * picking, highlighting, clearing trees, levelling ground.
 */

/** Local offset (across, forward) → world, for something at (x, z) turned by `yaw`. */
export function fromLocal(x, z, yaw, across, forward) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: x + across * c + forward * s, z: z - across * s + forward * c };
}

/** World point → local { across, forward } of something at (x, z) turned by `yaw`. */
export function toLocal(x, z, yaw, px, pz) {
  const c = Math.cos(yaw), s = Math.sin(yaw), dx = px - x, dz = pz - z;
  return { across: dx * c - dz * s, forward: dx * s + dz * c };
}

/** Corners of a w × d rectangle: front-left, front-right, back-right, back-left. */
export function rectPoly(x, z, w, d, yaw = 0) {
  return [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([a, f]) => fromLocal(x, z, yaw, a, f));
}

/** Is (px, pz) inside the rectangle, grown by `pad` on every side? */
export function inRect(r, px, pz, pad = 0) {
  const l = toLocal(r.x, r.z, r.yaw || 0, px, pz);
  return Math.abs(l.across) <= r.w / 2 + pad && Math.abs(l.forward) <= r.d / 2 + pad;
}

/** Signed area; the sign gives the winding. */
export function signedArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j].x * poly[i].z - poly[i].x * poly[j].z;
  return a / 2;
}
export const polyArea = (poly) => Math.abs(signedArea(poly));

export function polyBounds(poly, pad = 0) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of poly) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  return { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
}

export function polyCentroid(poly) {
  let x = 0, z = 0, a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const k = poly[j].x * poly[i].z - poly[i].x * poly[j].z;
    a += k; x += (poly[i].x + poly[j].x) * k; z += (poly[i].z + poly[j].z) * k;
  }
  if (Math.abs(a) < 1e-9) return { x: poly[0].x, z: poly[0].z };
  return { x: x / (3 * a), z: z / (3 * a) };
}

/** Even-odd test, so it works for bent and concave outlines too. */
export function inPoly(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance from a point to the outline. */
export function edgeDistance(poly, x, z) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i], ax = b.x - a.x, az = b.z - a.z, l2 = ax * ax + az * az || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ax + (z - a.z) * az) / l2));
    best = Math.min(best, (x - a.x - ax * t) ** 2 + (z - a.z - az * t) ** 2);
  }
  return Math.sqrt(best);
}

/** Does `poly` hold every point of `inner`, give or take `slack` metres? */
export function holds(poly, inner, slack = 0) {
  return inner.every((p) => inPoly(poly, p.x, p.z) || edgeDistance(poly, p.x, p.z) <= slack);
}

/** Area shared by two CONVEX polygons (Sutherland–Hodgman). */
export function sharedArea(a, b) {
  const sign = signedArea(b) < 0 ? -1 : 1;
  let out = a;
  for (let i = 0; i < b.length && out.length; i++) {
    const p = b[i], q = b[(i + 1) % b.length], ex = (q.x - p.x) * sign, ez = (q.z - p.z) * sign;
    const side = (v) => ex * (v.z - p.z) - ez * (v.x - p.x);
    const src = out;
    out = [];
    for (let j = 0; j < src.length; j++) {
      const u = src[j], v = src[(j + 1) % src.length], su = side(u), sv = side(v);
      if (su >= 0) out.push(u);
      if (su >= 0 !== sv >= 0) { const t = su / (su - sv); out.push({ x: u.x + (v.x - u.x) * t, z: u.z + (v.z - u.z) * t }); }
    }
  }
  return out.length > 2 ? polyArea(out) : 0;
}

/**
 * The rectangle a building can stand in on a plot that may be bent or tapered: as wide as the plot is at
 * both its front and its back line, set behind whatever the kerb bulges into the plot.
 *
 * `front` and `back` are matching point lists along the kerb and along the rear boundary, both running
 * the same way. Among the depths on offer the roomiest rectangle wins; `least` (metres wide) stops a sharp
 * taper from being solved with a sliver.
 */
export function buildable(front, back, { least = 9 } = {}) {
  const n = front.length - 1, f0 = front[0], f1 = front[n], b0 = back[0], b1 = back[n];
  let ax = f1.x - f0.x, az = f1.z - f0.z;
  const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
  const mx = (f0.x + f1.x) / 2, mz = (f0.z + f1.z) / 2;
  let nx = -az, nz = ax;                                       // into the plot
  if (((b0.x + b1.x) / 2 - mx) * nx + ((b0.z + b1.z) / 2 - mz) * nz < 0) { nx = -nx; nz = -nz; }
  const local = (p) => [(p.x - mx) * ax + (p.z - mz) * az, (p.x - mx) * nx + (p.z - mz) * nz];
  const F = front.map(local), B = back.map(local);
  const near = Math.max(0, ...F.map((p) => p[1])), far = Math.min(...B.map((p) => p[1]));
  const along = (p, q, v) => (Math.abs(q[1] - p[1]) < 1e-6 ? p[0] : p[0] + ((q[0] - p[0]) * (v - p[1])) / (q[1] - p[1]));
  let best = null;
  for (let k = 0; k <= 8; k++) {
    const v1 = far - (far - near) * 0.6 * (k / 8);
    if (v1 - near < 8 && k) break;
    const u0 = Math.max(along(F[0], B[0], near), along(F[0], B[0], v1)), u1 = Math.min(along(F[n], B[n], near), along(F[n], B[n], v1));
    const w = u1 - u0, d = v1 - near;
    if (w <= 0 || d <= 0) continue;
    const score = w * (Math.min(d, 18) + 0.35 * Math.max(0, d - 18)) * (w < least ? w / least : 1);   // houses stand at the front: width counts for more
    if (!best || score > best.score * 1.0001) best = { score, w, d, u: (u0 + u1) / 2, v: (near + v1) / 2 };
  }
  if (!best) return null;
  return { x: mx + ax * best.u + nx * best.v, z: mz + az * best.u + nz * best.v, w: best.w, d: best.d, yaw: Math.atan2(-nx, -nz) };
}

/** Point on a plot from fractions: `s` along the kerb, `t` from the kerb (0) to the rear boundary (1). */
export function plotPoint(front, back, s, t) {
  const n = front.length - 1, f = Math.max(0, Math.min(1, s)) * n, i = Math.min(n - 1, Math.floor(f)), r = f - i;
  const fx = front[i].x + (front[i + 1].x - front[i].x) * r, fz = front[i].z + (front[i + 1].z - front[i].z) * r;
  const bx = back[i].x + (back[i + 1].x - back[i].x) * r, bz = back[i].z + (back[i + 1].z - back[i].z) * r;
  return { x: fx + (bx - fx) * t, z: fz + (bz - fz) * t };
}
