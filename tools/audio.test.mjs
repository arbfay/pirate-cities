import assert from 'node:assert/strict';
import test from 'node:test';
import { makeRng } from '../src/shared/random.js';
import { makeBufferSet } from '../src/modules/audio/buffers.js';
import { UI_SOUND_NAMES, UISounds } from '../src/modules/audio/UISounds.js';

/** Just enough of an AudioBuffer to bake into. */
const context = {
  sampleRate: 48000,
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate,
      getChannelData: (c) => data[c], copyToChannel: (src, c) => data[c].set(src) };
  },
};
const flat = (set) => Object.entries(set).flatMap(([name, b]) => (Array.isArray(b) ? b.map((x, i) => [name + i, x]) : [[name, b]])).filter(([, b]) => b && b.getChannelData);
const set = makeBufferSet(context, makeRng(1680));

test('every baked sound is finite, audible and inside full scale', () => {
  const names = flat(set).map(([name]) => name);
  for (const want of ['surf', 'lapping', 'rigging', 'cloth', 'cart', 'forge', 'tunes0', 'tunes1', 'saw']) assert.ok(names.includes(want), want);
  for (const [name, buffer] of flat(set)) for (let c = 0; c < buffer.numberOfChannels; c++) {
    let peak = 0;
    for (const v of buffer.getChannelData(c)) { assert.ok(Number.isFinite(v), name); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak > 0.05 && peak <= 1, `${name} peaks at ${peak}`);
  }
});

test('the same seed bakes the same harbour', () => {
  const again = Object.fromEntries(flat(makeBufferSet(context, makeRng(1680))));
  for (const [name, buffer] of flat(set)) assert.deepEqual(buffer.getChannelData(0).slice(0, 4000), again[name].getChannelData(0).slice(0, 4000), name);
});

test('loops close without a click', () => {
  for (const name of ['surf', 'lapping', 'rigging', 'cloth', 'cart', 'forge', 'babble', 'windTexture']) {
    const d = set[name].getChannelData(0), n = d.length;
    let step = 0;
    for (let i = 1; i < n; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1]));
    assert.ok(Math.abs(d[0] - d[n - 1]) <= step, `${name} jumps ${Math.abs(d[0] - d[n - 1])} at the seam`);
  }
});

test('every interface sound has a recipe', () => {
  for (const name of UI_SOUND_NAMES) assert.equal(typeof UISounds.prototype['_' + name], 'function', name);
});
