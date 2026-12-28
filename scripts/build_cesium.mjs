// viewer/cesium/vendor: what viewer/cesium/index.html needs besides itself, CesiumJS as distributed on npm and lib/. Not in Git: npm run build:cesium
import fs from 'fs';
// --optional (npm run site, npm start): without CesiumJS installed, or when the build fails, leave vendor/ as it is and go on, so the server still starts (#108, #121)
const optional = process.argv.includes('--optional'), stop = (say, error) => { if (optional) { console.warn(say); process.exit(0); } console.error(say); if (error) console.error(error); process.exit(1); };
const at = p => new URL(p, import.meta.url), dir = at('../viewer/cesium/'), out = at('../viewer/cesium/vendor/'), tmp = at(`../viewer/cesium/vendor.tmp-${process.pid}/`), old = at(`../viewer/cesium/vendor.old-${process.pid}/`), lock = at('../viewer/cesium/vendor.lock'), from = at('../node_modules/cesium/Build/Cesium/');
// clean-up never decides the outcome: a folder that cannot go yet is warned about and tried again next run
const tidy = url => { try { fs.rmSync(url, { recursive: true, force: true, maxRetries: 3 }); } catch (error) { console.warn(`${url.pathname} を消せない（次に作るときにまた消す）: ${error.code ?? error}`); } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
// one build at a time (#121): the lock holds the pid; a lock whose process has ended is taken over
const until = Date.now() + 300000;
for (;;) {
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch (error) { if (error.code !== 'EEXIST') stop('viewer/cesium/vendor.lock を作れない', error); }
  let pid = 0; try { pid = +fs.readFileSync(lock, 'utf8'); } catch { /* removed meanwhile */ }
  if (pid && !alive(pid)) { try { fs.unlinkSync(lock); } catch { /* another run took it over */ } continue; }
  if (Date.now() > until) stop('ほかの作り直しが5分たっても終わらない。viewer/cesium/vendor/ は作り直さない');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
}
process.on('exit', () => { try { if (fs.readFileSync(lock, 'utf8') === String(process.pid)) fs.unlinkSync(lock); } catch { /* already gone */ } });
// folders left by a run that was stopped (no other run is going now): a moved-aside vendor/ goes back if vendor/ is missing, the rest go
const left = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(name => /^vendor\.(tmp|old)-\d+$/.test(name)).map(name => new URL(`${name}/`, dir));
const back = left.filter(url => url.pathname.includes('vendor.old-')).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (back && !fs.existsSync(out)) try { fs.renameSync(back, out); console.warn(`止まった回の ${back.pathname} を viewer/cesium/vendor/ に戻した`); } catch (error) { stop(`viewer/cesium/vendor/ が無い。前のものは ${back.pathname} にある`, error); }
for (const url of left) if (fs.existsSync(url)) tidy(url);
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
  if (had && !fs.existsSync(out)) try { fs.renameSync(old, out); } catch (failed) { console.error(`viewer/cesium/vendor/ が無い。前のものは ${old.pathname} にある（次に作るときに戻す）: ${failed.code ?? failed}`); }
  tidy(tmp);
  stop(fs.existsSync(out) ? 'viewer/cesium/vendor/ を作り直せない。前のものを残す' : 'viewer/cesium/vendor/ を作れない（Cesium のページは開けない）', error);
}
tidy(old);
console.log('viewer/cesium/vendor');
