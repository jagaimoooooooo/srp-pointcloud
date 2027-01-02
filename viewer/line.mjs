// A slow line for each format of compare.html, made in the page: every request waits for the round trip, and the bytes of one format share one rate, whatever the other formats read.
// The bytes still come over the real line first, so nothing gets faster than it is.
const real = window.fetch.bind(window), now = () => performance.now(), until = t => new Promise(ok => { const d = t - now(); d > 1 ? setTimeout(ok, d) : ok(); });
// files: { format: pattern of its addresses }. set({ mbps, rtt }): 0 is no limit
export function slowLines(files) { const at = {}; let mbps = 0, rtt = 0, turn = 0;
  window.fetch = async (input, init) => { const url = String(input?.url ?? input), key = Object.keys(files).find(k => files[k].test(url)); if (!key) return real(input, init); init = { ...init, cache: 'no-store' }; if (!mbps && !rtt) return real(input, init); // always the real line: from the browser's cache a second run would be faster than the first
    const mine = turn, rate = mbps * 125, size = Math.max(16384, rate * 10), due = now() + rtt, [r] = await Promise.all([real(input, init), until(due)]); if (!rate || !r.body) return r; // rate: bytes per ms
    // the real bytes are taken in at once, or the slowed responses would hold the few connections a browser opens over HTTP/1.1, and one format would delay the others
    const from = r.body.getReader(), got = []; let end = false, bad = null, ping = () => {}; (async () => { try { for (;;) { const { done, value } = await from.read(); if (done) break; got.push(value); ping(); } } catch (e) { bad = e; } end = true; ping(); })();
    const body = new ReadableStream({ async pull(to) { while (!got.length) { if (bad) throw bad; if (end) return to.close(); await new Promise(ok => { ping = ok; }); } const part = got[0].subarray(0, size); if (part.length < got[0].length) got[0] = got[0].subarray(size); else got.shift(); if (mine === turn) await until(at[key] = Math.max(now(), at[key] ?? 0) + part.length / rate); to.enqueue(part); }, cancel: x => from.cancel(x) }, { highWaterMark: 0 });
    return Object.defineProperty(new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers }), 'url', { value: r.url }); }; // TilesSource looks up by url what a request took
  return { set(o) { ({ mbps, rtt } = o); this.clear(); }, clear() { turn++; for (const k of Object.keys(at)) delete at[k]; } }; }
