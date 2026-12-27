// viewer/cesium/vendor: what viewer/cesium/index.html and viewer/index.html (the comparison) need besides themselves, CesiumJS as distributed on npm and lib/. Not in Git: npm run build:cesium
import fs from 'fs';
const at = p => new URL(p, import.meta.url), out = at('../viewer/cesium/vendor/'); fs.rmSync(out, { recursive: true, force: true });
for (const [from, to] of [['../node_modules/cesium/Build/Cesium/', 'cesium/'], ['../node_modules/cesium/LICENSE.md', 'cesium/LICENSE.md'], ['../lib/core/', 'lib/core/'], ['../lib/cesium/', 'lib/cesium/']]) fs.cpSync(at(from), new URL(to, out), { recursive: true });
console.log('viewer/cesium/vendor');
