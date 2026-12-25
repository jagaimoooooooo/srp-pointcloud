// several codec variants in one process, measured in turns so that load on the machine hits all alike.
// usage: node dist/exp/multi.mjs rounds name ... (dist/exp/wasm/name.wasm decodes dist/exp/name.srp)
import fs from 'fs'; import zlib from 'zlib'; import os from 'os'; import * as F from '../../lib/core/format.mjs';
try { os.setPriority(os.constants.priority.PRIORITY_HIGH); } catch { }
const dir = new URL('./', import.meta.url), [rounds, ...names] = process.argv.slice(2);
async function load(name) { const f = fs.readFileSync(new URL(name + '.srp', dir)); f[5] = +F.readHeader.toString().match(/buf\[5\] !== (\d)/)[1]; // files of the variants carry 0.6; the layout is the same, the wasm decides
  const K = await F.createCodec(fs.readFileSync(new URL('wasm/' + name + '.wasm', dir))), h = F.readHeader(f.subarray(0, F.HEADER), 0);
  F.readDirectory(h, zlib.inflateRawSync(f.subarray(h.dirOff, h.dirOff + h.dirLen))); const attr = new Uint16Array(Uint8Array.prototype.slice.call(zlib.inflateRawSync(f.subarray(h.attrOff, h.attrOff + h.attrLen))).buffer); K.setModel(h.model, attr);
  const nodes = h.trees.flatMap(t => { const r = []; for (let c = [t[0]]; c.length; c = c.flatMap(q => q.kids)) r.push(...c); return r; }), n = nodes.reduce((a, q) => a + q.n, 0);
  const job = nodes.map(nd => { const seg = nd.seg.map((o, i) => f.subarray(o, o + nd.segLen[i])); return { nd, seg, style: f.subarray(nd.style, nd.style + nd.styleLen), pos: K.decode(seg, nd.count, nd).pos }; });
  return { name, K, n, job, t: { display: [], step: [], style: [] } }; }
const V = []; for (const nm of names) V.push(await load(nm));
const run = (v, what) => { const a = performance.now(); if (what === 'display') for (const j of v.job) v.K.decode(j.seg, j.nd.count, j.nd); else if (what === 'step') for (const j of v.job) { let st = null; j.seg.forEach((q, i) => { st = v.K.decode([q], [j.nd.count[i]], j.nd, 0, st, i < j.seg.length - 1).state; }); } else for (const j of v.job) v.K.style(j.style, j.nd.count, j.nd, j.pos); return (performance.now() - a) * 1e6 / v.n; };
for (const v of V) for (const w of ['display', 'step', 'style']) run(v, w); // warm up
for (let r = 0; r < +rounds; r++) for (const w of ['display', 'step', 'style']) for (const v of (r & 1 ? [...V].reverse() : V)) v.t[w].push(run(v, w));
const st = a => { const s = [...a].sort((x, y) => x - y); return { min: +s[0].toFixed(1), med: +s[s.length >> 1].toFixed(1) }; };
for (const v of V) console.log(JSON.stringify({ name: v.name, display: st(v.t.display), step: st(v.t.step), style: st(v.t.style) }));
