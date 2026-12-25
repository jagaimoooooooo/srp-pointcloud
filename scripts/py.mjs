// npm から Python のスクリプトを動かす: node scripts/py.mjs test/roundtrip.py [引数]
// リポジトリの .venv があればそれを、無ければ python3、python、py -3 の順に使う（Windows には python3 が無いことが多い）
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), win = process.platform === 'win32';
const venv = root + (win ? '.venv/Scripts/python.exe' : '.venv/bin/python');
const found = [[venv], ['python3'], ['python'], ['py', '-3']].find(([c, ...a]) => (c === venv ? existsSync(c) : spawnSync(c, [...a, '--version']).status === 0));
if (!found) { console.error('Python が見つかりません。README の「開発」を見て .venv を作ってください'); process.exit(1); }
const [cmd, ...pre] = found, r = spawnSync(cmd, [...pre, ...process.argv.slice(2)], { stdio: 'inherit', cwd: root });
process.exit(r.status ?? 1);
