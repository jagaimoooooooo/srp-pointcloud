// 公開サイトを site/ に組み立てる。
// 使い方: node scripts/build-site.mjs [点群.srp]
//   引数の .srp（省略時は engine/demo-srp.bin）をデモの点群として入れる。別の点群に差し替えるときもこれだけでよい。
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), site = root + 'site/', sample = process.argv[2] ?? root + 'engine/demo-srp.bin';
if (!existsSync(sample)) { console.error(`点群がありません: ${sample}\n作り方は docs/pages.md を見てください。`); process.exit(1); }
if (statSync(sample).size > 100e6) { console.error('GitHubは1ファイル100 MBまでです。範囲を絞るか、別の配信先を使ってください。'); process.exit(1); }
rmSync(site, { recursive: true, force: true });
mkdirSync(site + 'format', { recursive: true });
cpSync(root + 'engine', site + 'engine', { recursive: true, filter: p => !/(demo|tiles)-[^/\\]*\.(bin|json)$/.test(p) });
for (const f of ['format.js', 'srp-codec.bin']) copyFileSync(root + 'format/' + f, site + 'format/' + f);
copyFileSync(sample, site + 'engine/demo-srp.bin');
writeFileSync(site + '.nojekyll', '');
writeFileSync(site + 'index.html', '<!DOCTYPE html><meta charset="utf-8"><title>SRP 点群形式</title><meta http-equiv="refresh" content="0;url=engine/"><a href="engine/">SRP 点群形式</a>\n');
console.log('site/ を作りました');
