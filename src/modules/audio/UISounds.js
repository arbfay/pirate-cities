/**
 * Synthesised UI feedback sounds — no samples. Everything is something you could pick up on a quayside:
 * a rope end, a knuckle on a cask, a chart unrolling, a spade in gravel, a maul on a pile, coins. The
 * common primitive is `struck`: a few damped resonances with a click on the front.
 */
import { loopSource } from './buffers.js';
import { cleanupAfter } from './layers.js';
import { setV, expRamp, linRamp, setVal } from './params.js';

export const UI_SOUND_NAMES = ['hover', 'click', 'toggle', 'select', 'place', 'road', 'zone', 'bulldoze', 'notification', 'warning', 'error', 'levelup', 'cash', 'open', 'close'];

/**
 * Spelling aliases so every name any module might emit maps onto the kit. ARCHITECTURE §4 lists
 * `notify` (this kit calls it `notification`); the rest are the synonyms UI/tools code tends to use.
 */
export const UI_SOUND_ALIASES = {
  notify: 'notification', notification: 'notification', info: 'notification', message: 'notification', beep: 'notification',
  warn: 'warning', alert: 'warning', caution: 'warning',
  fail: 'error', invalid: 'error', denied: 'error',
  success: 'levelup', upgrade: 'levelup', levelUp: 'levelup',
  money: 'cash', coin: 'cash', buy: 'cash', income: 'cash',
  demolish: 'bulldoze', delete: 'bulldoze', remove: 'bulldoze', destroy: 'bulldoze',
  build: 'place', plop: 'place', drop: 'place',
  tap: 'click', tick: 'click', ok: 'click', confirm: 'click',
  back: 'close', dismiss: 'close', menu: 'open', expand: 'open', collapse: 'close',
  switch: 'toggle', check: 'toggle', pick: 'select', highlight: 'hover',
  street: 'road', paint: 'zone',
};

/** Canonical kit name for any spelling, or null when nothing matches. */
export function resolveSoundName(name) {
  if (typeof name !== 'string') return null;
  const k = name.trim();
  if (!k) return null;
  if (UI_SOUND_NAMES.includes(k)) return k;
  const lower = k.toLowerCase();
  return UI_SOUND_ALIASES[k] || UI_SOUND_ALIASES[lower] || (UI_SOUND_NAMES.includes(lower) ? lower : null);
}

const MIN_INTERVAL = { hover: 0.05, click: 0.06, toggle: 0.06, select: 0.06, place: 0.09, road: 0.12, zone: 0.07, bulldoze: 0.12, notification: 0.25, warning: 0.25, error: 0.2, levelup: 0.3, cash: 0.12, open: 0.15, close: 0.15 };

export class UISounds {
  constructor(ctx, dest, buffers, rng) {
    this.ctx = ctx;
    this.dest = dest;
    this.buffers = buffers;
    this.rng = rng;
    this.last = {};
    this.counts = {};
    this.lastPlayed = null;
    this.unknown = {};          // name → count, for getState() (never logged as a warning)
    // gentle high shelf so the kit sits behind the ambience without harshness
    this.shelf = ctx.createBiquadFilter(); this.shelf.type = 'highshelf'; setVal(this.shelf.frequency, 6000); setVal(this.shelf.gain, -3);
    this.trim = ctx.createGain(); setVal(this.trim.gain, 0.32); // kit level relative to the world mix
    this.shelf.connect(this.trim); this.trim.connect(dest);
  }

  /** Play a named sound (aliases resolved, see resolveSoundName). Returns false when unknown or rate-limited. */
  play(rawName, opts = {}) {
    const name = resolveSoundName(rawName);
    if (!name) {
      const key = typeof rawName === 'string' ? rawName.slice(0, 32) : String(rawName);
      this.unknown[key] = (this.unknown[key] || 0) + 1;
      return false;
    }
    const fn = this[`_${name}`];
    if (typeof fn !== 'function') return false;
    const t = this.ctx.currentTime;
    const min = MIN_INTERVAL[name] ?? 0.08;
    if (this.last[name] != null && t - this.last[name] < min) return false;
    this.last[name] = t;
    this.counts[name] = (this.counts[name] || 0) + 1;
    this.lastPlayed = { name, t };
    const gain = this.ctx.createGain();
    setVal(gain.gain, opts.gain ?? 1);
    gain.connect(this.shelf);
    const end = fn.call(this, t, gain, opts) || t + 1;
    cleanupAfter(this.ctx, end + 0.2, () => gain.disconnect());
    return true;
  }

