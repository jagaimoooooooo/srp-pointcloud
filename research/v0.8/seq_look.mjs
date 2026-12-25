// in time order within a node, how do the time gaps look, and would several interleaved sequences (LASzip GPS time 1.4: up to 4) explain the big gaps?
// usage: node seq_look.mjs <repo> file.srp
const [, , repo, file] = process.argv, R = repo.replace(/\\/g, '/'), { open, records } = await import(`file:///${R}/lib/node/tools.mjs`);
const p = (await open(file))[0], RL = p.h.info.recordLength, F = p.h.info.fields, g = F.find(f => f.name === 'gps'); console.log('fields', F.map(f => `${f.name}@${f.offset}/${f.size ?? f.bytes ?? ''}:${f.region}`).join(' ')); console.log('time', p.h.info.time, 'record', RL);
const lsb = t => 2 ** (Math.floor(Math.log2(Math.abs(t))) - 52);
let tot = 0, big = 0, bigCh = 0, chanCount = [0, 0, 0, 0], seqHit = [0, 0, 0, 0, 0], N = 0; const P = 1.217e-6;
const picks = p.nodes.filter(nd => nd.n > 3000).slice(0, 60);
for (const nd of picks) { const { rec } = await records(p, nd), n = nd.n, ix = Array.from({ length: n }, (_, j) => j), t = j => rec.readDoubleLE(j * RL + g.offset), ch = j => rec[j * RL + 15] >> 4 & 3; ix.sort((a, b) => t(a) - t(b));
  const last = []; // sequences: last time of each, most recent first
  for (let q = 0; q < n; q++) { const j = ix[q], tj = t(j); chanCount[ch(j)]++; N++; if (q) { const d = tj - t(ix[q - 1]); tot++; if (d > 3 * P) { big++; if (ch(j) !== ch(ix[q - 1])) bigCh++; } }
    // which of 4 sequences continues within 3 pulses?
    let hit = 4; for (let s = 0; s < last.length; s++) { const d = tj - last[s]; if (d >= 0 && d < 3 * P) { hit = s; break; } } seqHit[hit]++; if (hit < 4) last.splice(hit, 1); last.unshift(tj); if (last.length > 4) last.pop(); }
}
console.log({ points: N, bigGapShare: +(big / tot).toFixed(3), bigGapWithChannelChange: +(bigCh / Math.max(1, big)).toFixed(3), channels: chanCount });
console.log('continues sequence 0..3 within 3 pulses, else new:', seqHit.map(v => +(v / N).toFixed(3)));
// sample of one node: first 40 gaps in pulses with channel
{ const nd = picks[0], { rec } = await records(p, nd), ix = Array.from({ length: nd.n }, (_, j) => j), t = j => rec.readDoubleLE(j * RL + g.offset); ix.sort((a, b) => t(a) - t(b)); const s = []; for (let q = 1; q < 60; q++) { const a = ix[q - 1], b = ix[q]; s.push(`${((t(b) - t(a)) / P).toFixed(2)}c${rec[b * RL + 15] >> 4 & 3}`); } console.log('gaps in 1.217us pulses (c=channel):', s.join(' ')); }
