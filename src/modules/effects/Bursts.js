/**
 * Bursts — things that fly once and are gone: coins, sparkles, gun smoke, fireworks.
 *
 * A ring of instances. Whoever wants something to fly writes down where it starts, how fast, for how long and what it looks
 * like; the shader works out the rest from the clock, so nothing is touched again and nothing is drawn while the ring is quiet.
 * Drawn with the other particles by EffectsPass: hidden behind the town by the depth of the scene, and without textures.
 *
 * A particle: { shape, at: [x, y, z], v: [x, y, z], life, delay = 0, size: [from, to], rgb: [r, g, b], alpha = 1, fall = 0 (m/s²), drag = 0 (1/s),
 *               spin = 0, glow = 0..1 (0 covers what is behind it, 1 only adds light), px = 0 (never smaller than so many pixels) }
 */
import * as THREE from 'three';
import { DEPTH_PARS } from './SmokeSystem.js';

/** `glow`, `star` and `streak` shine by themselves; `coin` and `smoke` are lit like the town. */
export const SHAPES = { glow: 0, coin: 1, star: 2, streak: 3, smoke: 4 };

const VERT = /* glsl */ `
precision highp float;
attribute vec2 aCorner;
attribute vec4 aFrom;      // where, when
attribute vec4 aFly;       // velocity, life
attribute vec4 aBody;      // size at first, size at last, fall, drag
attribute vec4 aPaint;     // colour, opacity
attribute vec4 aKind;      // shape, spin, glow, least size in pixels
uniform float uTime;
uniform float uPixel;      // metres per pixel, a metre away
varying vec2 vUv;
varying vec4 vPaint;
varying vec3 vKind;        // shape, glow, face of a coin or seed of a cloud
varying float vViewZ;
varying float vSoft;
#include <fog_pars_vertex>
void main() {
  float age = uTime - aFrom.w, life = aFly.w, u = age / life, shape = aKind.x;
  vUv = aCorner; vPaint = aPaint; vKind = vec3(shape, aKind.z, 0.0); vViewZ = 0.0; vSoft = 0.3;
  vec4 mvPosition = vec4(0.0);
  if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
  else {
    float k = max(aBody.w, 0.001), went = (1.0 - exp(-k * age)) / k;
    vec3 p = aFrom.xyz + aFly.xyz * went, v = aFly.xyz * exp(-k * age);
    p.y -= aBody.z * (age - went) / k;
    v.y -= aBody.z * went;
    mvPosition = modelViewMatrix * vec4(p, 1.0);
    float least = -mvPosition.z * uPixel * aKind.w;
    float size = max(mix(aBody.x, aBody.y, 1.0 - (1.0 - u) * (1.0 - u)), least) * 0.5, turn = aKind.y * age + aFrom.w * 7.0 + aFrom.x;
    vec2 c = aCorner;
    if (shape < 0.5) vPaint.a *= (1.0 - u) * (1.0 - u);
    else if (shape < 1.5) {                                    // a coin turns over as it flies
      float face = cos(turn);
      c.x *= max(abs(face), 0.16);
      vKind.z = face;
      vPaint.a *= 1.0 - smoothstep(0.82, 1.0, u);
    } else if (shape < 2.5) {                                  // a star swells and shrinks
      float a = aKind.y * age * 0.3, s = sin(a), q = cos(a);
      c = vec2(c.x * q - c.y * s, c.x * s + c.y * q) * sin(3.14159 * sqrt(u));
    } else if (shape < 3.5) {                                  // a streak lies along its way
      vec2 way = (viewMatrix * vec4(v, 0.0)).xy;
      float fast = length(way);
      vec2 along = fast > 0.001 ? way / fast : vec2(0.0, 1.0);
      c = along * c.y * (1.0 + fast * 0.13 / max(size, 0.001)) + vec2(-along.y, along.x) * c.x;
      vPaint.a *= 1.0 - smoothstep(0.55, 1.0, u);
    } else {
      float s = sin(turn), q = cos(turn);
      c = vec2(c.x * q - c.y * s, c.x * s + c.y * q);
      vKind.z = fract(aFrom.x * 0.37 + aFly.z * 1.7) * 40.0;
      vPaint.a *= smoothstep(0.0, 0.06, u) * pow(1.0 - u, 1.4);
      vSoft = size * 0.6;
    }
    mvPosition.xy += c * size;
    vViewZ = mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform vec3 uLight;       // what falls on a coin or a cloud
uniform float uShine;      // radiance of a full white light, at the exposure of the hour
uniform float uDark;       // 0 by day … 1 at night
varying vec2 vUv;
varying vec4 vPaint;
varying vec3 vKind;
varying float vViewZ;
varying float vSoft;
#include <fog_pars_fragment>
${DEPTH_PARS}
float bh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(bh(i), bh(i + vec2(1.0, 0.0)), f.x), mix(bh(i + vec2(0.0, 1.0)), bh(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  float r = length(vUv), a = 0.0, shape = vKind.x;
  vec3 col = vPaint.rgb;
  if (shape < 0.5) { a = pow(max(1.0 - r, 0.0), 2.0); col *= uShine; }
  else if (shape < 1.5) {
    a = 1.0 - smoothstep(0.88, 1.0, r);
    float rim = smoothstep(0.62, 0.70, r), cross = step(abs(vUv.x), 0.11) * step(abs(vUv.y), 0.40) + step(abs(vUv.y), 0.11) * step(abs(vUv.x), 0.40);
    float glint = pow(max(1.0 - abs(vKind.z - 0.82) * 6.0, 0.0), 2.0);           // for a moment the whole face catches the sun
    col = (col * (1.0 - 0.34 * rim * (1.0 - smoothstep(0.80, 0.88, r)) - 0.36 * min(cross, 1.0)) * (0.72 + 0.36 * abs(vKind.z)) + glint * vec3(0.9, 0.8, 0.5)) * uLight * 0.62;
  } else if (shape < 2.5) {
    vec2 q = pow(abs(vUv), vec2(0.58));
    float s = q.x + q.y;
    a = max(smoothstep(1.0, 0.80, s), 0.55 * pow(max(1.0 - r, 0.0), 2.0));
    col = mix(col, vec3(1.0, 0.98, 0.90), smoothstep(0.86, 0.62, s)) * uShine;          // white in the middle, its own colour at the edge
  } else if (shape < 3.5) {
    float head = vUv.y * 0.5 + 0.5, w = abs(vUv.x) / (0.12 + 0.88 * head * sqrt(max(1.0 - pow(head, 7.0), 0.0)));      // a round head and a tail that thins out
    a = (1.0 - smoothstep(mix(0.70, 0.30, uDark), 1.0, w)) * smoothstep(0.0, mix(0.35, 0.75, uDark), head);
    col = mix(col, vec3(1.0), 0.40 * smoothstep(0.70, 0.95, head) * max(1.0 - w * 1.6, 0.0) * uDark) * uShine * mix(0.42, 0.62, uDark);      // by day a colour has to be deep to be seen at all
  } else {
    float lumps = bn(vUv * 1.7 + vKind.z) * 0.65 + bn(vUv * 4.1 + vKind.z * 1.3) * 0.35;
    a = smoothstep(1.0, 0.35, r + (0.5 - lumps) * 0.55);
    col *= uLight * (0.70 + 0.34 * vUv.y + 0.30 * (lumps - 0.5));
  }
  a *= vPaint.a;
  if (uHasDepth > 0.5) a *= clamp((vViewZ - effectsSceneViewZ()) / vSoft + (shape < 3.5 ? 1.0 : 0.0), 0.0, 1.0);
  if (a < 0.004) discard;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float haze = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float haze = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    if (shape > 3.5) col = mix(col, fogColor, haze); else a *= 1.0 - 0.6 * haze * uDark;
  #endif
  gl_FragColor = vec4(col * a, a * (1.0 - vKind.y * (shape > 2.5 ? uDark : 1.0)));
}
`;

