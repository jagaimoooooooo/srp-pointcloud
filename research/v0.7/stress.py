"""Converter crash hunt: convert the small files of test/roundtrip.py (formats 3 and 7) many times, JOBS at once.
usage: python stress.py runs jobs lib-folder [node flags...]; prints every failure with the last lines of stdout"""
import os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')).replace('\\', '/')  # the scripts ran from dist/exp, also two folders down
src = open(ROOT + '/test/roundtrip.py', encoding='utf8').read()
sys.path.insert(0, ROOT + '/test')  # roundtrip.py reads las.py from there
g = {'__file__': ROOT + '/test/roundtrip.py'}
exec(src[:src.index('with tempfile.TemporaryDirectory')], g)
runs, jobs, lib, flags = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], sys.argv[4:]
with tempfile.TemporaryDirectory(prefix='srp-stress-') as T:
    ins = []
    for pf in (3, 7):
        a = os.path.join(T, f'a{pf}.las'); g['make'](a, pf, g['EXTRA'][pf], pf); ins.append(a)
    def one(i):
        c = subprocess.run(['node', *flags, lib + '/lib/node/convert.mjs', ins[i % 2], os.path.join(T, f'o{i}.srp'), '--page=1'], capture_output=True, text=True)
        try: os.remove(os.path.join(T, f'o{i}.srp'))
        except OSError: pass
        return i, c.returncode, c.stdout.strip().splitlines()[-2:], c.stderr[-200:]
    bad = 0
    with ThreadPoolExecutor(jobs) as ex:
        for i, code, out, err in ex.map(one, range(runs)):
            if code:
                bad += 1; print(i, 'exit', code, hex(code & 0xffffffff), '| last:', ' / '.join(out), '|', err.replace('\n', ' '), flush=True)
    print(bad, 'of', runs, 'crashed', 'flags', flags, flush=True)
