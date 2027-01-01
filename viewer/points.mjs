// The coarse steps of an .srp file, for the pictures of index.html: read by Range and decoded in the page, without CesiumJS
import * as SRP from './cesium/vendor/lib/core/format.mjs';
const GAP = 16384, AX = [0, 1, 2], inflate = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
const pause = () => new Promise(ok => setTimeout(ok));
export class Points {
  // head: how much to read at once. The index and the first steps lie at the start of the file, so one request can hold both
  static async open(url, head = 65536) { const s = Object.assign(new Points(), { url: new URL(url, location.href).href, size: 0, bytes: 0, got: [] }), wasm = fetch(new URL('./cesium/vendor/lib/core/codec.wasm', import.meta.url)).then(r => { if (!r.ok) throw new Error(`codec.wasm: HTTP ${r.status}`); return r.arrayBuffer(); }); wasm.catch(() => {});
    await s.read(0, head); const H = s.H = SRP.readHeader(s.cut(0, SRP.HEADER)), end = H.dirOff + H.dirLen; if (end > head) { await s.read(head, end); const all = new Uint8Array(end); for (const g of s.got) all.set(g.data.subarray(0, end - g.at), g.at); s.got = [{ at: 0, data: all }]; }
    const z = s.cut(H.dirOff, end); if (SRP.crc32(z) !== H.dirCrc) throw new Error('the directory of the file is damaged'); SRP.readDirectory(H, await inflate(z)); s.K = await SRP.createCodec(await wasm); s.K.setModel(H.model); return s; }
  async read(a, b) { const r = await fetch(this.url, { headers: { Range: `bytes=${a}-${b - 1}` } }); if (r.status !== 206) throw new Error(r.ok ? 'the server does not answer byte ranges' : `HTTP ${r.status}`); this.size = +/\/(\d+)$/.exec(r.headers.get('Content-Range') || '')?.[1] || this.size; const data = new Uint8Array(await r.arrayBuffer()); this.bytes += data.length; this.got.push({ at: a, data }); }
  has(a, b) { return this.got.find(g => a >= g.at && b <= g.at + g.data.length); }
  cut(a, b) { const g = this.has(a, b); if (!g) throw new Error('the file ends too early'); return g.data.subarray(a - g.at, b - g.at); }
  spacing(k) { return SRP.spacing(this.H, k) * this.H.scale[0]; } // metres
  // where a node is, in metres from the corner of the survey
  box(nd) { const H = this.H, s = 2 ** (H.rootLog2 - nd.d), o = AX.map(a => SRP.nodeOrigin(H, nd, a)), at = (a, v) => (Math.min(H.max[a], Math.max(H.min[a], v)) - H.min[a]) * H.scale[a]; return [[at(0, o[0]), at(1, o[1]), at(2, o[2] + nd.zlo * s)], [at(0, o[0] + s), at(1, o[1] + s), at(2, o[2] + nd.zhi * s)]]; }
  // want: [[node, number of its segments]]. Ranges close together travel as one request
  async fetch(want) { const need = []; for (const [nd, to] of want) for (let i = 0; i < to; i++) if (!this.has(nd.seg[i], nd.seg[i] + nd.segLen[i])) need.push([nd.seg[i], nd.seg[i] + nd.segLen[i]]); need.sort((a, b) => a[0] - b[0]); const runs = []; for (const [a, b] of need) { const l = runs.at(-1); if (l && a - l[1] <= GAP) l[1] = Math.max(l[1], b); else runs.push([a, b]); } await Promise.all(runs.map(([a, b]) => this.read(a, b))); }
  // the points of want: [[node, number of its segments, segments to leave out because they were returned before]], in metres: xyz, and red, green, blue, step.
  // Node after node, or step after step, so that the first points already show the whole. made(node, segment, first point)
  async points(want, { steps, made } = {}) { const H = this.H, at = []; let total = 0; for (const [nd, to, from = 0] of want) for (let i = from; i < to; i++) { total += nd.count[i]; if (steps) at[nd.step[i]] = (at[nd.step[i]] || 0) + nd.count[i]; } let n = 0, t = performance.now(); at.forEach((m, k) => { at[k] = n; n += m; }); n = 0;
    const xyz = new Float32Array(3 * total), rgbk = new Uint8Array(4 * total); for (const [nd, to, from = 0] of want) { if (to <= from) continue; const r = this.K.decode(nd.seg.slice(0, to).map((a, i) => this.cut(a, a + nd.segLen[i])), nd.count.slice(0, to), nd), side = 2 ** nd.lb, o = AX.map(a => SRP.nodeOrigin(H, nd, a) - H.min[a] + (side - 1) / 2); let q = 0;
      for (let i = 0; i < to; q += nd.count[i++]) { if (i < from) continue; const k = nd.step[i]; let m = steps ? at[k] : n; made?.(nd, i, m); for (let e = q; e < q + nd.count[i]; e++, m++) { const p = r.pos[e]; for (const a of AX) { xyz[3 * m + a] = (o[a] + (p >>> 10 * a & 1023) * side) * H.scale[a]; rgbk[4 * m + a] = SRP.roughColor(H.info.color, r.rgba[4 * e + a]); } rgbk[4 * m + 3] = k; } if (steps) at[k] = m; else n = m; }
      if (performance.now() - t > 12) { await pause(); t = performance.now(); } } return { n: total, xyz, rgbk }; }
}
// ---------- plain WebGL: round points
export function screen(el, vertex) { const gl = el.getContext('webgl', { antialias: false }); if (!gl) throw new Error('no WebGL');
  const pr = gl.createProgram(); for (const [t, x] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, 'precision mediump float; varying vec3 v; void main() { vec2 r = gl_PointCoord - .5; if (dot(r, r) > .25) discard; gl_FragColor = vec4(v, 1.); }']]) { const h = gl.createShader(t); gl.shaderSource(h, x); gl.compileShader(h); gl.attachShader(pr, h); } gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr)); gl.useProgram(pr);
  gl.enable(gl.DEPTH_TEST); gl.clearColor(8 / 255, 20 / 255, 30 / 255, 1); // the token deep
  const u = {}; for (let i = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i--;) { const { name } = gl.getActiveUniform(pr, i); u[name] = gl.getUniformLocation(pr, name); } const [p, c] = ['p', 'c'].map(n => { const l = gl.getAttribLocation(pr, n); gl.enableVertexAttribArray(l); return l; }); let held = null;
  return { gl, u, n: 0, parts: [], add({ n, xyz, rgbk }) { const q = { n, p: gl.createBuffer(), c: gl.createBuffer() }; for (const [b, d] of [[q.p, xyz], [q.c, rgbk]]) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); } held = null; this.parts.push(q); this.n += n; },
    use(q) { if (held === q) return; gl.bindBuffer(gl.ARRAY_BUFFER, q.p); gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, q.c); gl.vertexAttribPointer(c, 4, gl.UNSIGNED_BYTE, false, 0, 0); held = q; },
    // the first m points of all parts
    draw(m) { for (const q of this.parts) { if (m <= 0) return; this.use(q); gl.drawArrays(gl.POINTS, 0, Math.min(m, q.n)); m -= q.n; } } }; }
export function fit(...els) { const el = els[0], r = Math.min(devicePixelRatio || 1, 2), w = Math.round(el.clientWidth * r), h = Math.round(el.clientHeight * r); if (w && h) for (const e of els) if (e.width !== w || e.height !== h) { e.width = w; e.height = h; } return [w, h, r]; }
