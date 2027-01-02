// npm run metrics: every number of docs/metrics.md in one go, compared with a baseline. See bench/README.md
//   npm run metrics                  this checkout, against the commit where it branched from develop (git merge-base origin/develop HEAD), on this PC (the before side is measured once per commit, then kept)
//   npm run metrics -- --quick       1 run instead of 3 (a first look; adopt only on 3)
//   npm run metrics -- --base=ref    compare against another commit or branch
//   npm run metrics -- --only=file   or --only=viewer;  --line=net5,cpu4 for some of the lines
//   npm run metrics -- --cpu-draw    draw with SwiftShader on the CPU instead of this PC's GPU
//   npm run metrics -- --build       rebuild the demo data of this checkout from the LAZ first (after a change to the format)
//   npm run metrics -- --laz=file    the Shizuoka tile, if not at ../srp-data/shizuoka/08ND8704_org.laz
import { spawnSync } from 'node:child_process'; import { createHash } from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { metricChange } from './metric-change.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), win = process.platform === 'win32';
const opt = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => { const [k, ...v] = a.slice(2).split('='); return [k, v.length ? v.join('=') : true]; }));
const runs = opt.quick ? 1 : 3, only = opt.only || 'all', cpuDraw = !!opt['cpu-draw'], local = path.join(root, 'bench', '.local'), py = path.join(root, '.venv', win ? 'Scripts/python.exe' : 'bin/python');
const LAZ = path.resolve(opt.laz || path.join(root, '..', 'srp-data', 'shizuoka', '08ND8704_org.laz'));
const gh = [process.env.GH, win && path.join(process.env.LOCALAPPDATA || '', 'Programs', 'gh-cli', 'bin', 'gh.exe')].find(x => x && fs.existsSync(x)) || 'gh';
fs.mkdirSync(path.join(local, 'commits'), { recursive: true });
// the conditions of the viewer runs: [key, Mbps,round trip ms, CPU slowdown, name]. 5 Mbps decides; the others may only not undo it (docs/metrics.md).
// cpu4 slows the main thread only, not the decoding Workers: it does not yet reproduce the slow phone of #19 (see docs/metrics.md)
const LINES = [['net5', '5,100', '1', '5 Mbps'], ['net100', '100,20', '1', '100 Mbps'], ['cpu4', '100,20', '4', '画面の処理1/4']].filter(l => !opt.line || opt.line.split(',').includes(l[0]));
const log = s => process.stderr.write(s + '\n');
// a command that could not start, was killed or failed stops everything: a missing result must never read as a good one
const sh = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26, ...o }); if (r.error || r.signal || r.status !== 0) { process.stderr.write((r.stdout || '') + (r.stderr || '') + (r.error ? `${r.error}\n` : '')); throw new Error(`${path.basename(cmd)} ${args.slice(0, 2).join(' ')} failed${r.signal ? ` (${r.signal})` : ''}`); } return (r.stdout || '').trim(); };
const git = (...a) => sh('git', a, { cwd: root });
if (!fs.existsSync(py)) { log('先に npm run setup（.venv と Playwright を入れる）'); process.exit(1); }

