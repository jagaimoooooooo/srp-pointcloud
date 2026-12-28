// viewer/cesium/vendor: what viewer/cesium/index.html needs besides itself, CesiumJS as distributed on npm and lib/. Not in Git: npm run build:cesium
import fs from 'fs';
// --optional (npm run site, npm start): without CesiumJS installed, or when the build fails, leave vendor/ as it is and go on, so the server still starts (#108, #121)
const optional = process.argv.includes('--optional'), stop = (say, error) => { if (optional) { console.warn(say); process.exit(0); } console.error(say); if (error) console.error(error); process.exit(1); };
// tmp and old carry the pid, so two builds at once do not share them (#121)
const at = p => new URL(p, import.meta.url), dir = at('../viewer/cesium/'), out = at('../viewer/cesium/vendor/'), tmp = at(`../viewer/cesium/vendor.tmp-${process.pid}/`), old = at(`../viewer/cesium/vendor.old-${process.pid}/`), from = at('../node_modules/cesium/Build/Cesium/');
// clean-up never decides the outcome: a folder that cannot go yet is warned about and tried again next run
const tidy = url => { try { fs.rmSync(url, { recursive: true, force: true, maxRetries: 3 }); } catch (error) { console.warn(`${url.pathname} を消せない（次に作るときにまた消す）: ${error.code ?? error}`); } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
// folders left by a run that was stopped: its own pid's (a reused pid), and those of processes no longer running
for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) { const m = /^vendor\.(?:tmp|old)-(\d+)$/.exec(name); if (m && (+m[1] === process.pid || !alive(+m[1]))) tidy(new URL(`${name}/`, dir)); }
if (!fs.existsSync(from)) stop('node_modules/cesium がない（npm ci で入る）。viewer/cesium/vendor/ は作り直さない');
let had = false;
try {
  // build beside it, then swap: a copy that fails half way leaves the old vendor/ in place
  for (const [src, to] of [['../node_modules/cesium/Build/Cesium/', 'cesium/'], ['../node_modules/cesium/LICENSE.md', 'cesium/LICENSE.md'], ['../lib/core/', 'lib/core/'], ['../lib/cesium/', 'lib/cesium/']]) fs.cpSync(at(src), new URL(to, tmp), { recursive: true });
  // move the old one aside instead of deleting it first, and put it back if the new one cannot take its place
  had = fs.existsSync(out);
  if (had) fs.renameSync(out, old);
  fs.renameSync(tmp, out);
} catch (error) {
  if (had && !fs.existsSync(out)) try { fs.renameSync(old, out); } catch (back) { console.error(`viewer/cesium/vendor/ が無い。前のものは ${old.pathname} にある: ${back.code ?? back}`); }
  tidy(tmp);
  stop(fs.existsSync(out) ? 'viewer/cesium/vendor/ を作り直せない。前のものを残す' : 'viewer/cesium/vendor/ を作れない（Cesium のページは開けない）', error);
}
tidy(old);
console.log('viewer/cesium/vendor');
