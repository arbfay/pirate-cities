/**
 * Zone / building ambience — what each kind of street sounds like from close by. Lots and buildings near
 * the camera are clustered per category and each cluster gets a positional emitter (PannerNode, camera =
 * listener, air-absorption lowpass, reverb send):
 *   ind          a smithy at work, a pit saw between heats
 *   com          market talk by day; after dark the taverns strike up a tune
 *   res          neighbours, hens, dogs, and a cockerel at first light
 *   quay         the waterfront: low voices under snapping sails and flags
 *   construction mallets and mauls in bursts, sawing, a block squealing (buildings in state 'construction', and
 *                wherever a crew is felling trees or cutting stone)
 *   park         a well: trickling water, the windlass complaining; wells also raise bird activity
 * Sources: world.zones.lots (type) + world.buildings.list (type, state). A simulated lot list can be
 * supplied when those modules are not present (the showcase labels this honestly).
 */
import { loopSource } from './buffers.js';
import { clamp, clamp01, smoothstep } from '../../shared/math.js';
import { zoneOf } from '../../shared/zoneCatalog.js';
import { setT, setV, expRamp, cancelAt, setVal, setCurve } from './params.js';

export const ZONE_CATEGORIES = ['ind', 'com', 'res', 'quay', 'construction', 'park'];
const POOL = { ind: 2, com: 2, res: 2, quay: 2, construction: 2, park: 1 };
const CELL = 48;

const VOICE = { com: 'com', park: 'park' };

export function categorize(rec) {
  if (!rec) return null;
  if (rec.state === 'construction') return 'construction';
  if (VOICE[rec.type]) return VOICE[rec.type];                  // places that are not zoned bring their own
  return { homes: 'res', market: 'com', workshops: 'ind', waterfront: 'quay' }[zoneOf(rec.type)] || null;
}

// Water trickles at wells. The harbour crowd gathers around places of trade.
const SERVICE_CATEGORY = { well: 'park', pub: 'com', customs: 'com', guild: 'com', granary: 'com' };

/** Cluster lots/buildings/services near `target` into CELL-sized cells per category. */
export function collectZoneSources(world, target, simulatedLots, radius = 330) {
  const cells = new Map();
  const add = (rec, w) => {
    const cat = categorize(rec);
    if (!cat) return;
    const x = +rec.x, z = +rec.z;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (Math.abs(x - target.x) > radius || Math.abs(z - target.z) > radius) return;
    const key = `${cat}:${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`;
    let c = cells.get(key);
    if (!c) { c = { cat, x: 0, z: 0, weight: 0, count: 0, top: 0 }; cells.set(key, c); }
    c.x += x * w; c.z += z * w; c.weight += w; c.count++;
    const top = (+rec.y || 0) + (+rec.height || 0);          // roof height, for the debug markers
    if (Number.isFinite(top) && top > c.top) c.top = top;
  };
  const buildings = world.buildings?.list;
  const lotsWithBuilding = new Set();
  if (buildings && buildings.length) {
    for (const b of buildings) {
      if (!b) continue;
      if (b.lotId != null) lotsWithBuilding.add(b.lotId);
      const area = (b.w || 16) * (b.d || 16) / 256;
      add(b, area * (b.state === 'construction' ? 1.2 : 0.7 + 0.15 * (b.floors || b.level || 1)));
    }
  }
  const services = world.services?.list;
  if (services && services.length) {
    for (const sv of services) {
      const cat = SERVICE_CATEGORY[sv && sv.type];
      if (!cat) continue;
      add({ x: sv.x, z: sv.z, type: cat }, Math.max(1, ((sv.w || 24) * (sv.d || 24)) / 256) * 0.9);
    }
  }
  // axes in the woods and mauls in the quarries, as long as there is something to do
  for (const works of [world.woods, world.quarries]) for (const a of works?.list || []) if (works.api && works.api.wants(a) > 0) add({ x: a.x, z: a.z, state: 'construction' }, Math.min(6, a.area / 900));
  const lots = (world.zones?.lots && world.zones.lots.length) ? world.zones.lots : (simulatedLots || []);
  for (const lot of lots) {
    if (!lot || lotsWithBuilding.has(lot.id)) continue;
    add(lot, ((lot.w || 16) * (lot.d || 16) / 256) * (lot.state === 'construction' ? 1.2 : 0.8));
  }
  const out = [];
  for (const c of cells.values()) {
    c.x /= c.weight; c.z /= c.weight;
    c.d = Math.hypot(c.x - target.x, c.z - target.z);
    if (c.d <= radius) out.push(c);
  }
  out.sort((a, b) => a.d - b.d);
  return out;
}

