/**
 * The few sounds of the game, made on the spot: no recordings. Everything is something you could hear on a quayside, such as a
 * maul on a pile, coins, a ship's bell or a gun. Each is `(kit, t, score) => when it has died away` and says its piece once; nothing loops.
 */
import { GUNS } from '../../shared/salute.js';

export const SOUNDS = {
  /** Two blows of a maul and it is home. */
  place(k, t) {
    k.tone(t, 0.18, 128, 58, 0.45); k.wood(t, 210, 0.34);
    k.tone(t + 0.15, 0.2, 142, 62, 0.5); k.wood(t + 0.15, 248, 0.38);
    k.brass(t + 0.30, 1318, 0.05, 0.6);
    return t + 1;
  },
  /** A spade into gravel, tipped, tamped. */
  road(k, t) {
    k.noise(t, 0.13, 0.26, 'bandpass', 1300, 2600, 0.8, 0.012);
    for (let i = 0; i < 6; i++) k.noise(t + 0.10 + i * 0.018 + Math.random() * 0.012, 0.02, 0.10 + 0.12 * Math.random(), 'bandpass', 1800 + Math.random() * 1800, 1500, 2, 0.001);
    k.tone(t + 0.20, 0.14, 105, 52, 0.45, 0.004); k.noise(t + 0.20, 0.07, 0.20, 'lowpass', 900, 260, 0.8);
    return t + 0.4;
  },
  /** Timbers go, then everything they were holding up. */
  bulldoze(k, t) {
    for (let i = 0; i < 4; i++) { const at = t + i * (0.035 + Math.random() * 0.03); k.noise(at, 0.028, 0.42 - i * 0.06, 'bandpass', 1500 + Math.random() * 1600, 900, 1.3, 0.001); k.wood(at, 300 + Math.random() * 300, 0.2); }
    k.noise(t + 0.10, 0.55, 0.42, 'lowpass', 1100, 130, 0.8, 0.02); k.tone(t + 0.12, 0.3, 82, 38, 0.5, 0.006);
    for (let i = 0; i < 5; i++) k.wood(t + 0.28 + i * 0.07 + Math.random() * 0.05, 340 + Math.random() * 420, 0.10 - i * 0.013);
    return t + 0.9;
  },
  /** An empty cask, twice: not here. */
  error(k, t) {
    for (const [d, f] of [[0, 118], [0.16, 98]]) k.struck(t + d, [[f, 0.19, 1], [f * 2.3, 0.10, 0.5], [f * 3.9, 0.05, 0.2]], 0.34, 0.25, 700);
    return t + 0.45;
  },
  /** A house is improved: three notes on the concertina, going up. */
  improved(k, t) {
    [587.3, 698.5, 880].forEach((f, i) => k.reed(t + i * 0.09, i === 2 ? 0.24 : 0.1, f, 0.07));
    return t + 0.6;
  },
  /** A handful into the chest. */
  coins(k, t) {
    for (let i = 0; i < 9; i++) k.coin(t + i * 0.045 + Math.random() * 0.022, 1900 + Math.random() * 1300, 0.12 - i * 0.008);
    k.wood(t + 0.05, 300, 0.10);
    return t + 0.9;
  },
  /** A King's ship drops anchor: two pairs on her bell. */
  bell(k, t) {
    for (const [d, a] of [[0, 0.16], [0.3, 0.18], [1.1, 0.16], [1.4, 0.18]]) k.brass(t + d, 1085, a, 1.7);
    return t + 3.2;
  },
  /** A pirate says good day: a crack, a thump that sags, and the hills handing it back. */
  cannon(k, t) {
    k.tone(t, 1.05, 88, 31, 0.9, 0.012);
    k.noise(t, 1.5, 0.9, 'lowpass', 2600, 120, 0.7, 0.006);
    for (const [d, a, f] of [[0.7, 0.16, 420], [1.4, 0.09, 280], [2.2, 0.05, 200]]) k.noise(t + d, 1.2, a, 'lowpass', f, f * 0.6, 0.7, 0.14);
    return t + 3.6;
  },
  /** A new rank: a tune on the concertina, three guns over the harbour, and fireworks. */
  rank(k, t, { shells = [] } = {}) {
    [[0, 587.3, 0.16], [0.18, 587.3, 0.1], [0.3, 784, 0.2], [0.52, 987.8, 0.2], [0.74, 1174.7, 0.62]].forEach(([d, f, len]) => k.reed(t + d, len, f, 0.09));
    for (const f of [587.3, 784, 987.8]) k.reed(t + 0.74, 0.62, f, 0.06);
    for (const d of GUNS) SOUNDS.cannon(k, t + d);
    // far away and high up: a soft thud, and the stars crackling
    for (const d of shells) { k.tone(t + d, 0.4, 96, 44, 0.20, 0.006); k.noise(t + d, 0.5, 0.10, 'bandpass', 1500, 500, 0.6, 0.01); for (let i = 0; i < 7; i++) k.noise(t + d + 0.35 + Math.random() * 0.7, 0.018, 0.02 + 0.03 * Math.random(), 'bandpass', 3000 + Math.random() * 2500, 2500, 1.5, 0.001); }
    return t + Math.max(GUNS.at(-1) + 3.6, (shells.at(-1) || 0) + 1.2);
  },
};

/** What the sounds are made of, all of it ending in `out`. */
export class Kit {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.out = out;
    const n = ctx.sampleRate, d = (this.white = ctx.createBuffer(1, n, n)).getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  /** A gain that rises to `amp` and dies away, on the way to `out`. */
  _swell(t, dur, amp, attack) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(amp, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.out);
    return g;
  }
  tone(t, dur, from, to, amp, attack = 0.003, type = 'sine') {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(this._swell(t, dur, amp, attack));
    o.start(t); o.stop(t + dur + 0.02);
  }
  noise(t, dur, amp, filter, from, to, q = 0.7, attack = 0.002) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter();
    Object.assign(s, { buffer: this.white, loop: true });
    f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    s.connect(f); f.connect(this._swell(t, dur, amp, attack));
    s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  /** Something hit once: [Hz, seconds to die away, level] for every way it rings, and the click of the blow. */
  struck(t, modes, amp, click = 0.25, hz = 2400) {
    for (const [f, d, a] of modes) this.tone(t, d, f, f, a * amp, 0.0015);
    this.noise(t, 0.009, click * amp, 'bandpass', hz, hz, 0.9, 0.001);
  }
  wood(t, f, amp) { this.struck(t, [[f, 0.075, 1], [f * 1.83, 0.05, 0.55], [f * 2.9, 0.03, 0.3]], amp, 0.5); }
  coin(t, f, amp) { this.struck(t, [[f, 0.24, 1], [f * 1.47, 0.17, 0.6], [f * 2.09, 0.11, 0.4], [f * 2.76, 0.07, 0.25]], amp, 0.3, 6500); }
  brass(t, f, amp, len) { this.struck(t, [[f * 0.5, len, 0.22], [f, len * 0.9, 1], [f * 1.19, len * 0.6, 0.38], [f * 2.01, len * 0.42, 0.34], [f * 2.66, len * 0.26, 0.16]], amp, 0.3, 3800); }
  /** Concertina: two reeds a hair apart, and their octave. */
  reed(t, dur, f, amp) { for (const k of [1, 1.0055, 2, 2.011]) this.tone(t, dur + 0.05, f * k, f * k, k < 2 ? amp : amp * 0.35, 0.02, 'triangle'); }
}
