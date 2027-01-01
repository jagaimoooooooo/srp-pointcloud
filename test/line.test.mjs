// 比較のページの遅い回線（viewer/line.mjs）。計測する形式のファイルは、回線の設定にかかわらず、ブラウザーのキャッシュから読まない
import test from 'node:test';
import assert from 'node:assert/strict';

const asked = [];
globalThis.window = { fetch: async (url, init) => { asked.push([url, init?.cache]); return new Response(new Uint8Array(8)); } };
const { slowLines } = await import('../viewer/line.mjs');

test('回線の上限や往復の時間を変えても、比べるファイルはキャッシュから読まない', async () => {
  const line = slowLines({ srp: /demo-srp\.bin$/ });
  for (const o of [{ mbps: 0, rtt: 0 }, { mbps: 0, rtt: 5 }, { mbps: 100, rtt: 0 }]) { line.set(o); assert.equal((await (await window.fetch('demo-srp.bin', { headers: { range: 'bytes=0-7' } })).arrayBuffer()).byteLength, 8); }
  await window.fetch('site.css');
  assert.deepEqual(asked, [['demo-srp.bin', 'no-store'], ['demo-srp.bin', 'no-store'], ['demo-srp.bin', 'no-store'], ['site.css', undefined]]);
});
