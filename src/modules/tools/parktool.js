/**
 * Parks, and the things that stand in them.
 *
 * Park tool       hover      shows the leftover ground a click would fill, up to streets, plots and water
 *                 click      fill it         drag  a rectangle square to the street
 *                 Shift drag paint freehand  [ ]   brush size
 *                 next to a park of the same style, the new ground joins it
 * Decorate tool   click      put one down    drag  a row of them        , .  turn
 *                 right click takes away what is under the cursor
 */
import { PAL, lin, arc } from './gfx.js';
import { fromLocal } from '../../shared/plots.js';
import { PARK_STYLES, DECOR } from '../../shared/parkCatalog.js';

const money = (v) => `ƒ${Math.round(v).toLocaleString('en-US')}`;
const tint = (hex) => lin('#' + hex.toString(16).padStart(6, '0'));

/** A park-shaped wash of colour with its outline (also used for selecting and demolishing one). */
export function drawRegion(env, region, color, { alpha = 0.3, pattern = 0, width = 3, line = null, glow = 1.2, lift = 0 } = {}) {
  const { vec, fill, groundY } = env, { window: win, keep } = region, P = (x, z) => ({ x, y: groundY(x, z) + 0.05, z });
  for (const loop of region.outline) vec.polyline(loop.map((p) => { const q = P(p.x, p.z); q.y += lift; return q; }), { color: line || color, width, alpha: 0.95, glow, closed: true });
  const data = [alpha, pattern, 0.55, 0];
  for (let j = 0; j < win.H - 1; j += 2) for (let i = 0; i < win.W; i++) {
    if (!keep[j * win.W + i]) continue;
    let e = i;
    while (e + 1 < win.W && e - i < 9 && keep[j * win.W + e + 1]) e++;
    const x0 = win.x(i) - 0.5, x1 = win.x(e) + 0.5, z0 = win.z(j) - 0.5, z1 = z0 + 2;
    fill.quad(P(x0, z0), P(x1, z0), P(x1, z1), P(x0, z1), [x0 / 4, z0 / 4, x1 / 4, z0 / 4, x1 / 4, z1 / 4, x0 / 4, z1 / 4], color, data);
    i = e;
  }
}

