// The town keeps itself: when it is saved, when it is not, and what the player hears about it. On a stand-in browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { other, page, shelves } from './browser.mjs';
import { EventBus } from '../src/core/EventBus.js';
import { Saves } from '../src/core/Save.js';

const wait = (ms = 20) => new Promise((go) => setTimeout(go, ms));
const fresh = () => shelves.clear();
let windows = 0, clock = 0, draw = () => {};
performance.now = () => clock;
console.warn = () => {};                                      // the game says there why a save failed

/** A window of its own with a town in it: `opened` as main.js hands it over. */
async function town({ opened = null, config = {}, streets = 0 } = {}) {
  const nr = ++windows, store = await import(`../src/core/TownStore.js?w=${nr}`), saves = await import(`../src/modules/saves/index.js?w=${nr}`);
  const events = new EventBus(), notes = [], v = () => ({ version: 0 });
  const world = { seed: 7, size: 2048, landing: null, env: { weather: 'clear' }, time: { day: 1, year: 1680, hour: 9, elapsedGameSeconds: 0 }, economy: { cityName: 'Port', money: 100, population: 0, taxRate: { homes: 0.08 } }, roads: v(), zones: v(), buildings: v(), services: v(), parks: v(), farms: v(), woods: v(), quarries: v(), streets };
  world.saves = new Saves(world, events);
  world.saves.keep('roads', { save: () => ({ streets: world.streets }), load: (was) => { world.streets = was.streets; } });
  events.on('notification', (n) => notes.push(n));
  const cameraController = { getView: () => ({ target: { x: 0, y: 0, z: 0 }, distance: 1, yaw: 0, pitch: 1 }), setView() {} };
  if (opened) world.streets = JSON.parse(opened.text).parts.roads.streets;
  page.open();
  await saves.init({ world, events, engine: { onAfterRender: (fn) => { draw = fn; }, renderEnabled: true, renderer: { domElement: {} } }, cameraController, config, opened, input: { drag: false } });
  events.emit('game:ready');
  const api = world.saves.api, kept = async () => (await store.list()).map((t) => t.name), read = async () => JSON.parse((await store.read((await store.list())[0].id)).text).parts.roads.streets;
  const frames = setInterval(() => draw(), 1);
  frames.unref();
  return {
    world, events, notes, api, store, kept, read,
    street() { world.streets++; world.roads.version++; events.emit('history:changed', { undo: 'Street' }); },
    /** Seconds go by in front of the screen. */
    async watch(seconds) { clock += seconds * 1000; saves.update(0.016); await wait(30); },
  };
}

test('a look around leaves no trace, whatever the player does does', async () => {
  fresh();
  const t = await town();
  t.events.emit('trade:changed', {});                         // a ship comes in on her own
  t.world.time.elapsedGameSeconds += 500;
  await t.watch(30); page.hide(); await wait();
  assert.deepEqual(await t.kept(), []);
  assert.equal(await t.api.leave(), true);
  assert.deepEqual(await t.kept(), []);
  for (const act of [(o) => o.street(), (o) => o.events.emit('player:acted'), (o) => o.events.emit('city:renamed', 'Port')]) {
    fresh();
    const o = await town();
    act(o); await o.watch(30);
    assert.deepEqual(await o.kept(), ['Port']);
  }
});

test('leaving saves whatever was done last, a house pulled down in a pause too', async () => {
  fresh();
  const t = await town();
  t.street(); await t.api.now();
  t.events.emit('history:changed', { undo: 'Demolished', redo: null }); t.world.streets = 0;       // no street, no money, no hour differs
  page.close(); await wait();
  assert.equal(await t.read(), 0);
});

test('an old browser that never says the page is hidden still saves on the way out', async () => {
  fresh();
  const t = await town();
  t.street(); page.win.call('pagehide'); await wait();
  assert.equal(await t.read(), 1);
});

test('every two minutes on the wall, however slowly the game runs', async () => {
  fresh();
  const t = await town();
  t.street(); await t.watch(21);
  assert.equal(await t.read(), 1);
  t.street(); await t.watch(100);
  assert.equal(await t.read(), 1);
  await t.watch(21);
  assert.equal(await t.read(), 2);
});

test('the browser drops its shelves while the game goes on', async () => {
  fresh();
  const t = await town();
  t.street(); assert.equal(await t.api.now(), true);
  shelves.drop();
  t.street(); assert.equal(await t.api.now(), true);
  shelves.drop();
  t.street(); page.close(); await wait();
  assert.equal(await t.read(), 3);
});

test('a full disk: told once while playing, every time the player wants to leave, and there is a way out', async () => {
  fresh();
  const t = await town(), told = () => t.notes.splice(0).filter((n) => n.kind === 'warning').map((n) => n.title);
  t.street(); shelves.full = true;
  await t.watch(30); t.street(); await t.watch(200);
  assert.deepEqual(told(), ['The town is not being saved']);
  assert.equal(shelves.open.length, 1);                       // opening the shelves again makes no room
  for (const go of [() => t.api.leave(), () => t.api.again('http://game/?quality=low')]) {
    assert.equal(await go(), false);
    assert.equal(page.win.went, null);
    assert.deepEqual(told(), ['Still here: the town could not be saved']);
  }
  assert.match(t.api.state.why, /no room/);
  assert.equal(t.api.state.stuck, true);
  assert.equal(await t.api.leave({ anyway: true }), true);
  assert.equal(page.win.went, '/');
  shelves.full = false;                                       // room again, and nothing is said any more
  assert.equal(await t.api.now(), true);
  assert.equal(t.api.state.why, null); assert.equal(t.api.state.stuck, false);
});

