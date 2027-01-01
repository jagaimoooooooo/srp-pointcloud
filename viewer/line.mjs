// A slow line for each format of compare.html, made in the page: every request waits for the round trip, and the bytes of one format share one rate, whatever the other formats read.
// The bytes still come over the real line first, so nothing gets faster than it is.
const real = window.fetch.bind(window), now = () => performance.now(), until = t => new Promise(ok => { const d = t - now(); d > 1 ? setTimeout(ok, d) : ok(); });
// files: { format: pattern of its addresses }. set({ mbps, rtt }): 0 is no limit
export function slowLines(files) { const at = {}; let mbps = 0, rtt = 0, turn = 0;
  window.fetch = async (input, init) => { const url = String(input?.url ?? input), key = Object.keys(files).find(k => files[k].test(url)); if (!key) return real(input, init); if (!mbps && !rtt) return real(input, { ...init, cache: 'no-store' }); // no limit: the real line, not the browser's cache
    const mine = turn, rate = mbps * 125, size = Math.max(16384, rate * 10), due = now() + rtt, [r] = await Promise.all([real(input, init), until(due)]); if (!rate || !r.body) return r; // rate: bytes per ms
    const from = r.body.getReader(); let left = null; const body = new ReadableStream({ async pull(to) { if (!left?.length) { const { done, value } = await from.read(); if (done) return to.close(); left = value; } const part = left.subarray(0, size); left = left.subarray(size); if (mine === turn) await until(at[key] = Math.max(now(), at[key] ?? 0) + part.length / rate); to.enqueue(part); }, cancel: x => from.cancel(x) }, { highWaterMark: 0 });
    return Object.defineProperty(new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers }), 'url', { value: r.url }); }; // TilesSource looks up by url what a request took
  return { set(o) { ({ mbps, rtt } = o); this.clear(); }, clear() { turn++; for (const k of Object.keys(at)) delete at[k]; } }; }
