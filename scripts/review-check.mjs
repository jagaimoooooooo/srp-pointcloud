// checks the "## レビュー" section of a PR body (REVIEW.md): a commit of this PR, and no 重要 left. Used by .github/workflows/review.yml and .claude/hooks/pr-gate.mjs
// usage: node scripts/review-check.mjs body.md [sha ...]   the shas are the commits of the PR, newest last; without them only the section is checked
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export function check(body, shas = []) {
  const m = /^##\s*レビュー\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(body || '');
  if (!m) return { ok: false, errors: ['PR本文に「## レビュー」がない（REVIEW.md の書き方を見る）'], warnings: [] };
  const s = m[1], errors = [], warnings = [], field = k => (new RegExp(`^[ \\t]*[-*][ \\t]*${k}[ \\t]*[:：][ \\t]*(\\S.*)$`, 'm').exec(s) || [])[1]?.trim();
  const commit = field('commit'), how = field('方法'), seen = field('観点'), found = field('指摘'), merge = field('マージ');
  if (!commit || !/^[0-9a-f]{7,40}$/i.test(commit)) errors.push('「- commit: 」に、レビューした commit（7桁以上）を書く');
  for (const [k, v] of [['方法', how], ['観点', seen], ['指摘', found], ['マージ', merge]]) if (!v) errors.push(`「- ${k}: 」がない`);
  if (seen && !/[A-H]\d/.test(seen)) errors.push('「観点」に、見た観点の番号（A1、B2 など）を書く');
  if (merge && !/すぐマージしてよい|承認が要る/.test(merge)) errors.push('「マージ」は「すぐマージしてよい」か「承認が要る」');
  if (merge && /すぐマージしてよい／承認が要る/.test(merge)) errors.push('「マージ」はどちらか1つにする');
  if (found) { const n = /重要\s*(\d+)/.exec(found); if (!n) errors.push('「指摘」に「重要 N」を書く'); else if (+n[1] > 0) errors.push(`重要な指摘が ${n[1]} 件残っている。直してからレビューし直す`); }
  if (commit && shas.length) {
    const i = shas.findIndex(x => x.toLowerCase().startsWith(commit.toLowerCase()));
    if (i < 0) errors.push(`commit ${commit} はこのPRの commit にない`);
    else if (i < shas.length - 1) errors.push(`レビューは ${commit} まで。その後の ${shas.length - 1 - i} 件の commit をレビューし、「- commit: 」を最新に書き換える`);
  }
  return { ok: !errors.length, errors, warnings };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, ...shas] = process.argv.slice(2), r = check(fs.readFileSync(file, 'utf8'), shas);
  for (const w of r.warnings) console.log(`::warning::${w}`);
  for (const e of r.errors) console.log(`::error::${e}`);
  if (r.ok) console.log('レビューの記録: OK'); process.exit(r.ok ? 0 : 1);
}
