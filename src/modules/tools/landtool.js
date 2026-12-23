/**
 * Drawing what works the land: fields, woodcutting, quarries. One tool in three sets of clothes (WORK below).
 *
 *   hover       shows on the ground where it is worth doing, and a piece of an ordinary size under the cursor
 *   click       take that piece      drag  a rectangle square to the street      Shift drag  paint freehand   [ ]  brush size
 *   next to a piece used for the same, the new ground joins it
 */
import { PAL, lin, arc } from './gfx.js';
import { drawRegion } from './parktool.js';
import { FARM_USES } from '../../shared/farmCatalog.js';
import { WOOD_USES, QUARRY_USES } from '../../shared/workCatalog.js';
import { AREA_KINDS } from '../../shared/areaKinds.js';

const money = (v) => `ƒ${Math.round(v).toLocaleString('en-US')}`, tint = (hex) => lin('#' + hex.toString(16).padStart(6, '0')), number = (v) => Math.round(v).toLocaleString('en-US'), pct = (v) => `${Math.round(v * 100)} %`;
const word = (v, [good, fair, poor]) => (v >= 0.6 ? good : v >= 0.4 ? fair : poor);
const SOIL = ['Rich soil', 'Fair soil', 'Poor soil'], WOODS = ['Thick woods', 'Open woods', 'Thin woods'], ROCK = ['Good rock', 'Fair rock', 'Loose rock'], ORE = ['Rich vein', 'Fair vein', 'Poor vein'];

/**
 * Per kind of ground: its uses, the chart that shows where it is worth it, what a click takes (metres), and in words
 *   ground(area)       how good the ground is, for a plan or for an area that is there
 *   gives(plan)        what it would give
 *   lift               metres its outline is drawn above the ground, to show over the trees
 *   nothing            why not, where there is none of it at all
 */
export const WORK = {
  farm: {
    uses: FARM_USES, chart: () => 'soil', plot: { w: 48, d: 36 }, nothing: 'nothing would grow here',
    ground: (a) => `${word(a.soil, SOIL)} ${pct(a.soil)}${a.worn > 0.2 ? `, ${pct(a.worn)} worn out` : ''}`,
    gives: (use, p) => (use === 'crops' ? `feeds ${number(p.gives)}` : `${money(p.gives)}/week, cured and shipped`),
  },
  wood: {
    uses: WOOD_USES, lift: 7, chart: () => 'woods', plot: { w: 60, d: 48 }, nothing: 'no woods here',
    ground: (a) => `${word(a.thick, WOODS)}${a.stand < 0.95 ? `, ${pct(a.stand)} still standing` : ''}`,
    gives: (use, p) => (use === 'timber' ? `${number(p.gives)} loads a week, later ${number(p.lasting)}` : `${money(p.gives)}/week, later ${money(p.lasting)}`),
  },
  quarry: {
    uses: QUARRY_USES, chart: (use) => (use === 'ore' ? 'ore' : 'rock'), plot: { w: 44, d: 36 }, nothing: (use) => (use === 'ore' ? 'no copper here' : 'no rock here'),
    ground: (a) => (a.use === 'ore' ? `${word(a.ore, ORE)}${a.vein < 0.95 ? `, ${pct(a.vein)} left` : ''}` : word(a.rock, ROCK)),
    gives: (use, p) => (use === 'stone' ? `${number(p.gives)} loads a week` : `${money(p.gives)}/week, shipped`),
  },
};

export const createFarmTool = (env) => createLandTool(env, 'farm');
export const createWoodTool = (env) => createLandTool(env, 'wood');
export const createQuarryTool = (env) => createLandTool(env, 'quarry');

function createLandTool(env, kind) {
  const { world } = env, work = WORK[kind], { uses, plot: PLOT } = work;
  const S = { use: Object.keys(uses)[0], brush: 14, drag: null, plan: null, key: '', staged: null };
  const api = () => AREA_KINDS[kind].of(world), chart = (on) => { const t = world.terrain.api; if (t && t.setLandChart) t.setLandChart(on ? work.chart(S.use) : null); };
  const none = () => (typeof work.nothing === 'function' ? work.nothing(S.use) : work.nothing);

  function enter(options = {}) { if (uses[options.type]) S.use = options.type; S.drag = null; S.key = ''; chart(true); }
  function exit() { S.drag = null; S.plan = null; S.key = ''; chart(false); }
  function cancel() { if (S.drag) { S.drag = null; return true; } return false; }

  /** A piece of the ordinary size round a spot, square to the street there. */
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
    const area = api() && env.act(uses[S.use].name, () => api().create(shape, S.use));
    env.audio(area ? 'place' : 'error');
    S.plan = null; S.key = '';
    return area;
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
    const def = uses[S.use], shape = st ? st.shape : shapeOf(g), p = plan(shape), { vec, groundY } = env, busy = !!(S.drag && S.drag.moved);
    if (shape.a) vec.polyline(api().dragRect(shape.a, shape.b).map((q) => ({ x: q.x, y: groundY(q.x, q.z) + 0.05, z: q.z })), { color: PAL.white, width: 1.6, dash: 3, alpha: 0.7, glow: 0.4, closed: true });
    if (!st && env.input.shift && !busy) vec.polyline(arc(g.x, g.z, S.brush, 0, Math.PI * 2, groundY), { color: PAL.white, width: 1.8, alpha: 0.8, glow: 0.6 });
    if (p.region && p.region.outline) drawRegion(env, p.region, p.ok ? tint(def.color) : PAL.bad, { alpha: p.ok ? 0.2 : 0.3, pattern: p.ok ? 0 : 4, line: p.ok ? PAL.goodHi : PAL.badHi, lift: work.lift });
    if (p.joins) drawRegion(env, p.joins.region, tint(def.color), { alpha: 0.08, width: 1.8, line: PAL.accentHi, glow: 0.6, lift: work.lift });

    const chip = env.nextChip();
    if (p.ok) {
      const near = p.reached || p.joins, what = `${work.ground({ ...p, use: S.use })} · ${work.gives(S.use, p)}`;
      chip.set({ value: money(p.cost), title: p.joins ? `Extend ${p.joins.name}` : def.name, sub: near ? `${what} · ${p.hands} hand${p.hands === 1 ? '' : 's'}` : `${what} · no street comes near it yet`, tone: near ? 'good' : 'accent' });
    } else chip.set({ value: 'Blocked', title: def.name, sub: !p.reason || p.reason === 'there is no room here' ? none() : p.reason, tone: 'bad' });
    const at = p.ok && !busy ? p.region : g;
    chip.place(at.x, groundY(at.x, at.z) + 7, at.z);
  }

  function stage(spec) {
    if (!spec) { S.staged = null; chart(false); return; }
    if (uses[spec.type]) S.use = spec.type;
    chart(true);
    const shape = spec.a ? { a: spec.a, b: spec.b } : spec.points ? { points: spec.points, r: spec.r || S.brush } : plot(spec);
    S.staged = { use: spec.type || S.use, shape, at: spec.b || (spec.points && spec.points[0]) || spec };
  }

  return { name: kind, enter, exit, update, draw, cancel, stage, state: S, cursorStyle: () => 'crosshair' };
}