// one checkout: file metrics (bench/file.mjs) and the viewer (bench/cesium.py, CesiumJS with the GPU of this PC), medians over the runs
function measure(dir, label) {
  const out = { label, commit: sh('git', ['rev-parse', 'HEAD'], { cwd: dir }).slice(0, 12), dirty: dir === root && !!git('status', '--porcelain', '--untracked-files=no'), date: new Date().toISOString(), runs };
  if (only !== 'viewer') { log(`[${label}] 変換 ×${runs}`); out.file = JSON.parse(sh(process.execPath, [path.join(root, 'bench', 'file.mjs'), `--root=${dir}`, `--runs=${runs}`, `--laz=${LAZ}`], { cwd: root }).split('\n').pop()); }
  if (only !== 'file') {
    if (!(dir === root && opt.build)) data(dir); // --build made this checkout's data from the LAZ: keep it
    // viewer/cesium/vendor/ holds a copy of lib/ as well: made again every time, or a change to lib/cesium/ would be measured with the old copy
    log(`[${label}] CesiumJS と lib/ を置く`); sh(process.execPath, [path.join(dir, 'scripts', 'build_cesium.mjs')], { cwd: dir });
    // both sides draw with the CesiumJS of this checkout's node_modules (the worktree of the side before borrows it): a change of its version is not measured
    const ver = d => { const p = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')); return p.dependencies?.cesium || p.devDependencies?.cesium; }; out.cesium = ver(root); if (ver(dir) !== out.cesium) { out.cesiumWanted = ver(dir); log(`注意：${label} の package.json は CesiumJS ${ver(dir)} だが、${out.cesium} で描く。CesiumJS の版上げの効果は、この表では測れない`); }
    for (const [key, net, cpu] of LINES) {
      const all = [];
      for (let i = 0; i < runs; i++) {
        // CesiumJS (#102): each format alone in viewer/compare.html?measure=, one JSON line each (bench/cesium.py)
        log(`[${label}] 表示 ${key} ${i + 1}/${runs}`); const got = sh(py, [path.join(root, 'bench', 'cesium.py'), '--net', net, '--cpu', cpu, ...(cpuDraw ? ['--cpu-draw'] : []), '--site', path.join(dir, 'viewer')], { cwd: root }).trim().split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l)), bad = got.filter(x => x.error);
        if (!got.length || bad.length) throw new Error(`[${label}] ページでエラーが出た。この計測は使えない：${bad.map(x => `${x.key} ${x.error}`).slice(0, 3).join(' / ') || '結果が無い'}`); all.push({ results: Object.fromEntries(got.map(x => [x.key, x])) });
      }
      out[key] = {}; for (const f of Object.keys(all[0].results)) { out[key][f] = {}; for (const k of new Set(all.flatMap(r => Object.keys(r.results[f])))) { const v = all.map(r => r.results[f][k]); out[key][f][k] = v.some(x => x == null) ? null : typeof v[0] === 'number' ? +v.sort((a, b) => a - b)[v.length >> 1].toFixed(3) : v.sort()[v.length >> 1]; } }
    }
  }
  return out;
}
// the demo data of a checkout (once): made from the LAZ, or, for a commit whose pages.yml still names a Releases tag, fetched from there
function data(dir) {
  // the files must be the ones this checkout's scripts/demo-data.sha256 names: an old tag left in viewer/ would make the two sides incomparable
  const want = fs.readFileSync(path.join(dir, 'scripts', 'demo-data.sha256'), 'utf8').split('\n').map(l => l.trim().split(/\s+/)).filter(([h, n]) => h && /\.bin$/.test(n || ''));
  const good = () => want.every(([h, n]) => { const p = path.join(dir, 'viewer', n); return fs.existsSync(p) && createHash('sha256').update(fs.readFileSync(p)).digest('hex') === h; });
  if (good()) return;
  // in this checkout a file that differs may be one npm run build:demo just made: never overwrite it, only fetch what is missing
  const mine = dir === root, differ = want.filter(([, n]) => fs.existsSync(path.join(dir, 'viewer', n))).filter(([h, n]) => createHash('sha256').update(fs.readFileSync(path.join(dir, 'viewer', n))).digest('hex') !== h).map(([, n]) => n);
  if (mine && differ.length) throw new Error(`viewer/ の ${differ.join('、')} が scripts/demo-data.sha256 と合わない。作り直したデータなら --build を付けて測る（または sha256 を直す）。決まったデータで測るなら、そのファイルを消してからもう一度`);
  const tag = /DATA_TAG:\s*(\S+)/.exec(fs.readFileSync(path.join(dir, '.github', 'workflows', 'pages.yml'), 'utf8'))?.[1];
  if (!tag) { log(`デモデータを LAZ から作る（${path.relative(root, dir) || '.'}）`); const { SRP_CONVERT, ...env } = process.env; /* the converter of that checkout, as in bench/file.mjs */ sh(py, [path.join(dir, 'scripts', 'build_demo.py'), ...(fs.existsSync(LAZ) ? ['--source', LAZ] : [])], { cwd: dir, env }); if (!good()) throw new Error(`${dir}: 作ったデモデータが scripts/demo-data.sha256 と合わない。Rust の版か sha256 を確かめる`); return; }
  log(`デモデータ ${tag} を取ってくる（${path.relative(root, dir) || '.'}）`); sh(gh, ['release', 'download', tag, '--dir', path.join(dir, 'viewer'), '--pattern', '*.bin', mine ? '--skip-existing' : '--clobber'], { cwd: root });
  if (!good()) throw new Error(`${dir}: Releases の ${tag} が scripts/demo-data.sha256 と合わない。DATA_TAG か sha256 が古い`);
}
// "before": a clean worktree of that commit, with its own demo data. Kept per commit: main is measured once on this PC
// The key holds everything that shapes the numbers: the commit, what is measured, the LAZ, the lines and the measuring tools themselves.
// The worktrees live beside the repository, not in it (searches would find them twice), and only the newest two are kept
const TOOLS = createHash('sha256').update(['bench/file.mjs', 'bench/cesium.py', 'bench/h2.mjs', 'test/browser.py'].map(f => fs.readFileSync(path.join(root, f))).join('') + JSON.stringify([LINES, LAZ, only, runs, process.version, cpuDraw])).digest('hex').slice(0, 10);
const BASES = path.join(root, '..', `${path.basename(root)}-bench-base`);
function before(ref) {
  const sha = git('rev-parse', ref), file = path.join(local, 'commits', `${sha.slice(0, 12)}-${TOOLS}.json`);
  if (fs.existsSync(file)) { log(`[before] ${sha.slice(0, 7)} の結果を使う（${path.relative(root, file)}）`); return JSON.parse(fs.readFileSync(file, 'utf8')); }
  const dir = path.join(BASES, sha.slice(0, 12));
  if (!fs.existsSync(dir)) { git('worktree', 'prune'); git('worktree', 'add', '--detach', dir, sha); }
  // outside the repository Node cannot find the packages by walking up: lend it this checkout's node_modules
  if (!fs.existsSync(path.join(dir, 'node_modules'))) fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  const old = fs.readdirSync(BASES).map(n => path.join(BASES, n)).filter(p => p !== dir).sort((p, q) => fs.statSync(q).mtimeMs - fs.statSync(p).mtimeMs).slice(1);
  // the lent node_modules is only a link: take the link away first, or git worktree remove --force empties this checkout's node_modules through it (#115)
  for (const p of old) { log(`[before] 古い作業コピーを消す：${p}`); const nm = path.join(p, 'node_modules'); try { if (fs.lstatSync(nm).isSymbolicLink()) fs.unlinkSync(nm); } catch (e) { if (e.code !== 'ENOENT') throw e; } git('worktree', 'remove', '--force', p); }
  const r = measure(dir, `before ${sha.slice(0, 7)}`); fs.writeFileSync(file, JSON.stringify(r, null, 1)); return r;
}