export class ZoneEmitters {
  /** @param hooks { listener() → {x,y,z}, groundHeight(x,z), reverbSend? } */
  constructor(ctx, buffers, rng, dest, hooks) {
    this.ctx = ctx; this.rng = rng; this.hooks = hooks; this.buffers = buffers;
    this.out = ctx.createGain(); setVal(this.out.gain, 0);
    this.post = ctx.createGain(); setVal(this.post.gain, 1);
    this.out.connect(this.post); this.post.connect(dest);
    // reverb send of every voice goes through a group-owned gain so mute/solo silences the wet path too
    this.sendPost = ctx.createGain(); setVal(this.sendPost.gain, 1);
    if (hooks.reverbSend) this.sendPost.connect(hooks.reverbSend);
    this.muted = false;
    this.voices = [];
    for (const cat of ZONE_CATEGORIES) for (let i = 0; i < POOL[cat]; i++) this.voices.push(this._makeVoice(cat));
    this.level = 0;
    this.assigned = 0;
    this.maxDist = 300;
    this.targets = {};
    this.counts = { bark: 0, hen: 0, cockerel: 0, hammer: 0, saw: 0, squeal: 0 };
  }
  setMuted(m) { this.muted = !!m; setVal(this.post.gain, this.muted ? 0 : 1); setVal(this.sendPost.gain, this.muted ? 0 : 1); }

