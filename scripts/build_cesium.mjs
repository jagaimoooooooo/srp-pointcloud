// viewer/cesium/vendor: what viewer/cesium/index.html viewer/compare.html (the comparison) and viewer/index.html (format.mjs, codec.wasm) need besides themselves, CesiumJS as distributed on npm and lib/. Not in Git: npm run build:cesium
import fs from 'fs'; import { randomUUID } from 'crypto';
// --optional (npm run site, npm start): without CesiumJS installed, or when the build fails, leave vendor/ as it is and go on, so the server still starts (#108, #121)
const optional = process.argv.includes('--optional'), stop = (say, error) => { if (optional) { console.warn(say); process.exit(0); } console.error(say); if (error) console.error(error); process.exit(1); };
// tmp and old are new names every run, so runs at the same time or a reused pid never share them. The name starts with when the run began (#121)
const id = `${Date.now()}-${process.pid}-${randomUUID().slice(0, 8)}`, at = p => new URL(p, import.meta.url), dir = at('../viewer/cesium/'), out = at('../viewer/cesium/vendor/'), tmp = at(`../viewer/cesium/vendor.tmp-${id}/`), old = at(`../viewer/cesium/vendor.old-${id}/`), from = at('../node_modules/cesium/Build/Cesium/');
// clean-up never decides the outcome: a folder that cannot go yet is warned about and tried again next run
const tidy = url => { try { fs.rmSync(url, { recursive: true, force: true, maxRetries: 3 }); } catch (error) { console.warn(`${url.pathname} を消せない（次に作るときにまた消す）: ${error.code ?? error}`); } };
// folders of stopped runs: begun over an hour ago by the time in their name (a moved vendor/ keeps the mtime of when it was built), so a run going on now keeps its own. A moved-aside vendor/ goes back if vendor/ is missing
const left = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(name => /^vendor\.(tmp|old)(-[\w-]+)?$/.test(name)).map(name => { const t = +(/-(\d{13})-/.exec(name)?.[1] ?? NaN); try { return { url: new URL(`${name}/`, dir), old: name.startsWith('vendor.old-'), t: t || fs.statSync(new URL(name, dir)).mtimeMs }; } catch { return null; } }).filter(f => f && Date.now() - f.t > 3600000);
const back = left.filter(f => f.old).sort((a, b) => b.t - a.t)[0];
if (back && !fs.existsSync(out)) try { fs.renameSync(back.url, out); console.warn(`止まった回の ${back.url.pathname} を viewer/cesium/vendor/ に戻した`); } catch (error) { console.error(`viewer/cesium/vendor/ が無い。前のものは ${back.url.pathname} にある: ${error.code ?? error}`); }
// while vendor/ is missing, the copy that could not go back stays for the next run
for (const f of left) if (fs.existsSync(f.url) && !(f === back && !fs.existsSync(out))) tidy(f.url);
if (!fs.existsSync(from)) stop('node_modules/cesium がない（npm ci で入る）。viewer/cesium/vendor/ は作り直さない');
let moved = false;
try {
  // build beside it, then swap: a copy that fails half way leaves the old vendor/ in place
  for (const [src, to] of [['../node_modules/cesium/Build/Cesium/', 'cesium/'], ['../node_modules/cesium/LICENSE.md', 'cesium/LICENSE.md'], ['../lib/core/', 'lib/core/'], ['../lib/cesium/', 'lib/cesium/']]) fs.cpSync(at(src), new URL(to, tmp), { recursive: true });
  // move the old one aside instead of deleting it first (gone already: another run moved it), and put it back if the new one cannot take its place
  try { fs.renameSync(out, old); moved = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  try { fs.renameSync(tmp, out); } catch (error) {
    // another run put its new vendor/ in place first: that one is as good as ours
    if (fs.existsSync(out)) tidy(tmp); else throw error;
  }
} catch (error) {
  if (moved && !fs.existsSync(out)) try { fs.renameSync(old, out); } catch (failed) { console.error(`viewer/cesium/vendor/ が無い。前のものは ${old.pathname} にある（1時間たてば、次に作るときに戻す）: ${failed.code ?? failed}`); }
  tidy(tmp);
  stop(fs.existsSync(out) ? 'viewer/cesium/vendor/ を作り直せない。前のものを残す' : 'viewer/cesium/vendor/ を作れない（Cesium のページは開けない）', error);
}
if (moved) tidy(old);
console.log('viewer/cesium/vendor');
