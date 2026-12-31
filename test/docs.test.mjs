// the rules for documents (CONTRIBUTING.md 「文書」): where an .md may be, 16 KB at most, no raw logs in Git
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), LIMIT = 16384;
let files = [], skip = false; // a copy without Git (the ZIP of GitHub) has no list of files
try { files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(f => f && fs.existsSync(root + f)); } catch (e) { if (process.env.CI) throw e; skip = 'Git が無いので飛ばす'; }
// besides README.md of any folder
const PLACES = new Set(['.claude/CLAUDE.md', '.claude/routines/review.md', '.claude/routines/watch.md', '.github/ISSUE_TEMPLATE/bug.md', '.github/ISSUE_TEMPLATE/idea.md', '.github/ISSUE_TEMPLATE/task.md', '.github/pull_request_template.md',
  'CHANGELOG.md', 'CONTRIBUTING.md', 'DESIGN.md', 'REVIEW.md', 'output.md', 'docs/benchmarks.md', 'docs/design.md', 'docs/dev-process.md', 'docs/metrics.md', 'docs/requirements.md', 'docs/research.md', 'docs/tools.md', 'format/SPEC.md', 'lib/rust/release/NOTES.md']);
// CHANGELOG.md is a history and grows. The others are over the limit or about to be (docs/metrics.md), and are to be made smaller (#24), then taken off this list
const OVER = new Set(['CHANGELOG.md', 'docs/benchmarks.md', 'docs/design.md', 'docs/metrics.md', 'output.md']);
const md = files.filter(f => /\.md$/i.test(f)), text = f => fs.readFileSync(root + f, 'utf8').replace(/\r\n/g, '\n');
test('.md は決めた場所だけに置く', { skip }, () => assert.deepEqual(md.filter(f => !/(^|\/)README\.md$/.test(f) && !PLACES.has(f)), []));
test('.md は16 KBまで', { skip }, () => assert.deepEqual(md.filter(f => !OVER.has(f)).map(f => [f, Buffer.byteLength(text(f))]).filter(([, n]) => n > LIMIT), []));
test('計測の生ログを Git に入れない', { skip }, () => assert.deepEqual(files.filter(f => /\.jsonl$/i.test(f) || f.startsWith('bench/results/')), []));