test('whoever saves a town untouched wants to keep it', async () => {
  fresh();
  const t = await town();
  shelves.full = true;
  assert.equal(await t.api.now(), false);
  assert.equal(await t.api.leave(), false);
  shelves.full = false;
  page.hide(); await wait();
  assert.deepEqual(await t.kept(), ['Port']);
});

test('a part of the game that cannot be saved is no secret', async () => {
  fresh();
  const t = await town();
  t.street(); await t.api.now();
  t.world.saves.keep('parks', { save() { throw new Error('broken'); }, load() {} });
  for (const go of [() => t.api.now(), () => t.api.copy(), () => t.api.file(), () => t.api.leave()]) {
    t.notes.length = 0; t.street();
    assert.equal(await go(), false);
    assert.equal(t.notes.length, 1); assert.equal(t.notes[0].kind, 'warning');
    assert.match(t.notes[0].text, /load the page again/);
  }
  page.close(); await wait();
  assert.equal(await t.read(), 1);                            // what was saved before is safe
});

test('what still happens while the page is on its way out is saved as well', async () => {
  fresh();
  const t = await town();
  t.street(); assert.equal(await t.api.leave(), true);
  t.street(); await t.watch(130);                             // the start screen takes its time, or never comes
  assert.equal(await t.read(), 2);
  assert.equal(await t.api.again('http://game/?quality=low'), true);
  t.street(); page.close(); await wait();
  const saved = await t.store.asked();
  assert.equal(JSON.parse(saved.text).parts.roads.streets, 3);
});

test('a copy stays as it is, and a look at one makes no town', async () => {
  fresh();
  const t = await town();
  t.street(); await t.api.now(); await t.api.copy();
  const copy = (await t.store.list()).find((i) => i.copy), look = await town({ opened: await t.store.open(copy.id) });
  look.world.time.elapsedGameSeconds += 500;
  await look.watch(130); page.hide(); await wait();
  assert.equal((await t.store.list()).length, 2);
  assert.equal(await look.api.again('http://game/?quality=low'), true);
  assert.equal((await t.store.asked()).info.id, copy.id);
  look.street(); await look.api.now();
  assert.deepEqual((await t.store.list()).map((i) => i.copy).sort(), [false, false, true]);
  assert.equal(JSON.parse((await t.store.read(copy.id)).text).parts.roads.streets, 1);
});

test('one town in two windows: whoever has it open keeps it, the other goes on beside it', async () => {
  fresh();
  const t = await town();
  t.street(); await t.api.now();
  const [{ id }] = await t.store.list(), second = await import('../src/core/TownStore.js?w=second');
  const saved = await second.open(id);
  assert.equal(saved.taken, true);
  const o = await town({ opened: saved });
  assert.equal(o.notes[0].title, 'Open in two places');
  o.street(); await o.api.now();
  assert.equal((await t.store.list()).length, 2);
  assert.equal(JSON.parse((await t.store.read(id)).text).parts.roads.streets, 1);
});

test('a window that closes while another opens the same town: the newest is what opens', async () => {
  fresh();
  const t = await town();
  t.street(); await t.api.now();
  const [{ id }] = await t.store.list(), { text, info } = await t.store.read(id);
  await t.store.put({ ...info, id: 'x1' }, text);
  const leaves = other.holds('x1'), opening = t.store.open('x1');
  await wait(50);
  const newer = JSON.parse(text); newer.parts.roads.streets = 9;
  await t.store.put({ ...info, id: 'x1', savedAt: info.savedAt + 5 }, JSON.stringify(newer));
  leaves();
  const saved = await opening;
  assert.equal(saved.taken, false);
  assert.equal(JSON.parse(saved.text).parts.roads.streets, 9);
});

test('a town from a file is kept once it has opened, never before', async () => {
  fresh();
  const t = await town();
  t.street(); await t.api.now();
  const [{ id }] = await t.store.list(), { info, text } = await t.store.read(id);
  const file = await t.store.fromFile(new File([t.store.toFile(info, text)], 'town.json'));
  assert.equal((await t.store.list()).length, 1);
  const o = await town({ opened: file });
  await o.watch(30);
  assert.equal((await t.store.list()).length, 2);
  const bare = JSON.parse(await t.store.toFile(info, text).text());
  for (const i of [null, undefined, 5, { name: 7, picture: 'x' }]) assert.equal((await t.store.fromFile(new File([JSON.stringify({ ...bare, info: i })], 'x'))).info.name, 'A town');
});

test('pages made for pictures and tests save only when told to', async () => {
  fresh();
  const t = await town({ config: { headless: true } });
  t.street(); await t.watch(300); page.close(); await wait();
  assert.deepEqual(await t.kept(), []);
  assert.equal(await t.api.now(), true);
});
