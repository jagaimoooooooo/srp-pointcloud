// PreToolUse hook (.claude/settings.json): stops `gh pr create` and the GitHub MCP create_pull_request when the PR body has no review record (REVIEW.md).
// Drafts and --help pass. Reads the hook's JSON from stdin; on a missing record it answers "deny" with the reason, so Claude reviews first.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { check } = await import(pathToFileURL(path.join(root, 'scripts', 'review-check.mjs')).href);
let raw = ''; for await (const c of process.stdin) raw += c;
const ev = JSON.parse(raw || '{}'), tool = ev.tool_name || '', inp = ev.tool_input || {};
// a `gh pr create` that is run, not one that is only mentioned: here-strings, heredocs and quoted text are taken out first, then the command has to start
// a statement (`gh`, `gh.exe`, a path to it or a variable such as $gh). Draft and help are told by the flags outside the quoted text
function gate(cmd) {
  const bare = cmd.replace(/@'[\s\S]*?\n'@|@"[\s\S]*?\n"@/g, ' ').replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\b/g, ' ').replace(/"(?:[^"\\`]|\\.|`.)*"|'[^']*'/g, m => /(?:^["']|[\\/])gh(?:\.exe)?["']$/.test(m) ? 'gh' : '""');
  const at = /(?:^|[;\n|]|&&|\|\|)\s*(?:&\s*)?(?:\S*[\\/])?(?:gh(?:\.exe)?|\$\{?\w*gh\w*\}?)\s+pr\s+create\b([^;\n|]*)/i.exec(bare);
  return !!at && !/(?:^|\s)(?:--draft|-d|--help|-h)(?=\s|=|$)/.test(at[1]);
}
let body = null;
if (/create_pull_request$/.test(tool)) { if (!inp.draft) body = inp.body || ''; }
else if (typeof inp.command === 'string' && gate(inp.command)) {
  const file = /(?:--body-file|-F)[\s=]+("([^"]+)"|'([^']+)'|(\S+))/.exec(inp.command);
  const p = file && (file[2] || file[3] || file[4]);
  body = p && p !== '-' && fs.existsSync(path.resolve(ev.cwd || process.cwd(), p)) ? fs.readFileSync(path.resolve(ev.cwd || process.cwd(), p), 'utf8') : inp.command;
}
if (body !== null) {
  const r = check(body);
  if (!r.ok) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `PRを出す前にレビューする（REVIEW.md）。/code-review xhigh を通し、PR本文に「## レビュー」を書く：${r.errors.join('／')}` } }));
  }
}
