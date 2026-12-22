/**
 * Positional one-shot events synthesised on demand: a gun out in the bay, a bosun's pipe, a conch blown
 * from a fishing boat, thunder, and the ship's bell that keeps the watches. Each is placed in the world
 * (PannerNode, camera = listener) with distance lowpass and a reverb send so it sits "inside" the bay.
 * Pass-bys are real vehicles injected into the traffic emitter simulation (they follow the nearest street).
 */
import { loopSource } from './buffers.js';
import { cleanupAfter } from './layers.js';
import { clamp, clamp01, lerp } from '../../shared/math.js';
import { setT, setV, expRamp, linRamp, setVal, setCurve } from './params.js';

function makePanner(ctx) {
  const p = ctx.createPanner();
  p.panningModel = 'equalpower';
  p.distanceModel = 'inverse';
  p.refDistance = 45;
  p.maxDistance = 5000;
  p.rolloffFactor = 1.1;
  p.coneInnerAngle = 360;
  p.coneOuterAngle = 360;
  return p;
}

export function setNodePosition(node, x, y, z, t, tc = 0.06) {
  if (node.positionX) {
    setT(node.positionX, x, t, tc);
    setT(node.positionY, y, t, tc);
    setT(node.positionZ, z, t, tc);
  } else if (node.setPosition) node.setPosition(x, y, z);
}

export class OneShots {
  /**
   * @param ctx BaseAudioContext
   * @param buses master buses (sfx, reverbSend)
   * @param buffers procedural buffers
   * @param rng seeded rng
   * @param hooks { pickPosition(kind) → {x,y,z}, listener() → {x,y,z}, onEvent(ev) }
   */
  constructor(ctx, buses, buffers, rng, hooks) {
    this.ctx = ctx;
    this.buses = buses;
    this.buffers = buffers;
    this.rng = rng;
    this.hooks = hooks;
    this.active = [];        // { kind, x, y, z, start, end, nodes:[…], level }
    this.rateScale = 1;      // showcase can accelerate random events
    this.cooldown = { cannon: 0, pipe: 0, conch: 0, carpass: 0, thunder: 0 };
    this.lastBell = -1;
    this.prevHour = null;
    this.counts = { cannon: 0, pipe: 0, conch: 0, carpass: 0, thunder: 0, bell: 0 };
    this.log = [];
    this.bellPos = null;
  }

  // -------------------------------------------------------------------------- scheduler
  update(dt, t, s) {
    // retire finished events
    for (let i = this.active.length - 1; i >= 0; i--) {
      const ev = this.active[i];
      if (t > ev.end + 0.3 || !this._evOk(ev)) this.active.splice(i, 1);
    }
    for (const k in this.cooldown) this.cooldown[k] = Math.max(0, this.cooldown[k] - dt);

    const rs = this.rateScale;
    // thunder: storms often, heavy FALLING rain rarely (distant) — gated by precipitation, never by wetness
    if (this.count('thunder') < 1 && this.cooldown.thunder <= 0) {
      let mean = 0;
      if (s.storm) mean = 24;
      else if (s.rain > 0.75) mean = lerp(140, 70, clamp01((s.rain - 0.75) / 0.25));
      if (mean > 0 && this.rng() < dt / (mean / rs)) this.thunder(s, s.storm ? null : false);
    }
    // the harbour going about its business, only where there is water with a town on it
    const port = s.water > 0.05 && s.urban > 0.10 && s.altN < 0.75 ? 1 - s.night : 0;
    if (port > 0) {
      const maybe = (kind, mean) => this.count(kind) < 1 && this.cooldown[kind] <= 0 && this.rng() < dt * port / (mean / rs);
      if (maybe('pipe', 75)) this.pipe();
      if (maybe('conch', 170)) this.conch();
      if (maybe('cannon', 260)) this.cannon();
    }
    // Ship's bell on the half-hours, only once a town exists. A natural crossing rings it, a jump in the
    // clock does not. The evening gun goes with eight bells at sunset.
    const half = Math.floor(s.hour * 2);
    if (half !== this.lastBell) {
      const since = s.hour - half / 2, step = this.prevHour == null ? -1 : s.hour - this.prevHour;
      const naturally = this.lastBell >= 0 && step > 0 && step < 0.1 && since < 0.05;
      this.lastBell = half;
      if (naturally && s.urban > 0.12 && s.altN < 0.9) {
        if (half % 2 === 0 || s.night < 0.5) this.bell(half / 2);
        if ((half === 12 || half === 36) && s.water > 0.05) this.cannon();
      }
    }
    this.prevHour = s.hour;
  }

