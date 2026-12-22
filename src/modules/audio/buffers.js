/**
 * Deterministic procedural sample buffers. Everything is generated from a seeded RNG so the
 * same seed produces the same textures — no downloaded audio is needed.
 *
 * Besides raw noise colours there are BAKED TEXTURES with real temporal structure, rendered once
 * at init with the sample-level DSP in dsp.js and then looped:
 *   windTexture  – pink noise through a wandering resonance with slow gust swells
 *   surf         – separate waves that rise, break and drag back down the shingle, travelling across the stereo field
 *   lapping      – slaps and gurgles of small water round piles and hulls
 *   rigging      – timber groans (stick-slip), halyards knocking on masts, a block that wants greasing
 *   cloth        – flags and slack canvas
 *   cart         – iron tyres on cobbles, a loose load, one dry axle
 *   hooves       – two pairs of strikes per stride
 *   babble       – a dozen formant-filtered pulse-train "voices" = tavern and market murmur
 *   forge        – hammer on anvil in smiths' rhythm, bellows, quenching
 *   tunes[2]     – concertina, fiddle and boot heels: a jig and a slow haul, both written for this game
 *   hammer[4]    – shipwrights' grains: mallet on oak, maul on iron; saw – one pull and push of a pit saw
 *   outdoorIR    – short bright early-reflection response for birds / street sounds
 *   impulse      – valley-scale reverb tail for bells and guns
 * Textures are baked at reduced sample rates where their content allows (the source node resamples).
 */
import { Biquad, Pink, Wander, hann, normalize, seamlessLoop, toBuffer } from './dsp.js';
import { setVal } from './params.js';

/** Stereo white noise, decorrelated channels. */
export function makeWhiteNoise(ctx, rng, seconds = 2) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = rng() * 2 - 1;
  }
  return buf;
}

/** Stereo pink noise (Paul Kellet's refined -3 dB/oct filter). */
export function makePinkNoise(ctx, rng, seconds = 4) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    const p = new Pink(rng);
    for (let i = 0; i < n; i++) d[i] = p.next();
  }
  return normalize(buf, 0.9);
}

/** Stereo brown (red) noise — leaky integrator of white noise. Deep rumble base for wind/traffic/thunder. */
export function makeBrownNoise(ctx, rng, seconds = 4) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = rng() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
    let hp = 0, prev = 0;
    for (let i = 0; i < n; i++) { const x = d[i]; hp = 0.995 * (hp + x - prev); prev = x; d[i] = hp; }
  }
  return normalize(buf, 0.9);
}

/** Rain on surfaces: sparse plips of decaying sine + noise bursts at random frequencies and pans. Loopable. */
export function makeRainDrops(ctx, rng, seconds = 8, dropsPerSecond = 28) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const count = Math.floor(seconds * dropsPerSecond);
  for (let k = 0; k < count; k++) {
    const start = Math.floor(rng() * n);
    const f = 1200 + rng() * 5200;
    const dur = 0.006 + rng() * 0.022;
    const len = Math.floor(dur * sr);
    const amp = 0.25 + rng() * 0.75;
    const pan = rng();
    const gl = Math.cos(pan * Math.PI / 2) * amp, gr = Math.sin(pan * Math.PI / 2) * amp;
    const noiseMix = rng() * 0.5;
    const phase = rng() * Math.PI * 2;
    for (let i = 0; i < len; i++) {
      const idx = (start + i) % n;
      const t = i / sr;
      const env = Math.exp(-t / (dur * 0.35)) * Math.min(1, i / 24);
      const s = (Math.sin(phase + 2 * Math.PI * f * t * (1 + 0.6 * t / dur)) * (1 - noiseMix) + (rng() * 2 - 1) * noiseMix) * env;
      L[idx] += s * gl;
      R[idx] += s * gr;
    }
  }
  return normalize(buf, 0.8);
}

