// 開発環境を整える: npm run setup
// npm の依存を入れ、.venv を作って requirements-dev.txt（試験、計測、復号器のビルドに使う）を入れる
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), win = process.platform === 'win32';
const run = (cmd, args) => { console.log('> ' + [cmd, ...args].join(' ')); const r = cmd === 'npm' ? spawnSync(['npm', ...args].join(' '), { stdio: 'inherit', cwd: root, shell: true }) : spawnSync(cmd, args, { stdio: 'inherit', cwd: root }); if (r.status !== 0) process.exit(r.status ?? 1); };
const venv = root + (win ? '.venv/Scripts/python.exe' : '.venv/bin/python');

run('npm', ['ci', '--no-audit', '--no-fund']);
if (!existsSync(venv)) {
  const py = [['python3'], ['python'], ['py', '-3']].find(([c, ...a]) => spawnSync(c, [...a, '--version']).status === 0);
  if (!py) { console.error('Python 3 が見つかりません。入れてから、もう一度実行してください'); process.exit(1); }
  run(py[0], [...py.slice(1), '-m', 'venv', '.venv']);
}
run(venv, ['-m', 'pip', 'install', '-q', '-r', 'requirements-dev.txt']);
console.log('\n済み。ブラウザの試験と計測は、手元の Chrome を使う（見つからなければ CHROME にパスを入れる）');