  count(kind) { let n = 0; for (const e of this.active) if (e.kind === kind) n++; return n; }

  /**
   * A finite, in-world position for an event. A caller-supplied position that is not finite is
   * REJECTED (never clamped into a fake coordinate): the emitter falls back to its own pick, and if
   * even that fails, to a point 90 m from the listener. Guarantees every event carries finite x/y/z,
   * so no per-frame panner/gain write can ever go non-finite. (audio:sfx is a public entry point.)
   */
  _pos(pos, kind) {
    const fin = Number.isFinite;
    const take = (p) => (p && fin(+p.x) && fin(+p.z) ? { x: +p.x, y: fin(+p.y) ? +p.y : 0, z: +p.z } : null);
    let p = take(pos);
    if (!p && this.hooks.pickPosition) { try { p = take(this.hooks.pickPosition(kind)); } catch (_) { p = null; } }
    if (!p) {
      const l = this.hooks.listener ? this.hooks.listener() : { x: 0, y: 0, z: 0 };
      const a = this.rng() * Math.PI * 2;
      const lx = fin(l.x) ? l.x : 0, lz = fin(l.z) ? l.z : 0;
      p = { x: lx + Math.cos(a) * 90, y: 0, z: lz + Math.sin(a) * 90 };
    }
    if (this.hooks.groundHeight && !pos) {
      const g = this.hooks.groundHeight(p.x, p.z);
      if (fin(g)) p.y = g;
    }
    return p;
  }

  /** True when an event's position is still usable; a failed event is retired silently. */
  _evOk(ev) {
    const fin = Number.isFinite;
    return fin(ev.x) && fin(ev.y) && fin(ev.z);
  }

  _record(ev) {
    this.active.push(ev);
    this.counts[ev.kind] = (this.counts[ev.kind] || 0) + 1;
    const l = this.hooks.listener();
    const d = Math.hypot(ev.x - l.x, ev.z - l.z);
    const entry = { kind: ev.kind, x: ev.x, z: ev.z, distance: Math.round(d), start: ev.start, end: ev.end, variant: ev.variant || '' };
    this.log.unshift(entry);
    if (this.log.length > 8) this.log.length = 8;
    this.hooks.onEvent?.({ ...entry, event: ev });
  }

  _spatialChain(ev, distLP) {
    const ctx = this.ctx;
    const panner = makePanner(ctx);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; setVal(lp.frequency, distLP); setVal(lp.Q, 0.4);
    const env = ctx.createGain(); setVal(env.gain, 0);
    env.connect(lp); lp.connect(panner); panner.connect(this.buses.sfx);
    if (this.buses.reverbSend) {
      const send = ctx.createGain(); setVal(send.gain, 0.45);
      panner.connect(send); send.connect(this.buses.reverbSend);
      ev.send = send;
    }
    setNodePosition(panner, ev.x, ev.y, ev.z, ctx.currentTime, 0.001);
    ev.panner = panner; ev.lp = lp; ev.env = env;
    return env;
  }

  /** Air absorption approximation: further sources lose highs. */
  _distanceCutoff(d) { return clamp(9000 * Math.pow(60 / Math.max(60, d), 0.9), 500, 12000); }

  /** Retire an event's nodes once it has rung out. */
  _finish(ev) {
    this._record(ev);
    cleanupAfter(this.ctx, ev.end + 0.5, () => { for (const n of ev.nodes) n.disconnect(); ev.panner.disconnect(); ev.lp.disconnect(); ev.send?.disconnect(); });
    return ev;
  }
  _place(kind, pos, variant, dur, lift, delay = 0) {
    const t = this.ctx.currentTime, p = this._pos(pos, kind), l = this.hooks.listener();
    const ev = { kind, variant, x: p.x, y: (p.y || 0) + lift, z: p.z, start: t + delay, end: t + delay + dur, level: 0.6, nodes: [] };
    return { ev, t0: t + delay, dist: Math.hypot(ev.x - l.x, ev.y - l.y, ev.z - l.z) };
  }