/** Open-air reverb impulse for a bay with hills behind it: decaying noise whose brightness fades (air absorption) + sparse early reflections. */
export function makeImpulseResponse(ctx, rng, seconds = 2.6, decay = 3.2) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const w = rng() * 2 - 1;
      const a = 0.2 + 0.72 * Math.min(1, t / seconds);
      lp = lp * a + w * (1 - a);
      d[i] = lp * Math.exp(-decay * t) * (t < 0.008 ? t / 0.008 : 1);
    }
    for (let r = 0; r < 6; r++) {
      const at = Math.floor((0.012 + rng() * 0.07) * sr);
      const g = (0.25 + rng() * 0.35) * (rng() < 0.5 ? -1 : 1);
      for (let i = 0; i < 64 && at + i < n; i++) d[at + i] += g * (rng() * 2 - 1) * (1 - i / 64);
    }
  }
  return normalize(buf, 0.6);
}

/**
 * Outdoor "space" for small sources (birds, dogs, hammers): a handful of discrete early
 * reflections off facades/trees (5–60 ms) and a short, bright, fast-decaying diffuse tail.
 */
export function makeOutdoorIR(ctx, rng, seconds = 0.7) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    // direct-less: the dry signal is mixed separately, so no spike at 0
    for (let r = 0; r < 9; r++) {
      const at = Math.floor((0.006 + rng() * 0.055) * sr);
      const g = (0.18 + rng() * 0.32) * (rng() < 0.5 ? -1 : 1) * (1 - r / 12);
      const len = 40 + Math.floor(rng() * 90);
      const lp = new Biquad('lowpass', sr).set(2500 + rng() * 4000, 0.7);
      for (let i = 0; i < len && at + i < n; i++) d[at + i] += lp.process((rng() * 2 - 1) * g) * (1 - i / len);
    }
    const lp = new Biquad('lowpass', sr).set(5200, 0.6);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const tail = t < 0.015 ? 0 : Math.exp(-9.5 * t) * 0.35;
      d[i] += lp.process((rng() * 2 - 1)) * tail;
    }
  }
  return normalize(buf, 0.5);
}

// ------------------------------------------------------------------------------------ baked textures

/** Wind body: pink noise through a wandering resonant lowpass with slow gust swells. 16 kHz, ~14 s. */
export function makeWindTexture(ctx, rng, seconds = 14) {
  const sr = 16000;
  const n = Math.floor(sr * seconds);
  const chans = [new Float32Array(n), new Float32Array(n)];
  const gust = new Wander(rng, 0.35, 1.0, 3.5, sr, 1.2);     // shared swell
  const cut = [new Wander(rng, 140, 720, 2.2, sr, 0.6), new Wander(rng, 140, 720, 2.6, sr, 0.6)];
  const pink = [new Pink(rng), new Pink(rng)];
  const lp = [new Biquad('lowpass', sr), new Biquad('lowpass', sr)];
  const hp = [new Biquad('highpass', sr).set(60, 0.6), new Biquad('highpass', sr).set(60, 0.6)];
  for (let i = 0; i < n; i++) {
    const g = gust.next();
    for (let c = 0; c < 2; c++) {
      if ((i & 63) === 0) lp[c].set(cut[c].next() * (0.7 + 0.5 * g), 1.25);
      else cut[c].next();
      const x = pink[c].next();
      chans[c][i] = hp[c].process(lp[c].process(x)) * (0.45 + 0.55 * g * g);
    }
  }
  return toBuffer(ctx, seamlessLoop(chans, sr, 0.4), sr, 0.9);
}

// Two pairs of hoof strikes per stride. Short damped resonances give each impact a
// hollow body and a sharp click on the stone. All nearby travellers share this loop.
export function makeHoofbeats(ctx, rng) {
  const rate = 16000;
  const buffer = ctx.createBuffer(1, rate, rate);
  const data = buffer.getChannelData(0);
  for (const [start, pitch, level] of [[0, 235, 1], [0.052, 318, 0.52], [0.50, 254, 0.9], [0.547, 290, 0.58]]) {
    for (let i = 0; i < rate * 0.14; i++) {
      const t = i / rate, phase = 2 * Math.PI * pitch * t;
      const strike = Math.exp(-t * 180) * (rng() - 0.5);
      const ring = Math.exp(-t * 47) * (0.55 * Math.sin(phase) + 0.28 * Math.sin(phase * 2.68));
      data[Math.round(start * rate) + i] += level * (strike + ring) * Math.min(1, t * 1600);
    }
  }
  return buffer;
}