export function createParkTool(env) {
  const { world } = env;
  const S = { style: 'grove', brush: 7, drag: null, plan: null, key: '', staged: null };
  const api = () => world.parks && world.parks.api;

  function enter(options = {}) { if (PARK_STYLES[options.type]) S.style = options.type; S.drag = null; S.key = ''; }
  function exit() { S.drag = null; S.plan = null; S.key = ''; }
  function cancel() { if (S.drag) { S.drag = null; return true; } return false; }

  const shapeOf = (g) => {
    const d = S.drag;
    if (!d || !d.moved) return { x: g.x, z: g.z };
    return d.points ? { points: d.points, r: S.brush } : { a: d.a, b: g };
  };
  /** The plan under the cursor, worked out again only when the answer could have changed. */
  function plan(g) {
    const a = api();
    if (!a) return null;
    const shape = shapeOf(g), at = shape.a ? `r${Math.round(shape.a.x)},${Math.round(shape.a.z)},${Math.round(g.x)},${Math.round(g.z)}`
      : shape.points ? `b${shape.points.length},${S.brush}` : `f${Math.round(g.x / 2)},${Math.round(g.z / 2)}`;
    const town = `${S.style}|${world.land.version}|${world.roads.version}|${world.buildings.version || 0}|${world.zones.version || 0}`;
    const key = town + at;
    if (key === S.key) return S.plan;
    // while hovering, one fill answers for every spot inside it
    if (!shape.a && !shape.points && S.plan && S.plan.ok && S.town === town && S.plan.filled && S.plan.region.inside(g.x, g.z)) return S.plan;
    S.key = key;
    S.town = town;
    S.plan = a.survey(shape, S.style);
    S.plan.filled = !shape.a && !shape.points;
    return S.plan;
  }

  function lay(shape) {
    const park = api() && env.act(PARK_STYLES[S.style].name, () => api().create(shape, S.style));
    env.audio(park ? 'place' : 'error');
    S.plan = null;
    S.key = '';
    return park;
  }

  function update() {
    if (env.pressed('BracketLeft')) S.brush = Math.max(3, S.brush - 2);
    if (env.pressed('BracketRight')) S.brush = Math.min(21, S.brush + 2);
    const g = env.ground(), { drag, shift, alt } = env.input;
    if (!g) { if (!drag) S.drag = null; return; }                    // let go over the sky
    if (drag && drag.button === 0 && !alt && !env.overUI) {
      if (!S.drag) S.drag = { a: { x: g.x, z: g.z }, points: shift ? [{ x: g.x, z: g.z }] : null, moved: false };
      const d = S.drag;
      if (drag.active && Math.hypot(g.x - d.a.x, g.z - d.a.z) > 4) d.moved = true;
      if (d.points) { const l = d.points[d.points.length - 1]; if (Math.hypot(l.x - g.x, l.z - g.z) > 2) d.points.push({ x: g.x, z: g.z }); }
    } else if (S.drag) {
      const shape = shapeOf(g), done = S.drag.moved || env.click;
      S.drag = null;
      if (done) lay(shape);
    } else if (env.click) lay({ x: g.x, z: g.z });
  }

  function draw() {
    const staged = S.staged, g = staged ? staged.at : env.ground();
    if (!g || !api()) return;
    if (staged) S.style = staged.style;
    const def = PARK_STYLES[S.style], p = staged ? staged.plan : plan(g), { vec, groundY } = env;
    const d = staged ? null : S.drag, busy = !!(d && d.moved);
    if (busy && !d.points) {
      const c = api().dragRect(d.a, g).map((q) => ({ x: q.x, y: groundY(q.x, q.z) + 0.05, z: q.z }));
      vec.polyline(c, { color: PAL.white, width: 1.6, dash: 3, alpha: 0.7, glow: 0.4, closed: true });
    } else if (!staged && env.input.shift) vec.polyline(arc(g.x, g.z, S.brush, 0, Math.PI * 2, groundY), { color: PAL.white, width: 1.8, alpha: 0.8, glow: 0.6 });
    if (p && p.region && p.region.outline) drawRegion(env, p.region, p.ok ? tint(def.color) : PAL.bad, { alpha: p.ok ? 0.2 : 0.3, pattern: p.ok ? 0 : 4, line: p.ok ? PAL.goodHi : PAL.badHi });
    if (p && p.joins) drawRegion(env, p.joins.region, tint(def.color), { alpha: 0.08, width: 1.8, line: PAL.accentHi, glow: 0.6 });

    const chip = env.nextChip();
    const hint = busy ? 'Release to lay it out' : staged ? 'Click to lay it out' : 'Click to fill · drag for a rectangle · Shift to paint';
    if (p && p.ok) chip.set({ value: money(p.cost), title: p.joins ? `Extend ${p.joins.name}` : def.name, sub: `${Math.round(p.area).toLocaleString('en-US')} m² · ${hint}`, tone: 'good' });
    else if (p && p.filled && /too open/.test(p.reason)) chip.set({ value: `${money(def.cost)}/m²`, title: def.name, sub: 'Open ground: drag out a rectangle, or hold Shift and paint', tone: 'accent' });
    else chip.set({ value: 'Blocked', title: def.name, sub: (p && p.reason) || 'nothing to lay out here', tone: 'bad' });
    const at = p && p.ok && !busy ? p.region : g;
    chip.place(at.x, groundY(at.x, at.z) + 7, at.z);
  }

  function stage(spec) {
    if (!spec) { S.staged = null; return; }
    const style = spec.style || spec.type || S.style, shape = spec.a ? { a: spec.a, b: spec.b } : spec.points ? { points: spec.points, r: spec.r || S.brush } : { x: spec.x, z: spec.z };
    const p = api().survey(shape, style);
    p.filled = !spec.a && !spec.points;
    S.staged = { style, plan: p, at: spec.b || (spec.points && spec.points[0]) || shape };
  }

  return { name: 'park', enter, exit, update, draw, cancel, stage, state: S, cursorStyle: () => 'crosshair' };
}