  // -------------------------------------------------------------------------- guns
  /** A gun across the water: crack, a chest-deep thump that sags in pitch, then the hills handing it back. */
  cannon(pos = null, variant = null) {
    const ctx = this.ctx, rng = this.rng;
    variant = variant || (rng() < 0.7 ? 'signal' : 'salute');
    const shots = variant === 'salute' ? 3 : 1, gap = 1.9, dur = (shots - 1) * gap + 4.6;
    const { ev, dist } = this._place('cannon', pos, variant, dur, 3);
    const env = this._spatialChain(ev, clamp(3400 * Math.pow(90 / Math.max(90, dist), 0.7), 320, 3400));
    setVal(env.gain, 1);
    if (ev.send) setVal(ev.send.gain, 1.1);
    for (let k = 0; k < shots; k++) {
      const t0 = ev.start + 0.02 + k * gap;
      const boom = ctx.createOscillator(), bg = ctx.createGain();
      boom.type = 'sine';
      setV(boom.frequency, 88, t0); expRamp(boom.frequency, 31, t0 + 0.55);
      setV(bg.gain, 0.0001, t0); expRamp(bg.gain, 1.5, t0 + 0.012); expRamp(bg.gain, 0.0001, t0 + 1.05);
      boom.connect(bg); bg.connect(env); boom.start(t0); boom.stop(t0 + 1.1);
      const blast = loopSource(ctx, this.buffers.brown, rng, 1.6), lp = ctx.createBiquadFilter(), ng = ctx.createGain();
      lp.type = 'lowpass'; setVal(lp.Q, 0.7);
      setV(lp.frequency, 2600, t0); expRamp(lp.frequency, 120, t0 + 1.1);
      setV(ng.gain, 0.0001, t0); expRamp(ng.gain, 1.9, t0 + 0.006); expRamp(ng.gain, 0.28, t0 + 0.22); expRamp(ng.gain, 0.0001, t0 + 1.7);
      blast.connect(lp); lp.connect(ng); ng.connect(env); blast.stop(t0 + 1.8);
      ev.nodes.push(boom, bg, blast, lp, ng);
      for (const [d, a, f] of [[0.62 + rng() * 0.15, 0.24, 420], [1.25 + rng() * 0.3, 0.14, 280], [2.1 + rng() * 0.4, 0.07, 200]]) {   // echoes off the hills
        const e = loopSource(ctx, this.buffers.brown, rng, 1), el = ctx.createBiquadFilter(), eg = ctx.createGain(), t1 = t0 + d;
        el.type = 'lowpass'; setVal(el.frequency, f);
        setV(eg.gain, 0.0001, t1); linRamp(eg.gain, a, t1 + 0.14); expRamp(eg.gain, 0.0001, t1 + 1.3);
        e.connect(el); el.connect(eg); eg.connect(env); e.stop(t1 + 1.4);
        ev.nodes.push(e, el, eg);
      }
    }
    ev.nodes.push(env);
    this.cooldown.cannon = 40 / Math.max(0.01, this.rateScale);
    return this._finish(ev);
  }