/**
 * Crowd babble: voices are sawtooth pulse trains (100–230 Hz, wandering) through two formant
 * bandpasses whose centres jump every syllable, gated by syllable envelopes with pauses.
 * A dozen of them, panned, lowpassed = the unintelligible murmur of a busy street.
 */
export function makeBabble(ctx, rng, seconds = 9, voices = 12) {
  const sr = 16000;
  const n = Math.floor(sr * seconds);
  const chans = [new Float32Array(n), new Float32Array(n)];
  const VOWELS = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [640, 1190], [440, 1020], [390, 1990]];
  for (let v = 0; v < voices; v++) {
    const f0Base = 95 + rng() * 140;
    const pan = rng();
    const gl = Math.cos(pan * Math.PI / 2), gr = Math.sin(pan * Math.PI / 2);
    const level = 0.35 + rng() * 0.65;
    const f1 = new Biquad('bandpass', sr), f2 = new Biquad('bandpass', sr);
    const lp = new Biquad('lowpass', sr).set(3200, 0.7);
    let phase = 0, i = 0;
    while (i < n) {
      // a phrase: 3–9 syllables, then a pause
      const syllables = 3 + Math.floor(rng() * 7);
      for (let s = 0; s < syllables && i < n; s++) {
        const len = Math.floor((0.08 + rng() * 0.16) * sr);
        const vw = VOWELS[Math.floor(rng() * VOWELS.length)];
        f1.set(vw[0] * (0.9 + rng() * 0.2), 5); f2.set(vw[1] * (0.9 + rng() * 0.2), 7);
        const f0 = f0Base * (0.85 + rng() * 0.35);
        const slide = (rng() - 0.5) * 0.25;
        const amp = level * (0.6 + rng() * 0.4);
        for (let k = 0; k < len && i < n; k++, i++) {
          const u = k / len;
          phase += (f0 * (1 + slide * u)) / sr;
          if (phase >= 1) phase -= 1;
          const saw = 2 * phase - 1;
          const env = Math.sin(Math.PI * u);           // syllable envelope
          const x = (f1.process(saw) * 0.7 + f2.process(saw) * 0.5 + saw * 0.05) * env * amp;
          const y = lp.process(x);
          chans[0][i] += y * gl; chans[1][i] += y * gr;
        }
        i += Math.floor((0.01 + rng() * 0.05) * sr);
      }
      i += Math.floor((0.25 + rng() * 1.6) * sr);
    }
  }
  return toBuffer(ctx, seamlessLoop(chans, sr, 0.4), sr, 0.9);
}

// ------------------------------------------------------------------------------------ the harbour

const panLaw = (pan) => [Math.cos(pan * Math.PI / 2), Math.sin(pan * Math.PI / 2)];

/** Add `gen(i, t)` for `seconds` at `t0` into a stereo loop, wrapping round the end. */
function strike(chans, sr, t0, seconds, pan, gen) {
  const n = chans[0].length, start = Math.floor(t0 * sr), len = Math.floor(seconds * sr);
  const [gl, gr] = panLaw(pan);
  for (let i = 0; i < len; i++) {
    const v = gen(i, i / sr), k = (start + i) % n;
    chans[0][k] += v * gl;
    chans[1][k] += v * gr;
  }
}

/**
 * Damped sines struck together, one sample per call. `modes`: [frequency, decay per second, level]. Each is a
 * two-pole recursion, y[n] = 2r cos(w) y[n-1] - r^2 y[n-2]: the same samples as sin * exp for a tenth of the work.
 */
const ring = (sr, modes) => {
  const m = modes.map(([f, k, a]) => {
    const w = 2 * Math.PI * f / sr, r = Math.exp(-k / sr);
    return { c: 2 * r * Math.cos(w), d: r * r, y0: 0, y1: -a * Math.sin(w) / r };           // y(0) = 0, y(-1) = -a sin(w) / r
  });
  return () => { let v = 0; for (const q of m) { v += q.y0; const y = q.c * q.y0 - q.d * q.y1; q.y1 = q.y0; q.y0 = y; } return v; };
};