export function createDecorTool(env) {
  const { world, events } = env;
  const S = { type: 'palm', turn: 0, drag: null, ghost: '', staged: null };
  const api = () => world.parks && world.parks.api;
  const props = () => world.props && world.props.api;

  function hideGhost() { if (S.ghost && props()) props().removeSet('ghost'); S.ghost = ''; }
  function enter(options = {}) { if (DECOR[options.type]) S.type = options.type; S.turn = 0; S.drag = null; hideGhost(); }
  function exit() { S.drag = null; hideGhost(); }
  function cancel() { if (S.drag) { S.drag = null; return true; } if (S.turn) { S.turn = 0; return true; } return false; }

  const yawAt = (x, z) => api().facing(S.type, x, z) + S.turn;
  function put(x, z, yaw, quiet) {
    const d = env.act(DECOR[S.type].name, () => api().decorate(S.type, x, z, { yaw, silent: quiet }));
    if (d) { env.audio('place'); hideGhost(); }
    return d;
  }

  function update() {
    const a = api(), g = env.ground();
    if (!a) return;
    if (env.pressed('Period')) S.turn -= Math.PI / 12;
    if (env.pressed('Comma')) S.turn += Math.PI / 12;
    if (!g) { hideGhost(); return; }
    const def = DECOR[S.type], { drag, alt } = env.input;
    if (env.rightClick) {
      const hit = env.picker.thing(env.pickNdc()) || a.thingAt(g.x, g.z);
      if (hit && takeAway(env, hit)) { env.audio('bulldoze'); events.emit('economy:changed', world.economy); }
      return;
    }
    if (drag && drag.button === 0 && !alt && !env.overUI) {
      if (!S.drag) S.drag = { x: g.x, z: g.z, n: 0 };
      const d = S.drag, dx = g.x - d.x, dz = g.z - d.z, l = Math.hypot(dx, dz);
      if (!drag.active || l < def.step) return;
      // walk from the last one towards the cursor, a pace at a time
      if (!d.n && !def.along) { put(d.x, d.z, yawAt(d.x, d.z), true); d.n++; }
      for (let s = def.step; s <= l && d.n < 400; s += def.step) {
        const x = d.x + (dx / l) * (def.along ? s - def.step / 2 : s), z = d.z + (dz / l) * (def.along ? s - def.step / 2 : s);
        put(x, z, def.along ? Math.atan2(dx, dz) - Math.PI / 2 : yawAt(x, z), true);
        d.n++;
      }
      const steps = Math.floor(l / def.step) * def.step;
      d.x += (dx / l) * steps; d.z += (dz / l) * steps;
    } else if (S.drag) {
      const once = !S.drag.n && env.click;
      S.drag = null;
      if (once && !put(g.x, g.z, yawAt(g.x, g.z), false)) env.audio('error');
    } else if (env.click && !put(g.x, g.z, yawAt(g.x, g.z), false)) env.audio('error');
  }

  function draw() {
    const a = api(), staged = S.staged, g = staged || env.ground();
    if (!g || !a) { hideGhost(); return; }
    const def = DECOR[S.type], { vec, groundY } = env, ok = a.canDecorate(S.type, g.x, g.z), yaw = yawAt(g.x, g.z), r = Math.max(0.7, def.r * 1.15);
    vec.polyline(arc(g.x, g.z, r, 0, Math.PI * 2, groundY), { color: ok.ok ? PAL.goodHi : PAL.badHi, width: 2.4, alpha: 0.95, glow: 1.1 });
    if (!def.free) {
      const A = (u, v) => { const p = fromLocal(g.x, g.z, yaw, u, v); return { x: p.x, y: groundY(p.x, p.z), z: p.z }; };
      vec.polyline([A(-0.5, r + 0.4), A(0, r + 1.2), A(0.5, r + 0.4)], { color: PAL.accentHi, width: 2.2, alpha: 0.9, glow: 0.9 });
    }
    // the thing itself, standing where it would go
    const key = ok.ok && !S.drag ? `${S.type}|${g.x.toFixed(1)}|${g.z.toFixed(1)}|${yaw.toFixed(2)}` : '';
    if (key !== S.ghost) { if (key && props()) props().placeSet('ghost', [{ kind: def.kinds[0], x: g.x, z: g.z, yaw, s: 1 }]); else hideGhost(); S.ghost = key; }
    const chip = env.nextChip();
    if (ok.ok) chip.set({ value: money(def.cost), title: def.name, sub: `${def.free ? '' : '< > to turn · '}drag for a row · right-click takes away`, tone: 'good' });
    else chip.set({ value: 'Blocked', title: def.name, sub: ok.reason, tone: 'bad' });
    chip.place(g.x, groundY(g.x, g.z) + (def.kinds[0].startsWith('palm') || def.kinds[0].startsWith('tree') ? 10 : 4.5), g.z);
  }

  function stage(spec) {
    if (!spec) { S.staged = null; hideGhost(); return; }
    if (DECOR[spec.type]) S.type = spec.type;
    S.staged = { x: spec.x, z: spec.z };
  }

  return { name: 'decor', enter, exit, update, draw, cancel, stage, state: S, cursorStyle: () => 'copy' };
}

/** Remove a picked thing: a decoration (half its price back) or something the park came with. */
export function takeAway(env, hit) {
  const a = env.world.parks.api;
  return env.act(hit.decor ? `Took away: ${hit.decor.name}` : `Cleared from ${hit.park.name}`, () => (hit.decor ? a.removeDecor(hit.decor.id, { refund: true }) : a.clearItem(hit.park, hit.item)));
}
