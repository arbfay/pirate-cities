/**
 * Long lists of numbers as short text, for saved towns (core/Save): the bytes themselves, written in base64, so that not
 * a digit is lost and a town stays one plain JSON file.
 *
 *   pack(typedArray) → text            unpack(text, Float32Array) → typed array
 *   packRuns(indices) → text           a rising list of whole numbers, as stretches of neighbours
 *   unpackRuns(text)  → [index…]
 *   packMask(bytes) / unpackMask(text, bytes)     zeros and ones, as the lengths of their stretches
 */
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
