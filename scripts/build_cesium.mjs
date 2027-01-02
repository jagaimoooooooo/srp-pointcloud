// viewer/cesium/vendor: what viewer/cesium/index.html viewer/compare.html (the comparison) and viewer/index.html (format.mjs, codec.wasm) need besides themselves, CesiumJS of npm and lib/. Not in Git: npm run build:cesium
import fs from 'fs'; import { randomUUID } from 'crypto'; import { fileURLToPath } from 'url';
// --optional (npm run site, npm start): without CesiumJS installed, or when the build fails, leave vendor/ as it is and go on, so the server still starts (#108, #121)
const optional = process.argv.includes('--optional'), stop = (say, error) => { if (optional) { console.warn(error ? `${say}（${error.message}）` : say); process.exit(0); } console.error(say); if (error) console.error(error); process.exit(1); };
// tmp and old are new names every run, so runs at the same time or a reused pid never share them. The name starts with when the run began (#121)
const id = `${Date.now()}-${process.pid}-${randomUUID().slice(0, 8)}`, at = p => new URL(p, import.meta.url), dir = at('../viewer/cesium/'), out = at('../viewer/cesium/vendor/'), tmp = at(`../viewer/cesium/vendor.tmp-${id}/`), old = at(`../viewer/cesium/vendor.old-${id}/`), from = at('../node_modules/cesium/Build/Cesium/');
// What the pages, bench/ and scripts/shots.py use of CesiumJS. Only this and what it needs goes into Cesium.js: 1.1 MB over the line (gzip) instead of the 1.8 MB of the whole (#259). A page that needs more: add the name here
const USED = { '@cesium/widgets': ['Viewer'], '@cesium/engine': ['BoundingSphere', 'Cartesian2', 'Cartesian3', 'Cesium3DTileset', 'Color', 'Credit', 'CustomShader', 'Ellipsoid', 'HeadingPitchRange', 'Math', 'Matrix4', 'Resource', 'ScreenSpaceEventType', 'Transforms', 'UniformType', 'UrlTemplateImageryProvider', 'VaryingType'] };
// the names of CesiumJS that a file uses, also those taken out with { } = this.Cesium or = await window.cesium
const used = text => [...[...text.matchAll(/\b(?:C|Cesium)\.([A-Z]\w+)/g)].map(m => m[1]), ...[...text.matchAll(/\{([^{}]*)\}\s*=\s*(?:await\s+)?(?:\w+\.)*(?:C|[Cc]esium)\b(?!\s*[.(])/g)].flatMap(m => m[1].split(',').map(k => k.trim().match(/^[A-Z]\w+/)?.[0]).filter(Boolean))];
async function bundle(to) {
  const names = new Set([...Object.values(USED).flat(), 'VERSION']), files = ['viewer', 'viewer/cesium', 'lib/cesium', 'bench', 'scripts'].flatMap(d => fs.readdirSync(at(`../${d}/`)).filter(f => /\.(html|m?js|py)$/.test(f)).map(f => `${d}/${f}`));
  for (const f of files) for (const name of used(fs.readFileSync(at(`../${f}`), 'utf8'))) if (!names.has(name)) throw new Error(`${f} は Cesium.${name} を使う。scripts/build_cesium.mjs の USED に足す`);
  const { build } = await import('esbuild'), whole = fs.readFileSync(new URL('Cesium.js', from), 'utf8'), version = JSON.parse(fs.readFileSync(at('../node_modules/cesium/package.json'))).version;
  for (const m of Object.keys(USED)) if (!fs.readFileSync(at(`../node_modules/${m}/index.js`), 'utf8').includes(`"${version}"`)) throw new Error(`${m} が CesiumJS ${version} のものではない。Workers/ と版がずれるので、npm ci で入れ直す`);
  // as Cesium's own build does for the file on npm: the checks for developers go out
  const strip = { name: 'strip', setup(b) { b.onLoad({ filter: /[\\/]@cesium[\\/].*\.js$/ }, ({ path }) => ({ contents: fs.readFileSync(path, 'utf8').replace(/\/\/>>includeStart\((['"])debug\1, pragmas\.debug\);?[\s\S]*?\/\/>>includeEnd\((['"])debug\2\);?/g, ''), loader: 'js' })); } };
  await build({ stdin: { contents: Object.entries(USED).map(([m, names]) => `export { ${names.join(', ')} } from '${m}';`).join('') + 'export const VERSION = CESIUM_VERSION;', resolveDir: fileURLToPath(at('../')) }, bundle: true, minify: true, format: 'iife', globalName: 'Cesium', define: { CESIUM_VERSION: JSON.stringify(version) }, banner: { js: whole.slice(0, whole.indexOf('*/') + 2) }, plugins: [strip], outfile: fileURLToPath(to), logLevel: 'error' });
}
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
  for (const [src, to] of [['../node_modules/cesium/Build/Cesium/', 'cesium/'], ['../node_modules/cesium/LICENSE.md', 'cesium/LICENSE.md'], ['../lib/core/', 'lib/core/'], ['../lib/cesium/', 'lib/cesium/']]) fs.cpSync(at(src), new URL(to, tmp), { recursive: true, filter: f => !/Cesium[\\/]index\.c?js$/.test(f) /* two more copies of the whole, 10 MB */ });
  await bundle(new URL('cesium/Cesium.js', tmp));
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
