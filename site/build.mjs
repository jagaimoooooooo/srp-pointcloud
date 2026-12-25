// site/public/format.js and srp-codec.bin come from src/. Run this after every change of src/format.mjs or src/codec.c: npm run build:site
import fs from 'fs';
const at = p => new URL(p, import.meta.url), src = fs.readFileSync(at('../src/format.mjs'), 'utf8');
const names = [...src.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map(m => m[1]), first = /^export const (MAGIC.*?);/m.exec(src)[1]; for (const m of first.matchAll(/(\w+) = /g)) names.push(m[1]);
const out = `// SRP v0.6 draft reader (same code as the converter uses)\nself.SRP = (() => {\n${src.replace(/^export /gm, '')}return { ${[...new Set(names)].sort().join(', ')} };\n})();\n`;
fs.writeFileSync(at('public/format.js'), out); fs.copyFileSync(at('../src/codec.wasm'), at('public/srp-codec.bin')); console.log('site/public/format.js, site/public/srp-codec.bin');
