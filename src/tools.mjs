// shared by verify.mjs and restore.mjs: open a whole file, turn nodes back into LAS point records
import fs from 'fs'; import zlib from 'zlib'; import * as F from './format.mjs';
export async function open(path) {
  const f = fs.readFileSync(path), h = F.readHeader(f), K = await F.createCodec(fs.readFileSync(new URL('codec.wasm', import.meta.url))), dz = f.subarray(h.dirOff, h.dirOff + h.dirLen); if (f.length !== h.fileLen) throw new Error(`file is ${f.length} bytes, should be ${h.fileLen}: incomplete copy?`); if (F.crc32(dz) !== h.dirCrc) throw new Error('directory is damaged');
  F.readDirectory(h, zlib.inflateRawSync(dz)); K.setModel(h.model); let pages = 0; const load = nd => { if (nd.page) { const p = nd.page; F.readPage(h, nd.tree, nd, zlib.inflateRawSync(f.subarray(p.off, p.off + p.len))); pages++; } nd.kids.forEach(load); }; h.trees.forEach(t => load(t[0]));
  const nodes = h.trees.flatMap(t => { const r = []; for (let c = [t[0]]; c.length; c = c.flatMap(q => q.kids)) r.push(...c); return r; }), m = h.meta, jl = f.readUInt32LE(m), meta = JSON.parse(f.toString('utf8', m + 4, m + 4 + jl)), block = n => { const b = meta.blocks.find(b => b.name === n); return b ? f.subarray(m + 4 + jl + b.offset, m + 4 + jl + b.offset + b.length) : null; }, crcs = new Uint32Array(Uint8Array.prototype.slice.call(block('crc32')).buffer);
  return { f, h, K, nodes, pages, meta, block, crcs };
}
export async function records({ f, h, K }, nd) { // -> { rec, file } in Morton order, on the first source's grid
  const { n, lb } = nd, RL = h.info.recordLength, out = Buffer.alloc(n * RL), { pos, rgba } = K.decode(nd.seg.map((o, s) => f.subarray(o, o + nd.segLen[s])), nd.count), order = F.mortonOrder(F.mortonKeys(pos)), to = new Uint32Array(n), lo = F.decodeFine(f.subarray(nd.fine, nd.fine + nd.fineLen), n, lb), o = [0, 1, 2].map(a => F.nodeOrigin(h, nd, a)), c = h.info.color;
  for (let i = 0; i < n; i++) to[order[i]] = i;
  for (let j = 0; j < n; j++) { const p = to[j] * RL; for (let a = 0; a < 3; a++) out.writeInt32LE(o[a] + (pos[j] >>> 10 * a & 1023) * 2 ** lb + lo[3 * j + a], p + 4 * a); if (c.from === 'rgb') c.bytes.forEach((b, k) => { out[p + b] = rgba[4 * j + k]; }); else if (c.exact) out.writeUInt16LE(rgba[4 * j + 1] << c.shift, p + 12); }
  const A = await F.decodeAttributes(h, n, f.subarray(nd.style, nd.style + nd.styleLen), f.subarray(nd.cold, nd.cold + nd.coldLen), b => zlib.inflateRawSync(b)); for (const q of h.info.fields) if (q.offset >= 0) for (let i = 0; i < n; i++) for (let k = 0; k < q.width; k++) out[i * RL + q.offset + k] = A[q.name][i * q.width + k];
  return { rec: out, file: A.file || null };
}
