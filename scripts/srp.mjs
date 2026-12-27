// runs the converter srp-convert (lib/rust): npm run convert / append / verify / restore. Needs Rust's cargo and a C compiler (npm run build:convert)
// usage: node scripts/srp.mjs [append|verify|restore] args...   SRP_CONVERT: another build of srp-convert, used as it is
import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('..', import.meta.url)), exe = 'srp-convert' + (process.platform === 'win32' ? '.exe' : '');
// the build lives in lib/rust/target of the checkout, whatever CARGO_TARGET_DIR says
export const program = (root = here, env = true) => env && process.env.SRP_CONVERT ? path.resolve(process.env.SRP_CONVERT) : path.join(root, 'lib', 'rust', 'target', 'release', exe);
// builds srp-convert of a checkout, or brings it up to date after a change (cargo does nothing when it is current). Without cargo, a build that is there is used
export const build = (root = here, { quiet = false, env = true } = {}) => {
  const p = program(root, env); if (env && process.env.SRP_CONVERT) return p;
  const r = spawnSync('cargo', ['build', '--locked', '--release', '--quiet', '--manifest-path', path.join(root, 'lib', 'rust', 'Cargo.toml'), '--target-dir', path.join(root, 'lib', 'rust', 'target')], { stdio: quiet ? 'ignore' : 'inherit' });
  if (r.error?.code === 'ENOENT' && fs.existsSync(p)) return p;
  if (r.error || r.status !== 0) throw new Error(`srp-convert を作れない（${r.error?.code === 'ENOENT' ? 'Rust の cargo が無い。https://rustup.rs から入れて、npm run build:convert' : 'cargo build が失敗'}）`);
  return p;
};
const main = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (main) {
  let p; try { p = build(); } catch (e) { console.error(e.message); process.exit(1); }
  const r = spawnSync(p, process.argv.slice(2), { stdio: 'inherit' }); process.exit(r.status ?? 1);
}
