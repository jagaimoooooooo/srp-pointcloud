// One format at a time in CesiumJS, for bench/cesium.py (#102): the opening, then jumps to fixed views. Cesium decides what to read and when, as it
// would for anyone. A view counts as complete when the tileset has every tile it wants, or after `limit` seconds; a view with a tile that failed counts as `limit`.
// Time, bytes and requests count from t0, the moment before the source was opened: the index read while opening differs between the formats
// (#103). Without t0 they count from the call. Decoding counts from the call either way (the start of a worker is not decoding). Names as in docs/metrics.md, but first_mb also holds the opening, and mem is what Cesium holds for the tileset
// (totalMemoryUsageInBytes), not the page's memory. Not measured here: base and cover (Cesium tells no coverage).
export function fineShare(tiles) { let need = 0, have = 0; for (const { points, roughPx, exact } of tiles) if (roughPx > 1) { need += points; if (exact) have += points; } return need ? have / need : null; }

// a tile that sharpen() made again (#114), once its exact places are there (Cesium clears expireDate then)
export const sharpened = (source, tile) => !!source.sharp?.has(tile) && !tile.expireDate;

export function trackFine(viewer, tileset, source) {
  const cache = new Map(), seen = new Set(), tiles = []; let sum = 0, frames = 0;
  const visible = tile => { const url = tile.content?.url || ''; if (!url) return; let stat = cache.get(url); if (!stat) { const m = /(\d+)\/([^/]+)\/(\d+|all)\.glb/.exec(url); if (!m) return;
    const [, p, id, i] = m, H = source.parts[+p], nd = H.known[+id]; if (!nd) return;
    stat = { points: 0, roughPx: 0, factor: (2 ** nd.lb - 1) / 2 * Math.max(...H.scale) * 1e3, exact: false, always: source.exact || (!nd.kids.length && !nd.page && (i === 'all' || +i === nd.seg.length - 1)) }; cache.set(url, stat); }
    stat.exact = stat.always || sharpened(source, tile);
    stat.points = tile.content.pointsLength || 0; stat.roughPx = tile.geometricError > 0 ? stat.factor * tile.getScreenSpaceError(viewer.scene.frameState, false) / (tile.geometricError * 1e3) : 0; seen.add(url); };
  const frame = () => { tiles.length = 0; for (const url of seen) tiles.push(cache.get(url)); const share = fineShare(tiles); if (share !== null) { sum += share; frames++; } seen.clear(); };
  tileset.tileVisible.addEventListener(visible); viewer.scene.postRender.addEventListener(frame);
  return () => { tileset.tileVisible.removeEventListener(visible); viewer.scene.postRender.removeEventListener(frame); return frames ? sum / frames : null; };
}

export async function measure({ viewer, source, tileset, put, jumps, t0: start = null, limit = 40, measureFine = false, sharp = false }) {
  const scene = viewer.scene, now = () => performance.now(), frames = [], r = {}, whole = start != null, b0 = whole ? 0 : source.io.bytes, q0 = whole ? 0 : source.io.reqs, m0 = source.ms ?? 0, t0 = whole ? start : now(); let mem = 0, block = 0, prev = 0, failed = 0, broken = null;
  const lt = self.PerformanceObserver && PerformanceObserver.supportedEntryTypes?.includes('longtask') ? new PerformanceObserver(l => { for (const x of l.getEntries()) block += Math.max(0, x.duration - 50); }) : null; lt?.observe({ type: 'longtask' });
  const tick = () => { const t = now(); if (prev) frames.push(t - prev); prev = t; mem = Math.max(mem, tileset.totalMemoryUsageInBytes); if (!r.first && tileset.statistics.numberOfPointsSelected > 0) r.first = (t - t0) / 1e3; };
  const offFail = tileset.tileFailed.addEventListener(() => { failed++; }), offError = scene.renderError.addEventListener((_, e) => { broken = String(e?.message || e); });
  scene.postRender.addEventListener(tick);
  // loaded: Cesium has every tile that the view wants (tilesLoaded, from the third frame after the view changed, when it has asked for them). The limit is a timer:
  // after a render error Cesium stops drawing, and postRender with it
  const loaded = (s = now()) => new Promise(ok => { const f0 = failed; let n = 0; const end = v => { scene.postRender.removeEventListener(f); clearTimeout(to); ok(failed > f0 ? null : v); }, f = () => { if (++n >= 3 && tileset.tilesLoaded) end((now() - s) / 1e3); }, to = setTimeout(() => end(null), limit * 1e3); scene.postRender.addEventListener(f); });
  // sharp: sharpen() is on. Each view then goes on until nothing is left to read again, so its bytes count: the time from the change of the view, or the limit
  const settled = s => new Promise(ok => { let n = 0; const end = v => { scene.postRender.removeEventListener(f); clearTimeout(to); ok(v); }, f = () => { n = tileset.tilesLoaded && !source.sharpening ? n + 1 : 0; if (n >= 5) end((now() - s) / 1e3); }, to = setTimeout(() => end(limit), limit * 1e3); scene.postRender.addEventListener(f); }), exact = [];
  const done = () => { scene.postRender.removeEventListener(tick); lt?.disconnect(); offFail(); offError(); };
  put(jumps[0]); r.first_full = await loaded(t0) ?? limit; r.first_mb = (source.io.bytes - b0) / 1e6; r.first_req = source.io.reqs - q0; if (sharp) r.first_exact = await settled(t0);
  const full = []; for (const j of jumps.slice(1)) { if (broken) break; put(j); const s = now(); full.push(await loaded() ?? limit); if (sharp) exact.push(await settled(s)); }
  scene.postRender.removeEventListener(tick); lt?.disconnect();
  if (broken) { offFail(); offError(); return { error: `render error: ${broken}` }; }
  const f = frames.slice(2).sort((a, b) => a - b), avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const result = { ...r, first: r.first ?? limit, full: avg(full), full_max: Math.max(...full), mb: (source.io.bytes - b0) / 1e6, req: source.io.reqs - q0, ...(source.ms != null ? { ms: (source.ms - m0) / 1e3 } : {}), mem: mem / 1e6, fps: 1e3 / avg(f), p95: f[Math.floor(f.length * .95)] || 0, jank: f.filter(x => x > 50).length / Math.max(1, f.length), ...(lt ? { block: block / 1e3 } : {}), timeouts: full.filter(x => x >= limit).length + (r.first_full >= limit), failed };
  if (sharp) { result.exact = avg(exact); result.failed = failed += source.unsharp; result.timeouts += [r.first_exact, ...exact].filter(x => x >= limit).length; } // sharpen() goes on without what it could not read
  let fineError = null;
  if (measureFine) { const stopFine = trackFine(viewer, tileset, source); for (const j of jumps) { if (broken) break; put(j); const before = failed, time = await loaded(); if (time == null) { fineError = failed > before ? 'tile failed during fine measurement' : 'fine measurement timed out'; break; } } result.fine = stopFine(); result.failed = failed; }
  done(); if (broken) return { error: `render error: ${broken}` };
  if (fineError) return { error: fineError };
  return result;
}
