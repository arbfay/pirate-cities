// The few sounds the game makes: each says its piece and stops, and nothing is heard unless something has happened.
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventBus } from '../src/core/EventBus.js';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
/** A sound engine that only writes down what it is told: [starts, stops] of every source. */
const heard = [];
class Param {
  set value(v) { this.set(v); }
  set(v, t = 0) { assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0, `a dial set to ${v} at ${t}`); }
  setValueAtTime(v, t) { this.set(v, t); }
  exponentialRampToValueAtTime(v, t) { this.set(v, t); assert.ok(v > 0, 'a fade like this never reaches nothing'); }
}
class Context {
  constructor() { Context.last = this; this.state = 'running'; this.currentTime = 5; this.sampleRate = 8000; this.destination = {}; }
  node(more) { return { gain: new Param(), frequency: new Param(), Q: new Param(), connect() {}, ...more }; }
  source() { const s = [NaN, NaN]; heard.push(s); return this.node({ start(t) { s[0] = t; }, stop(t) { s[1] = t; } }); }
  createGain() { return this.node(); }
  createBiquadFilter() { return this.node(); }
  createDynamicsCompressor() { return this.node(); }
  createOscillator() { return this.source(); }
  createBufferSource() { return this.source(); }
  createBuffer(_, n) { const d = new Float32Array(n); return { getChannelData: () => d }; }
  resume() { this.state = 'running'; }
  suspend() { this.state = 'suspended'; }
  close() { this.state = 'closed'; }
}
const touch = {};
globalThis.window = { AudioContext: Context, addEventListener: (type, fn) => { touch[type] = fn; }, removeEventListener: (type) => { delete touch[type]; } };
globalThis.document = { hidden: false };
const { SOUNDS, Kit } = await import('../src/modules/audio/sounds.js');
const audio = await import('../src/modules/audio/index.js');

test('every sound starts at once, dies away and leaves nothing running', () => {
  for (const [name, play] of Object.entries(SOUNDS)) {
    heard.length = 0;
    const end = play(new Kit(new Context(), {}), 10);
    assert.ok(heard.length > 0 && end > 10 && end < 18, name);
    assert.ok(Math.min(...heard.map(([from]) => from)) < 10.05, `${name} answers right away`);
    for (const [from, to] of heard) assert.ok(to > from && to <= end + 0.05, `${name}: from ${from} to ${to}, over at ${end}`);
  }
});

test('silence, but for the moments that matter', async () => {
  const events = new EventBus(), world = {}, count = (what) => { heard.length = 0; what(); return heard.length > 0; };
  await audio.init({ world, events });
  assert.equal(count(() => { events.emit('game:ready'); events.emit('audio:play', 'rank'); }), false, 'nobody has touched the page yet');
  touch.pointerdown();
  for (const quiet of ['tool:changed', 'entity:selected', 'notification', 'zones:changed', 'roads:changed', 'building:added', 'economy:changed', 'building:levelup', 'trade:deal', 'milestone']) assert.equal(count(() => events.emit(quiet, { kind: 'info' })), false, quiet);
  for (const [event, p] of [['audio:play', 'place'], ['audio:play', 'road'], ['audio:play', 'bulldoze'], ['audio:play', 'bell'], ['audio:play', 'cannon'], ['audio:play', 'coins'], ['audio:play', 'improved'], ['audio:play', 'rank']]) assert.equal(count(() => events.emit(event, p)), true, `${event} ${p}`);
  assert.equal(count(() => events.emit('audio:play', 'improved')), false, 'a whole street is improved: heard once');
  for (const odd of ['hover', 'constructor', null, 7, {}]) assert.equal(count(() => events.emit('audio:play', odd)), false);

  world.audio.api.muted = true;
  assert.equal(count(() => events.emit('audio:play', 'coins')), false);
  world.audio.api.muted = false;
  document.hidden = true;
  assert.equal(count(() => events.emit('audio:play', 'coins')), false, 'not from behind another window');
  document.hidden = false;
  audio.dispose();
  assert.equal(count(() => events.emit('audio:play', 'rank')), false);
  assert.equal(Context.last.state, 'closed');
});

test('the sound engine sleeps between two sounds', async () => {
  const events = new EventBus();
  await audio.init({ world: {}, events });
  touch.keydown(); events.emit('game:ready');
  const { error } = SOUNDS;
  SOUNDS.error = (k, t) => t - 0.2;
  await wait(260);
  events.emit('audio:play', 'error');
  assert.equal(Context.last.state, 'running');
  await wait(400);
  assert.equal(Context.last.state, 'suspended');
  SOUNDS.error = error;
  audio.dispose();
});

test('bringing up a town makes no noise, and a bargain is one', async () => {
  const events = new EventBus();
  await audio.init({ world: {}, events });
  touch.pointerdown(); heard.length = 0;
  for (let i = 0; i < 20; i++) { events.emit('audio:play', 'improved'); events.emit('audio:play', 'coins'); }
  assert.equal(heard.length, 0);
  audio.dispose();
});
