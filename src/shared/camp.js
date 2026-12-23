/**
 * The camp the first settlers make where they land: a fire, a flag, two shelters of sailcloth, what they carried
 * ashore, and their boat at the water's edge. Ordinary decorations (parks module), so houses take their place later and the player can clear them.
 */
const CAMP = [
  { type: 'fire', u: 0, v: 0 }, { type: 'flag', u: -4.5, v: -3 }, { type: 'bench', u: 0.4, v: 2.8 }, { type: 'bench', u: 3.1, v: -0.6 },
  { type: 'stall', u: -5.5, v: 4.4 }, { type: 'stall', u: 1.2, v: -6.4 },
  { type: 'casks', u: 5.5, v: 3.4 }, { type: 'casks', u: 6.9, v: 2.5 }, { type: 'casks', u: 5.9, v: 5.0 }, { type: 'casks', u: -7.9, v: 1.6 }, { type: 'casks', u: 4.0, v: -6.6 },
  { type: 'torch', u: 7.5, v: -4 }, { type: 'torch', u: -8.8, v: 6.4 },
];

/** Metres from which the camp can be seen, whatever the graphics setting: it is all there is on the map at first. */
const SEEN = 700;

export function pitchCamp(world, { x, z }) {
  const parks = world.parks.api, { terrain } = world, free = { free: true, silent: true, far: SEEN };
  if (!parks) return 0;
  // the open side faces the nearest water, where the boat lies
  let shore = null;
  for (let r = 12; r <= 160 && !shore; r += 4) for (let k = 0; k < 32 && !shore; k++) {
    const a = (k / 32) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
    if (terrain.isWater(px, pz)) shore = { a, r };
  }
  const a = shore ? shore.a : 0, s = Math.sin(a), c = Math.cos(a), put = (type, u, v, o) => parks.decorate(type, x + u * c + v * s, z - u * s + v * c, { ...free, ...o });
  let n = 0;
  if (terrain.api && terrain.api.clearVegetationCircle) terrain.api.clearVegetationCircle(x, z, 11);
  for (const it of CAMP) if (put(it.type, it.u, it.v)) n++;
  if (shore) for (let back = 3; back < 12; back += 1.5) if (put('boat', 3, shore.r - back, { yaw: a + 0.35 })) { n++; break; }
  return n;
}

/** After a look at the camp the camera draws back from `near` to `far`, unless the player has taken it in hand. */
export function drawBack(controller, near, far, { wait = 2600, over = 3200 } = {}) {
  const t0 = performance.now(), { desired } = controller;
  let last = near.distance, taken = false;
  const take = () => { taken = true; };
  for (const e of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(e, take, { once: true, capture: true });
  const step = () => {
    const t = (performance.now() - t0 - wait) / over;
    if (taken || Math.abs(desired.distance - last) > 0.5 || Math.hypot(desired.target.x - near.target.x, desired.target.z - near.target.z) > 2 || Math.abs(desired.yaw - near.yaw) > 0.02) return;
    if (t > 0) {
      const k = Math.min(1, t), e = k * k * (3 - 2 * k);
      last = near.distance + (far.distance - near.distance) * e;
      controller.setView({ distance: last, pitch: near.pitch + (far.pitch - near.pitch) * e });
      if (k === 1) return;
    }
    requestAnimationFrame(step);
  };
  step();
}