/** Waves on a beach. Each one swells, breaks across the stereo field and hisses back down the shingle. */
export function makeSurf(ctx, rng, seconds = 19) {
  const sr = 16000, n = Math.floor(sr * seconds), chans = [new Float32Array(n), new Float32Array(n)];
  const bed = [new Pink(rng), new Pink(rng)], bedLP = chans.map(() => new Biquad('lowpass', sr).set(420, 0.6));
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) chans[c][i] = bedLP[c].process(bed[c].next()) * 0.16;
  for (let t0 = 0.4; t0 < seconds - 1; t0 += 3.6 + rng() * 2.4) {
    const size = 0.55 + rng() * 0.45, rise = 1.3 + rng() * 0.7, crash = 0.9 + rng() * 0.5, drag = 2.4 + rng() * 1.2;
    const dir = rng() < 0.5 ? -1 : 1, body = new Pink(rng), lp = new Biquad('lowpass', sr), hiss = new Biquad('bandpass', sr).set(3300, 0.6);
    const total = rise + crash + drag, len = Math.floor(total * sr), start = Math.floor(t0 * sr);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const swell = t < rise ? Math.pow(t / rise, 2.6) : Math.exp(-(t - rise) / (crash * 0.62));
      const wash = t < rise ? 0 : Math.min(1, (t - rise) / 0.35) * Math.exp(-(t - rise) / (drag * 0.42)) * Math.min(1, (total - t) / 0.8);
      if ((i & 31) === 0) lp.set(260 + 2600 * swell * size, 0.8);
      const v = lp.process(body.next()) * swell * 1.15 * size + hiss.process(rng() * 2 - 1) * wash * 0.30 * size;
      const [gl, gr] = panLaw(0.5 + dir * 0.36 * Math.sin((t / total - 0.35) * 2.4));
      const k = (start + i) % n;
      chans[0][k] += v * gl; chans[1][k] += v * gr;
    }
  }
  return toBuffer(ctx, chans, sr, 0.9);
}

/** Small water against timber: a soft slap, then air escaping in a rising gurgle. */
export function makeLapping(ctx, rng, seconds = 11) {
  const sr = 16000, n = Math.floor(sr * seconds), chans = [new Float32Array(n), new Float32Array(n)];
  for (let t0 = rng() * 0.4; t0 < seconds; t0 += 0.35 + rng() * 0.95) {
    const pan = 0.12 + rng() * 0.76, a = 0.35 + rng() * 0.65, bp = new Biquad('bandpass', sr).set(420 + rng() * 520, 1.1), d = 0.10 + rng() * 0.14;
    strike(chans, sr, t0, d * 5, pan, (i, t) => bp.process(rng() * 2 - 1) * Math.min(1, t / 0.018) * Math.exp(-t / d) * a * 1.5);
    const bubbles = 1 + Math.floor(rng() * 5);
    for (let b = 0, t1 = t0 + 0.04; b < bubbles; b++, t1 += 0.03 + rng() * 0.09) {
      const f = 320 + rng() * 760, amp = a * (0.10 + rng() * 0.20);
      let ph = 0;
      strike(chans, sr, t1, 0.09, pan, (i, t) => { ph += f * (1 + 4.5 * t) / sr; return Math.sin(2 * Math.PI * ph) * Math.min(1, t / 0.004) * Math.exp(-t * 46) * amp; });
    }
  }
  return toBuffer(ctx, chans, sr, 0.9);
}

/**
 * A ship talking to herself. Creaks are stick-slip: a train of tiny releases whose rate glides as the hull
 * works, heard through the resonances of a plank. Halyards knock on the masts in the gaps.
 */
