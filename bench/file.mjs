// measures the file metrics of docs/metrics.md for one checkout: converts the Shizuoka tile with that checkout's converter, 3 times, and prints one JSON line (medians).
// usage: node bench/file.mjs [--root=dir] [--laz=file.laz] [--runs=3] [--out=file.jsonl]
//   --root  the checkout whose converter is used (default: this one): srp-convert (lib/rust, built there if needed), or lib/node/convert.mjs in checkouts from before #65. For "before", see bench/run.mjs --base
import { spawnSync } from 'node:child_process'; import { createHash } from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), opt = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => { const [k, ...v] = a.slice(2).split('='); return [k, v.length ? v.join('=') : true]; }));
const root = path.resolve(opt.root || path.join(here, '..')), laz = path.resolve(opt.laz || path.join(here, '..', '..', 'srp-data', 'shizuoka', '08ND8704_org.laz')), runs = +(opt.runs || 3);
if (!fs.existsSync(laz)) { console.error(`no ${laz}: give --laz=08ND8704_org.laz (公開LAZ、静岡県 VIRTUAL SHIZUOKA)`); process.exit(1); }
// points in the LAZ header: LAS 1.4 keeps a 64-bit count at 247, older ones a 32-bit count at 107
const h = Buffer.alloc(255), fd = fs.openSync(laz, 'r'); fs.readSync(fd, h, 0, 255, 0); fs.closeSync(fd);
const points = h[25] >= 4 && h.readBigUInt64LE(247) ? Number(h.readBigUInt64LE(247)) : h.readUInt32LE(107);
// the converter of that checkout: Node.js before #65, srp-convert after (never SRP_CONVERT: both sides would use the same program)
const old = fs.existsSync(path.join(root, 'lib', 'node', 'convert.mjs')), exe = path.join(root, 'lib', 'rust', 'target', 'release', 'srp-convert' + (process.platform === 'win32' ? '.exe' : ''));
if (!old && !fs.existsSync(exe)) { const b = spawnSync('cargo', ['build', '--locked', '--release', '--manifest-path', path.join(root, 'lib', 'rust', 'Cargo.toml')], { stdio: 'inherit' }); if (b.error || b.status !== 0) { console.error('srp-convert を作れない（Rust の cargo が要る）'); process.exit(1); } }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srp-metrics-')), out = path.join(tmp, 'out.srp'), peak = path.join(tmp, 'peak.mjs'), peakFile = path.join(tmp, 'peak.txt');
fs.writeFileSync(peak, `import fs from 'node:fs'; process.on('exit', () => fs.writeFileSync(${JSON.stringify(peakFile)}, String(process.resourceUsage().maxRSS)));`);
// read the LAZ once untimed: the side measured first would otherwise pay for the cold disk cache (35 s against 15 s for the same code, 2026-12-26)
fs.readFileSync(laz);
const med = a => [...a].sort((x, y) => x - y)[a.length >> 1], sec = [], mem = []; let bytes = 0, sha = '';
try {
  for (let i = 0; i < runs; i++) {
    fs.rmSync(out, { force: true }); fs.rmSync(peakFile, { force: true }); // a run that dies must not leave the last run's output to be read
    const t = performance.now(), r = old ? spawnSync(process.execPath, ['--max-old-space-size=6000', '--import', 'file://' + peak.replaceAll('\\', '/'), path.join(root, 'lib', 'node', 'convert.mjs'), laz, out], { cwd: root, encoding: 'utf8' }) : spawnSync(exe, [laz, out], { cwd: root, encoding: 'utf8', env: { ...process.env, SRP_PEAK: peakFile } });
    if (r.error || r.signal || r.status !== 0) { console.error(r.stdout, r.stderr); throw new Error(`convert failed: ${r.error || r.signal || 'exit ' + r.status}`); }
    sec.push((performance.now() - t) / 1000); mem.push(+fs.readFileSync(peakFile, 'utf8') / 1024); // Node.js: maxRSS in KiB; srp-convert writes the same
    const b = fs.readFileSync(out), s = createHash('sha256').update(b).digest('hex');
    if (sha && s !== sha) throw new Error('出力が実行ごとに違う'); bytes = b.length; sha = s;
  }
  // lossless: verify passes and every point of the LAZ is there (the stored CRCs alone would not see points that were never written)
  const v = spawnSync(process.execPath, ['--max-old-space-size=6000', path.join(root, 'lib', 'node', 'verify.mjs'), out], { cwd: root, encoding: 'utf8' });
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  const line = JSON.stringify({ kind: 'file', commit, date: new Date().toISOString().slice(0, 10), laz: path.basename(laz), points, runs, bytes, bpp: +(bytes / points).toFixed(4), sec: +med(sec).toFixed(2), mem: Math.round(med(mem)), lossless: v.status === 0 && +(/^(\d+) points in/m.exec(v.stdout || '') || [])[1] === points, sha256: sha });
  console.log(line); if (opt.out) fs.appendFileSync(opt.out, line + '\n');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
