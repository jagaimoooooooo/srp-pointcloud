import { test } from 'node:test';
import assert from 'node:assert/strict';
import { japanPlane } from '../lib/cesium/japan-plane.mjs';

test('平面直角座標系から経度緯度への換算は、PROJの横メルカトル図法と0.01 mm以内で一致する', () => {
  // proj4 2系の inverse()：+proj=tmerc +k=0.9999 +ellps=GRS80
  for (const [zone, xy, lon, lat] of [
    [1, [90000, -150000], 130.44887438357202, 31.64367679191562],
    [8, [-10200, -114150], 138.3882941638439, 34.970999296263656],
    [9, [-120000, 200000], 138.4707851134545, 37.794494832903304],
    [13, [90000, -150000], 145.3475375066305, 42.644460961415504],
  ]) { const r = japanPlane(zone)(xy); assert.ok(Math.abs(r[0] - lon) < 1e-10 && Math.abs(r[1] - lat) < 1e-10, `${zone}系 ${r}`); }
});

test('無い系の番号はエラーにする', () => { assert.throws(() => japanPlane(0)); assert.throws(() => japanPlane(20)); });
