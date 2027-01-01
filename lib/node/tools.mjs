// shared by verify.mjs and restore.mjs: open a whole file, turn nodes back into LAS point records
import fs from 'fs'; import zlib from 'zlib'; import * as F from '../core/format.mjs';
async function part(f, base, K) {
  const ends = need => { if (f.length < need) throw new Error(`file ends at ${f.length}, this part needs ${need} bytes: incomplete copy?`); }; ends(base + F.HEADER);
  const h = F.readHeader(f.subarray(base, base + F.HEADER), base), dz = f.subarray(h.dirOff, h.dirOff + h.dirLen); ends(base + h.fileLen); if (h.fileLen < F.HEADER) throw new Error('the file is damaged: its length is shorter than a header'); if (F.crc32(dz) !== h.dirCrc) throw new Error('directory is damaged');
  const many = () => new Error('the file is damaged: it does not have as many nodes as its header says'); if (h.nodes > h.fileLen / 4) throw many(); // every node has a checksum of 4 bytes in its part
  F.readDirectory(h, zlib.inflateRawSync(dz)); const attr = new Uint16Array(Uint8Array.prototype.slice.call(zlib.inflateRawSync(f.subarray(h.attrOff, h.attrOff + h.attrLen))).buffer); let pages = 0, paged = 0; const load = nd => { if (nd.page) { const p = nd.page; if ((paged += p.len) > h.fileLen) throw new Error('the file is damaged: its index pages are larger than the part'); // one large page pointed to over and over would be read again and again (#223)
    F.readPage(h, nd.tree, nd, zlib.inflateRawSync(f.subarray(p.off, p.off + p.len), { maxOutputLength: Math.max(1, p.raw) })); pages++; if (h.known.length > h.nodes) throw many(); // or pages that point to the same page would make billions of empty nodes (#221)
    } nd.kids.forEach(load); }; h.trees.forEach(t => load(t[0]));
  const nodes = h.trees.flatMap(t => { let r = []; for (let c = [t[0]]; c.length; c = c.flatMap(q => q.kids)) r = r.concat(c); return r; }); if (nodes.reduce((a, q) => a + q.n, 0) !== h.points) throw new Error('the file is damaged: its nodes do not hold the points that its header says'); if (nodes.length !== h.nodes) throw many();
  const m = h.meta, jl = f.readUInt32LE(m), meta = JSON.parse(f.toString('utf8', m + 4, m + 4 + jl)), block = n => { const b = meta.blocks.find(b => b.name === n); return b ? f.subarray(m + 4 + jl + b.offset, m + 4 + jl + b.offset + b.length) : null; }, crcs = new Uint32Array(Uint8Array.prototype.slice.call(block('crc32')).buffer);
  return { f, h, K, nodes, pages, meta, block, crcs, use: () => K.setModel(h.model, attr) };
}
// a file is one part, or several parts one after the other when surveys were appended later
export async function open(path) { const f = fs.readFileSync(path), K = await F.createCodec(fs.readFileSync(new URL('../core/codec.wasm', import.meta.url))), parts = []; let at = 0; do { const p = await part(f, at, K); parts.push(p); at = p.h.next; } while (at); parts[0].use(); return parts; }
export async function records({ f, h, K }, nd) { // -> { rec, file } in stored order, on the first source's grid
  const { n, lb } = nd, RL = h.info.recordLength, out = Buffer.alloc(n * RL), { pos, rgba } = K.decode(nd.seg.map((o, s) => f.subarray(o, o + nd.segLen[s])), nd.count, nd), lo = F.decodeFine(f.subarray(nd.fine, nd.fine + nd.fineLen), n, lb, nd.grid, pos), o = [0, 1, 2].map(a => F.nodeOrigin(h, nd, a)), c = h.info.color;
  for (let j = 0; j < n; j++) { const p = j * RL; for (let a = 0; a < 3; a++) out.writeInt32LE(o[a] + (pos[j] >>> 10 * a & 1023) * 2 ** lb + lo[3 * j + a], p + 4 * a); if (c.exact) out.writeUInt16LE(rgba[4 * j + 1] << c.shift, p + 12); }
  const A = await F.decodeAttributes(h, K, nd, pos, [f.subarray(nd.class, nd.class + nd.classLen), f.subarray(nd.style, nd.style + nd.styleLen)], f.subarray(nd.cold, nd.cold + nd.coldLen), b => zlib.inflateRawSync(b));
  if (c.from === 'rgb') { if (c.low && !A.color_low) throw new Error('damaged node'); for (let j = 0; j < n; j++) c.bytes.forEach((b, k) => { out[j * RL + b] = F.fullColor(c, rgba[4 * j + k], c.low && A.color_low[j], k); }); }
  for (const q of h.info.fields) if (q.offset >= 0 && A[q.name]) for (let i = 0; i < n; i++) for (let k = 0; k < q.width; k++) out[i * RL + q.offset + k] = A[q.name][i * q.width + k];
  return { rec: out, file: A.file || null };
}
