import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = p => fileURLToPath(new URL('../format/' + p, import.meta.url));

test('ビューワー用と変換ツール用で、形式のコードと復号器が同じ', () => {
  const tool = readFileSync(at('tools/format.mjs'), 'utf8').replace(/^export /gm, '').trim();
  assert.ok(readFileSync(at('format.js'), 'utf8').replace(/\r/g, '').includes(tool.replace(/\r/g, '')));
  assert.ok(readFileSync(at('srp-codec.bin')).equals(readFileSync(at('tools/codec.wasm'))));
});

// LAS 1.2、点形式3の小さな点群。座標はあえて刻みの粗くない整数を使う
function las(n) {
  const RL = 34, b = Buffer.alloc(227 + n * RL); let s = 1; const rnd = m => (s = Math.imul(s, 1103515245) + 12345 >>> 0) % m;
  b.write('LASF', 0); b[24] = 1; b[25] = 2; b.writeUInt16LE(227, 94); b.writeUInt32LE(227, 96); b[104] = 3; b.writeUInt16LE(RL, 105); b.writeUInt32LE(n, 107);
  for (let a = 0; a < 3; a++) { b.writeDoubleLE(0.001, 131 + 8 * a); b.writeDoubleLE(1000 * a, 155 + 8 * a); }
  for (let i = 0; i < n; i++) { const o = 227 + i * RL, x = rnd(200003) - 100000, y = rnd(150001);
    b.writeInt32LE(x, o); b.writeInt32LE(y, o + 4); b.writeInt32LE(Math.round(3000 * Math.sin(x / 9000)) + rnd(50), o + 8);
    b.writeUInt16LE(rnd(4000), o + 12); b[o + 14] = 0x09; b[o + 15] = rnd(3) + 1; b[o + 16] = rnd(20); b[o + 17] = rnd(2); b.writeUInt16LE(1 + (i >> 11), o + 18); b.writeDoubleLE(1000 + i * 0.00001, o + 20);
    for (let k = 0; k < 3; k++) b.writeUInt16LE(rnd(65536), o + 28 + 2 * k); }
  return b;
}
const records = b => { const from = b.readUInt32LE(96), rl = b.readUInt16LE(105), r = []; for (let o = from; o < from + rl * b.readUInt32LE(107); o += rl) r.push(b.toString('hex', o, o + rl)); return r.sort(); };

test('LASを変換・検査・復元すると、全点の全バイトが元に戻る', { skip: !existsSync(at('tools/node_modules')) && 'format/tools で npm install を実行すると試験できます' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'srp-')), p = f => join(dir, f), run = (tool, ...a) => execFileSync(process.execPath, [at('tools/' + tool), ...a], { encoding: 'utf8' });
  try {
    const src = las(6000); writeFileSync(p('a.las'), src);
    run('convert.mjs', p('a.las'), p('a.srp'), '--threads=1');
    assert.match(run('verify.mjs', p('a.srp')), /all records identical/);
    run('restore.mjs', p('a.srp'), p('b.las'));
    assert.deepEqual(records(readFileSync(p('b.las'))), records(src));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
