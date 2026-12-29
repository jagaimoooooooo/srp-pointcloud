// viewer/format.js and viewer/srp-codec.bin come from lib/core/. Run this after every change of lib/core/format.mjs or lib/core/codec.c: npm run build:site
import fs from 'fs';
const at = p => new URL(p, import.meta.url), src = fs.readFileSync(at('../lib/core/format.mjs'), 'utf8');
const names = [...src.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map(m => m[1]), first = /^export const (MAGIC.*?);/m.exec(src)[1]; for (const m of first.matchAll(/(\w+) = /g)) names.push(m[1]);
const out = `// SRP v0.8 to v0.10 draft reader (same code as the converter uses)\nself.SRP = (() => {\n${src.replace(/^export /gm, '')}return { ${[...new Set(names)].sort().join(', ')} };\n})();\n`;
fs.writeFileSync(at('../viewer/format.js'), out); fs.copyFileSync(at('../lib/core/codec.wasm'), at('../viewer/srp-codec.bin')); console.log('viewer/format.js, viewer/srp-codec.bin');
