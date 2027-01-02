import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as SRP from '../lib/core/format.mjs';


test('CRC32は標準の検査値と一致する', () => {
  assert.equal(SRP.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('列の符号化は、幅と方法の全組み合わせで元に戻る', () => {
  const n = 257;
  for (const w of [1, 2, 4, 8]) {
    const col = Uint8Array.from({ length: n * w }, (_, i) => (i * 73 + (i >> 3) * 151) & 255);
    const group = SRP.grouping(Array.from({ length: n }, (_, i) => i * 7 % 5));
    for (const method of [0, 1, 2, 3]) assert.deepEqual(SRP.decodeColumn(SRP.encodeColumn(col, n, w, method, group), n, w, method, group), col, `幅${w} 方法${method}`);
  }
});

test('精密座標は 3*lb ビットずつ、下位ビットから詰めて並ぶ', () => {
  for (const lb of [1, 5, 13]) {
    const v = Array.from({ length: 30 }, (_, i) => (i * 2654435761 >>> 0) % 2 ** lb);
    let bits = 0n;
    v.forEach((x, i) => { bits |= BigInt(x) << BigInt(i * lb); });
    const b = Uint8Array.from({ length: SRP.fineLen(10, 3 * lb) }, (_, i) => Number(bits >> BigInt(8 * i) & 255n));
    assert.deepEqual([...SRP.decodeFine(b, 10, lb)], v, `lb=${lb}`);
  }
});

test('刻みの粗い軸は、セルの中の何番目かだけを書き、下位ビットに戻る', () => {
  for (const lb of [1, 4, 5, 9]) for (const k of [2, 10, 25, 1000]) for (const r of [0, 1, k - 1]) for (const o of [-70003, 0, 12345]) {
    const side = 2 ** lb, g = SRP.coarse(o, lb, k, r);
    for (const cell of [0, 1, 517, 1023]) { // セルの中で k の倍数 + r になる値を、総当たりで並べる
      const all = Array.from({ length: side }, (_, l) => l).filter(l => (o + cell * side + l - r) % k === 0);
      assert.ok(all.length <= 2 ** g.bits, `ビットが足りない lb=${lb} k=${k}`);
      all.forEach((l, i) => assert.equal(SRP.unfold(i, cell, g), l, `lb=${lb} k=${k} r=${r} o=${o}`));
    }
  }
  const grid = [SRP.coarse(-7, 5, 10, 3), SRP.coarse(0, 5, 1, 0), SRP.coarse(99, 5, 25, 23)]; // 2、5、1ビットの軸を続けて詰める
  assert.deepEqual(grid.map(g => g.bits), [2, 5, 1]);
  const stored = [2, 31, 0, 1, 17, 0, 0, 8, 0], cells = [1, 2, 3], pos = Uint32Array.from(cells, c => c | c << 10 | c << 20); let bits = 0, at = 0;
  stored.forEach((x, i) => { bits += x * 2 ** at; at += grid[i % 3].bits; });
  const b = Uint8Array.from({ length: SRP.fineLen(3, 8) }, (_, i) => bits / 2 ** (8 * i) & 255);
  assert.deepEqual([...SRP.decodeFine(b, 3, 5, grid, pos)], stored.map((x, i) => SRP.unfold(x, cells[i / 3 | 0], grid[i % 3])));
});

test('ヘッダーの位置は仕様書どおり', () => {
  const b = new Uint8Array(256), v = new DataView(b.buffer);
  b.set([0x53, 0x52, 0x50, 0x1a, 0, 8, 2]); v.setBigUint64(8, 1000n, true); v.setBigUint64(16, 3n, true);
  v.setFloat64(24, 0.01, true); v.setInt32(72, -5, true); b.set([17, 7, 10, 4], 84); v.setBigUint64(88, 256n, true); v.setBigUint64(104, 4096n, true);
  v.setBigUint64(224, 7000n, true); v.setBigUint64(112, 5000n, true); v.setBigUint64(152, 9000n, true); v.setFloat64(192, 300, true); v.setBigUint64(216, 9000n, true);
  const h = SRP.readHeader(b);
  assert.equal(h.regions.class, undefined); b[5] = 10; assert.equal(SRP.readHeader(b).regions.class, 7000); // 分類の領域は版0.10から
  assert.deepEqual([h.points, h.nodes, h.scale[0], h.root[0], h.rootLog2, h.gridLog2, h.hiBits, h.levels, h.dirOff, h.firstRead, h.regions.core, h.fileLen, h.step0, h.next], [1000, 3, 0.01, -5, 17, 7, 10, 4, 256, 4096, 5000, 9000, 300, 9000]);
});

test('色の下位ビットを分けた版0.10で、元の色に戻り、表示のずれは2まで', () => {
  const color = { from: 'rgb', low: 2 }, old = { from: 'rgb' };
  for (let v = 0; v < 256; v++) {
    for (let k = 0; k < 3; k++) assert.equal(SRP.fullColor(color, v >> 2, (v & 3) << 2 * k | 0x3f & ~(3 << 2 * k), k), v);
    assert.ok(Math.abs(SRP.roughColor(color, v >> 2) - v) <= 2);
    assert.equal(SRP.fullColor(old, v, undefined, 0), v); assert.equal(SRP.roughColor(old, v), v);
  }
});

test('SRPでないファイルと、対応していない版は読まない', () => {
  assert.throws(() => SRP.readHeader(new Uint8Array(256)), /not an SRP file/);
  const b = new Uint8Array(256); b.set([0x53, 0x52, 0x50, 0x1a, 0, 5]);
  assert.throws(() => SRP.readHeader(b), /not supported/);
  b[5] = 6; // 版0.6は同じ段の点からも予測していたので、版0.7以降の復号器では正しく戻らない
  assert.throws(() => SRP.readHeader(b), /not supported/);
  b[5] = 7; // 版0.7は取得順の時刻の文脈が少ない
  assert.throws(() => SRP.readHeader(b), /not supported/);
  b[5] = 12;
  assert.throws(() => SRP.readHeader(b), /not supported/);
});

test('次の部分が今の部分より後ろに無いファイルは読まない', () => { // 同じ所や手前を指すと、読み手が同じ部分を読み続ける
  const b = new Uint8Array(256), v = new DataView(b.buffer), next = n => v.setBigUint64(216, BigInt(n), true);
  b.set([0x53, 0x52, 0x50, 0x1a, 0, 9]); v.setBigUint64(152, 9000n, true);
  for (const [base, n] of [[0, 0], [0, 9000], [9000, 0], [9000, 18000]]) { next(n); assert.equal(SRP.readHeader(b, base).next, n); }
  for (const [base, n] of [[0, 1], [0, 8999], [9000, 9000], [9000, 100]]) { next(n); assert.throws(() => SRP.readHeader(b, base), /next part/); }
  next(0); v.setBigUint64(16, 2250n, true); SRP.readHeader(b); v.setBigUint64(16, 2251n, true); assert.throws(() => SRP.readHeader(b), /as many nodes/); v.setBigUint64(16, 3n, true); // 塊1つに検査値が4バイト
  const h = SRP.readHeader(b), page = (len, raw) => ({ page: { len, raw } }), big = page(1, 8 * 9000 + 2 ** 20); assert.equal(SRP.takePage(h, page(8999, 1)), 1); for (let i = 0; i < 2; i++) assert.throws(() => SRP.takePage(h, big), /larger than the part/); // 2回目も断る
  const g = SRP.readHeader(b); for (let i = 0; i < 2; i++) assert.equal(SRP.takePage(g, big), big.page.raw); assert.throws(() => SRP.takePage(g, page(1, 1)), /larger than the part/); // 同じページは1回だけ数える
  v.setBigUint64(152, 0n, true); next(9000); assert.throws(() => SRP.readHeader(b, 9000), /next part/); // 長さも壊れて、自分を指す
});

test('版0.11のヘッダーは検査値を照合し、知らない機能のうち必須のものだけを断る', () => {
  const b = new Uint8Array(256), v = new DataView(b.buffer), seal = () => v.setUint32(248, SRP.crc32(Uint8Array.from([...b.subarray(0, 216), ...b.subarray(224, 248), ...b.subarray(252)])), true);
  b.set([0x53, 0x52, 0x50, 0x1a, 0, 11]); v.setBigUint64(152, 9000n, true); assert.throws(() => SRP.readHeader(b), /checksum/); seal(); SRP.readHeader(b);
  v.setBigUint64(216, 9008n, true); assert.equal(SRP.readHeader(b).next, 9008); // 追記は検査値を書き直さない
  v.setUint32(244, 1, true); seal(); SRP.readHeader(b); v.setUint32(240, 1, true); seal(); assert.throws(() => SRP.readHeader(b), /newer reader/);
});

test('精密座標は、段ごとに始まる版0.11も、ひと続きの版0.10も同じ値に戻る', () => {
  const count = [3, 1, 2], lb = 3, val = Uint32Array.from({ length: 18 }, (_, i) => i * 5 % 8), nd = { fine: 100, count, bit: 9 }, pos = new Uint32Array(6), pack = a => { const o = new Uint8Array(SRP.fineLen(a.length, lb)); a.forEach((x, i) => { for (let k = 0; k < lb; k++) o[i * lb + k >> 3] |= (x >> k & 1) << (i * lb + k & 7); }); return o; };
  const whole = new Uint8Array(200); whole.set(pack(val), 100); const u32 = x => new Uint8Array(Uint32Array.of(x).buffer), steps = new Uint8Array(200); let at = 100, n = 0;
  for (const c of count) { const b = pack(val.slice(3 * n, 3 * (n += c))); steps.set(b, at); steps.set(u32(SRP.crc32(b)), at += b.length); at += 4; }
  for (const [checked, f] of [[false, whole], [true, steps]]) assert.deepEqual(SRP.readLow({ checked }, f, { ...nd, lb, grid: null }, pos), val);
  assert.throws(() => SRP.readLow({ checked: true }, steps.subarray(0, 100), { ...nd, lb, grid: null }, pos), /incomplete copy/);
  steps[105] ^= 1; assert.throws(() => SRP.readLow({ checked: true }, steps, { ...nd, lb, grid: null }, pos), /checksum/);
});

test('WebAssemblyの復号器を初期化できる', async () => {
  const K = await SRP.createCodec(await readFile(new URL('../lib/core/codec.wasm', import.meta.url)));
  assert.equal(typeof K.decode, 'function');
});

test('時刻の並びに同じ点が2回出たら、そこで止める', async () => { // 前は塊の表の外を読み書きした
  const K = await SRP.createCodec(await readFile(new URL('../lib/core/codec.wasm', import.meta.url))), freq = new Uint16Array(102 * 64);
  for (let c = 0; c < 102; c++) freq[c * 64 + 63] = 2048; // どの文脈でも記号63だけ：点の番号が生のビットで入る
  K.setModel(new Uint16Array(SRP.MODEL / 2), freq); const b = new Uint8Array(4096), pos = new Uint32Array(100).fill(0);
  assert.equal(K.path(b, { ax: 2 }, pos, 0, 0, 0).order.length, 1); // 番号0が続く
});

test('同じ場所に65,536点より多くても、近い順の番号から点が分かる', async () => {
  const K = await SRP.createCodec(await readFile(new URL('../lib/core/codec.wasm', import.meta.url))), freq = new Uint16Array(102 * 64);
  for (let c = 0; c < 102; c++) freq[c * 64 + (c < 18 ? 14 : 1)] = 2048; // 番号はいつも12（記号14）、時刻は前と同じ
  K.setModel(new Uint16Array(SRP.MODEL / 2), freq);
  assert.deepEqual([...K.path(new Uint8Array(4096), { ax: 2 }, new Uint32Array(65540), 0, 0, 0, 14).order.subarray(0, 3)], [12, 13, 14]); // 距離が同じなら前の点から。残りの先頭から12番目
});

test('壊れた塊のキーは decB の前に止める', async () => {
  const K = await SRP.createCodec(await readFile(new URL('../lib/core/codec.wasm', import.meta.url)));
  const [gaps, keys] = K.plan(K.start, 16, 16);
  const fit = (cub, q, g, k) => { K.u32(gaps, g.length).set(g); K.u32(keys, k.length).set(k); return K.keysFit(cub, q, k.length, gaps, keys); };
  assert.equal(fit(0, 0, [], [0, 5, 5, 2 ** 20 - 1]), true);
  assert.equal(fit(1, 0, [], [0, 2 ** 30 - 1]), true);
  assert.equal(fit(0, 0, [], [0, 2 ** 20]), false, '平らな塊の外');
  assert.equal(fit(1, 0, [], [0, 2 ** 30]), false, '立方体の塊の外');
  assert.equal(fit(0, 0, [], [5, 4]), false, '順番が逆');
  assert.equal(fit(0, 2, [1, 0, 1], [3, 9]), true);
  assert.equal(fit(0, 2, [1, 2, 1], [3, 9]), false, '隙間の数の合計が点数と違う');
});
