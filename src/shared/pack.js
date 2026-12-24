/**
 * Long lists of numbers as short text, for saved towns (core/Save): the bytes themselves, written in base64, so that not
 * a digit is lost and a town stays one plain JSON file.
 *
 *   pack(typedArray) → text            unpack(text, Float32Array) → typed array
 *   packRuns(indices) → text           a rising list of whole numbers, as stretches of neighbours
 *   unpackRuns(text)  → [index…]
 *   packMask(bytes) / unpackMask(text, bytes)     zeros and ones, as the lengths of their stretches
 *   takeOver(fresh, saved)                        a saved table over the one a new town starts with
 */
/**
 * What was saved, put over what a new town starts with: tables are filled in line by line, whatever else there is is replaced.
 * So a line the game has got since the town was saved keeps its first value instead of going missing.
 */
export function takeOver(fresh, saved) {
  const table = (v) => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
  for (const [k, v] of Object.entries(saved)) {
    if (k === '__proto__') continue;                               // a file may come from anybody
    if (table(v) && Object.hasOwn(fresh, k) && table(fresh[k])) takeOver(fresh[k], v); else fresh[k] = v;
  }
  return fresh;
}

export function pack(array) {
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function unpack(text, Type) {
  const s = atob(text), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Type(bytes.buffer);
}

export function packRuns(indices) {
  const out = [];                       // how far to the next stretch, how long it is, and so on
  let end = 0;
  for (let i = 0; i < indices.length;) {
    const from = indices[i];
    let n = 1;
    while (indices[i + n] === from + n) n++;
    out.push(from - end, n);
    end = from + n; i += n;
  }
  return pack(Uint32Array.from(out));
}

export function unpackRuns(text) {
  const runs = unpack(text, Uint32Array), out = [];
  for (let i = 0, at = 0; i < runs.length; i += 2) { at += runs[i]; for (let k = 0; k < runs[i + 1]; k++) out.push(at++); }
  return out;
}

export function packMask(bytes) {
  const at = [];
  for (let i = 0; i < bytes.length; i++) if (bytes[i]) at.push(i);
  return packRuns(at);
}
export function unpackMask(text, bytes) { bytes.fill(0); for (const i of unpackRuns(text)) if (i < bytes.length) bytes[i] = 1; return bytes; }
