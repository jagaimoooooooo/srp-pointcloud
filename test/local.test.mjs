import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lasHeader, inDegrees, zoneOf, coresFor, extent, decimals } from '../viewer/local.mjs';

test('平面直角座標系の番号を、EPSG番号とWKTから読む', () => {
  for (const [info, zone] of [
    [{ epsg: 6676 }, 8], [{ epsg: 2443 }, 1], [{ epsg: 6687 }, 19], [{ epsg: 10170 }, 9], [{ epsg: 10175 }, 0], [{ epsg: 32654 }, 0], [{}, 0], [{ wkt: null }, 0],
    [{ wkt: 'PROJCS["JGD2011 / Japan Plane Rectangular CS VIII",GEOGCS["JGD2011",DATUM["Japanese_Geodetic_Datum_2011"]],AUTHORITY["EPSG","6676"]]' }, 8],
    [{ wkt: 'COMPD_CS["JGD2011 / Japan Plane Rectangular CS XIX + JGD2011 (vertical) height",PROJCS["JGD2011 / Japan Plane Rectangular CS XIX"]]' }, 19],
    [{ wkt: 'PROJCS["JGD_2011_Japan_Zone_12",GEOGCS["GCS_JGD_2011"]]' }, 12],
    [{ wkt: 'PROJCS["JGD2011 / UTM zone 54N",GEOGCS["JGD2011"]]' }, 0], // not a plane
    [{ wkt: 'PROJCS["Tokyo / Japan Plane Rectangular CS IX",GEOGCS["Tokyo"]]' }, 0], // the old datum: 400 m off
  ]) assert.equal(zoneOf(info), zone, JSON.stringify(info));
});

test('LASのヘッダーから、点の数、刻み、範囲を読む。ほかのファイルは null', async () => {
  const b = new DataView(new ArrayBuffer(375)); new Uint8Array(b.buffer).set([0x4c, 0x41, 0x53, 0x46]); b.setUint8(25, 4); b.setUint16(105, 36, true); b.setUint32(107, 7, true); b.setBigUint64(247, 5000000000n, true); [.01, .02, .03].forEach((v, a) => b.setFloat64(131 + 8 * a, v, true)); [9, 1, 8, 2, 7, 3].forEach((v, i) => b.setFloat64(179 + 8 * i, v, true));
  assert.deepEqual(await lasHeader(new Blob([b.buffer])), { count: 5e9, length: 36, scale: [.01, .02, .03], max: [9, 8, 7], min: [1, 2, 3] }); b.setUint8(25, 2); assert.equal((await lasHeader(new Blob([b.buffer]))).count, 7);
  assert.equal(await lasHeader(new Blob(['LASF'])), null); assert.equal(await lasHeader(new Blob([new Uint8Array(400)])), null);
});

test('経緯度の座標を見分ける。原点の近くのメートルの座標とは間違えない', () => {
  assert.ok(inDegrees({ scale: [1e-7, 1e-7, .01], min: [138.3, 34.9, 0], max: [138.4, 35, 90] })); assert.ok(!inDegrees({ scale: [.001, .001, .001], min: [0, 0, 0], max: [5, 5, 3] }));
  assert.ok(!inDegrees({ scale: [1e-5, 1e-5, 1e-5], min: [0, 0, 0], max: [20, 12, 3] })); assert.ok(!inDegrees({ scale: [1e-6, 1e-6, 1e-6], min: [-.4, -.4, 0], max: [.4, .4, 1] })); // a room, an object
});

test('コアの数は、点の数と端末のメモリで減らし、1を下回らない', () => {
  assert.equal(coresFor(7.6e6, { cores: 16, gigabytes: 8 }), 8); assert.equal(coresFor(7.6e6, { cores: 4, gigabytes: 8 }), 4); assert.equal(coresFor(1e8, { cores: 8, gigabytes: 4 }), 2); assert.equal(coresFor(1e9, { cores: 8, gigabytes: 1 }), 1);
});

test('遠くに外れた1点は、見る範囲に入れない', () => { const xyz = new Float32Array(300).map((_, i) => i % 100); xyz[0] = 1e7; const [[a, b]] = extent(xyz); assert.ok(a >= 0 && b < 100); });

test('座標を、刻みとずらしを丸めない桁数で出す', () => { assert.deepEqual([[.001, 0], [.01, -10000], [.0025, 0], [.25, 0], [1, 0], [1e-7, 138], [.01, .125]].map(v => decimals(...v)), [3, 2, 4, 2, 0, 7, 3]); });