export class Bursts {
  constructor({ count }) {
    this.max = count;
    this.next = 0;             // where the next one goes, over the oldest
    this.until = -1;           // when the last of them is gone
    const geo = this.geometry = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.data = {};
    for (const name of ['aFrom', 'aFly', 'aBody', 'aPaint', 'aKind']) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
      if (name === 'aFrom') for (let i = 3; i < a.array.length; i += 4) a.array[i] = -1e6;
      geo.setAttribute(name, a);
      this.data[name] = a;
    }
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uPixel: { value: 0.001 }, uLight: { value: new THREE.Color(1, 1, 1) }, uShine: { value: 1 }, uDark: { value: 0 },
      tDepth: { value: null }, uHasDepth: { value: 0 }, uResolution: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(1, 15000) },
    }]);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, name: 'effects-bursts', fog: true, side: THREE.DoubleSide,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'effects-bursts';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 950;         // over the smoke of the chimneys
    this.mesh.visible = false;
  }

  /** Let fly. `now` is the clock of the particles. → how many */
  add(list, now) {
    const { aFrom, aFly, aBody, aPaint, aKind } = this.data;
    for (const { shape, at, v, life, delay = 0, size, rgb, alpha = 1, fall = 0, drag = 0, spin = 0, glow = 0, px = 0 } of list) {
      const i = this.next;
      this.next = (i + 1) % this.max;
      aFrom.setXYZW(i, at[0], at[1], at[2], now + delay);
      aFly.setXYZW(i, v[0], v[1], v[2], life);
      aBody.setXYZW(i, size[0], size[1], fall, drag);
      aPaint.setXYZW(i, rgb[0], rgb[1], rgb[2], alpha);
      aKind.setXYZW(i, SHAPES[shape], spin, glow, px);
      this.until = Math.max(this.until, now + delay + life);
      if (this.geometry.instanceCount < this.max) this.geometry.instanceCount = Math.max(this.geometry.instanceCount, i + 1);
    }
    if (list.length) for (const a of Object.values(this.data)) a.needsUpdate = true;
    return list.length;
  }

  update(now) {
    const live = now < this.until;
    this.mesh.visible = live;
    if (!live) { this.geometry.instanceCount = 0; this.next = 0; }       // all quiet: start again at the front of the ring
    this.uniforms.uTime.value = now;
    return live;
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
