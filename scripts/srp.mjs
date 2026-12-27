// runs the converter srp-convert (lib/rust): npm run convert / append / verify / restore. Build it first with npm run setup (needs cargo)
// usage: node scripts/srp.mjs [append|verify|restore] args...   SRP_CONVERT: another build of srp-convert
import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const program = (root = fileURLToPath(new URL('..', import.meta.url))) => process.env.SRP_CONVERT ? path.resolve(process.env.SRP_CONVERT) : path.join(root, 'lib', 'rust', 'target', 'release', 'srp-convert' + (process.platform === 'win32' ? '.exe' : ''));
// builds srp-convert of a checkout if it is not there yet (bench/file.mjs measures other checkouts as well)
export const build = (root, quiet = false) => { const p = program(root); if (process.env.SRP_CONVERT || fs.existsSync(p)) return p; const r = spawnSync('cargo', ['build', '--locked', '--release', '--manifest-path', path.join(root, 'lib', 'rust', 'Cargo.toml')], { stdio: quiet ? 'ignore' : 'inherit' }); if (r.error || r.status !== 0) throw new Error(`srp-convert を作れない（${r.error?.code === 'ENOENT' ? 'cargo が無い。https://rustup.rs から Rust を入れる' : 'cargo build が失敗'}）`); return p; };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = program(); if (!fs.existsSync(p)) { console.error(`${p} が無い。先に npm run setup で作る（Rust の cargo が要る。https://rustup.rs）`); process.exit(1); }
  const r = spawnSync(p, process.argv.slice(2), { stdio: 'inherit' }); process.exit(r.status ?? 1);
}