  // -------------------------------------------------------------------------- bosun's pipe
  /** Low note, slide, high note with a warble on it. `variant`: 'haul' (one long) or 'aboard' (low-high-low). */
  pipe(pos = null, variant = null) {
    const ctx = this.ctx, rng = this.rng;
    variant = variant || (rng() < 0.5 ? 'haul' : 'aboard');
    const lo = 1980 * (0.97 + rng() * 0.06), hi = lo * 1.5;
    const parts = variant === 'haul' ? [[lo, lo, 0.35], [lo, hi, 0.30], [hi, hi, 1.5], [hi, lo * 1.1, 0.22]] : [[lo, lo, 0.8], [lo, hi, 0.22], [hi, hi, 0.75], [hi, lo, 0.28], [lo, lo, 0.9]];
    const dur = parts.reduce((a, p) => a + p[2], 0);
    const { ev, dist } = this._place('pipe', pos, variant, dur + 0.2, 6);
    const env = this._spatialChain(ev, this._distanceCutoff(dist)), t0 = ev.start + 0.02;
    const osc = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = ctx.createGain(), warble = ctx.createOscillator(), wg = ctx.createGain();
    osc.type = 'sine'; o2.type = 'sine'; setVal(g2.gain, 0.10);
    const curve = [], N = 64;
    for (let i = 0; i < N; i++) {
      let at = (i / (N - 1)) * dur, f = lo;
      for (const [a, b, d] of parts) { if (at <= d + 1e-6) { f = a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * at / d)); break; } at -= d; f = b; }
      curve.push(f);
    }
    setCurve(osc.frequency, curve, t0, dur); setCurve(o2.frequency, curve.map((f) => f * 2), t0, dur);
    setVal(warble.frequency, 13 + rng() * 3); setVal(wg.gain, 22);
    warble.connect(wg); wg.connect(osc.frequency);
    const breath = loopSource(ctx, this.buffers.white, rng, 1), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
    bp.type = 'bandpass'; setVal(bp.Q, 5); setCurve(bp.frequency, curve, t0, dur); setVal(ng.gain, 0.14);
    breath.connect(bp); bp.connect(ng); ng.connect(env);
    osc.connect(env); o2.connect(g2); g2.connect(env);
    setV(env.gain, 0.0001, t0); expRamp(env.gain, 0.34, t0 + 0.05); setV(env.gain, 0.34, t0 + dur - 0.12); expRamp(env.gain, 0.0001, t0 + dur);
    for (const o of [osc, o2, warble, breath]) { if (o !== breath) o.start(t0); o.stop(t0 + dur + 0.05); }
    ev.nodes = [osc, o2, g2, warble, wg, breath, bp, ng, env];
    this.cooldown.pipe = 14 / Math.max(0.01, this.rateScale);
    return this._finish(ev);
  }

  // -------------------------------------------------------------------------- conch
  /** Blown shell: a lip buzz settling onto one long hollow note, air leaking round it. */
  conch(pos = null) {
    const ctx = this.ctx, rng = this.rng;
    const f = 232 * (0.94 + rng() * 0.14), blasts = rng() < 0.4 ? 2 : 1, hold = 1.7 + rng() * 0.9, gap = 0.45, dur = blasts * (hold + gap);
    const { ev, dist } = this._place('conch', pos, blasts > 1 ? 'twice' : 'once', dur, 2);
    const env = this._spatialChain(ev, Math.min(this._distanceCutoff(dist), 2600));
    setVal(env.gain, 1);
    ev.nodes = [env];
    for (let k = 0; k < blasts; k++) {
      const t0 = ev.start + 0.02 + k * (hold + gap), o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), body = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = 'sawtooth'; lp.type = 'lowpass'; body.type = 'peaking'; setVal(lp.Q, 1.2); setVal(body.frequency, 470); setVal(body.Q, 2); setVal(body.gain, 8);
      setCurve(o.frequency, [0.90, 0.985, 1, 1.004, 1, 0.998, 1.002, 0.99, 0.93].map((m) => m * f), t0, hold);
      setV(lp.frequency, 320, t0); expRamp(lp.frequency, 1250, t0 + 0.35); setV(lp.frequency, 1250, t0 + hold * 0.7); expRamp(lp.frequency, 380, t0 + hold);
      setV(g.gain, 0.0001, t0); expRamp(g.gain, 0.42, t0 + 0.16); setV(g.gain, 0.42, t0 + hold * 0.72); expRamp(g.gain, 0.0001, t0 + hold);
      o.connect(lp); lp.connect(body); body.connect(g); g.connect(env); o.start(t0); o.stop(t0 + hold + 0.03);
      const air = loopSource(ctx, this.buffers.pink, rng, 1), bp = ctx.createBiquadFilter(), ag = ctx.createGain();
      bp.type = 'bandpass'; setVal(bp.frequency, 700); setVal(bp.Q, 0.8); setVal(ag.gain, 0.20);
      air.connect(bp); bp.connect(ag); ag.connect(g); air.stop(t0 + hold + 0.03);
      ev.nodes.push(o, lp, body, g, air, bp, ag);
    }
    this.cooldown.conch = 30 / Math.max(0.01, this.rateScale);
    return this._finish(ev);
  }

  // -------------------------------------------------------------------------- pass-by (a real horse or cart on the nearest street)
  carPass(s, type = null) {
    const t = this.ctx.currentTime;
    const l = this.hooks.listener();
    const target = this.hooks.target ? this.hooks.target() : { x: l.x, z: l.z };
    const veh = this.hooks.spawnPassBy ? this.hooks.spawnPassBy(target, type) : null;
    if (!veh) return null;
    const ev = { kind: 'carpass', variant: veh.type, x: veh.x, y: veh.y, z: veh.z, start: t, end: t + 6, level: 0.5, vehicle: veh, nodes: [] };
    this.cooldown.carpass = 0.8 / this.rateScale;
    this._record(ev);
    return ev;
  }

  // -------------------------------------------------------------------------- thunder
  thunder(s = null, nearOverride = null) {
    const ctx = this.ctx, rng = this.rng, t = ctx.currentTime;
    const near = nearOverride != null ? !!nearOverride : rng() < 0.3;
    const dur = near ? 4.5 + rng() * 2.5 : 6 + rng() * 5;
    const delay = near ? 0.05 : 0.4 + rng() * 1.6;   // light travels first
    const t0 = t + delay;
    const src = loopSource(ctx, this.buffers.brown, rng, near ? 1.0 : 0.7);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; setVal(lp.Q, 0.9);
    setV(lp.frequency, near ? 900 : 260, t0);
    expRamp(lp.frequency, 70, t0 + dur);
    const env = ctx.createGain();
    const amp = near ? 1.05 : 0.7;
    setV(env.gain, 0.0001, t0);
    expRamp(env.gain, amp, t0 + (near ? 0.06 : 0.5 + rng() * 0.6));
    expRamp(env.gain, amp * 0.45, t0 + dur * 0.35);
    expRamp(env.gain, 0.0001, t0 + dur);
    // rolling rumble modulation
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; setVal(lfo.frequency, 2.2 + rng() * 2);
    const lg = ctx.createGain(); setVal(lg.gain, amp * 0.3);
    lfo.connect(lg); lg.connect(env.gain); lfo.start(t0); lfo.stop(t0 + dur + 0.1);
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    src.connect(lp); lp.connect(env);
    let tail = env;
    if (pan) { setVal(pan.pan, (rng() - 0.5) * 1.2); env.connect(pan); tail = pan; }
    tail.connect(this.buses.sfx);
    if (this.buses.reverbSend) { const send = ctx.createGain(); setVal(send.gain, 0.5); tail.connect(send); send.connect(this.buses.reverbSend); }
    const nodes = [src, lp, env, lfo, lg, pan].filter(Boolean);
    if (near) {
      // sharp crack: white noise burst through a highpass
      const crack = loopSource(ctx, this.buffers.white, rng, 1);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; setVal(hp.frequency, 1500);
      const cg = ctx.createGain(); setV(cg.gain, 0.0001, t0); expRamp(cg.gain, 0.8, t0 + 0.012); expRamp(cg.gain, 0.0001, t0 + 0.35);
      crack.connect(hp); hp.connect(cg); cg.connect(tail);
      crack.stop(t0 + 0.4);
      nodes.push(crack, hp, cg);
    }
    src.stop(t0 + dur + 0.1);
    const l = this.hooks.listener();
    const ev = { kind: 'thunder', variant: near ? 'near' : 'distant', x: l.x, y: l.y, z: l.z, start: t0, end: t0 + dur, level: amp, nodes };
    this.cooldown.thunder = 12 / this.rateScale;
    this._record(ev);
    cleanupAfter(ctx, ev.end + 0.3, () => { for (const n of ev.nodes) n.disconnect(); });
    return ev;
  }

  // -------------------------------------------------------------------------- ship's bell
  /** The watch bell: one stroke for each half-hour since four, eight or twelve, struck in pairs. */
  bell(hour) {
    const ctx = this.ctx, rng = this.rng;
    if (!this.bellPos) this.bellPos = this._pos(null, 'bell');
    const halves = Math.round((((+hour || 0) % 4) + 4) % 4 * 2), strikes = halves === 0 ? 8 : halves;
    const when = (k) => Math.floor(k / 2) * 1.35 + (k % 2) * 0.36, ringFor = 3.4, dur = when(strikes - 1) + ringFor;
    const { ev, dist } = this._place('bell', this.bellPos, `${strikes} bells`, dur, 9);
    const env = this._spatialChain(ev, Math.min(this._distanceCutoff(dist), 7000));
    setVal(env.gain, 1);
    const f0 = 1085;
    const partials = [[0.5, 0.20, 3.2], [1, 1, 2.9], [1.19, 0.42, 2.2], [1.51, 0.30, 1.7], [2.01, 0.34, 1.4], [2.66, 0.18, 0.9], [3.43, 0.10, 0.6]];
    ev.nodes = [env];
    for (let k = 0; k < strikes; k++) {
      const ts = ev.start + 0.02 + when(k), force = 0.88 + rng() * 0.12;
      for (const [ratio, amp, decay] of partials) {
        const o = ctx.createOscillator(); o.type = 'sine'; setVal(o.frequency, f0 * ratio);
        const g = ctx.createGain();
        setV(g.gain, 0.0001, ts);
        expRamp(g.gain, amp * 0.20 * force, ts + 0.003);
        setT(g.gain, 0.0001, ts + 0.006, decay / 5);
        o.connect(g); g.connect(env);
        o.start(ts); o.stop(ts + ringFor);
        ev.nodes.push(o, g);
      }
      const clap = loopSource(ctx, this.buffers.white, rng, 1), bp = ctx.createBiquadFilter(), cg = ctx.createGain();     // clapper on brass
      bp.type = 'bandpass'; setVal(bp.frequency, 3800); setVal(bp.Q, 1.2);
      setV(cg.gain, 0.0001, ts); expRamp(cg.gain, 0.16 * force, ts + 0.002); expRamp(cg.gain, 0.0001, ts + 0.03);
      clap.connect(bp); bp.connect(cg); cg.connect(env); clap.stop(ts + 0.05);
      ev.nodes.push(clap, bp, cg);
    }
    return this._finish(ev);
  }
}
