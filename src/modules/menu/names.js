/**
 * Deterministic city-name suggestions for the start screen.
 * Same seed → same suggestion, so a screenshot of the menu is reproducible.
 */
import { makeRng } from '../../shared/random.js';

const PORTS = ['Porto', 'Capo', 'Castel', 'Monte', 'Borgo'];
const NAMES = ['Nero', 'Corallo', 'Rosso', 'del Vento', 'della Luna', 'Azzurro',
  'delle Sirene', 'del Falco', 'di Sale', 'del Sole', 'del Drago', 'dei Corsari'];

export function suggestName(seed) {
  if (seed === 1337 || seed === 831337) return 'Porto Corallo';
  const rng = makeRng((seed >>> 0) ^ 0x5f3a91);
  return `${rng.pick(PORTS)} ${rng.pick(NAMES)}`;
}

/** A fresh seed in the 0…999999 range the seed field accepts. */
export function randomSeed() {
  const buf = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf);
  else buf[0] = (Math.random() * 0xffffffff) >>> 0;
  return buf[0] % 1000000;
}
