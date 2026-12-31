// The five figures of the page (viewer/img/ratio, even, step1-3) from the Shizuoka tile, with the levels the converter really chose.
//   node scripts/figures.mjs [viewer/shizuoka-08ND8704.srp] [--x=E --y=N]   then   .venv python scripts/figures.py   (draws them, see there)
// Writes the points of each figure to bench/.local/figures/*.json (x, y in metres from the window's centre, z, r, g, b) and prints the counts and spacings for the captions.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as F from '../lib/core/format.mjs'; import { open } from '../lib/node/tools.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = process.argv.slice(2), opt = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const src = args.find(a => !a.startsWith('--')) || path.join(root, 'viewer', 'shizuoka-08ND8704.srp'), out = path.join(root, 'bench', '.local', 'figures');
const [s] = await open(src); s.use(); const { f, h, K } = s, sc = h.scale, off = h.offset;
// every point of the primary layer (tree 0, what the viewer draws; the overlap layer is thinned on its own) in a box, with the range of levels it may be in.
// A segment holds one step, or a few small ones (lib/core/format.mjs): its points are at least segment's first step `lo` and at most `hi`, the step before
// the next segment, the one before the children's first, or open for a leaf. Each point carries [lo, hi]; a figure keeps it when hi <= its level
function points(x0, y0, x1, y1, maxLevel) {
  const r = [], X0 = (x0 - off[0]) / sc[0], X1 = (x1 - off[0]) / sc[0], Y0 = (y0 - off[1]) / sc[1], Y1 = (y1 - off[1]) / sc[1];
  for (const nd of s.nodes) {
    if (nd.tree !== 0 || Math.min(...nd.step) > maxLevel) continue; const size = 2 ** (h.rootLog2 - nd.d), o = [0, 1, 2].map(a => F.nodeOrigin(h, nd, a));
    if (o[0] > X1 || o[0] + size < X0 || o[1] > Y1 || o[1] + size < Y0) continue;
    const { pos, rgba } = K.decode(nd.seg.map((q, i) => f.subarray(q, q + nd.segLen[i])), nd.count, nd), lo = F.decodeFine(f.subarray(nd.fine, nd.fine + nd.fineLen), nd.n, nd.lb, nd.grid, pos);
    const kids = nd.kids.length ? Math.min(...nd.kids.flatMap(q => q.step)) - 1 : Infinity;
    let j = 0; nd.step.forEach((k, i) => { const top = i + 1 < nd.step.length ? nd.step[i + 1] - 1 : kids; for (let e = j + nd.count[i]; j < e; j++) { if (k > maxLevel) continue; const c = [0, 1, 2].map(a => (o[a] + (pos[j] >>> 10 * a & 1023) * 2 ** nd.lb + lo[3 * j + a]) * sc[a] + off[a]); if (c[0] >= x0 && c[0] < x1 && c[1] >= y0 && c[1] < y1) r.push([...c, ...[0, 1, 2].map(a => F.roughColor(h.info.color, rgba[4 * j + a])), k, top]); } });
  }
  return r;
}
// the points surely at or above level k, and how many could not be told (their segment runs past k)
const upTo = (pts, k) => { const sure = pts.filter(p => p[7] <= k), unsure = pts.filter(p => p[6] <= k && p[7] > k).length; return [sure, unsure]; };
const metres = k => F.spacing(h, k) * sc[0];
// the window: given, or where the coarse points are (the median of the first levels), so it falls on data and not on the empty part of the cube
const coarse = points(-Infinity, -Infinity, Infinity, Infinity, 2), mid = a => coarse.map(p => p[a]).sort((p, q) => p - q)[coarse.length >> 1];
const cx = +opt.x || mid(0), cy = +opt.y || mid(1);
const level = m => { let k = 0; while (metres(k + 1) >= m) k++; return k; }; // the deepest level whose spacing is still at least m metres
fs.mkdirSync(out, { recursive: true });
const save = (name, w, px, rad, pts) => { fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ w, px, rad, pts: pts.map(p => [+(p[0] - cx).toFixed(3), +(p[1] - cy).toFixed(3), +p[2].toFixed(2), p[3], p[4], p[5]]) })); return pts.length; };
// ratio and even: the same 56 m square. Even = the levels down to about 1.5 m spacing. Ratio = the same share of all points, picked at random (fixed seed), 1.8 times as many
const W = 56, ke = level(1.5), all = points(cx - W / 2, cy - W / 2, cx + W / 2, cy + W / 2, 99), [even, ue] = upTo(all, ke);
let seed = 1; const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647, ratio = all.filter(() => rand() < 1.8 * even.length / all.length);
console.log(`ratio ${save('ratio', W, 720, 6.7, ratio)}点`, `even ${save('even', W, 720, 6.7, even)}点（段${ke}まで、${metres(ke).toFixed(2)} m間隔。段の分からない点 ${ue}）`, `全点 ${all.length}`);
// step1-3: an 80 m square, three levels 2 apart (each about half the spacing of the one before)
const S = 80, k1 = level(3), box = points(cx - S / 2, cy - S / 2, cx + S / 2, cy + S / 2, k1 + 4);
[k1, k1 + 2, k1 + 4].forEach((k, i) => console.log(`step${i + 1} ${save(`step${i + 1}`, S, 560, [7, 5, 3.6][i], upTo(box, k)[0])}点（段${k}まで、${metres(k).toFixed(2)} m間隔。段の分からない点 ${upTo(box, k)[1]}）`));
console.log(`中心 ${cx.toFixed(1)}, ${cy.toFixed(1)}  → ${path.relative(root, out)}`);
