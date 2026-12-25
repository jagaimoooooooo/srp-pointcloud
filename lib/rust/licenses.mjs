// writes the license texts of everything that ends up in the binary: node licenses.mjs <target> > THIRD-PARTY-LICENSES.txt. Stops if one is missing
import fs from 'fs'; import path from 'path'; import { execFileSync } from 'child_process'; import { fileURLToPath } from 'url';
const cwd = path.dirname(fileURLToPath(import.meta.url)), target = process.argv[2], run = (c, ...a) => execFileSync(c, a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }), out = [];
const texts = (dir, deep) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(f => f.isDirectory() ? deep ? texts(path.join(dir, f.name), false) : [] : /^(licen[sc]e|copying|copyright|notice)/i.test(f.name) && !/\.html$/.test(f.name) ? [path.join(dir, f.name)] : []);
const add = (name, files) => { if (!files.length) throw new Error(name + ': no license text'); for (const f of files) out.push('='.repeat(80), name + '  -  ' + path.basename(f), '='.repeat(80), fs.readFileSync(f, 'utf8').trim(), ''); };
const used = new Set(run('cargo', 'tree', '--locked', '-e', 'normal', '--target', target, '--prefix', 'none', '-f', '{p}').split('\n').map(l => l.split(' ').slice(0, 2).join(' ')));
for (const p of JSON.parse(run('cargo', 'metadata', '--locked', '--format-version', '1')).packages) if (p.source && used.has(`${p.name} v${p.version}`)) add(`${p.name} ${p.version} (${p.license})`, texts(path.dirname(p.manifest_path), true));
add('Rust standard library (MIT OR Apache-2.0)', texts(path.join(run('rustc', '--print', 'sysroot').trim(), 'share/doc/rust/licenses'), false).concat(['MIT.txt', 'Apache-2.0.txt'].map(f => path.join(run('rustc', '--print', 'sysroot').trim(), 'share/doc/rust/licenses', f)).filter(fs.existsSync)));
if (target.endsWith('windows-gnu')) add('MinGW-w64 runtime', ['/usr/share/doc/mingw-w64-common/copyright']);
console.log(out.join('\n'));
