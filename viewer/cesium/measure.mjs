// One format at a time in CesiumJS, for bench/cesium.py (#102): the opening, then jumps to fixed views. Cesium decides what to read and when, as it
// would for anyone. A view counts as complete when the tileset has every tile it wants, or after `limit` seconds.
// Names as in docs/metrics.md. Not measured here: base and cover (Cesium tells no coverage), fine (Cesium shows exact positions only).
export async function measure({ viewer, source, tileset, put, jumps, limit = 40 }) {
  const scene = viewer.scene, now = () => performance.now(), frames = [], r = {}; let mem = 0, block = 0, prev = 0, t0 = now();
  const lt = self.PerformanceObserver && PerformanceObserver.supportedEntryTypes?.includes('longtask') ? new PerformanceObserver(l => { for (const x of l.getEntries()) block += Math.max(0, x.duration - 50); }) : null; lt?.observe({ type: 'longtask' });
  const tick = () => { const t = now(); if (prev) frames.push(t - prev); prev = t; mem = Math.max(mem, tileset.totalMemoryUsageInBytes); if (!r.first && tileset.statistics.numberOfPointsSelected > 0) r.first = (t - t0) / 1e3; };
  scene.postRender.addEventListener(tick);
  // loaded: Cesium has every tile that the view wants (tilesLoaded, from the third frame after the view changed, when it has asked for them), else the limit
  const loaded = () => new Promise(ok => { const s = now(); let n = 0; const f = () => { const t = now() - s; if (++n >= 3 && tileset.tilesLoaded || t > limit * 1e3) { scene.postRender.removeEventListener(f); ok(tileset.tilesLoaded ? t / 1e3 : null); } }; scene.postRender.addEventListener(f); });
  put(jumps[0]); r.first_full = await loaded() ?? limit; r.first_mb = source.io.bytes / 1e6; r.first_req = source.io.reqs;
  const full = []; for (const j of jumps.slice(1)) { put(j); full.push(await loaded() ?? limit); }
  scene.postRender.removeEventListener(tick); lt?.disconnect(); const f = frames.slice(2).sort((a, b) => a - b), avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  return { ...r, first: r.first ?? limit, full: avg(full), full_max: Math.max(...full), mb: source.io.bytes / 1e6, req: source.io.reqs, ...(source.ms != null ? { ms: source.ms / 1e3 } : {}), mem: mem / 1e6, fps: 1e3 / avg(f), p95: f[Math.floor(f.length * .95)] || 0, jank: f.filter(x => x > 50).length / Math.max(1, f.length), ...(lt ? { block: block / 1e3 } : {}), timeouts: full.filter(x => x >= limit).length };
}
