// Files of the visitor, for open.html: what can be told from a file before it is converted, and the answers to the byte ranges that lib/cesium/ asks for. Nothing here sends anything
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX'];
/** the header of a LAS or LAZ file, or null for other files */
export async function lasHeader(file) { const d = new DataView(await file.slice(0, 375).arrayBuffer()); if (d.byteLength < 227 || d.getUint32(0) !== 0x4c415346) return null; const f = o => d.getFloat64(o, true);
  return { count: d.getUint8(25) >= 4 && d.byteLength >= 255 ? Number(d.getBigUint64(247, true)) : d.getUint32(107, true), length: d.getUint16(105, true), scale: [f(131), f(139), f(147)], max: [f(179), f(195), f(211)], min: [f(187), f(203), f(219)] }; }
/** longitude and latitude instead of metres: the numbers fit, the steps are far below a millimetre, and a small area lies away from 0. A scan of a room in fine steps is wider than that, or begins at 0 */
export const inDegrees = ({ scale, min, max }) => scale[0] < 1e-4 && min[0] >= -180 && max[0] <= 360 && min[1] >= -90 && max[1] <= 90 && Math.max(max[0] - min[0], max[1] - min[1]) < 2 && Math.max(Math.abs(min[0]), Math.abs(min[1])) > 5;
/** decimals that show every multiple of these steps as it is */
export const decimals = (...steps) => { let k = 0; while (k < 9 && steps.some(v => { const w = v * 10 ** k, r = Math.round(w); return Math.abs(w - r) > 1e-5 || !r && v; })) k++; return k; };
/** the number of the Japanese plane (平面直角座標系) that the index of an .srp file names, or 0. Not for the old Tokyo datum: it lies about 400 m off */
export function zoneOf({ wkt, epsg }) { for (const from of [6669, 2443, 10162]) if (epsg >= from && epsg < from + (from === 10162 ? 13 : 19)) return epsg - from + 1;
  const m = /"JGD[ _]?\d{4}[^"]*?(?:Plane Rectangular CS|Zone)[ _]*([IVX]+|\d+)\b/.exec(wkt ?? ''); return !m ? 0 : ROMAN.indexOf(m[1]) + 1 || (+m[1] <= 19 ? +m[1] : 0); }
/** how many cores: every one is an instance with the whole plan in its memory (about 70 MB, and 4 MB per million points: lib/rust/README.md) */
export const coresFor = (count, { cores = 1, gigabytes = 4 }) => Math.max(1, Math.min(8, cores, Math.floor(gigabytes * 256 / (70 + 4 * count / 1e6))));
/** middle 96% of the points on each axis: one stray point far away must not decide the view. xyz: x, y, z per point -> [[low, high], ...] */
export const extent = xyz => [0, 1, 2].map(a => { const v = new Float32Array(xyz.length / 3); for (let i = 0; i < v.length; i++) v[i] = xyz[3 * i + a]; v.sort(); const at = p => v[Math.round(p * (v.length - 1))]; return [at(.02), at(.98)]; });
/** makes fetch() of the returned address answer from the file, also where a browser has no byte ranges for blob: addresses. free() ends it */
const files = new Map(); let real;
export function serve(file) { const url = new URL(`local-${crypto.randomUUID()}.srp`, location.href).href; files.set(url, file);
  if (!real) { real = window.fetch.bind(window); window.fetch = async (input, init) => { const f = files.get(String(input?.url ?? input)); if (!f) return real(input, init); init?.signal?.throwIfAborted(); const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('range')); if (+a >= f.size) return new Response(null, { status: 416 }); const e = Math.min(+b + 1, f.size); return new Response(f.slice(+a, e), { status: 206, headers: { 'Content-Range': `bytes ${a}-${e - 1}/${f.size}` } }); }; }
  return { url, free: () => files.delete(url) }; }
