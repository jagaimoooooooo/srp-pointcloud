// viewer/cesium/vendor: what viewer/cesium/index.html needs besides itself, CesiumJS as distributed on npm and lib/. Not in Git: npm run build:cesium
import fs from 'fs';
// --optional (npm run site, npm start): without CesiumJS installed, or when the build fails, leave vendor/ as it is and go on, so the server still starts (#108, #121)
const optional = process.argv.includes('--optional'), stop = (say, error) => { if (optional) { console.warn(say); process.exit(0); } console.error(say); if (error) console.error(error); process.exit(1); };
// tmp and old carry the pid, so two builds at once do not share them (#121)
const at = p => new URL(p, import.meta.url), out = at('../viewer/cesium/vendor/'), tmp = at(`../viewer/cesium/vendor.tmp-${process.pid}/`), old = at(`../viewer/cesium/vendor.old-${process.pid}/`), from = at('../node_modules/cesium/Build/Cesium/');
if (!fs.existsSync(from)) stop('node_modules/cesium がない（npm ci で入る）。viewer/cesium/vendor/ は作り直さない');
try {
  // build beside it, then swap: a copy that fails half way leaves the old vendor/ in place
  for (const [src, to] of [['../node_modules/cesium/Build/Cesium/', 'cesium/'], ['../node_modules/cesium/LICENSE.md', 'cesium/LICENSE.md'], ['../lib/core/', 'lib/core/'], ['../lib/cesium/', 'lib/cesium/']]) fs.cpSync(at(src), new URL(to, tmp), { recursive: true });
  // move the old one aside instead of deleting it first, and put it back if the new one cannot take its place
  const had = fs.existsSync(out);
  if (had) fs.renameSync(out, old);
  try { fs.renameSync(tmp, out); } catch (error) { if (had) { if (fs.existsSync(out)) fs.rmSync(old, { recursive: true, force: true }); else fs.renameSync(old, out); } throw error; }
  if (had) fs.rmSync(old, { recursive: true, force: true });
} catch (error) {
  fs.rmSync(tmp, { recursive: true, force: true });
  stop('viewer/cesium/vendor/ を作り直せない。前のものを残す', error);
}
console.log('viewer/cesium/vendor');
