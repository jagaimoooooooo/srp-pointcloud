// The picture at the top of index.html: the coarse steps of the file of the centre of Shizuoka, read by Range and drawn as they arrive
const $ = id => document.getElementById(id), still = matchMedia('(prefers-reduced-motion: reduce)'), SOUTH = 600; // metres: the part of the survey in view
const VS = `attribute vec3 p; attribute vec4 c; uniform vec3 mid; uniform vec4 view; uniform vec4 lens; uniform vec3 look; varying vec3 v;
void main() { vec3 q = p - mid; float s = sin(view.x), o = cos(view.x), h = q.x * s + q.y * o, sp = sin(view.y), cp = cos(view.y), d = view.z + h * cp - q.z * sp;
gl_Position = vec4((q.x * o - q.y * s) * lens.x, (h * sp + q.z * cp) * lens.y + lens.z * d, d * 1.01 - 40.4, d); gl_PointSize = clamp(lens.w / d, 1.3, look.z);
float g = dot(c.rgb, vec3(.3, .59, .11)) / 255., b = look.x - p.y; v = mix(vec3(.2, .28, .34), vec3(.96, .95, .92), smoothstep(.15, .85, g * .75 + clamp(p.z / 90., 0., 1.) * .45));
v = mix(v, vec3(.89, .51, .33), .8 * (b > 0. ? exp(-b / 26.) : step(-3., b))); v = mix(vec3(.031, .078, .118), v, smoothstep(look.y * .55, look.y * .95, d) * exp(-max(0., d - look.y) / (look.y * .95))); }`;
// ---------- the commands and the date
for (const b of document.querySelectorAll('.use button')) b.onclick = async () => { const code = b.parentElement.querySelector('code'); try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'コピー済み'; $('copied').textContent = 'コピーしました'; } catch { getSelection().selectAllChildren(code); $('copied').textContent = 'コピーできませんでした。選択されている文字をコピーしてください'; } setTimeout(() => { b.textContent = 'コピー'; $('copied').textContent = ''; }, 2400); };
fetch('updated.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(u => { if (!u) return; $('updated').textContent = `最終更新：${new Date(u.time).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'long', timeStyle: 'short' })}（日本時間）、更新者：${u.author}`; $('updated').hidden = false; }).catch(() => {});
fetch('srp-tools.zip', { method: 'HEAD' }).then(r => { $('dl').hidden = !r.ok; }).catch(() => {});
// ---------- the picture
const el = $('town'), button = $('spin'); let g, fit, raf = 0, last = 0, clock = 3, swing = 0, shown = 0, turning = true, visible = true, drag = null;
function frame(now) { raf = 0; const { gl, u } = g, dt = Math.min(.05, (now - last) / 1000), [w, h, r] = fit(el), a = w / h, tall = a < 1, dist = tall ? 560 : 400, F = 2; last = now; if (!w || !h) return;
  shown = turning ? Math.min(g.n, shown + dt * (6e3 + shown * .9)) : g.n; if (turning) clock += dt; gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.uniform3f(u.mid, tall ? 520 : 470, 215, 25); gl.uniform4f(u.view, -.3 + Math.sin(clock * .11) * .3 + swing, tall ? .42 : .34, dist, 0); gl.uniform4f(u.lens, F / a, F, tall ? .36 : .27, 1.9 * Math.min(2.4, (17e4 / Math.max(1, shown)) ** .33) * F * h / 2); gl.uniform3f(u.look, clock * 75 % 900 - 60, dist, 6 * r);
  g.draw(Math.round(shown)); if (visible && (turning || drag || shown < g.n)) wake(false); }
// the picture instead of the points: while the first bytes are late (a host may take seconds for a large file it has not at hand), and where they cannot be read or drawn
let picture = null; const show = () => { if (picture || g?.n) return; picture = new Image(); picture.src = 'img/top.webp'; picture.alt = ''; el.after(picture); }, late = setTimeout(show, 4000);
const wake = (fresh = true) => { if (!g || raf) return; if (fresh) last = performance.now(); raf = requestAnimationFrame(frame); };
const spin = on => { turning = on; button.textContent = on ? '止める' : '動かす'; wake(); };
button.onclick = () => spin(!turning); still.onchange = () => { if (still.matches) spin(false); };
el.onpointerdown = e => { drag = [e.clientX, swing]; el.setPointerCapture(e.pointerId); }; el.onpointermove = e => { if (drag) { swing = drag[1] + (e.clientX - drag[0]) * .003; wake(); } }; el.onpointerup = el.onpointercancel = () => { drag = null; };
try { const { Points, screen, fit: f } = await import('./points.mjs'); fit = f; // here, not at the top: the rest of the page must work without cesium/vendor/, which is not in Git
  g = screen(el, VS); new ResizeObserver(() => wake()).observe(el); new IntersectionObserver(x => { visible = x.at(-1).isIntersecting; if (visible) wake(); }).observe(el); if (still.matches) spin(false);
  const s = await Points.open('shizuoka-center.srp'), { H } = s, say = () => { $('read').lastChild.textContent = `${(H.points / 1e4).toLocaleString('ja-JP', { maximumFractionDigits: 0 })}万点のファイル（${Math.round(s.size / 1e6)} MB）から、${(s.bytes / 1e6).toFixed(2)} MBだけ読んで描いています。`; }, small = el.clientWidth < 700, save = navigator.connection?.saveData;
  // the steps to read, by distance: coarse ones everywhere, then finer ones near the middle of the view
  const near = nd => { const [lo, hi] = s.box(nd), x = [470, 215]; return lo[1] >= SOUTH ? Infinity : Math.hypot(...x.map((v, a) => Math.max(lo[a] - v, 0, v - hi[a]))); }, pick = most => H.trees[0].map(nd => [nd, near(nd)]).filter(([, d]) => d < 1e9).map(([nd, d]) => [nd, nd.step.filter(k => k <= most(d)).length]);
  let had = new Map(); for (const most of [() => 4, ...save ? [] : [small ? d => d < 260 ? 5 : 4 : d => d < 130 ? 7 : d < 420 ? 6 : 5]]) { const want = pick(most); await s.fetch(want); const part = await s.points(want.map(([nd, to]) => [nd, to, had.get(nd) || 0]), { steps: true }); g.add(part); picture?.remove(); had = new Map(want); say(); $('read').hidden = false; wake(); }
} catch (e) { console.warn(e); if (!g?.n) { show(); button.hidden = true; } } finally { clearTimeout(late); }
