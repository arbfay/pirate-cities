// Drawing with the mouse: clicks, drags, unsteady hands and second thoughts. The real tools on the town without a renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { town } from './town.mjs';
import { callOff } from '../src/modules/tools/index.js';
import { createRoadTool } from '../src/modules/tools/roadtool.js';
import { createFarmTool } from '../src/modules/tools/landtool.js';
import { createParkTool, createDecorTool } from '../src/modules/tools/parktool.js';
import { createZoneTool } from '../src/modules/tools/zonetool.js';

/** A tool with a mouse: `press`, `move` and `lift` each play one frame, the way Input hands them over. */
function drawing(create = createRoadTool, options = { type: 'local' }) {
  const t = town(), said = [];
  t.world.roads.api.types = { local: { width: 12 } };
  t.world.roads.api.snap = (x, z, r) => t.net.snap(x, z, r);
  const env = {
    world: t.world, events: t.events, input: { drag: null, endedDrag: null, shift: true, alt: false }, dt: 1 / 60, time: 0, click: false, rightClick: false, overUI: false, picker: { thing: () => null }, pickNdc: () => null,
    at: { x: 0, z: 0 }, ground: () => env.at, pressed: () => false, audio: () => {}, notify: (kind, title, why) => said.push(why), act: (name, fn) => fn(),
  };
  const tool = create(env), frame = () => { tool.update(); env.input.endedDrag = null; env.click = false; };
  tool.enter(options);
  const mouse = {
    move(x, z, active = true) { env.at = x == null ? null : { x, z }; if (env.input.drag) env.input.drag.active = active; frame(); },
    press(x, z) { env.at = { x, z }; env.input.drag = { button: 0, active: false, startGround: { x, z }, startGroundValid: true }; frame(); },
    lift() { const d = env.input.drag; env.input.drag = null; env.input.endedDrag = d; env.click = !!d && !d.active; frame(); },
    escape: () => callOff(tool, env.input),
  };
  return { ...t, env, tool, mouse, said, frame, streets: () => t.world.roads.segments.size };
}

test('a drag lays a street from where it starts to where it is let go', () => {
  const { mouse, streets, tool } = drawing();
  mouse.press(0, 0); mouse.move(30, 0); mouse.move(90, 0); mouse.lift();
  assert.equal(streets(), 1);
  // the next drag starts afresh and does not carry on from the end of the last street
  mouse.press(0, 60); mouse.move(50, 60); mouse.move(90, 60); mouse.lift();
  assert.equal(streets(), 2);
  assert.ok(tool.cancel(), 'the end of the last street still offers to carry on');
});

test('a click with an unsteady hand is a click', () => {
  const { mouse, streets, said } = drawing();
  mouse.press(0, 0); mouse.move(2, 1); mouse.lift();
  assert.deepEqual(said, []);
  mouse.move(90, 0); mouse.press(90, 0); mouse.move(91, 2); mouse.lift();
  assert.equal(streets(), 1);
  // and the one after carries on from there
  mouse.press(90, 80); mouse.move(92, 80); mouse.lift();
  assert.equal(streets(), 2);
  assert.deepEqual(said, []);
});

test('Escape calls a street off, and so does letting go over the sky or a panel', () => {
  for (const off of ['escape', 'sky', 'panel']) {
    const { env, mouse, streets, tool, said } = drawing();
    mouse.press(0, 0); mouse.move(40, 0);
    if (off === 'escape') assert.ok(mouse.escape());
    if (off === 'panel') env.overUI = true;
    mouse.move(off === 'sky' ? null : 90, 0); mouse.lift();
    env.overUI = false;
    assert.equal(streets(), 0, off);
    assert.equal(tool.cancel(), false, off + ': nothing is left behind');
    assert.deepEqual(said, []);
  }
});

test('Escape in the middle of a drag leaves nothing behind: fields, parks, zones and rows of palms', () => {
  const things = {
    field: [createFarmTool, { type: 'crops' }, (t) => t.farms.list.length], park: [createParkTool, { type: 'grove' }, (t) => t.parks.list.length],
    zone: [createZoneTool, { type: 'cottage' }, (t) => { t.sync(); return t.grid.lots.length; }], palms: [createDecorTool, { type: 'palm' }, (t) => t.parks.decor.length],
  };
  for (const [what, [create, options, count]] of Object.entries(things)) for (const escape of [false, true]) {
    const t = drawing(create, options), { mouse } = t;
    t.env.input.shift = false;
    t.farms.plain = 0.8;
    t.roads.build([{ x: -200, z: 0 }, { x: 200, z: 0 }]);
    t.sync();
    Object.assign(t.world.zones.api, { cellsInRect: (...a) => t.grid.cellsInRect(...a), survey: (...a) => t.grid.survey(...a), paint: (...a) => t.grid.paintCells(...a) });
    mouse.press(-60, 10); mouse.move(-58, 12);
    const early = count(t);
    if (escape) assert.ok(mouse.escape(), what);
    mouse.move(-20, 40); mouse.move(20, 60); mouse.lift(); mouse.move(30, 60);
    assert.equal(count(t) > early, !escape, `${what}, ${escape ? 'called off' : 'finished'}`);
  }
});

test('a field or park let go over the sky is not laid out wherever the mouse comes back', () => {
  for (const [create, options, kind] of [[createFarmTool, { type: 'crops' }, 'farms'], [createParkTool, { type: 'grove' }, 'parks']]) {
    const t = drawing(create, options), { mouse } = t;
    t.env.input.shift = false;
    t.farms.plain = 0.8;
    t.roads.build([{ x: -200, z: 0 }, { x: 200, z: 0 }]);
    mouse.press(-60, 12); mouse.move(0, 60); mouse.move(null); mouse.lift(); mouse.move(20, 80);
    assert.equal(t[kind].list.length, 0, kind);
  }
});
