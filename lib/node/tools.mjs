// shared by verify.mjs and restore.mjs: open a whole file, turn nodes back into LAS point records
import fs from 'fs'; import zlib from 'zlib'; import * as F from '../core/format.mjs';
const unzip = (b, most) => { try { return zlib.inflateRawSync(b, { maxOutputLength: Math.max(1, most) }); } catch { throw new Error('the file is damaged: a deflate stream cannot be read'); } }; // most: more is damage
async function part(f, base, K) {
  const ends = need => { if (f.length < need) throw new Error(`file ends at ${f.length}, this part needs ${need} bytes: incomplete copy?`); }; ends(base + F.HEADER);
  const h = F.readHeader(f.subarray(base, base + F.HEADER), base), dz = f.subarray(h.dirOff, h.dirOff + h.dirLen); ends(base + h.fileLen); if (F.crc32(dz) !== h.dirCrc) throw new Error('directory is damaged');
  const ok = (b, sum) => h.checked ? F.same(b, sum) : b; F.readDirectory(h, unzip(dz, h.dirRaw)); const attr = new Uint16Array(Uint8Array.prototype.slice.call(unzip(ok(f.subarray(h.attrOff, h.attrOff + h.attrLen), h.attrCrc), F.AMODEL)).buffer); let pages = 0; const load = nd => { if (nd.page) { const p = nd.page; F.readPage(h, nd.tree, nd, unzip(ok(f.subarray(p.off, p.off + p.len), p.crc), F.takePage(h, nd))); pages++; } nd.kids.forEach(load); }; h.trees.forEach(t => load(t[0]));
  const nodes = h.trees.flatMap(t => { let r = []; for (let c = [t[0]]; c.length; c = c.flatMap(q => q.kids)) r = r.concat(c); return r; }); if (nodes.reduce((a, q) => a + q.n, 0) !== h.points) throw new Error('the file is damaged: its nodes do not hold the points that its header says'); if (nodes.length !== h.nodes) throw new Error('the file is damaged: it does not have as many nodes as its header says');
  ok(f.subarray(h.meta, base + h.fileLen), h.metaCrc); const m = h.meta, jl = f.readUInt32LE(m), meta = JSON.parse(f.toString('utf8', m + 4, m + 4 + jl)), block = n => { const b = meta.blocks.find(b => b.name === n); return b ? f.subarray(m + 4 + jl + b.offset, m + 4 + jl + b.offset + b.length) : null; }, crcs = new Uint32Array(Uint8Array.prototype.slice.call(block('crc32')).buffer);
  return { f, h, K, nodes, pages, meta, block, crcs, use: () => K.setModel(h.model, attr) };
}
// a file is one part, or several parts one after the other when surveys were appended later
export async function open(path) { const f = fs.readFileSync(path), K = await F.createCodec(fs.readFileSync(new URL('../core/codec.wasm', import.meta.url))), parts = []; let at = 0; do { const p = await part(f, at, K); parts.push(p); at = p.h.next; } while (at); parts[0].use(); return parts; }
export async function records({ f, h, K }, nd) { // -> { rec, file } in stored order, on the first source's grid
  if (!nd.n) { if (nd.seg.length || nd.classLen || nd.styleLen || nd.coldLen) throw new Error('damaged node'); return { rec: Buffer.alloc(0), file: null }; } // only on the way to dense places below (#234)
  const cut = (a, len) => F.take(h, f, a, len), { n, lb } = nd, RL = h.info.recordLength, out = Buffer.alloc(n * RL), { pos, rgba } = K.decode(nd.seg.map((o, s) => cut(o, nd.segLen[s])), nd.count, nd), lo = F.readLow(h, f, nd, pos), o = [0, 1, 2].map(a => F.nodeOrigin(h, nd, a)), c = h.info.color;
  for (let j = 0; j < n; j++) { const p = j * RL; for (let a = 0; a < 3; a++) out.writeInt32LE(o[a] + (pos[j] >>> 10 * a & 1023) * 2 ** lb + lo[3 * j + a], p + 4 * a); if (c.exact) out.writeUInt16LE(rgba[4 * j + 1] << c.shift, p + 12); }
  const A = await F.decodeAttributes(h, K, nd, pos, [cut(nd.class, nd.classLen), cut(nd.style, nd.styleLen)], cut(nd.cold, nd.coldLen), b => zlib.inflateRawSync(b), rgba);
  if (c.from === 'rgb') { if (c.low && !A.color_low) throw new Error('damaged node'); for (let j = 0; j < n; j++) c.bytes.forEach((b, k) => { out[j * RL + b] = F.fullColor(c, rgba[4 * j + k], c.low && A.color_low[j], k); }); }
  for (const q of h.info.fields) if (q.offset >= 0 && A[q.name]) for (let i = 0; i < n; i++) for (let k = 0; k < q.width; k++) out[i * RL + q.offset + k] = A[q.name][i * q.width + k];
  return { rec: out, file: A.file || null };
}