// the rows of docs/metrics.md: [group, key, name, main?, larger is better?, from 0 count in points?]. NOISE: a change smaller than this is not a change (one frame, one request ...)
const ROWS = [['file', 'bpp', 'ファイルの大きさ B/点', 0], ['file', 'sec', '変換 秒', 0], ['file', 'mem', '変換の最大メモリ MB', 0],
  ...LINES.map(l => l[0]).flatMap(g => [[g, 'first', '最初の点が出るまで 秒', 1], [g, 'first_base', '初めて全体が見えるまで 秒', 1], [g, 'first_full', '開いた視点が細部までそろうまで 秒', 1], [g, 'first_mb', 'そこまでの通信 MB', 0], [g, 'first_req', 'そこまでのリクエスト', 0],
    [g, 'base', '動いた後、全体が見えるまで 秒', 1], [g, 'full', '動いた後、細部まで 秒', 1], [g, 'full_max', '一番遅い移動の細部まで 秒', 0], [g, 'timeouts', '時間切れになった視点', 0], [g, 'cover', '飛んでいる間にそろっている割合', 0, 1, 1], [g, 'fine', '精密座標の割合', 1, 1, 1],
    [g, 'mb', '通信 MB', 1], [g, 'req', 'リクエスト', 0], [g, 'ms', '展開 秒', 0], [g, 'mem', 'メモリ MB', 0], [g, 'fps', '描画 fps', 0, 1], [g, 'exact_share', '最後の視点で精密に描いた点の割合', 0, 1, 1], [g, 'rough_mean_px', '粗い座標のずれ（平均）画素', 0], [g, 'p95', '遅いフレーム（95%点）ms', 0], [g, 'jank', '50 msを超えたフレームの割合', 0], [g, 'block', '画面が固まった時間 秒', 0]])];
