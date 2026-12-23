/**
 * Drawing fields.
 *
 *   hover       shows the soil: greener is richer, and a field of an ordinary size under the cursor
 *   click       sow that field      drag  a rectangle square to the street      Shift drag  paint freehand   [ ]  brush size
 *   next to a field of the same crop, the new ground joins it
 */
import { PAL, lin, arc } from './gfx.js';
import { drawRegion } from './parktool.js';
import { FARM_USES } from '../../shared/farmCatalog.js';

const money = (v) => `ƒ${Math.round(v).toLocaleString('en-US')}`, tint = (hex) => lin('#' + hex.toString(16).padStart(6, '0')), number = (v) => Math.round(v).toLocaleString('en-US');
const PLOT = { w: 48, d: 36 };   // what a click sows

/** What a field gives, in the words of its crop. */
export const givesText = (use, gives) => (use === 'crops' ? `feeds ${number(gives)}` : `${money(gives)}/week, cured and shipped`);
export const soilWord = (soil) => (soil >= 0.6 ? 'Rich soil' : soil >= 0.4 ? 'Fair soil' : 'Poor soil');

export function createFarmTool(env) {
  const { world } = env;
  const S = { use: 'crops', brush: 14, drag: null, plan: null, key: '', staged: null };
  const api = () => world.farms && world.farms.api, chart = (kind) => { const t = world.terrain.api; if (t && t.setLandChart) t.setLandChart(kind); };

  function enter(options = {}) { if (FARM_USES[options.type]) S.use = options.type; S.drag = null; S.key = ''; chart('soil'); }
  function exit() { S.drag = null; S.plan = null; S.key = ''; chart(null); }
  function cancel() { if (S.drag) { S.drag = null; return true; } return false; }

  /** The ordinary field round a spot, square to the street there. */
  function plot(g) {
    const hit = world.roads.api && world.roads.api.nearest ? world.roads.api.nearest(g.x, g.z, 60) : null, t = hit && hit.tangent, l = t ? Math.hypot(t.x, t.z) || 1 : 1;
    const u = t ? { x: t.x / l, z: t.z / l } : { x: 0, z: 1 }, v = { x: u.z, z: -u.x }, at = (a, b) => ({ x: g.x + u.x * a + v.x * b, z: g.z + u.z * a + v.z * b });
    return { a: at(-PLOT.w / 2, -PLOT.d / 2), b: at(PLOT.w / 2, PLOT.d / 2) };
  }
  const shapeOf = (g) => { const d = S.drag; return !d || !d.moved ? plot(g) : d.points ? { points: d.points, r: S.brush } : { a: d.a, b: { x: g.x, z: g.z } }; };
  /** The plan under the cursor, worked out again only when the answer could have changed. */
  function plan(shape) {
    const at = shape.a ? [shape.a.x, shape.a.z, shape.b.x, shape.b.z].map(Math.round).join() : `b${shape.points.length},${S.brush}`;
    const key = `${S.use}|${at}|${world.land.version}|${world.roads.version}|${world.buildings.version || 0}|${world.zones.version || 0}|${world.economy.money > 0}`;
    if (key !== S.key) { S.key = key; S.plan = api().survey(shape, S.use); }
    return S.plan;
  }
  function sow(shape) {
    const field = api() && env.act(FARM_USES[S.use].name, () => api().create(shape, S.use));
    env.audio(field ? 'place' : 'error');
    S.plan = null; S.key = '';
    return field;
  }

  function update() {
    if (env.pressed('BracketLeft')) S.brush = Math.max(6, S.brush - 4);
    if (env.pressed('BracketRight')) S.brush = Math.min(34, S.brush + 4);
    const g = env.ground(), { drag, shift, alt } = env.input;
    if (!g) { if (!drag) S.drag = null; return; }                    // let go over the sky
    if (drag && drag.button === 0 && !alt && !env.overUI) {
      if (!S.drag) S.drag = { a: { x: g.x, z: g.z }, points: shift ? [{ x: g.x, z: g.z }] : null, moved: false };
      const d = S.drag;
      if (drag.active && Math.hypot(g.x - d.a.x, g.z - d.a.z) > 6) d.moved = true;
      if (d.points) { const l = d.points[d.points.length - 1]; if (Math.hypot(l.x - g.x, l.z - g.z) > 4) d.points.push({ x: g.x, z: g.z }); }
    } else if (S.drag) {
      const shape = shapeOf(g), done = S.drag.moved || env.click;
      S.drag = null;
      if (done) sow(shape);
    } else if (env.click) sow(plot(g));
  }

  function draw() {
    const st = S.staged, g = st ? st.at : env.ground();
    if (!g || !api()) return;
    if (st) S.use = st.use;
    const def = FARM_USES[S.use], shape = st ? st.shape : shapeOf(g), p = plan(shape), { vec, groundY } = env, busy = !!(S.drag && S.drag.moved);
    if (shape.a) vec.polyline(api().dragRect(shape.a, shape.b).map((q) => ({ x: q.x, y: groundY(q.x, q.z) + 0.05, z: q.z })), { color: PAL.white, width: 1.6, dash: 3, alpha: 0.7, glow: 0.4, closed: true });
    if (!st && env.input.shift && !busy) vec.polyline(arc(g.x, g.z, S.brush, 0, Math.PI * 2, groundY), { color: PAL.white, width: 1.8, alpha: 0.8, glow: 0.6 });
    if (p.region && p.region.outline) drawRegion(env, p.region, p.ok ? tint(def.color) : PAL.bad, { alpha: p.ok ? 0.2 : 0.3, pattern: p.ok ? 0 : 4, line: p.ok ? PAL.goodHi : PAL.badHi });
    if (p.joins) drawRegion(env, p.joins.region, tint(def.color), { alpha: 0.08, width: 1.8, line: PAL.accentHi, glow: 0.6 });

    const chip = env.nextChip();
    if (p.ok) {
      const what = `${soilWord(p.soil)} ${Math.round(p.soil * 100)} %${p.worn > 0.2 ? `, ${Math.round(p.worn * 100)} % worn out` : ''} · ${givesText(S.use, p.gives)}`;
      chip.set({ value: money(p.cost), title: p.joins ? `Extend ${p.joins.name}` : def.name, sub: p.reached || p.joins ? `${what} · ${p.hands} hand${p.hands === 1 ? '' : 's'}` : `${what} · no street reaches it yet`, tone: p.reached || p.joins ? 'good' : 'accent' });
    } else chip.set({ value: 'Blocked', title: def.name, sub: p.reason === 'there is no room here' && api().soilAt(g.x, g.z) < 0.12 ? 'nothing would grow here' : p.reason || 'nothing would grow here', tone: 'bad' });
    const at = p.ok && !busy ? p.region : g;
    chip.place(at.x, groundY(at.x, at.z) + 7, at.z);
  }

  function stage(spec) {
    if (!spec) { S.staged = null; chart(null); return; }
    chart('soil');
    const shape = spec.a ? { a: spec.a, b: spec.b } : spec.points ? { points: spec.points, r: spec.r || S.brush } : plot(spec);
    S.staged = { use: spec.type || S.use, shape, at: spec.b || (spec.points && spec.points[0]) || spec };
  }

  return { name: 'farm', enter, exit, update, draw, cancel, stage, state: S, cursorStyle: () => 'crosshair' };
}
