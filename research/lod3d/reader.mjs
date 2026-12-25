// The experimental layout differs from v0.6 in three things: nodes follow a 3D Hilbert curve instead of a 2D one, a density table follows the index,
// and the version says 0.250, so that no v0.6 reader opens it. The reader is lib/core/format.mjs with these places replaced.
export const VERSION = 250, CELLS = 8;
// place of a node on a 3D Hilbert curve over the root cube (Skilling 2004), 17 bits per axis
function hilbert(nd) { const X = [nd.x, nd.y, nd.z].map(v => (2 * v + 1) * 2 ** (16 - nd.d)), M = 2 ** 16; for (let Q = M; Q > 1; Q >>= 1) { const P = Q - 1; for (let i = 0; i < 3; i++) if (X[i] & Q) X[0] ^= P; else { const t = (X[0] ^ X[i]) & P; X[0] ^= t; X[i] ^= t; } }
  X[1] ^= X[0]; X[2] ^= X[1]; let t = 0; for (let Q = M; Q > 1; Q >>= 1) if (X[2] & Q) t ^= Q - 1; for (let i = 0; i < 3; i++) X[i] ^= t; let v = 0; for (let b = 16; b >= 0; b--) for (let a = 0; a < 3; a++) v = v * 2 + (X[a] >> b & 1); return v; }
export function patch(src) { const out = src.replace(/^export function hilbert\(nd\).*$/m, () => 'export ' + hilbert.toString()).replace('buf[5] !== 6', `buf[5] !== ${VERSION}`); if (!out.includes('Q >>= 1') || !out.includes(`!== ${VERSION}`)) throw new Error('lib/core/format.mjs has changed: check reader.mjs'); return out; }
// density table: one nibble per cell, CELLS^3 cells per node in index order. 0: empty, v: about 2^(v-1) points, counting every point of the file inside the cell
export function readTable(raw, nodes) { const C = CELLS ** 3; nodes.forEach((nd, j) => { nd.cell = new Uint8Array(C); for (let i = 0; i < C; i++) nd.cell[i] = raw[(j * C + i) >> 1] >> 4 * (i & 1) & 15; }); }