export function makeRigging(ctx, rng, seconds = 17) {
  const sr = 16000, n = Math.floor(sr * seconds), chans = [new Float32Array(n), new Float32Array(n)];
  for (let t0 = 0.5; t0 < seconds; t0 += 1.7 + rng() * 2.6) {
    const pan = 0.15 + rng() * 0.7, dur = 0.55 + rng() * 1.1, f0 = 22 + rng() * 26, f1 = f0 * (0.7 + rng() * 1.5), a = 0.4 + rng() * 0.6;
    const plank = [310 + rng() * 190, 690 + rng() * 260, 1280 + rng() * 420].map((f, i) => [new Biquad('bandpass', sr).set(f, 9 + i * 4), [1, 0.7, 0.42][i]]);
    let ph = rng();
    strike(chans, sr, t0, dur + 0.12, pan, (i, t) => {
      const u = Math.min(1, t / dur), rate = f0 + (f1 - f0) * u + 5 * Math.sin(t * 9 + f0);
      ph += rate / sr;
      let kick = 0;
      if (ph >= 1) { ph -= 1; kick = u < 1 ? (0.55 + 0.45 * rng()) * Math.sin(Math.PI * u) : 0; }
      let v = 0;
      for (const [bq, g] of plank) v += bq.process(kick * 9) * g;
      return v * a;
    });
  }
  for (let t0 = 0.3; t0 < seconds; t0 += 0.6 + rng() * 2.2) {                       // halyards, two or three taps at a time
    const pan = rng(), f = 520 + rng() * 420, taps = 1 + Math.floor(rng() * 3), a = 0.10 + rng() * 0.16;
    for (let k = 0; k < taps; k++) {
      const knock = ring(sr, [[f, 42, 1], [f * 2.31, 70, 0.5], [f * 3.9, 110, 0.25]]);
      strike(chans, sr, t0 + k * (0.13 + rng() * 0.08), 0.12, pan, (i, t) => (knock() + (rng() - 0.5) * Math.exp(-t * 500)) * a);
    }
  }
  for (let k = 0; k < 2; k++) {                                                       // the dry block
    const t0 = seconds * (0.25 + 0.5 * k) + rng() * 2, f = 1500 + rng() * 500;
    let ph = 0;
    strike(chans, sr, t0, 0.42, rng(), (i, t) => { ph += f * (1 + 0.22 * Math.sin(Math.PI * t / 0.42)) * (1 + 0.012 * Math.sin(t * 260)) / sr; return (Math.sin(2 * Math.PI * ph) + 0.35 * Math.sin(4 * Math.PI * ph)) * hann(i, 0.42 * sr) * 0.055; });
  }
  return toBuffer(ctx, chans, sr, 0.9);
}

/** Flag and slack canvas: broadband snaps at a wandering flap rate. */
export function makeCloth(ctx, rng, seconds = 9) {
  const sr = 16000, n = Math.floor(sr * seconds), chans = [new Float32Array(n), new Float32Array(n)];
  for (let c = 0; c < 2; c++) {
    const lp = new Biquad('lowpass', sr).set(1500, 0.7), body = new Biquad('bandpass', sr).set(230, 0.9), rate = new Wander(rng, 3.2, 8.5, 1.1, sr, 0.4), force = new Wander(rng, 0.12, 1, 1.3, sr, 0.5), pk = new Pink(rng);
    let ph = rng();
    for (let i = 0; i < n; i++) {
      ph += rate.next() / sr; if (ph >= 1) ph -= 1;
      const f = force.next(), snap = Math.exp(-ph * 11) * f * f, x = pk.next();
      chans[c][i] = lp.process(rng() * 2 - 1) * snap * 0.4 + body.process(x) * (0.25 + snap * 2.2) * f;
    }
  }
  return toBuffer(ctx, seamlessLoop(chans, sr, 0.3), sr, 0.9);
}

/** Iron-shod wheels over cobbles: a hail of small knocks in a hollow wooden box, and one dry axle. */
export function makeCart(ctx, rng, seconds = 4.8) {
  const sr = 16000, n = Math.floor(sr * seconds), chans = [new Float32Array(n), new Float32Array(n)];
  for (let t0 = 0; t0 < seconds; t0 += 0.022 + rng() * 0.062) {
    const a = 0.15 + 0.85 * Math.pow(rng(), 2.2), f = 105 + rng() * 150, knock = ring(sr, [[f, 38, 1], [f * 2.7, 60, 0.42], [f * 5.3, 95, 0.20]]);
    strike(chans, sr, t0, 0.11, 0.35 + rng() * 0.3, (i, t) => (knock() + (rng() - 0.5) * 1.1 * Math.exp(-t * 210)) * a * Math.min(1, t * 1400));
  }
  for (let t0 = 0.4; t0 < seconds; t0 += 0.96) {
    const f = 1180 + rng() * 120;
    let ph = 0;
    strike(chans, sr, t0, 0.24, 0.5, (i, t) => { ph += f * (1 + 0.5 * t) / sr; return (Math.sin(2 * Math.PI * ph) + 0.4 * Math.sin(6 * Math.PI * ph)) * hann(i, 0.24 * sr) * 0.07; });
  }
  return toBuffer(ctx, chans, sr, 0.9);
}

