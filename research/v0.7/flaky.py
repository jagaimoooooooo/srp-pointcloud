"""Convert the format-7 file of test/roundtrip.py many times; print exit codes and errors. usage: python flaky.py [runs]"""
import os, subprocess, sys, tempfile, re
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')).replace('\\', '/')  # the scripts ran from dist/exp, also two folders down
src = open(ROOT + '/test/roundtrip.py', encoding='utf8').read()
code = src[:src.index('with tempfile.TemporaryDirectory')]  # helpers only, no tests
g = {'__file__': ROOT + '/test/roundtrip.py'}
exec(code, g)
runs = int(sys.argv[1]) if len(sys.argv) > 1 else 10
LIB = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != '-' else ROOT  # folder that holds lib/ (dist/exp/v06lib for the v0.6 converter)
MORE = sys.argv[3:]  # more arguments for convert, e.g. --threads=1
with tempfile.TemporaryDirectory(prefix='srp-flaky-') as T:
    a = os.path.join(T, 'a.las')
    g['make'](a, 7, g['EXTRA'][7], 7)
    bad = 0
    for i in range(runs):
        out = os.path.join(T, f'a{i}.srp')
        c = subprocess.run(['node', LIB + '/lib/node/convert.mjs', a, out, '--page=1', *MORE], capture_output=True, text=True)
        v = subprocess.run(['node', LIB + '/lib/node/verify.mjs', out], capture_output=True, text=True) if c.returncode == 0 else None
        ok = c.returncode == 0 and v.returncode == 0
        bad += not ok
        print(i, 'convert', c.returncode, 'verify', v.returncode if v else '-', '' if ok else (c.stdout[-200:] + c.stderr[-400:] + (v.stdout[-200:] + v.stderr[-200:] if v else '')).replace('\n', ' | '), flush=True)
    print(bad, 'of', runs, 'failed')
