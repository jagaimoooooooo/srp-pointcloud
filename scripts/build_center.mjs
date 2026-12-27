// The file the site shows first: the centre of Shizuoka, 8 LAZ tiles (VIRTUAL SHIZUOKA, CC BY 4.0, 400 MB) from the public bucket -> one viewer/shizuoka-center.srp (559 MB).
// usage: node scripts/build_center.mjs [--laz=folder to keep the LAZ files in]. Needs about 6 GB of disk for a few minutes. Then compare with scripts/demo-data.sha256
import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawnSync } from 'child_process'; import { fileURLToPath } from 'url'; import { build } from './srp.mjs';
// 08ND7783 comes first: its coordinates are in steps of 1 mm, those of the others in steps of 1 cm, and the first file sets the grid. The other way round would round its heights
const TILES = ['7783', '7773', '7774', '7784', '7793', '7794', '8703', '8704'], FROM = 'https://virtual-shizuoka.s3.ap-northeast-1.amazonaws.com/JGD2024/2021/02/LP/Original/08/ND';
const root = fileURLToPath(new URL('..', import.meta.url)), keep = process.argv.find(a => a.startsWith('--laz='))?.slice(6), dir = keep ? path.resolve(keep) : fs.mkdtempSync(path.join(os.tmpdir(), 'srp-center-')); fs.mkdirSync(dir, { recursive: true });
const files = TILES.map(t => path.join(dir, `08ND${t}_org.laz`));
await Promise.all(files.map(async (f, i) => { if (fs.existsSync(f)) return; const r = await fetch(`${FROM}/${TILES[i].slice(0, 2)}/${path.basename(f)}`); if (!r.ok) throw new Error(`${r.url}: HTTP ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(f + '.part', b); fs.renameSync(f + '.part', f); }));
const s = spawnSync(build(root), [files.join(','), path.join(root, 'viewer/shizuoka-center.srp')], { stdio: 'inherit' }); // srp-convert (lib/rust), built here if it is not there yet
if (!keep) fs.rmSync(dir, { recursive: true, force: true }); process.exit(s.status ?? 1);
