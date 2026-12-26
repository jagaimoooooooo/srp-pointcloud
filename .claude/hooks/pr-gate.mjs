// PreToolUse hook (.claude/settings.json): stops `gh pr create` and the GitHub MCP create_pull_request when the PR body has no review record (REVIEW.md).
// Drafts and --help pass. Reads the hook's JSON from stdin; on a missing record it answers "deny" with the reason, so Claude reviews first.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { check } = await import(pathToFileURL(path.join(root, 'scripts', 'review-check.mjs')).href);
let raw = ''; for await (const c of process.stdin) raw += c;
const ev = JSON.parse(raw || '{}'), tool = ev.tool_name || '', inp = ev.tool_input || {};
// a `gh pr create` that is run, not one that is only mentioned. Line continuations (\ and `) are joined first. Here-strings, heredocs and the inside of quotes are
// blanked with the same length, so a position found in the blanked text is the same position in the command. The command has to start a statement
// (`gh`, `gh.exe`, a path to it, quoted or not, or a variable such as $gh or $env:GH). Draft and help are told by the flags outside the quoted text.
// Returns the part of the command that is this gh pr create (up to the next ; && || | or line), or null
function gate(raw) {
  const cmd = raw.replace(/[\\`]\r?\n/g, '  '), blank = m => m.replace(/[^\n]/g, ' ');
  const bare = cmd.replace(/@'[\s\S]*?\n'@|@"[\s\S]*?\n"@/g, blank).replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\b/g, blank)
    .replace(/"(?:[^"\\`]|\\.|`.)*"|'[^']*'/g, m => /(?:^["']|[\\/])gh(?:\.exe)?["']$/.test(m) ? m.replace(/["']/g, ' ') : m[0] + ' '.repeat(m.length - 2) + m.at(-1));
  const at = /(?:^|[;\n|&(]|\b(?:then|do|else)\b)\s*(?:\w+=\S*\s+)*(?:&\s*)?(?:\S*[\\/])?(?:gh(?:\.exe)?|\$(?:env:)?\{?\w*gh\w*\}?)\s+pr\s+create\b([^;\n|&)]*)/i.exec(bare);
  if (!at || /(?:^|\s)(?:--draft(?!=false)|-d|--help|-h)(?=\s|=|$)/.test(at[1])) return null;
  const from = at.index + at[0].length - at[1].length; return { seg: cmd.slice(from, from + at[1].length), bare: at[1], before: cmd.slice(0, from), rest: cmd.slice(from) };
}
// the value of a flag of this gh pr create, found outside the quoted text and read from the command itself
const flag = (g, re) => { const f = re.exec(g.bare), v = f && /^("([^"]+)"|'([^']+)'|(\S+))/.exec(g.seg.slice(f.index + f[0].length)); return v ? v[2] || v[3] || v[4] : null; };
const branch = () => { try { return execFileSync('git', ['branch', '--show-current'], { cwd: ev.cwd || process.cwd(), encoding: 'utf8' }).trim(); } catch { return ''; } };
// work goes to develop (CONTRIBUTING.md). Only develop itself (a release) and hotfix/ branches go to main. With no --base, gh takes the branch's gh-merge-base\n// (set by gh issue develop --base), else the default branch, which is develop since 2026-12-26. A base this hook cannot read counts as wrong
const mergeBase = h => { try { return execFileSync('git', ['config', `branch.${h}.gh-merge-base`], { cwd: ev.cwd || process.cwd(), encoding: 'utf8' }).trim(); } catch { return ''; } };
const wrongBase = (base, head) => base !== 'develop' && !(head === 'develop' || /^hotfix\//.test(head || ''));
let body = null, base = null;
if (/create_pull_request$/.test(tool)) { if (!inp.draft) { body = inp.head === 'develop' ? null : inp.body || ''; if (wrongBase(inp.base, inp.head)) base = inp.base || '（base なし）'; } }
else if (typeof inp.command === 'string') {
  const g = gate(inp.command);
  if (g) {
    // the body file of this gh pr create only: the flag is found outside the quoted text (a title may say "-F"), its value is read from the command itself.
    // A path the shell has to expand ($env:TEMP, ~, %X%), or a file that an earlier part of the same command writes (so not there yet), cannot be read here:
    // let it pass, the CI check (review.yml) still reads the PR. Any other missing file is no record
    const f = /(?:^|\s)(?:--body-file[\s=]+|-F[\s=]*)/.exec(g.bare), p = flag(g, /(?:^|\s)(?:--body-file[\s=]+|-F[\s=]*)/), at = p && path.resolve(ev.cwd || process.cwd(), p);
    body = !f ? g.seg : !p ? '' : p === '-' || /[$~%]/.test(p) || (!fs.existsSync(at) && g.before.includes(p)) ? null : fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : '';
    const b = flag(g, /(?:^|\s)(?:--base[\s=]+|-B[\s=]*)/), h = flag(g, /(?:^|\s)(?:--head[\s=]+|-H[\s=]*)/) || branch();
    // no --base seen: unseen is not the same as absent. A --base or -B past the part read (after a bracket), or arguments spread from a variable, cannot be checked
    const unread = !b && (/(?:^|\s)(?:--base|-[a-zA-Z]*B)/.test(g.rest) || /(?:^|\s)@\w|\[@\]|\$\{?\w+\[/.test(g.rest)), eff = b || (unread ? '' : mergeBase(h) || 'develop');
    if (!(b && /[$%]/.test(b)) && wrongBase(eff, h)) base = eff || '読めない（--base develop を、かっこや変数の外に書く）';
    if (base === null && h === 'develop') body = null; // a release has no review record of its own (CONTRIBUTING.md)
  }
}
if (base !== null) {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `PRの向き先が ${base}。作業のPRは --base develop で出す（CONTRIBUTING.md）。main へは develop（公開）と hotfix/ ブランチだけ` } }));
  process.exit(0);
}
if (body !== null) {
  const r = check(body);
  if (!r.ok) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `PRを出す前にレビューする（REVIEW.md）。/code-review xhigh を通し、PR本文に「## レビュー」を書く：${r.errors.join('／')}` } }));
  }
}
