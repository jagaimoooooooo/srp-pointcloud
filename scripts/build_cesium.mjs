// viewer/cesium/vendor: what viewer/cesium/index.html needs besides itself, CesiumJS as distributed on npm and lib/. Not in Git: npm run build:cesium
import fs from 'fs';
// --optional (npm run site, npm start): without CesiumJS installed, leave vendor/ as it is and go on, so the server still starts (#108)
const at = p => new URL(p, import.meta.url), out = at('../viewer/cesium/vendor/'), tmp = at('../viewer/cesium/vendor.tmp/'), from = at('../node_modules/cesium/Build/Cesium/');
if (!fs.existsSync(from)) { const say = 'node_modules/cesium がない（npm ci で入る）。viewer/cesium/vendor/ は作り直さない'; if (process.argv.includes('--optional')) { console.warn(say); process.exit(0); } console.error(say); process.exit(1); }
// build beside it, then swap: a copy that fails half way leaves the old vendor/ in place
fs.rmSync(tmp, { recursive: true, force: true });
for (const [src, to] of [['../node_modules/cesium/Build/Cesium/', 'cesium/'], ['../node_modules/cesium/LICENSE.md', 'cesium/LICENSE.md'], ['../lib/core/', 'lib/core/'], ['../lib/cesium/', 'lib/cesium/']]) fs.cpSync(at(src), new URL(to, tmp), { recursive: true });
fs.rmSync(out, { recursive: true, force: true }); fs.renameSync(tmp, out);
console.log('viewer/cesium/vendor');