  _makeVoice(cat) {
    const ctx = this.ctx, rng = this.rng, B = this.buffers;
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower'; panner.distanceModel = 'inverse';
    panner.refDistance = 28; panner.maxDistance = 900; panner.rolloffFactor = 0.9;
    panner.coneInnerAngle = 360; panner.coneOuterAngle = 360;
    const fade = ctx.createGain(); setVal(fade.gain, 0);
    const airLP = ctx.createBiquadFilter(); airLP.type = 'lowpass'; setVal(airLP.frequency, 5000); setVal(airLP.Q, 0.3);
    fade.connect(airLP); airLP.connect(panner); panner.connect(this.out);
    let send = null;
    if (this.hooks.reverbSend) { send = ctx.createGain(); setVal(send.gain, cat === 'construction' ? 0.35 : 0.15); panner.connect(send); send.connect(this.sendPost); }
    const v = { cat, panner, fade, airLP, send, cluster: null, active: false, since: 0, level: 0, x: 0, y: 0, z: 0, next: 0, nodes: [] };
    const mk = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; setVal(b.frequency, f); setVal(b.Q, q); return b; };
    if (cat === 'ind') {
      v.src = loopSource(ctx, B.forge, rng, 0.96 + rng() * 0.08);
      v.lp = mk('lowpass', 5200, 0.5);
      v.g = ctx.createGain(); setVal(v.g.gain, 0.9);
      v.src.connect(v.lp); v.lp.connect(v.g); v.g.connect(fade);
      v.nextSaw = 0;
    } else if (cat === 'com') {
      v.src = loopSource(ctx, B.babble, rng, 0.94 + rng() * 0.12);
      v.bp = mk('bandpass', 720, 0.7);
      v.g = ctx.createGain(); setVal(v.g.gain, 0.8);
      v.src.connect(v.bp); v.bp.connect(v.g); v.g.connect(fade);
      // the band inside, heard through a door that keeps opening. One tune per voice, so two taverns never play the same.
      const k = this.voices.filter((o) => o.cat === 'com').length % B.tunes.length;
      v.src2 = loopSource(ctx, B.tunes[k], rng, 1);
      v.doorLP = mk('lowpass', 900, 0.5);
      v.tuneG = ctx.createGain(); setVal(v.tuneG.gain, 0);
      v.src2.connect(v.doorLP); v.doorLP.connect(v.tuneG); v.tuneG.connect(fade);
      v.nextDoor = 0;
    } else if (cat === 'res') {
      v.src = loopSource(ctx, B.babble, rng, 0.86 + rng() * 0.3);
      v.bp = mk('bandpass', 560, 0.6);
      v.g = ctx.createGain(); setVal(v.g.gain, 0.12);
      v.src.connect(v.bp); v.bp.connect(v.g); v.g.connect(fade);
      v.yard = ctx.createGain(); setVal(v.yard.gain, 0.5); v.yard.connect(fade);       // hens and dogs keep their own level
      v.nextHen = 0; v.nextCrow = 0;
    } else if (cat === 'quay') {
      v.src = loopSource(ctx, B.cloth, rng, 0.9 + rng() * 0.25);
      v.g = ctx.createGain(); setVal(v.g.gain, 0.4);
      v.src.connect(v.g); v.g.connect(fade);
      v.src2 = loopSource(ctx, B.babble, rng, 0.82);
      v.bp2 = mk('bandpass', 480, 0.8);
      v.g2 = ctx.createGain(); setVal(v.g2.gain, 0.2);
      v.src2.connect(v.bp2); v.bp2.connect(v.g2); v.g2.connect(fade);
    } else if (cat === 'park') {
      // well: bright trickle with slow burbling
      v.src = loopSource(ctx, B.white, rng, 1);
      v.bp = mk('bandpass', 2600, 0.9);
      v.g = ctx.createGain(); setVal(v.g.gain, 0.18);
      v.lfo = ctx.createOscillator(); v.lfo.type = 'sine'; setVal(v.lfo.frequency, 0.6 + rng() * 0.5);
      const lg = ctx.createGain(); setVal(lg.gain, 0.05);
      v.lfo.connect(lg); lg.connect(v.g.gain); v.lfo.start();
      v.src.connect(v.bp); v.bp.connect(v.g); v.g.connect(fade);
      v.src2 = loopSource(ctx, B.pink, rng, 1);
      v.bp2 = mk('bandpass', 900, 1.5);
      v.g2 = ctx.createGain(); setVal(v.g2.gain, 0.12);
      v.src2.connect(v.bp2); v.bp2.connect(v.g2); v.g2.connect(fade);
      v.nextSqueal = 0;
    } else if (cat === 'construction') {
      v.g = ctx.createGain(); setVal(v.g.gain, 1); v.g.connect(fade);
      v.burstLeft = 0; v.beat = 0.5; v.nextSaw = 0; v.nextSqueal = 0;
    }
    return v;
  }

  _setPos(node, x, y, z, t, tc) {
    if (node.positionX) { setT(node.positionX, x, t, tc); setT(node.positionY, y, t, tc); setT(node.positionZ, z, t, tc); }
    else if (node.setPosition) node.setPosition(x, y, z);
  }

  /** Activity of a category by hour (0..1). */
  static activity(cat, s) {
    const h = s.hour;
    switch (cat) {
      case 'ind': return 0.3 + 0.7 * smoothstep(5.5, 7.5, h) * (1 - smoothstep(19, 22, h));
      case 'com': return 0.08 + 0.92 * smoothstep(8, 10.5, h) * (1 - smoothstep(22.5, 24, h));
      case 'construction': return smoothstep(6.5, 7.5, h) * (1 - smoothstep(17.5, 18.5, h)) * (1 - 0.8 * s.rain) * (1 - s.snowfall);
      case 'quay': return 0.35 + 0.65 * smoothstep(6, 8, h) * (1 - smoothstep(19, 21, h));
      case 'res': return 0.5 + 0.5 * (1 - s.night);
      case 'park': return 1;
      default: return 1;
    }
  }

  update(dt, t, s, clusters) {
    const l = this.hooks.listener();
    const detail = 1 - smoothstep(0.28, 0.7, s.altN);
    const group = detail * 0.9;
    setT(this.out.gain, group, t, 0.5);
    if (group < 0.01 || !clusters || !clusters.length) {
      for (const v of this.voices) if (v.active) this._release(v, t);
      this.level = 0; this.assigned = 0; this.targets = { group, voices: 0 };
      return 0;
    }
    // per category: nearest clusters to the listener
    const byCat = {};
    for (const c of clusters) {
      c.dl = Math.hypot(c.x - l.x, c.z - l.z);
      if (c.dl > this.maxDist) continue;
      (byCat[c.cat] || (byCat[c.cat] = [])).push(c);
    }
    let level = 0, n = 0;
    for (const cat of ZONE_CATEGORIES) {
      const pool = this.voices.filter((v) => v.cat === cat);
      const list = (byCat[cat] || []).sort((a, b) => a.dl - b.dl).slice(0, pool.length);
      const keys = new Set(list.map((c) => this._key(c)));
      for (const v of pool) if (v.active && !keys.has(v.clusterKey) && t - v.since > 1.2) this._release(v, t);
      for (const c of list) {
        const key = this._key(c);
        let voice = pool.find((v) => v.active && v.clusterKey === key);
        if (!voice) { voice = pool.find((v) => !v.active); if (!voice) continue; this._bind(voice, c, key, t); }
        this._drive(voice, c, s, t, l);
        level += voice.level; n++;
      }
    }
    this.level = Math.min(1, level);
    this.assigned = n;
    this.targets = { group, voices: n };
    return this.level * group;
  }

  _key(c) { return `${c.cat}:${Math.round(c.x / CELL)}:${Math.round(c.z / CELL)}`; }

  _bind(v, c, key, t) {
    v.active = true; v.clusterKey = key; v.since = t; v.cluster = c;
    cancelAt(v.fade.gain, t);
    setV(v.fade.gain, 0.0001, t);
    expRamp(v.fade.gain, 1, t + 0.8);
    v.next = t + 0.5 + this.rng() * 2;
  }
  _release(v, t) {
    v.active = false; v.clusterKey = null; v.cluster = null; v.level = 0;
    cancelAt(v.fade.gain, t);
    setT(v.fade.gain, 0, t, 0.3);
  }

  _drive(v, c, s, t, l) {
    const y = (this.hooks.groundHeight ? this.hooks.groundHeight(c.x, c.z) : 0) + (v.cat === 'quay' ? 11 : 3);
    v.x = c.x; v.y = y; v.z = c.z;
    this._setPos(v.panner, c.x, y, c.z, t, 0.2);
    const dist = Math.max(1, Math.hypot(c.x - l.x, y - l.y, c.z - l.z));
    setT(v.airLP.frequency, clamp(7000 * Math.pow(40 / Math.max(40, dist), 0.7), 500, 7000), t, 0.3);
    const density = 1 - Math.exp(-c.weight / 5);                  // 0..1 by lot mass in the cell
    const act = ZoneEmitters.activity(v.cat, s);
    const amp = (0.35 + 0.65 * density) * act;
    v.level = amp * clamp01(28 / dist);
    switch (v.cat) {
      case 'ind':
        setT(v.g.gain, 0.95 * amp, t, 0.5);
        if (act > 0.5) this._sawing(v, t, 9, 16);
        break;
      case 'com': {
        const evening = clamp01(smoothstep(18, 20, s.hour) * (1 - smoothstep(24.5, 26, s.hour < 4 ? s.hour + 24 : s.hour)) + (s.hour < 4 ? 1 - smoothstep(0.5, 2, s.hour) : 0));
        setT(v.g.gain, (0.8 * amp + 0.35 * evening * density) * (1 - 0.6 * s.rain), t, 0.5);
        setT(v.tuneG.gain, (0.05 * act + 0.62 * evening) * (0.4 + 0.6 * density), t, 1.2);
        if (t >= v.nextDoor) {                                 // somebody comes out, somebody goes in
          const open = this.rng() < 0.3;
          setT(v.doorLP.frequency, open ? 2900 : 700 + this.rng() * 500, t, open ? 0.12 : 0.35);
          v.nextDoor = t + (open ? 1.5 + this.rng() * 2.5 : 5 + this.rng() * 9);
        }
        break;
      }
      case 'res':
        setT(v.g.gain, 0.16 * amp * (1 - 0.8 * s.night) * (1 - 0.6 * s.rain), t, 0.5);
        this._dogs(v, c, s, t, density);
        this._poultry(v, s, t, density);
        break;
      case 'quay':
        setT(v.g.gain, 0.55 * amp * clamp01(0.15 + s.wind * (0.4 + s.gust)), t, 0.5);
        setT(v.g2.gain, 0.30 * amp, t, 0.5);
        break;
      case 'park':
        setT(v.g.gain, 0.18 * amp * (1 - 0.5 * s.rain), t, 0.5);
        setT(v.g2.gain, 0.12 * amp, t, 0.5);
        if (s.night < 0.5) this._squeal(v, t, 11, 22, 0.35);
        break;
      case 'construction':
        this._construction(v, s, t, act);
        break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ scheduled grains
  _dogs(v, c, s, t, density) {
    if (t < v.next) return;
    const rng = this.rng;
    // more barking in the evening; quieter in rain and at night
    const mood = (0.5 + 0.5 * (1 - s.night)) * (1 - 0.7 * s.rain);
    v.next = t + (7 + rng() * 22) / Math.max(0.15, density * mood);
    if (rng() > 0.7 * mood) return;
    const barks = 1 + Math.floor(rng() * 3);
    const big = rng() < 0.4;
    let tt = t + 0.05;
    for (let i = 0; i < barks; i++) { this._bark(v.yard, tt, big); tt += 0.28 + rng() * 0.2; }
    this.counts.bark++;
  }
  _bark(dest, t0, big) {
    const ctx = this.ctx, rng = this.rng;
    const dur = big ? 0.19 : 0.13;
    const f0 = (big ? 240 : 420) * (0.9 + rng() * 0.2);
    const osc = ctx.createOscillator(); osc.type = 'sawtooth';
    setV(osc.frequency, f0 * 1.15, t0);
    expRamp(osc.frequency, f0 * 0.75, t0 + dur);
    const env = ctx.createGain();
    setV(env.gain, 0.0001, t0);
    expRamp(env.gain, 0.9, t0 + 0.02);
    setV(env.gain, 0.9, t0 + dur * 0.45);
    expRamp(env.gain, 0.0001, t0 + dur);
    const nodes = [osc, env];
    for (const [f, q, g] of [[big ? 620 : 900, 4, 1], [big ? 1250 : 1700, 5, 0.55], [2600, 5, 0.2]]) {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; setVal(bp.frequency, f * (0.95 + rng() * 0.1)); setVal(bp.Q, q);
      const bg = ctx.createGain(); setVal(bg.gain, g);
      osc.connect(bp); bp.connect(bg); bg.connect(env); nodes.push(bp, bg);
    }
    const src = loopSource(ctx, this.buffers.white, rng, 1);
    const nb = ctx.createBiquadFilter(); nb.type = 'bandpass'; setVal(nb.frequency, 1500); setVal(nb.Q, 1.5);
    const ng = ctx.createGain(); setVal(ng.gain, 0.2);
    src.connect(nb); nb.connect(ng); ng.connect(env); src.stop(t0 + dur + 0.02);
    nodes.push(src, nb, ng);
    env.connect(dest);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
    cleanupLater(ctx, t0 + dur + 0.3, nodes);
  }

  /** Hens grumbling through the day, and one cockerel with opinions about dawn. */
  _poultry(v, s, t, density) {
    const rng = this.rng, dry = 1 - 0.8 * s.rain;
    if (t >= v.nextHen) {
      v.nextHen = t + (2.5 + rng() * 7) / Math.max(0.2, density * dry);
      if (s.night < 0.4) {
        let tt = t + 0.05;
        const n = 2 + Math.floor(rng() * 5), f = 520 + rng() * 160;
        for (let i = 0; i < n; i++) { const last = i === n - 1 && rng() < 0.4; this._cluck(v.yard, tt, f * (last ? 1.35 : 0.94 + rng() * 0.12), last ? 0.26 : 0.055, 0.30 * dry); tt += 0.13 + rng() * 0.16; }
        this.counts.hen++;
      }
    }
    const dawn = Math.exp(-Math.pow((s.hour - 5.6) / 0.9, 2));
    if (v.nextCrow === 0) v.nextCrow = t + rng() * 6;
    if (t >= v.nextCrow) {
      v.nextCrow = t + 9 + rng() * 22;
      if (rng() < (0.95 * dawn + 0.05 * (1 - s.night)) * dry) { this._crow(v.yard, t + 0.05); this.counts.cockerel++; }
    }
  }
  _cluck(dest, t0, f, dur, amp) {
    const ctx = this.ctx, osc = ctx.createOscillator(), bp = ctx.createBiquadFilter(), env = ctx.createGain();
    osc.type = 'sawtooth'; bp.type = 'bandpass'; setVal(bp.Q, 3.5);
    setV(osc.frequency, f * 0.8, t0); expRamp(osc.frequency, f * 1.1, t0 + dur * 0.4); expRamp(osc.frequency, f * 0.72, t0 + dur);
    setV(bp.frequency, 1150, t0); expRamp(bp.frequency, 1700, t0 + dur * 0.4); expRamp(bp.frequency, 950, t0 + dur);
    setV(env.gain, 0.0001, t0); expRamp(env.gain, amp, t0 + 0.008); expRamp(env.gain, 0.0001, t0 + dur);
    osc.connect(bp); bp.connect(env); env.connect(dest);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
    cleanupLater(ctx, t0 + dur + 0.3, [osc, bp, env]);
  }
  /** Four syllables, the third one held for effect. */
  _crow(dest, t0) {
    const ctx = this.ctx, base = 640 + this.rng() * 120;
    let tt = t0;
    for (const [dur, contour, amp] of [[0.14, [0.9, 1.15, 1.1], 0.4], [0.16, [1.1, 1.3, 1.2], 0.5], [0.24, [1.25, 1.6, 1.55], 0.6], [0.78, [1.5, 1.75, 1.72, 1.6, 1.3, 0.95], 0.62]]) {
      const osc = ctx.createOscillator(), env = ctx.createGain(), nodes = [osc, env];
      osc.type = 'sawtooth';
      setCurve(osc.frequency, contour.map((k) => k * base), tt, dur);
      setV(env.gain, 0.0001, tt); expRamp(env.gain, amp, tt + 0.03); setV(env.gain, amp, tt + dur * 0.6); expRamp(env.gain, 0.0001, tt + dur);
      for (const [f, q, g] of [[1150, 3, 1], [2350, 4, 0.7], [3600, 5, 0.25]]) {
        const bp = ctx.createBiquadFilter(), bg = ctx.createGain(); bp.type = 'bandpass'; setVal(bp.frequency, f); setVal(bp.Q, q); setVal(bg.gain, g);
        osc.connect(bp); bp.connect(bg); bg.connect(env); nodes.push(bp, bg);
      }
      env.connect(dest); osc.start(tt); osc.stop(tt + dur + 0.02);
      cleanupLater(ctx, tt + dur + 0.3, nodes);
      tt += dur + 0.045;
    }
  }

  /** A few strokes of the saw every so often. */
  _sawing(v, t, every, spread) {
    const rng = this.rng, saw = this.buffers.saw;
    if (v.nextSaw === 0) v.nextSaw = t + 1.5 + rng() * every;
    if (t < v.nextSaw) return;
    const strokes = 3 + Math.floor(rng() * 5), rate = 0.92 + rng() * 0.2;
    for (let i = 0; i < strokes; i++) this._grain(v.g, saw, t + 0.03 + i * saw.duration / rate, rate * (0.98 + rng() * 0.04), 0.42 + rng() * 0.10);
    v.nextSaw = t + strokes * saw.duration / rate + every * 0.5 + rng() * spread;
    this.counts.saw++;
  }
  /** A block or windlass that nobody has greased: a wavering tone that climbs as the load comes on. */
  _squeal(v, t, every, spread, amp) {
    const rng = this.rng, ctx = this.ctx;
    if (v.nextSqueal === 0) v.nextSqueal = t + 2 + rng() * every;
    if (t < v.nextSqueal) return;
    const pulls = 2 + Math.floor(rng() * 4), f = 920 + rng() * 520;
    for (let i = 0; i < pulls; i++) {
      const t0 = t + 0.05 + i * 0.78, dur = 0.42, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = 'triangle'; lp.type = 'lowpass'; setVal(lp.frequency, 3200);
      setCurve(o.frequency, Array.from({ length: 13 }, (_, k) => f * (1 + 0.16 * k / 12) * (1 + (rng() - 0.5) * 0.05)), t0, dur);
      setV(g.gain, 0.0001, t0); expRamp(g.gain, amp * 0.35, t0 + 0.12); expRamp(g.gain, 0.0001, t0 + dur);
      o.connect(lp); lp.connect(g); g.connect(v.g); o.start(t0); o.stop(t0 + dur + 0.02);
      cleanupLater(ctx, t0 + dur + 0.3, [o, lp, g]);
    }
    v.nextSqueal = t + every + rng() * spread;
    this.counts.squeal++;
  }

  _construction(v, s, t, act) {
    if (act < 0.05) return;
    const rng = this.rng;
    if (t >= v.next) {
      if (v.burstLeft > 0) {                                   // a steady swing: one tool for the whole burst
        v.burstLeft--;
        this._grain(v.g, this.buffers.hammer[v.tool], t + 0.02, 0.96 + rng() * 0.08, 0.7 + rng() * 0.35);
        v.next = t + v.beat * (0.95 + rng() * 0.1);
        this.counts.hammer++;
      } else {
        v.burstLeft = 4 + Math.floor(rng() * 7);
        v.tool = Math.floor(rng() * this.buffers.hammer.length);
        v.beat = 0.46 + rng() * 0.28;
        v.next = t + 1.5 + rng() * 4;
      }
    }
    this._sawing(v, t, 7, 12);
    this._squeal(v, t, 13, 24, 0.55);
  }

  _grain(dest, buffer, t0, rate, amp) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buffer; setVal(src.playbackRate, rate);
    const g = ctx.createGain(); setVal(g.gain, amp);
    src.connect(g); g.connect(dest);
    src.start(t0); src.stop(t0 + buffer.duration / rate + 0.02);
    cleanupLater(ctx, t0 + buffer.duration / rate + 0.3, [src, g]);
  }

  liveVoices() { return this.voices.filter((v) => v.active).map((v) => ({ x: v.x, y: v.y, z: v.z, cat: v.cat, level: v.level, top: v.cluster ? v.cluster.top : 0 })); }

  dispose() {
    for (const v of this.voices) for (const k of ['src', 'src2', 'lfo']) { if (v[k]) { try { v[k].stop(); } catch (_) { /* ignore */ } } }
  }
}

function cleanupLater(ctx, endTime, nodes) {
  const check = () => {
    if (ctx.state === 'closed' || ctx.currentTime >= endTime) { for (const n of nodes) { try { n.disconnect(); } catch (_) { /* ignore */ } } return; }
    setTimeout(check, Math.max(60, (endTime - ctx.currentTime) * 1000 + 40));
  };
  setTimeout(check, Math.max(60, (endTime - ctx.currentTime) * 1000 + 40));
}