// secondary metrics of the file that may lose more than this many percent, if the main metrics gain enough to outweigh it: a person decides that, with the reason in the PR (docs/metrics.md)
const WEIGH = { sec: [15, '変換が15%以上遅くなった'], bpp: [10, 'ファイルが10%以上大きくなった'] };
const NOISE = { bpp: .005, sec: .2, first: .05, first_base: .05, first_full: .05, timeouts: 1, first_mb: .05, first_req: 3, base: .03, full: .05, full_max: .1, cover: .02, fine: .01, mb: .05, req: 5, ms: .03, mem: .3, fps: 2, exact_share: .01, rough_mean_px: .02, p95: 5, jank: .02, block: .05 };
const GROUP = Object.fromEntries([['file', '変換'], ...LINES.map(l => [l[0], `${cpuDraw ? 'CPU（SwiftShader）' : 'GPU'}・${l[3]}`])]);
function table(a, b) {
  const lines = [`| 指標 | 前 ${a.commit.slice(0, 7)} | 後 ${b.commit.slice(0, 7)}${b.dirty ? '+未コミット' : ''} | 差 | |`, '| --- | --- | --- | --- | --- |'], verdict = { better: [], worse: [], bad: [], weigh: [], why: [], aside: [], smaller: false };
  for (const [g, k, name, main, up, ratio] of ROWS) {
    const get = r => g === 'file' ? r.file?.[k] : r[g]?.srp?.[k], x = get(a), y = get(b), label = `${GROUP[g]}：${name}${main ? '（主）' : ''}`;
    if (y == null && x == null) continue;
    if (y == null) { if (main) verdict.bad.push(label); else verdict.worse.push(label); lines.push(`| ${label} | ${x} | — | | **後で測れなくなった** |`); continue; }
    if (x == null) { lines.push(`| ${label} | — | ${y} | | 前の版に無い |`); continue; }
    // the decision follows docs/metrics.md: 5 Mbps by the 3% / 10% rule, the file by 10% or WEIGH. The other lines only must not get worse by 10% (main metrics)
    const strict = g === 'file' || g === 'net5', delta = y - x, { value: d, unit } = metricChange(x, y, ratio), good = up ? d : -d, real = Math.abs(delta) >= (k === 'mem' && g === 'file' ? 20 : NOISE[k] ?? 0);
    // a view that never completed (the 14 s of WebGL, the 40 s limit of CesiumJS) is worse whatever the numbers say: its time is only the limit
    const missed = k.startsWith('first') && b[g]?.srp?.first_missed && !a[g]?.srp?.first_missed || k === 'timeouts' && y > (x || 0);
    const weigh = g === 'file' && WEIGH[k], better = real && strict && main && good >= 3, worse = missed || real && (strict ? -good >= (weigh ? weigh[0] : main ? 3 : 10) : main && -good >= 10);
    if (k === 'bpp' && real && good >= 3) verdict.smaller = true; if (better) verdict.better.push(label); if (strict && !main && k !== 'bpp' && real && !missed && good >= 10) verdict.aside.push(label); if (worse) { (weigh ? verdict.weigh : main ? verdict.bad : verdict.worse).push(label); if (weigh) verdict.why.push(weigh[1]); }
    lines.push(`| ${label} | ${x} | ${y} | ${Number.isFinite(d) ? `${d >= 0 ? '+' : ''}${d.toFixed(1)}${unit}` : '0から変化'} | ${missed ? (k === 'timeouts' ? '**時間切れの視点が増えた**' : '**14秒で全体が見えなかった**') : better ? '良' : worse ? '悪' : ''} |`);
  }
  if (a.file && b.file) lines.push(`| 可逆 | ${a.file.lossless ? '✓' : '✗'} | ${b.file.lossless ? '✓' : '✗'} | | ${b.file.lossless ? '' : '**捨てる**'} |`, `| 出力のバイト列 | | ${a.file.sha256 === b.file.sha256 ? '前と同じ' : '変わった'} | | |`);
  // "adoptable" needs the whole decision of docs/metrics.md: the file, 5 Mbps and a lossless check on both sides. A part may still show worse
  const whole = !opt.line && only === 'all' && a.file && b.file && ['net5', 'net100', 'cpu4'].every(k => a[k] && b[k]) && b.file.lossless === true;
  const ok = whole && verdict.better.length && !verdict.bad.length && !verdict.worse.length;
  lines.push('', `判定（docs/metrics.md）：${b.file?.lossless === false ? '可逆でない。捨てる' : verdict.bad.length || verdict.worse.length ? `採用できない（${[...verdict.bad, ...verdict.worse, ...verdict.weigh].join('、')}が悪くなった）` : !whole ? `一部だけの計測。採用は、変換（可逆を含む）と5 Mbpsの両方を測って決める${verdict.why.map(w => `。${w}`).join('')}` : ok && verdict.weigh.length ? `人が決める：${verdict.better.join('、')}は良くなったが、${verdict.why.join('、')}。改良がそれを上回ると判断したら、PR本文に悪くなった割合と理由を書いて採用する` : ok ? `採用できる（${verdict.better.join('、')}が良くなった）` : verdict.weigh.length ? `${verdict.why.join('、')}。主な指標は3%以上良くなっていない。採用できない` : verdict.aside.length ? `人が決める：主な指標は3%以上良くなっていないが、${[...verdict.aside, ...verdict.smaller ? ['ファイルの大きさ'] : []].join('、')}が良くなった。利点が欠点を上回ると判断したら採用する（PR本文に書くものは docs/metrics.md の「採用の判定」）` : verdict.smaller ? '人が決める：主な指標は変わらず、ファイルだけが3%以上小さくなった。手間に見合うと判断したら、PR本文に理由を書いて採用する' : '主な指標が3%以上良くなっていない。別の計測で利点を示せるなら、人が決める'}${runs < 3 ? '。1回だけの計測なので、採用は3回で決める' : ''}`,
    `条件：${runs}回の中央値、${new Date().toISOString().slice(0, 10)}、このPC。前後とも同じPCで測った値だけを比べる。差が小さすぎるもの（1フレーム、数リクエストなど）は変化に数えない`);
  // CesiumJS does not tell how much of the screen is covered, and draws exact places only where SRP gives them: these rows of the WebGL viewer are gone (#102)
  if (b.net5 && !b.net5.srp?.base) lines.push('CesiumJS では測れない：全体が見えるまで（base、first_base）、そろっている割合（cover）。`fine` は、粗い座標の誤差上限が1画素を超える表示点のうち、精密座標が届いた割合として記録する');
  if (a.cesiumWanted || b.cesiumWanted) lines.push(`注意：前後とも CesiumJS ${b.cesium} で描いた（前の package.json は ${a.cesiumWanted || a.cesium}）。CesiumJS の版上げの効果は、この表では測れない`);
  return lines.join('\n');
}