  // ---- primitives ---------------------------------------------------------------
  tone(dest, t0, dur, f0, f1, type, amp, attack = 0.003, curve = 'exp') {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    setV(o.frequency, f0, t0);
    if (f1 !== f0) expRamp(o.frequency, Math.max(20, f1), t0 + dur);
    const g = ctx.createGain();
    setV(g.gain, 0.0001, t0);
    expRamp(g.gain, amp, t0 + attack);
    if (curve === 'exp') expRamp(g.gain, 0.0001, t0 + dur);
    else { setV(g.gain, amp, t0 + dur - 0.02); linRamp(g.gain, 0, t0 + dur); }
    o.connect(g); g.connect(dest);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  noise(dest, t0, dur, amp, filterType, f0, f1, Q = 0.7, attack = 0.002) {
    const ctx = this.ctx;
    const src = loopSource(ctx, this.buffers.white, this.rng, 1);
    const f = ctx.createBiquadFilter(); f.type = filterType; setVal(f.Q, Q);
    setV(f.frequency, f0, t0);
    if (f1 !== f0) expRamp(f.frequency, Math.max(20, f1), t0 + dur);
    const g = ctx.createGain();
    setV(g.gain, 0.0001, t0);
    expRamp(g.gain, amp, t0 + attack);
    expRamp(g.gain, 0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.stop(t0 + dur + 0.02);
  }

  /** Something hit once: resonances [Hz, seconds to die away, level] plus a contact click. */
  struck(dest, t0, modes, amp, click = 0.25, clickHz = 2400) {
    for (const [f, d, a] of modes) this.tone(dest, t0, d, f, f, 'sine', a * amp, 0.0015);
    if (click) this.noise(dest, t0, 0.009, click * amp, 'bandpass', clickHz, clickHz, 0.9, 0.001);
  }
  wood(dest, t0, f, amp, click = 0.5) { this.struck(dest, t0, [[f, 0.075, 1], [f * 1.83, 0.05, 0.55], [f * 2.9, 0.03, 0.3]], amp, click); }
  coin(dest, t0, f, amp) { this.struck(dest, t0, [[f, 0.24, 1], [f * 1.47, 0.17, 0.6], [f * 2.09, 0.11, 0.4], [f * 2.76, 0.07, 0.25]], amp, 0.3, 6500); }
  brass(dest, t0, f, amp, len = 1.1) { this.struck(dest, t0, [[f * 0.5, len, 0.22], [f, len * 0.9, 1], [f * 1.19, len * 0.6, 0.38], [f * 2.01, len * 0.42, 0.34], [f * 2.66, len * 0.26, 0.16]], amp, 0.25, 4200); }
  /** Concertina: two reeds a hair apart. */
  reed(dest, t0, dur, f, amp) { for (const k of [1, 1.0055]) { this.tone(dest, t0, dur, f * k, f * k, 'triangle', amp, 0.02, 'lin'); this.tone(dest, t0, dur, f * 2 * k, f * 2 * k, 'triangle', amp * 0.35, 0.02, 'lin'); } }

  // ---- kit ----------------------------------------------------------------------
  _hover(t, out) {                                            // rope end on canvas
    this.noise(out, t, 0.022, 0.07, 'bandpass', 1500, 900, 1.1, 0.003);
    this.tone(out, t, 0.03, 330, 260, 'sine', 0.035, 0.003);
    return t + 0.05;
  }
  _select(t, out) {                                           // a coin turned over
    this.coin(out, t, 2300, 0.085);
    this.wood(out, t + 0.045, 760, 0.06);
    return t + 0.3;
  }
  _click(t, out) {                                            // knuckle on a chest
    this.wood(out, t, 430 * (0.97 + this.rng() * 0.06), 0.30);
    return t + 0.1;
  }
  _toggle(t, out) {                                           // latch: lift, drop
    this.wood(out, t, 640, 0.15, 0.7);
    this.struck(out, t + 0.05, [[1480, 0.05, 0.6], [2350, 0.035, 0.4]], 0.13, 0.5);
    return t + 0.13;
  }
  _paper(t, out, up) {
    for (let i = 0; i < 7; i++) { const u = i / 6, f = up ? 1400 + 2600 * u : 4000 - 2600 * u; this.noise(out, t + i * 0.022 + this.rng() * 0.008, 0.035, 0.05 + 0.07 * this.rng(), 'bandpass', f, f * 1.2, 1.3, 0.004); }
    return t + 0.2;
  }
  _open(t, out) { const e = this._paper(t, out, true); this.wood(out, t + 0.15, 520, 0.07); return e + 0.1; }      // chart unrolled, weighted down
  _close(t, out) { this._paper(t, out, false); this.wood(out, t + 0.14, 360, 0.09); return t + 0.3; }
  _place(t, out) {                                            // two blows of a maul and it is home
    this.tone(out, t, 0.18, 128, 58, 'sine', 0.45, 0.003);
    this.wood(out, t, 210, 0.34, 0.6);
    this.tone(out, t + 0.15, 0.2, 142, 62, 'sine', 0.5, 0.003);
    this.wood(out, t + 0.15, 248, 0.38, 0.6);
    this.brass(out, t + 0.30, 1318, 0.05, 0.6);
    return t + 1;
  }
  _road(t, out) {                                             // spade into gravel, tipped, tamped
    this.noise(out, t, 0.13, 0.26, 'bandpass', 1300, 2600, 0.8, 0.012);
    for (let i = 0; i < 6; i++) this.noise(out, t + 0.10 + i * 0.018 + this.rng() * 0.012, 0.02, 0.10 + 0.12 * this.rng(), 'bandpass', 1800 + this.rng() * 1800, 1500, 2, 0.001);
    this.tone(out, t + 0.20, 0.14, 105, 52, 'sine', 0.45, 0.004);
    this.noise(out, t + 0.20, 0.07, 0.20, 'lowpass', 900, 260, 0.8);
    return t + 0.4;
  }
  _zone(t, out) {                                             // quill on parchment
    for (const [d, a, f] of [[0, 0.13, 2900], [0.075, 0.10, 3500]]) this.noise(out, t + d, 0.06, a, 'bandpass', f, f * 1.35, 1.6, 0.012);
    return t + 0.16;
  }
  _bulldoze(t, out) {                                         // timbers go, then everything they were holding up
    for (let i = 0; i < 4; i++) { const t0 = t + i * (0.035 + this.rng() * 0.03); this.noise(out, t0, 0.028, 0.42 - i * 0.06, 'bandpass', 1500 + this.rng() * 1600, 900, 1.3, 0.001); this.wood(out, t0, 280 + this.rng() * 260, 0.22, 0.6); }
    this.noise(out, t + 0.10, 0.55, 0.42, 'lowpass', 1100, 130, 0.8, 0.02);
    this.tone(out, t + 0.12, 0.3, 82, 38, 'sine', 0.5, 0.006);
    for (let i = 0; i < 5; i++) this.wood(out, t + 0.28 + i * 0.07 + this.rng() * 0.05, 340 + this.rng() * 420, 0.10 - i * 0.013, 0.5);
    return t + 0.9;
  }
  _notification(t, out) {                                     // one pair on the ship's bell
    this.brass(out, t, 1085, 0.13, 1.2);
    this.brass(out, t + 0.27, 1085, 0.15, 1.6);
    return t + 2;
  }
  _warning(t, out) {                                          // the bell run hard, three quick strokes
    for (let i = 0; i < 3; i++) this.brass(out, t + i * 0.15, 815, 0.14, i === 2 ? 1.2 : 0.35);
    return t + 1.6;
  }
  _error(t, out) {                                            // an empty cask, twice
    for (const [d, f] of [[0, 118], [0.16, 98]]) { this.struck(out, t + d, [[f, 0.19, 1], [f * 2.3, 0.10, 0.5], [f * 3.9, 0.05, 0.2]], 0.34, 0.25, 700); }
    return t + 0.45;
  }
  _levelup(t, out) {                                          // a flourish on the concertina and a heel to finish it
    [587.3, 698.5, 880].forEach((f, i) => this.reed(out, t + i * 0.105, 0.12, f, 0.095));
    for (const f of [587.3, 880, 1174.7]) this.reed(out, t + 0.33, 0.46, f, 0.085);
    this.tone(out, t + 0.33, 0.16, 92, 48, 'sine', 0.40, 0.003);
    return t + 1;
  }
  _cash(t, out) {                                             // a handful into the chest
    for (let i = 0; i < 6; i++) this.coin(out, t + i * 0.042 + this.rng() * 0.022, 1900 + this.rng() * 1300, 0.10 - i * 0.008);
    this.wood(out, t + 0.05, 300, 0.10, 0.3);
    return t + 0.7;
  }
}