/** Smithy: strike, bounce, bounce on the anvil, a pause to turn the work; bellows under it; a quench now and then. */
export function makeForge(ctx, rng, seconds = 15) {
  const sr = 24000, n = Math.floor(sr * seconds), chans = [new Float32Array(n), new Float32Array(n)];
  const anvil = 1480 + rng() * 240;
  const hit = (t0, a) => {
    const f = anvil * (1 + (rng() - 0.5) * 0.012), iron = ring(sr, [[f, 5.5, 0.42], [f * 1.67, 8, 0.30], [f * 2.41, 11, 0.24], [f * 3.62, 17, 0.14], [f * 0.31, 30, 0.6]]);
    let spark = 1.5;
    const fade = Math.exp(-320 / sr);
    strike(chans, sr, t0, 0.95, 0.42, (i) => { const v = (iron() + (rng() - 0.5) * spark) * a; spark *= fade; return i < 4 ? v * i / 4 : v; });
  };
  for (let t0 = 0.5; t0 < seconds - 2;) {
    const blows = 4 + Math.floor(rng() * 5), beat = 0.62 + rng() * 0.08;
    for (let k = 0; k < blows; k++, t0 += beat) { hit(t0, 0.75 + rng() * 0.25); hit(t0 + 0.17, 0.20 + rng() * 0.08); if (rng() < 0.4) hit(t0 + 0.28, 0.09); }
    t0 += 1.3 + rng() * 1.8;
  }
  const air = [new Biquad('bandpass', sr), new Biquad('bandpass', sr)];
  for (let i = 0; i < n; i++) {                                                       // bellows: a long push, a shorter draw
    const p = ((i / sr) / 2.5) % 1, push = p < 0.6, u = push ? p / 0.6 : (p - 0.6) / 0.4, e = Math.sin(Math.PI * u) * (push ? 0.20 : 0.07);
    if ((i & 63) === 0) for (const b of air) b.set(push ? 380 + 260 * u : 900, 0.7);
    chans[0][i] += air[0].process(rng() * 2 - 1) * e; chans[1][i] += air[1].process(rng() * 2 - 1) * e;
  }
  const q = new Biquad('highpass', sr).set(2600, 0.6);
  strike(chans, sr, seconds * 0.62, 1.7, 0.6, (i, t) => q.process(rng() * 2 - 1) * Math.min(1, t / 0.05) * Math.exp(-t * 2.4) * (0.7 + 0.3 * Math.sin(t * 90)) * 0.30);
  return toBuffer(ctx, chans, sr, 0.9);
}

// ------------------------------------------------------------------------------------ tavern music

/**
 * Two tunes in the manner of the period, written for this game. Notes are MIDI numbers, one per eighth;
 * 0 holds the note before, -1 rests. `bass` is one root per bar.
 */
const TUNES = [
  { // a jig in D dorian
    beat: 0.176, group: 3, bars: `62 65 69 67 65 64|65 69 72 71 69 67|69 74 72 71 67 69|67 64 60 62 0 0|62 65 69 67 65 64|65 69 72 74 72 71|69 67 65 64 67 64|62 62 64 62 0 -1
      |74 0 72 74 76 77|76 72 69 72 0 71|69 71 72 71 69 67|69 65 62 64 0 60|74 0 72 74 76 77|76 74 72 71 69 67|69 67 65 64 60 64|62 0 69 62 0 -1`,
    bass: [38, 41, 43, 38, 38, 41, 45, 38, 38, 45, 43, 41, 38, 48, 45, 38],
  },
  { // a slow haul in G mixolydian, a line and its answer
    beat: 0.33, group: 4, bars: `55 0 59 62 64 0 62 59|62 0 65 64 62 0 0 -1|64 0 67 65 64 62 60 62|59 0 57 0 55 0 0 -1|67 0 67 65 64 0 62 64|65 0 62 60 62 0 0 -1|64 62 60 59 57 0 60 59|55 0 57 53 55 0 0 -1`,
    bass: [43, 41, 48, 43, 43, 41, 45, 43],
  },
];

