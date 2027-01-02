// viewer/convert/: the converter (lib/rust) as WebAssembly, for viewer/open.html. Not in Git: npm run build:wasm
// needs: rustup target add wasm32-wasip1, and pip install ziglang (requirements-dev.txt), which brings a C compiler and a WASI libc
import fs from 'fs'; import path from 'path'; import { spawnSync } from 'child_process'; import { fileURLToPath } from 'url';
const self = fileURLToPath(import.meta.url), root = path.dirname(path.dirname(self)), run = (cmd, args, more) => { const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, ...more }); if (r.status !== 0) { console.error(`${cmd} ${args.join(' ')}: ${r.error?.message ?? 'exit ' + r.status}`); process.exit(r.status || 1); } return r.stdout; };
const [tool, ...args] = process.argv.slice(2);
// called back by cargo as the compiler, with ZIG set below: it names the target wasm32-wasip1, which zig calls wasm32-wasi
if (tool === 'cc') run(process.env.ZIG, ['cc', '-target', 'wasm32-wasi', ...args.filter(a => !a.startsWith('--target='))], { cwd: process.cwd() });
else if (tool === 'ar') run(process.env.ZIG, ['ar', ...args], { cwd: process.cwd() });
else {
  const out = path.join(root, 'viewer/convert'), wasm = path.join(root, 'lib/rust/wasm'), me = t => `${process.execPath} ${self} ${t}`, piped = { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 28 };
  const zig = run(process.execPath, ['scripts/py.mjs', '-c', 'import os, ziglang; print(os.path.dirname(ziglang.__file__))'], piped).toString().trim();
  run('sh', ['lib/rust/wasm/build.sh'], { env: { ...process.env, ZIG: path.join(zig, process.platform === 'win32' ? 'zig.exe' : 'zig'), CC_wasm32_wasip1: me('cc'), AR_wasm32_wasip1: me('ar') } });
  const licenses = run(process.execPath, ['lib/rust/licenses.mjs', 'wasm32-wasip1'], piped), libc = path.join(zig, 'lib/libc/wasi');
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
  for (const f of ['convert-web.mjs', 'crew.mjs', 'files-web.mjs', 'temp.mjs', 'wasi.mjs', 'worker.mjs', 'srp-convert.wasm']) fs.copyFileSync(path.join(wasm, f), path.join(out, f));
  fs.writeFileSync(path.join(out, 'THIRD-PARTY-LICENSES.txt'), [licenses, ...['LICENSE', 'LICENSE-MIT', 'LICENSE-APACHE-LLVM'].map(f => `${'='.repeat(80)}\nwasi-libc  -  ${f}\n${'='.repeat(80)}\n${fs.readFileSync(path.join(libc, f), 'utf8')}`)].join('\n'));
  console.log(`viewer/convert (${fs.statSync(path.join(out, 'srp-convert.wasm')).size} bytes)`);
}
