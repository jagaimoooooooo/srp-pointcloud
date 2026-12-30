import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metricChange } from '../bench/metric-change.mjs';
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
