import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metricChange } from '../bench/metric-change.mjs';
import * as Cesium from 'cesium';
import { SrpSource, japanPlane } from '../lib/cesium/srp-cesium.mjs';
import { fineShare, trackFine } from '../viewer/cesium/measure.mjs';

const event = () => { const listeners = new Set(); return { addEventListener: f => listeners.add(f), removeEventListener: f => listeners.delete(f), raise: value => listeners.forEach(f => f(value)) }; };

test('fineShare counts only points whose rough error exceeds one pixel', () => {
  assert.equal(fineShare([{ points: 100, roughPx: 1, exact: true }, { points: 3, roughPx: 2, exact: true }, { points: 1, roughPx: 2, exact: false }]), .75);
  assert.equal(fineShare([{ points: 2, roughPx: 1, exact: false }]), null);
});

test('ratio changes from zero use percentage points for benchmark decisions', () => {
  assert.deepEqual(metricChange(0, .02, true), { value: 2, unit: 'ポイント' });
  assert.deepEqual(metricChange(0, .04, true), { value: 4, unit: 'ポイント' });
  assert.equal(metricChange(0, .09).value, Infinity); // jank: any rise from zero is worse, however few points
  const change = metricChange(.5, .515, true);
  assert.equal(change.unit, '%');
  assert.equal(change.value.toFixed(1), '3.0');
});

test('trackFine averages visible exact points over eligible points', () => {
  const tileVisible = event(), postRender = event(), viewer = { scene: { frameState: {}, postRender } }, tileset = { tileVisible };
  const source = { exact: false, parts: [{ scale: [1, 1, 1], known: [{ id: 0, lb: 2, kids: [1], seg: [0] }, { id: 1, lb: 2, kids: [], seg: [0] }] }] };
  const tile = (id, pointsLength) => ({ content: { url: `0/${id}/0.glb`, pointsLength }, geometricError: 1, getScreenSpaceError: () => 2 });
  const stop = trackFine(viewer, tileset, source);
  tileVisible.raise(tile(0, 3)); tileVisible.raise(tile(1, 1)); tileVisible.raise({ ...tile(0, 1), content: { url: '0/0/all.glb', pointsLength: 1 } }); postRender.raise();
  assert.equal(stop(), .2);
});

test('frames that follow from one series keep the places, also where the geoid has a kink (#246)', () => {
  const plane = japanPlane(8), run = (scale, geoid, bend = null, rim = 1, smooth = false) => { // bend: longitude of a kink; a cube that it crosses has no good series in any case
    const known = [], H = { rootLog2: 17, root: [0, 0, 0], scale: [scale, scale, .01], offset: [-9000, -117000, 0] }, s = new SrpSource(); let calls = 0;
    Object.assign(s, { Cesium, project: p => { calls++; return plane(p); }, geoid, smooth }); s.toWorld = Cesium.Transforms.eastNorthUpToFixedFrame(s.place(H, 65536, 65536, 0)); s.toLocal = Cesium.Matrix4.inverseTransformation(s.toWorld, new Cesium.Matrix4());
    const grow = (parent, d, x, y) => { const nd = { d, x, y, z: 0, parent, mask: d < 5 ? 15 : 0 }; known.push(nd); if (d < 5) for (let k = 0; k < 4; k++) grow(nd, d + 1, 2 * x + (k & 1), 2 * y + (k >> 1)); }; grow(null, 0, 0, 0);
    calls = 0; for (const nd of known.toReversed()) s.frame(H, nd); const used = calls; let worst = 0; // from the leaves up: a page of the index can ask in any order
    for (const nd of known) { if (nd.d < 2) continue; /* cubes of 13 and 26 km in `wide`: even their own series is centimetres off at the corners */ const { o, h, mid, J, Q } = nd.A; const east = [-1, 1].flatMap(x => [-1, 1].map(y => plane([(o[0] + h + x * h) * scale - 9000, (o[1] + h + y * h) * scale - 117000])[0])); if (Math.min(...east) < bend && Math.max(...east) > bend) continue; for (const [x, y, z] of [[0, 0, 0], [1, 1, 1], [-1, 1, -1], [.3, -.8, .7]].map(q => q.map(v => v * rim))) { const p = s.local(H, o[0] + h + x * h, o[1] + h + y * h, o[2] + h + z * h), c = [x * h, y * h, z * h], q = [c[0] ** 2, c[1] ** 2, c[2] ** 2, c[0] * c[1], c[0] * c[2], c[1] * c[2]];
      worst = Math.max(worst, Math.hypot(...p.map((v, i) => v - mid[i] - c.reduce((t, u, a) => t + u * J[a][i], 0) - (Q ? q.reduce((t, u, k) => t + u * Q[k][i], 0) : 0)))); } }
    return { used, worst, root: known[0].A.bend, nodes: known.length }; };
  const hill = plane([-9000 + 983, -117000 + 983]), far = plane([-9000 + 6.5536, -117000 + 6.5536]), local = run(.01, (lon, lat) => 37 + .05 * Math.max(0, 1 - Math.hypot(lon - hill[0], lat - hill[1]) / .001), null, 0); // a correction of 5 cm between the places where the series is tried
  const flat = run(.01, () => 37), kink = run(.01, lon => 37 + 5 * Math.abs(lon - 138.407), 138.407), wide = run(.2, () => 37), plain = run(.01, () => 37, null, 1, plane.smooth), small = run(.0001, (lon, lat) => Math.hypot(lon - far[0], lat - far[1]) < 7.5e-5 ? 37 : NaN, null, 0);
  assert.equal(flat.nodes, 1365); assert.ok(flat.used < 1365 * 1.1, `${flat.used} projections`); assert.ok(flat.worst < 1e-3, `${flat.worst} m`);
  assert.ok(kink.used > flat.used && kink.used < 1365 * 4, `${kink.used} projections`); assert.ok(kink.worst < 1e-3, `${kink.worst} m`);
  assert.ok(local.worst < 2e-4, `${local.worst} m`); assert.ok(Number.isFinite(small.root), 'the corners of a small file need not have a height');
  assert.ok(plain.used < 60, `${plain.used} projections`); assert.ok(plain.worst < 1e-3, `${plain.worst} m`);
  assert.ok(wide.used < 1365 * 3, `${wide.used} projections`); assert.ok(wide.worst < 1e-3, `${wide.worst} m`);
});