/** Concertina with a fiddle a beat behind it, bass reeds on the pulse, heels on the boards. Mono, 16 kHz. */
export function makeTune(ctx, rng, which = 0) {
  const sr = 16000, { beat, group, bars, bass } = TUNES[which];
  const steps = bars.split('|').map((b) => b.trim().split(/\s+/).map(Number));
  const per = steps[0].length, n = Math.floor(steps.length * per * beat * sr), out = new Float32Array(n);
  const TABLE = 1024;
  const table = (partials) => { const w = new Float32Array(TABLE); for (let i = 0; i < TABLE; i++) for (const [k, a] of partials) w[i] += a * Math.sin(2 * Math.PI * k * i / TABLE); return w; };
  const reed = table([[1, 1], [2, 0.62], [3, 0.55], [4, 0.30], [5, 0.26], [6, 0.14], [7, 0.12], [9, 0.06]]);
  const gut = table([[1, 1], [2, 0.72], [3, 0.42], [4, 0.40], [5, 0.24], [6, 0.18], [7, 0.10], [8, 0.08]]);
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  /** One note of a wavetable voice; `cents` detunes a second reed against the first, which is what makes a concertina. */
  const note = (w, t0, dur, f, amp, { attack = 0.02, release = 0.05, cents = 0, vib = 0 } = {}) => {
    const start = Math.floor(t0 * sr), len = Math.floor((dur + release) * sr), f2 = f * Math.pow(2, cents / 1200);
    let p = rng(), q = rng();
    for (let i = 0; i < len; i++) {
      const t = i / sr, k = vib ? 1 + vib * Math.min(1, t * 4) * Math.sin(2 * Math.PI * 5.6 * t) : 1;
      p += f * k / sr; q += f2 / sr; p -= p | 0; q -= q | 0;
      const e = Math.min(1, t / attack) * (t > dur ? Math.max(0, 1 - (t - dur) / release) : 1);
      const idx = start + i < n ? start + i : start + i - n;
      out[idx] += (w[(p * TABLE) | 0] + (cents ? w[(q * TABLE) | 0] : 0)) * e * amp;
    }
  };
  steps.forEach((bar, b) => {
    const at = b * per * beat;
    for (let i = 0; i < per; i++) {
      if (bar[i] < 1) continue;
      let hold = 1;
      while (i + hold < per && bar[i + hold] === 0) hold++;
      const lilt = group === 3 && i % 3 === 1 ? 0.018 : 0, t = at + i * beat + lilt + (rng() - 0.5) * 0.008, d = hold * beat * 0.86, on = i % group === 0 ? 1 : 0.8;
      note(reed, t, d, hz(bar[i]), 0.105 * on, { cents: 9, attack: 0.018 });
      if (which === 0 ? b >= 4 : b % 2 === 1) note(gut, t + 0.012, d, hz(bar[i] + (which ? 12 : 0)), 0.075 * on, { attack: 0.045, vib: hold > 1 ? 0.006 : 0.002, release: 0.07 });
    }
    for (let i = 0; i < per; i += group) {                                             // bass reed, then the chord above it
      const r = bass[b], t = at + i * beat;
      note(reed, t, beat * 0.8, hz(r), 0.10, { cents: 5 });
      for (const k of [12, 19]) note(reed, t + beat * 2, beat * 0.6, hz(r + k), 0.035, { cents: 7 });
      const s = Math.floor(t * sr);                                                    // heel
      for (let j = 0; j < sr * 0.13; j++) { const u = j / sr; out[(s + j) % n] += (Math.sin(2 * Math.PI * 74 * u * (1 - u)) * Math.exp(-u * 34) * 0.42 + (rng() - 0.5) * Math.exp(-u * 160) * 0.22) * (i ? 0.7 : 1); }
    }
  });
  const room = new Biquad('lowpass', sr).set(3400, 0.6);
  for (let i = 0; i < n; i++) out[i] = room.process(out[i]);
  return toBuffer(ctx, [out], sr, 0.9);
}

