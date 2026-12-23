/**
 * Placing public buildings. The ghost snaps to the street front as a plot of whole cells with the building
 * standing on it, facing the walk; it shows the coverage radius, what the site costs, and in red every
 * house that would be pulled down to make room. Hold Shift to place it freely, turned with < and >.
 */
import { PAL, lin, arc } from './gfx.js';
import { drawFootprint, drawCage, drawPlot, makeDisc } from './shapes.js';
import { fromLocal } from '../../shared/plots.js';

import { SERVICE_TYPES as FALLBACK } from '../../shared/portServices.js';

export function createServiceTool(env) {
  const { world } = env;
  const disc = makeDisc();
  const S = { type: 'well', yawOffset: 0, staged: null, lastReason: null };

  const api = () => (world.services && world.services.api) || null;
  function def(type) {
    const a = api();
    const t = a && a.types && a.types[type];
    return t || FALLBACK[type] || FALLBACK.well;
  }
  function colorOf(d) {
    const hex = '#' + (d.color != null ? d.color : 0x4fc3f7).toString(16).padStart(6, '0');
    return lin(hex);
  }

  /** Placement options at the cursor: on the street front, or free with Shift held. */
  function optsFor(x, z) {
    if (!env.input.shift) return {};
    const r = world.roads && world.roads.api, hit = r && r.nearest ? r.nearest(x, z, 90) : null;
    return { snap: false, yaw: (hit && hit.point ? Math.atan2(hit.point.x - x, hit.point.z - z) : 0) + S.yawOffset };
  }

  function enter(options = {}) {
    if (options.type) S.type = options.type;
    S.yawOffset = 0;
  }
  function exit() {}
  function cancel() { if (S.yawOffset !== 0) { S.yawOffset = 0; return true; } return false; }

  function update() {
    const g = env.ground();
    if (env.pressed('Period')) S.yawOffset += Math.PI / 4;
    if (env.pressed('Comma')) S.yawOffset -= Math.PI / 4;
    if (!g || !env.click) return;
    const a = api();
    if (!a) return;
    const rec = env.act(def(S.type).name || S.type, () => a.place(S.type, g.x, g.z, optsFor(g.x, g.z)));
    if (rec) { env.audio('place'); S.yawOffset = 0; }
    else env.audio('error');
  }

  function draw() {
    const { groundY, vec } = env;
    const staged = S.staged;
    const g = staged ? staged.at : env.ground();
    if (!g) return;
    const type = staged ? staged.type : S.type;
    const d = def(type);
    const a = api(), opts = staged ? (staged.yaw != null ? { snap: false, yaw: staged.yaw } : {}) : optsFor(g.x, g.z);
    const res = a && typeof a.canPlace === 'function' ? a.canPlace(type, g.x, g.z, opts) : null;
    let ok = !!(res && res.ok), reason = res && res.reason;
    if (staged && staged.invalid != null) { ok = !staged.invalid; reason = staged.reason || 'blocked'; }
    const site = (res && res.site) || { x: g.x, z: g.z, yaw: 0 }, trade = ok && res ? res.siteFactor : 1, clears = (res && res.clears) || [];
    const svcCol = colorOf(d);
    const hi = ok ? PAL.goodHi : PAL.badHi;
    const box = { x: site.x, z: site.z, w: d.w || 24, d: d.d || 20, yaw: -site.yaw, height: d.height || 10, y: groundY(site.x, site.z) };

    // coverage
    if (d.radius) {
      disc(env, site.x, site.z, d.radius, svcCol, ok ? 0.9 : 0.5);
      vec.polyline(arc(site.x, site.z, d.radius, 0, Math.PI * 2, groundY), { color: svcCol, width: 2.0, alpha: 0.85, glow: 1.3, closed: false });
      vec.polyline(arc(site.x, site.z, d.radius * 0.7, 0, Math.PI * 2, groundY), { color: svcCol, width: 1.2, dash: 8, alpha: 0.35, glow: 0.4 });
    }
    // the plot it takes, and the houses that would have to go
    if (site.front) drawPlot(env, site.front, site.back, hi, { alpha: ok ? 0.22 : 0.5, pattern: ok ? 0 : 4 });
    for (const b of clears) {
      const gone = { x: b.x, z: b.z, w: b.w, d: b.d, yaw: -(b.yaw || 0), height: b.height, y: b.y };
      drawFootprint(env, gone, PAL.badHi, { width: 2.4, glow: 1.2, fill: true, fillAlpha: 0.5, pattern: 4 });
      drawCage(env, gone, PAL.bad, { walls: true, wallAlpha: 0.25, width: 2.0 });
    }
    drawFootprint(env, box, hi, { width: 2.6, glow: 1.4 });
    drawCage(env, box, ok ? PAL.accentHi : PAL.bad, { walls: true, wallAlpha: ok ? 0.85 : 0.5, width: 3.0 });
    // facing arrow, out towards the street
    const A = (across, forward) => { const p = fromLocal(site.x, site.z, site.yaw, across, box.d / 2 + forward); return { x: p.x, y: groundY(p.x, p.z), z: p.z }; };
    vec.polyline([A(-3, 2), A(0, 6), A(3, 2)], { color: hi, width: 2.6, alpha: 0.9, glow: 1.2 });

    const reach = d.radius ? `${d.radius} m coverage` : `Secures ƒ${d.capacity.toLocaleString('en-US')} port-wide`;
    const hint = clears.length ? `pulls down ${clears.length} house${clears.length > 1 ? 's' : ''}` : trade < 1 ? `${Math.round(trade * 100)}% trade · Needs a closer well` : opts.snap === false ? '< > to rotate' : 'Shift to place freely';
    const chip = env.nextChip();
    chip.set({
      value: ok ? `ƒ${(d.cost || 0).toLocaleString('en-US')}` : 'Blocked',
      title: d.name || type,
      sub: ok ? `${reach} · ${hint}` : reason || 'cannot build here',
      tone: ok ? (clears.length ? 'warn' : 'good') : 'bad',
    });
    chip.place(site.x, groundY(site.x, site.z) + (d.height || 10) + 6, site.z);
  }

  function stage(spec) {
    if (!spec) { S.staged = null; return; }
    S.type = spec.type || S.type;
    S.staged = { type: S.type, at: { x: spec.x, z: spec.z }, yaw: spec.yaw, invalid: spec.invalid, reason: spec.reason };
  }

  return { name: 'service', enter, exit, update, draw, cancel, stage, state: S, cursorStyle: () => 'copy' };
}
