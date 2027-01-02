// decoder worker of srp-cesium.mjs: steps of a node -> a glb with nothing but points
import * as SRP from '../core/format.mjs';
const { inflate } = SRP;
const LIN = Uint16Array.from({ length: 256 }, (_, i) => { const c = i / 255; return Math.round(65535 * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)); }); // colours of glTF vertices are linear, those of LAS are sRGB
let S = []; const kept = new Map(); // S: a decoder per part of the file, each with the model of its part
// metres from the middle of the node, local frame (east, north, up), of the point d (integer steps from the middle)
const bend = ({ J, Q }, x, y, z, i) => { let v = J[0][i] * x + J[1][i] * y + J[2][i] * z; if (Q) v += Q[0][i] * x * x + Q[1][i] * y * y + Q[2][i] * z * z + Q[3][i] * x * y + Q[4][i] * x * z + Q[5][i] * y * z; return v; };
const jobs = {
  async init(m) { S = await Promise.all(m.models.map(async q => { const K = await SRP.createCodec(m.wasm); K.setModel(q.model, new Uint16Array(q.attr.buffer)); return { K, info: q.info, lin: LIN.map((_, v) => LIN[SRP.roughColor(q.info.color, v)]) }; })); return {}; },
  tile(m) {
    // what the next step of a node needs is kept for a while, else the node starts again from its first step
    const { K, lin } = S[m.p], id = m.p + '/' + m.key; let st = kept.get(id); if (st?.k !== m.from) st = null; else kept.delete(id);
    // the class of a later step is told from the steps before: these places are needed as well
    const n0 = m.style ? m.count.slice(0, m.from).reduce((a, b) => a + b, 0) : 0, all = n0 ? K.decode(m.parts, m.count, m.nd) : null;
    const r = all ? { pos: all.pos.subarray(n0), rgba: all.rgba.subarray(4 * n0), m: all.m - n0 } : st ? K.decode(m.parts.slice(m.from), m.count.slice(m.from), m.nd, 0, st, m.more) : K.decode(m.parts, m.count, m.nd, m.from, null, m.more && !m.style), n = r.m; if (r.state) { r.state.k = m.parts.length; kept.delete(id); kept.set(id, r.state); if (kept.size > 100) kept.delete(kept.keys().next().value); }
    // Positions stay the integers of the file (16 bits, or float32 up to 24 bits) and the matrix of the glTF node takes them to metres. Only where
    // that would bend visibly (A.Q) they are metres already. Without the low bits a point sits in the middle of its cell
    // A rough place is the middle of its cell; with 16 bits it is written in steps of 1/64 of a cell, so that sharp() can move it there later
    const { A, lb } = m, sub = A.Q || !m.rough ? 0 : 6, U = 2 ** (m.rough - sub), off = sub ? -.5 : (U - 1) / 2, half = 32, wide = A.Q || 10 + lb > 16, s2 = m.style ? Object.assign({}, ...m.style.filter(Boolean).map(b => K.style(b, m.count, m.nd, all ? all.pos : r.pos))) : null, B = wide ? 12 : 8, bin = new ArrayBuffer(n * (B + 8 + (s2 ? 4 : 0))), P = wide ? new Float32Array(bin, 0, 3 * n) : new Uint16Array(bin, 0, 4 * n), C = new Uint16Array(bin, B * n, 4 * n), w = wide ? 3 : 4, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], v = [0, 0, 0], G = m.grid, part = lb ? m.count.slice(-m.fine.length) : []; let F, acc, have, p, step = 0, end = 0;
    for (let i = 0; i < n; i++) { const q = r.pos[i]; while (lb && i === end) { const { b, skip } = m.fine[step]; F = b; acc = b[0] >>> skip; have = 8 - skip; p = 1; end += part[step++]; } /* every step has its own bits */ for (let a = 0; a < 3; a++) { const c = v[a] = q >>> 10 * a & 1023; if (lb) { const b = G ? G[a].bits : lb; while (have < b) { acc = (acc | F[p++] << have) >>> 0; have += 8; } const l = acc & 2 ** b - 1; v[a] = c * 2 ** lb + (G ? SRP.unfold(l, c, G[a]) : l); acc >>>= b; have -= b; } else if (sub) v[a] = (c << sub) + half; C[4 * i + a] = lin[r.rgba[4 * i + a]]; } C[4 * i + 3] = 65535;
      if (A.Q) { const x = v[0] * U + off - A.h, y = v[1] * U + off - A.h, z = v[2] * U + off - A.h; v[0] = bend(A, x, y, z, 0); v[1] = bend(A, x, y, z, 1); v[2] = bend(A, x, y, z, 2); }
      for (let a = 0; a < 3; a++) { const x = P[w * i + a] = v[a], y = wide ? P[w * i + a] : x; if (y < lo[a]) lo[a] = y; if (y > hi[a]) hi[a] = y; } }
    const up = c => [c[0], c[2], -c[1]], T = A.Q ? A.mid : A.mid.map((x, i) => x + (off - A.h) * (A.J[0][i] + A.J[1][i] + A.J[2][i])), matrix = [...(A.Q ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : A.J.map(c => c.map(x => x * U))).flatMap(c => [...up(c), 0]), ...up(T), 1]; // glTF: y is up
    const attributes = { POSITION: 0, COLOR_0: 1 }, accessors = [{ bufferView: 0, componentType: wide ? 5126 : 5123, count: n, type: 'VEC3', min: lo, max: hi }, { bufferView: 1, componentType: 5123, normalized: true, count: n, type: 'VEC4' }], views = [[0, B], [B * n, 8]];
    if (s2) { const X = new Uint16Array(bin, (B + 8) * n, 2 * n), I = s2.intensity && new Uint16Array(s2.intensity.buffer), { pointFormat, color } = S[m.p].info, low = pointFormat < 6 ? 31 : 255, grey = !I && color.from !== 'rgb' && color.exact; /* no intensity column: all of it is in the colour (#139) */ for (let i = 0; i < n; i++) { X[2 * i] = s2.class ? s2.class[n0 + i] & low : 0; X[2 * i + 1] = !m.intensity ? 0 : I ? I[n0 + i] : grey ? r.rgba[4 * i + 1] << color.shift : 0; } attributes._CLASS_INTENSITY = 2; accessors.push({ bufferView: 2, componentType: 5123, count: n, type: 'VEC2' }); views.push([(B + 8) * n, 4]); }
    const j = { asset: { version: '2.0' }, extensionsUsed: ['KHR_materials_unlit', 'KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, matrix }], materials: [{ extensions: { KHR_materials_unlit: {} } }], meshes: [{ primitives: [{ mode: 0, material: 0, attributes }] }], accessors, bufferViews: views.map(([byteOffset, byteStride]) => ({ buffer: 0, byteOffset, byteLength: byteStride * n, byteStride, target: 34962 })), buffers: [{ byteLength: bin.byteLength }] };
    let t = JSON.stringify(j); t += ' '.repeat((4 - t.length % 4) % 4); const a = new TextEncoder().encode(t), g = new Uint8Array(28 + a.length + bin.byteLength), d = new DataView(g.buffer); [0x46546c67, 2, g.length, a.length, 0x4e4f534a].forEach((x, i) => d.setUint32(4 * i, x, true)); g.set(a, 20); d.setUint32(20 + a.length, bin.byteLength, true); d.setUint32(24 + a.length, 0x4e4942, true); g.set(new Uint8Array(bin), 28 + a.length); return { glb: g.buffer };
  },
  // The points near a ray. Their exact places can be up to slack metres away (half the diagonal of a cell), so this finds all that could still be the answer of exact(): at: their stored
  // indices, pos: their rough places, from: none of them is closer than that. most: the answer is not further away. guess: how far it is if the rough places are right
  pick(m) {
    const { pos } = S[m.p].K.decode(m.parts, m.count, m.nd), n = pos.length, k = 2 ** m.lb, h = (k - 1) / 2, { A, dir } = m, slack = .5025 * k * Math.hypot(...A.J.flat()), c = A.mid.map((x, i) => x - m.o[i]), u = [0, 0, 0], list = []; let guess = Infinity, gs = Infinity, end = Infinity, most = Infinity;
    for (let j = 0; j < n; j++) { const x = (pos[j] & 1023) * k + h - A.h, y = (pos[j] >>> 10 & 1023) * k + h - A.h, z = (pos[j] >>> 20 & 1023) * k + h - A.h; for (let i = 0; i < 3; i++) u[i] = c[i] + bend(A, x, y, z, i); const t = u[0] * dir[0] + u[1] * dir[1] + u[2] * dir[2]; if (t <= -slack) continue; const d = Math.sqrt(Math.max(0, u[0] * u[0] + u[1] * u[1] + u[2] * u[2] - t * t)), lo = Math.max(0, d - slack) / (t + slack); if (lo > m.angle) continue;
      const first = (t - slack) * (1 + 8 * lo), hi = t > slack ? (d + slack) / (t - slack) : Infinity; if (first > end) continue; list.push([j, first, t - slack]); const s = d / t <= m.angle && t > 0 ? t + 8 * d : Infinity; if (s < gs) { gs = s; guess = t; } if (hi <= m.angle) { end = Math.min(end, (t + slack) * (1 + 8 * hi)); most = Math.min(most, end); } }
    const at = Uint32Array.from(list.filter(q => q[1] <= end), q => q[0]); return { at, pos: at.map(j => pos[j]), most, guess, from: list.reduce((v, q) => q[1] <= end ? Math.min(v, q[2]) : v, Infinity) };
  },
  // of these points, with their exact low bits, the first one along the ray that lies within the angle; among points at about the same distance, the one closest to the ray
  exact(m) {
    const { pos } = m, n = pos.length, low = SRP.decodeFine(m.fine, n, m.lb, m.grid, pos), k = 2 ** m.lb, { A, dir } = m, c = A.mid.map((x, i) => x - m.o[i]), q = [0, 0, 0], u = [0, 0, 0]; let bi = -1, bt = Infinity, bs = Infinity, bq = null;
    for (let j = 0; j < n; j++) { for (let a = 0; a < 3; a++) q[a] = (pos[j] >>> 10 * a & 1023) * k + low[3 * j + a]; for (let i = 0; i < 3; i++) u[i] = c[i] + bend(A, q[0] - A.h, q[1] - A.h, q[2] - A.h, i); const t = u[0] * dir[0] + u[1] * dir[1] + u[2] * dir[2]; if (t <= 0) continue; const e = Math.sqrt(Math.max(0, u[0] * u[0] + u[1] * u[1] + u[2] * u[2] - t * t)) / t; if (e > m.angle) continue; const s = t * (1 + 8 * e); if (s < bs) { bs = s; bt = t; bi = j; bq = [...q]; } }
    return { i: bi < 0 ? -1 : m.at[bi], t: bt, q: bq };
  },
  // the points of a tile (from m.from on) that are on the screen and may be drawn more than m.px pixels off because their places are rough (up to half the diagonal of a cell). o, dir, right, up: the camera, k: pixels per
  // unit of slope, w, h: half of the screen in pixels. at: their stored indices, pos: their cells
  blurred(m) {
    const { pos } = S[m.p].K.decode(m.parts, m.count, m.nd), n = pos.length, U = 2 ** m.lb, h = (U - 1) / 2, { A, dir, right, up, k } = m, c = A.mid.map((x, i) => x - m.o[i]), u = [0, 0, 0], dot = v => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], r = h * Math.hypot(...A.J.flat()), W = m.w / k, H = m.h / k, lw = Math.hypot(1, W), lh = Math.hypot(1, H), at = [];
    for (let j = m.count.slice(0, m.from).reduce((a, b) => a + b, 0); j < n; j++) { const x = (pos[j] & 1023) * U + h - A.h, y = (pos[j] >>> 10 & 1023) * U + h - A.h, z = (pos[j] >>> 20 & 1023) * U + h - A.h; for (let i = 0; i < 3; i++) u[i] = c[i] + bend(A, x, y, z, i); const t = dot(dir); if (t <= -r) continue; const x1 = Math.abs(dot(right)), y1 = Math.abs(dot(up)); if (x1 > t * W + r * lw || y1 > t * H + r * lh) continue; if (t <= r || r * k * Math.hypot(1, Math.min(x1 / t, W), Math.min(y1 / t, H)) > m.px * (t - r)) at.push(j); }
    return { at: Uint32Array.from(at), pos: Uint32Array.from(at, j => pos[j]) };
  },
  // their exact places, as tile() writes the vertices of a rough tile: within 1/128 of a cell, or float32 metres
  sharp(m) {
    const { pos, A } = m, n = pos.length, low = SRP.decodeFine(m.fine, n, m.lb, m.grid, pos), U = 2 ** m.lb, s = 2 ** (m.lb - 6), w = A.Q ? 3 : 4, to = A.Q ? new Float32Array(3 * n) : new Uint16Array(4 * n), q = [0, 0, 0];
    for (let j = 0; j < n; j++) { for (let a = 0; a < 3; a++) q[a] = (pos[j] >>> 10 * a & 1023) * U + low[3 * j + a]; for (let a = 0; a < 3; a++) to[w * j + a] = A.Q ? bend(A, q[0] - A.h, q[1] - A.h, q[2] - A.h, a) : Math.min(65535, Math.round((q[a] + .5) / s)); }
    return { to };
  },
  async attributes(m) {
    const { K, info } = S[m.p], { pos, rgba } = K.decode(m.parts, m.count, m.nd), O = await SRP.decodePoint({ info }, K, { ...m.nd, count: m.count }, pos, m.style, m.cold, inflate, m.i, rgba), out = {}, i = m.i, old = info.pointFormat < 6;
    if (info.color.low && !O.color_low) throw new Error('damaged node');
    for (const f of info.fields) { const b = O[f.name]; if (!b || f.name === 'color_low') continue; const v = new DataView(b.buffer, b.byteOffset, f.width); out[f.name] = f.name === 'gps' ? v.getFloat64(0, true) : f.name === 'angle' ? f.width === 1 ? v.getInt8(0) : v.getInt16(0, true) * .006 : f.width === 1 ? v.getUint8(0) : f.width === 2 ? v.getUint16(0, true) : f.width === 4 ? v.getUint32(0, true) : Array.from({ length: f.width }, (_, q) => v.getUint8(q)); }
    if (info.color.from !== 'rgb' && out.intensity === undefined && info.color.exact) out.intensity = rgba[4 * i + 1] << info.color.shift; if (out.returns !== undefined) { const r = out.returns; out.returnNumber = old ? r & 7 : r & 15; out.numberOfReturns = old ? r >> 3 & 7 : r >> 4; } if (old && out.class !== undefined) out.class &= 31; // point formats 0-5: 5-bit class, 3-bit returns, whole-degree angle
    return { values: out, color: [0, 1, 2].map(k => SRP.fullColor(info.color, rgba[4 * i + k], O.color_low?.[0], k)) };
  },
};
let chain = Promise.resolve();
self.onmessage = e => { const m = e.data; chain = chain.then(async () => { const t = performance.now(); try { const r = await jobs[m.job](m); postMessage({ ...r, id: m.id, ms: performance.now() - t }, r.glb ? [r.glb] : []); } catch (x) { postMessage({ id: m.id, error: String(x && x.message || x) }); } }); };