/** Shipwright's blow: mallet on oak (even variants) or maul on an iron spike (odd). 24 kHz, 0.35 s. */
export function makeHammer(ctx, rng, variant = 0) {
  const sr = 24000;
  const n = Math.floor(sr * 0.35);
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  const metal = variant % 2 === 1;
  const modes = metal ? [[1450, 7], [2380, 9], [3900, 12], [620, 5]] : [[420, 18], [760, 22], [1180, 30], [2100, 40]];
  const lp = new Biquad('lowpass', sr).set(metal ? 6000 : 3200, 0.8);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = lp.process(rng() * 2 - 1) * Math.exp(-t * 90) * 1.2;   // transient
    for (const [f, k] of modes) s += Math.sin(2 * Math.PI * f * (1 + 0.02 * variant) * t) * Math.exp(-t * k) * (metal ? 0.35 : 0.5);
    d[i] = s * Math.min(1, i / 8);
  }
  return normalize(buf, 0.9);
}

/** One stroke of a pit saw each way: teeth through a wandering resonance, coarser on the pull. 16 kHz. */
export function makeSaw(ctx, rng) {
  const sr = 16000, n = Math.floor(sr * 1.5), d = new Float32Array(n);
  const bp = new Biquad('bandpass', sr), wood = new Biquad('bandpass', sr).set(340, 2.2);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, pull = t < 0.72, u = pull ? t / 0.72 : (t - 0.78) / 0.62, e = u > 0 && u < 1 ? Math.sin(Math.PI * Math.pow(u, 0.8)) : 0;
    if ((i & 31) === 0) bp.set((pull ? 1350 : 1850) * (0.8 + 0.45 * Math.sin(Math.PI * Math.max(0, Math.min(1, u)))), 1.4);
    ph += (pull ? 62 : 78) * (0.4 + e) / sr; if (ph >= 1) ph -= 1;
    const teeth = 0.35 + 0.65 * Math.exp(-ph * 5), x = (rng() * 2 - 1) * teeth * e * (pull ? 1 : 0.6);
    d[i] = bp.process(x) + wood.process(x) * 0.7;
  }
  return toBuffer(ctx, [d], sr, 0.9);
}

/** Looping buffer source started at a seeded offset (decorrelates identical buffers). */
export function loopSource(ctx, buffer, rng, playbackRate = 1) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  setVal(src.playbackRate, playbackRate);
  src.start(0, rng() * buffer.duration);
  return src;
}

/** Bundle of all procedural buffers for a context. */
export function makeBufferSet(ctx, rng) {
  const t0 = performance.now();
  const set = {
    white: makeWhiteNoise(ctx, rng.fork(11), 2),
    pink: makePinkNoise(ctx, rng.fork(12), 4),
    brown: makeBrownNoise(ctx, rng.fork(13), 4),
    rainDrops: makeRainDrops(ctx, rng.fork(14), 8),
    impulse: makeImpulseResponse(ctx, rng.fork(15), 2.6),
    outdoorIR: makeOutdoorIR(ctx, rng.fork(16), 0.7),
    windTexture: makeWindTexture(ctx, rng.fork(21)),
    hooves: makeHoofbeats(ctx, rng.fork(22)),
    babble: makeBabble(ctx, rng.fork(23)),
    forge: makeForge(ctx, rng.fork(24)),
    surf: makeSurf(ctx, rng.fork(25)),
    lapping: makeLapping(ctx, rng.fork(26)),
    rigging: makeRigging(ctx, rng.fork(27)),
    cloth: makeCloth(ctx, rng.fork(28)),
    cart: makeCart(ctx, rng.fork(29)),
    tunes: [0, 1].map((k) => makeTune(ctx, rng.fork(40 + k), k)),
    hammer: [0, 1, 2, 3].map((v) => makeHammer(ctx, rng.fork(30 + v), v)),
    saw: makeSaw(ctx, rng.fork(35)),
  };
  set.buildMs = performance.now() - t0;
  return set;
}
