// an index page whose reading fails at the end adds no node; read again, it gives the same nodes as a clean read (#277). usage: node test/reread.mjs file.srp (with index pages)
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as F from '../lib/core/format.mjs';
const f = fs.readFileSync(process.argv[2]), unzip = b => zlib.inflateRawSync(b);
function load(hurt) {
  const h = F.readHeader(f.subarray(0, F.HEADER), 0); F.readDirectory(h, unzip(f.subarray(h.dirOff, h.dirOff + h.dirLen))); let failed = 0;
  const walk = nd => {
    if (nd.page) {
      const p = nd.page, page = unzip(f.subarray(p.off, p.off + p.len));
      if (hurt) {
        const bad = Uint8Array.from(page), dv = new DataView(bad.buffer); dv.setUint32(4, dv.getUint32(4, true) + 1, true); // one node more than the page has
        const before = [h.known.length, nd.kids.length]; let said = '';
        try { F.readPage(h, nd.tree, nd, bad); } catch (e) { said = e.message; }
        if (!said || h.known.length !== before[0] || nd.kids.length !== before[1] || nd.page !== p) throw new Error(`a failed page left something behind: ${said}`);
        failed++;
      }
      F.readPage(h, nd.tree, nd, page);
    }
    nd.kids.forEach(walk);
  };
  h.trees.forEach(t => walk(t[0]));
  return { failed, all: h.known.map(nd => [nd.id, nd.d, nd.x, nd.y, nd.z, nd.n, nd.kids.map(k => k.id).join()].join(' ')) };
}
const clean = load(false), again = load(true), same = clean.all.join('\n') === again.all.join('\n');
console.log(`${again.failed} pages failed once, ${again.all.length} nodes, ${same ? 'the same as' : 'not the same as'} a clean read`); process.exitCode = again.failed && same ? 0 : 1;
