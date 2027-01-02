"""The Rust converter must write the same bytes on every system, with any number of cores.

usage: python3 test/same_output.py path/to/srp-convert (or to the WebAssembly module, .mjs)
The input is made of whole numbers only, so it is the same everywhere too. If a change of the converter changes the file on purpose, put the new
SHA-256 here.
"""
import hashlib, os, subprocess, sys, tempfile
import numpy as np
from las import make, pack

WANT = '7b41973bae896f73146fc4dc3785c813160a433af710decfeb33ec4e7a278bc3'
N = 300000

with tempfile.TemporaryDirectory(prefix='srp-same-') as T:
    las, laz = os.path.join(T, 'a.las'), os.path.join(T, 'a.laz')
    make(las, 7, 0, 5, 4)  # only its header is used
    r = np.random.default_rng(5)
    i = np.arange(N, dtype=np.int64)
    x, y = r.integers(0, 300000, N), i * 200000 // N + r.integers(0, 60, N)  # lines of a scanner that flies along y
    rec = np.zeros((N, 36), np.uint8)
    put = lambda at, v, t: rec.__setitem__((slice(None), slice(at, at + np.dtype(t).itemsize)), v.astype(t).view(np.uint8).reshape(N, -1))
    z = (x // 1000 * 7 % 90) * 40 + (y // 1000 * 3 % 70) * 25 + r.integers(0, 30, N)
    put(0, x, '<i4'); put(4, y, '<i4'); put(8, z, '<i4')
    put(12, 2000 + z // 4, '<u2'); put(14, np.full(N, 17), 'u1'); put(16, 2 + (z > 3000) * 3, 'u1'); put(18, (x - 150000) // 40, '<i2'); put(20, 1 + i * 3 // N, '<u2')
    put(22, (i * 7 + r.integers(0, 3, N)) / 1048576 + 300000000, '<f8')
    for c in range(3):
        put(30 + 2 * c, (60 + 30 * c + z // 50) * 256, '<u2')
    with open(las, 'rb') as f:
        head = bytearray(f.read(375))
    head[247:255] = N.to_bytes(8, 'little')
    with open(las, 'wb') as f:
        f.write(bytes(head) + rec.tobytes())
    pack(las, laz, 7, 0, None)
    bad = False
    for threads in (1, 4):
        out = os.path.join(T, f'{threads}.srp')
        r = subprocess.run([*(['node'] if sys.argv[1].endswith('.mjs') else []), os.path.abspath(sys.argv[1]), laz, out, f'--threads={threads}'], capture_output=True, text=True)
        if r.returncode:
            sys.exit(r.stderr)
        with open(out, 'rb') as f:
            got = hashlib.sha256(f.read()).hexdigest()
        bad |= got != WANT
        print(f'{threads} cores: {got}', 'ok' if got == WANT else 'DIFFERENT')
    if '-v' in sys.argv:
        print(r.stdout)
sys.exit(bad)