if (opt.build) { log('[after] デモデータを LAZ から作り直す'); sh('npm', ['run', 'build:demo', '--', '--source', `"${LAZ}"`], { cwd: root, shell: true, stdio: 'inherit' }); }
// before: by default where this branch left develop, or main for a hotfix: of the two merge-bases, the one nearest HEAD. So what others merged since is not counted as this change
function fork() {
  const has = r => { try { git('rev-parse', '--verify', '--quiet', r); return true; } catch { return false; } };
  const all = ['origin/develop', 'origin/main'].filter(has).map(r => { const mb = git('merge-base', r, 'HEAD'); return { r, mb, n: +git('rev-list', '--count', `${mb}..HEAD`) }; });
  if (!all.length) throw new Error('origin/develop も origin/main も無い。git fetch origin develop main してから測る（または --base=...）');
  if (!all.some(x => x.r === 'origin/develop')) log('注意：origin/develop が無いので origin/main と比べる。develop から切ったブランチなら git fetch origin develop してから測る');
  const pick = all.sort((p, q) => p.n - q.n)[0]; log(`[before] ${pick.r} から分かれた時点 ${pick.mb.slice(0, 7)} と比べる`); return pick.mb;
}
const a = before(opt.base || fork()), b = measure(root, 'after'), md = table(a, b), stamp = `${b.date.slice(0, 19).replaceAll(':', '')}-${b.commit.slice(0, 7)}`;
fs.writeFileSync(path.join(local, `${stamp}.json`), JSON.stringify({ before: a, after: b }, null, 1)); fs.writeFileSync(path.join(local, 'last.md'), md + '\n');
for (const n of fs.readdirSync(local).filter(n => /^\d{4}-.*\.json$/.test(n)).sort().slice(0, -20)) fs.rmSync(path.join(local, n)); // the newest 20 runs are enough
console.log(md); log(`\nPR本文に貼る表：bench/.local/last.md`);
