// The page of bench/load.py: the comparison data at full detail, 0, 1, 2 ... copies side by side, all of it in view, and how long one frame takes.
// Every format draws the same points (SRP as it does by default: rough positions but for the last step, as in viewer/), as large (1 px), without the lighting pass and the environment map and the globe, and without the colour shader that viewer/
// gives the 3D Tiles, so only the files differ. Frames are not tied to the refresh rate of the screen: each is drawn at once and waited for
const C = Cesium, Q = new URLSearchParams(location.search), key = Q.get('key'), out = window.__steps = [], tick = () => new Promise(ok => setTimeout(ok, 5)); let env = null;
try {
  const viewer = new C.Viewer('v', { globe: false, baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false, navigationHelpButton: false, timeline: false, animation: false, infoBox: false, selectionIndicator: false, fullscreenButton: false, msaaSamples: 1, useDefaultRenderLoop: false }), { scene, camera } = viewer, gl = scene.canvas.getContext('webgl2'), px = new Uint8Array(4);
  viewer.resize(); const e = gl.getExtension('WEBGL_debug_renderer_info'), renderer = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  env = { renderer, browser: /Chrome\/[\d.]+/.exec(navigator.userAgent)?.[0] ?? '', os: navigator.userAgentData?.platform ?? navigator.platform, cores: navigator.hardwareConcurrency, view: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`, cesium: C.VERSION };
  window.__env = env;
  if (Q.get('gpu') && /swiftshader|llvmpipe|software|basic render/i.test(renderer)) throw new Error(`asked for the GPU, but drawing on ${renderer} (--cpu-draw to measure on the CPU)`);
  const { SrpSource, japanPlane } = await import('/cesium/vendor/lib/cesium/srp-cesium.mjs'), { CopcSource } = await import('/cesium/vendor/lib/cesium/copc-cesium.mjs'), { TilesSource } = await import('/cesium/demo-tiles.mjs'), common = { Cesium, project: japanPlane(8), geoid: -19 };
  const s = await { copc: () => CopcSource.open('demo-copc.bin', { ...common, lazPerf: { js: 'laz-perf.js', wasm: 'laz-perf.bin' } }), tiles: () => TilesSource.open('./', common), srp: () => SrpSource.open('demo-srp.bin', common) }[key]();
  let broken = null; scene.renderError.addEventListener((_, x) => { broken = `render error: ${x?.message || x}`; });
  const sets = [], frame = () => { window.__beat = (window.__beat ?? 0) + 1; scene.render(viewer.clock.currentTime); if (broken) throw new Error(broken); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (gl.isContextLost()) throw new Error('the WebGL context was lost'); }; // reading a pixel waits until the frame is drawn
  const make = async () => { const t = await s.tileset({ maximumScreenSpaceError: 1e-4, cacheBytes: 8e9, preloadWhenHidden: true, show: false, pointCloudShading: { attenuation: false, eyeDomeLighting: false }, environmentMapOptions: { enabled: false }, customShader: undefined }); t.tileFailed.addEventListener(x => { broken = `a tile failed: ${x.message}`; }); scene.primitives.add(t); sets.push(t); return t; };
  const settle = async n => { let t0 = performance.now(); for (let calm = 0, left = -1; calm < 5;) { frame(); await tick(); calm = sets.every(t => t.tilesLoaded) ? calm + 1 : 0; const now = sets.reduce((a, t) => a + t.statistics.numberOfPendingRequests + t.statistics.numberOfTilesProcessing + t.statistics.numberOfTilesWithContentReady, 0); if (calm || now !== left) t0 = performance.now(); left = now; if (performance.now() - t0 > 240e3) throw new Error(`${n} copies: no loading progress for 240 s`); } };
  const { center, radius } = (await make()).boundingSphere.clone(), E = C.Transforms.eastNorthUpToFixedFrame(center); scene.primitives.remove(sets.pop());
  const [short, long] = [gl.drawingBufferWidth, gl.drawingBufferHeight].sort((a, b) => a - b), half = Math.atan(Math.tan(camera.frustum.fov / 2) * short / long); // half the smaller view angle: everything stays in view for any --size
  for (const n of Q.get('copies').split(',').map(Number)) {
    while (sets.length < n) await make();
    // a square of copies that do not touch, laid out for this step alone: a step looks the same whatever the other steps are
    const w = Math.ceil(Math.sqrt(n || 1)), at = i => C.Matrix4.multiplyByPointAsVector(E, new C.Cartesian3(i % w * radius * 1.7, (i / w | 0) * radius * 1.7, 0), new C.Cartesian3());
    for (const [i, t] of sets.entries()) { t.modelMatrix = C.Matrix4.fromTranslation(at(i)); t.show = false; } // hidden: loading is not measured, and drawing meanwhile takes minutes on a CPU
    const all = C.BoundingSphere.fromBoundingSpheres(Array.from({ length: Math.max(1, n) }, (_, i) => new C.BoundingSphere(C.Cartesian3.add(center, at(i), new C.Cartesian3()), radius))), look = a => camera.lookAt(all.center, new C.HeadingPitchRange(a, -.8, all.radius * 1.07 / Math.sin(half)));
    look(0); await settle(n); for (const t of sets) t.show = true; await settle(n);
    const ms = []; for (let i = 0; i < +Q.get('frames'); i++) { look(i * .005); const t = performance.now(); frame(); ms.push(performance.now() - t); await tick(); }
    if (!sets.every(t => t.tilesLoaded)) throw new Error(`${n} copies: tiles were still being loaded while measuring`);
    const bad = gl.getError(); if (bad) throw new Error(`${n} copies: WebGL error 0x${bad.toString(16)}${bad === gl.OUT_OF_MEMORY ? ' (out of memory)' : ''}`); // the points of a buffer that did not fit are not drawn, but still counted
    ms.sort((a, b) => a - b); const sum = f => sets.reduce((a, t) => a + f(t), 0); out.push({ copies: n, points: sum(t => t.statistics.numberOfPointsSelected), tiles: sum(t => t.statistics.selected), mem: sum(t => t.totalMemoryUsageInBytes) / 1e6, ms: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * .95)], frames: ms.length });
  }
  window.__result = { key, steps: out, env };
} catch (x) { window.__result = { key, steps: out, env, error: String(x?.message || x) }; }
