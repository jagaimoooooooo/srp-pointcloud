"""LAS -> SRP -> LAS must give back every byte. Synthetic files, all LAS point formats 0-10.

Covers extra bytes, waveform packets, exact duplicates, dense spots, tiny files, layers, split index pages,
appended surveys, a flipped byte and a file that is cut off. usage: python3 test/roundtrip.py
"""
import json, os, pathlib, struct, subprocess, sys, tempfile
import numpy as np
import lazrs

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib', 'node')
LEN = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67]  # record length of every point format
EXTRA = [0, 5, 0, 3, 0, 2, 4, 0, 0, 1, 0]  # extra bytes added in the test
failed = []


def check(name, ok, note=''):
    print(('ok    ' if ok else 'FAIL  ') + name, note, flush=True)
    if not ok:
        failed.append(name)


def make(path, pf, extra, seed, n=70000, shift=0, tight=False):
    r = np.random.default_rng(seed)
    size = LEN[pf] + extra
    x, y = r.random(n), r.random(n)
    z = 20 * np.sin(x * 9) * np.cos(y * 7) + r.normal(0, .05, n)
    k = r.random(n) < .35  # a dense corner
    x[k] = .3 + .05 * r.random(k.sum())
    y[k] = .6 + .05 * r.random(k.sum())
    rec = r.integers(0, 256, (n, size), dtype=np.uint8)
    rec[:, :12] = np.stack([x * 400000 + shift, y * 400000, z * 1000], 1).astype('<i4').view(np.uint8).reshape(n, 12)
    if tight:  # everything in a cube of 60 units: one node far above 65,536 points, many of them in each cell of the grid
        rec[:, :12] = r.integers(0, 60, (n, 3)).astype('<i4').view(np.uint8).reshape(n, 12)
    rec[:n // 4] = rec[n // 4:n // 4 * 2]  # exact duplicates
    if n > 4000:
        rec[2000:4000, :12] = rec[2000, :12]  # many points in one place
    s = 20 if pf > 5 else 18
    rec[:, s:s + 2] = r.integers(1, 4, n).astype('<u2').view(np.uint8).reshape(n, 2)
    minor = 4 if pf > 5 else 3 if pf in (4, 5) else 2
    hs = {4: 375, 3: 235, 2: 227}[minor]
    H = bytearray(hs)
    H[0:4] = b'LASF'
    H[24], H[25] = 1, minor
    struct.pack_into('<H', H, 94, hs)
    struct.pack_into('<IIBH', H, 96, hs, 0, pf, size)
    struct.pack_into('<I', H, 107, 0 if pf > 5 else n)
    struct.pack_into('<6d', H, 131, .001, .001, .001, 0, 0, 0)
    if pf > 5:
        struct.pack_into('<Q', H, 247, n)
    tail = b''
    if pf in (4, 5, 9, 10):  # waveform packets
        wave = r.integers(0, 256, 5000, dtype=np.uint8).tobytes()
        one = lambda user, i, d: struct.pack('<H16sHQ32s', 0, user, i, len(d), b'') + d
        tail = (one(b'test', 7, b'abc' * 50) if minor == 4 else b'') + one(b'LASF_Spec', 65535, wave)
        start = hs + rec.size
        struct.pack_into('<Q', H, 227, start + (210 if minor == 4 else 0))
        if minor == 4:
            struct.pack_into('<QI', H, 235, start, 2)
    with open(path, 'wb') as f:
        f.write(bytes(H) + rec.tobytes() + tail)
    return rec


def pack(src, dst, pf, extra, sizes):
    """LAS -> LAZ. sizes: points per chunk, or None for the usual 50,000"""
    b = load(src)
    head, rec = bytearray(b[:struct.unpack_from('<I', b, 96)[0]]), body(b)
    vlr = lazrs.LazVlr.new_for_compression(pf, extra, sizes is not None)
    data = vlr.record_data()
    data = data.tobytes() if hasattr(data, 'tobytes') else bytes(data)
    head[104] |= 128
    struct.pack_into('<II', head, 96, len(head) + 54 + len(data), 1)
    with open(dst, 'wb') as f:
        f.write(bytes(head) + struct.pack('<H16sHH32s', 0, b'laszip encoded', 22204, len(data), b'') + data)
        c = lazrs.LasZipCompressor(f, vlr)
        at = 0
        for n in sizes or [len(rec)]:
            c.compress_many(rec[at:at + n].reshape(-1))
            at += n
            if sizes and at < len(rec):
                c.finish_current_chunk()
        c.done()


def body(b):
    off, = struct.unpack_from('<I', b, 96)
    size, = struct.unpack_from('<H', b, 105)
    n = struct.unpack_from('<Q', b, 247)[0] if b[25] == 4 else struct.unpack_from('<I', b, 107)[0]
    return np.frombuffer(b, np.uint8, n * size, off).reshape(n, size)


def load(path):
    with open(path, 'rb') as f:
        return f.read()


def same(a, b):
    return a.shape == b.shape and sorted(map(bytes, a)) == sorted(map(bytes, b))


def run(tool, *args):
    return subprocess.run(['node', os.path.join(SRC, tool + '.mjs'), *args], capture_output=True, text=True)


def intact(path):
    r = run('verify', path)
    return r.returncode == 0 and 'all records identical' in r.stdout, (r.stdout + r.stderr[-300:]).strip()


with tempfile.TemporaryDirectory(prefix='srp-test-') as T:
    p = lambda name: os.path.join(T, name)
    for pf in range(11):
        rec = make(p('a.las'), pf, EXTRA[pf], pf)
        c = run('convert', p('a.las'), p('a.srp'), '--page=%d' % (1 if pf % 2 else 4096))  # odd formats: index split as far as possible
        ok, note = intact(p('a.srp')) if c.returncode == 0 else (False, c.stderr[-300:])
        check(f'format {pf} verify', ok, note)
        if pf % 2:
            check(f'format {pf} has split index pages', ' 0 index pages' not in note)
        run('restore', p('a.srp'), p('b.las'))
        a, b = load(p('a.las')), load(p('b.las'))
        check(f'format {pf} restore', same(rec, body(b)))
        head = 375 if pf > 5 else 235 if pf in (4, 5) else 227
        check(f'format {pf} header and waveforms', a[:head] == b[:head] and a[head + rec.size:] == b[head + rec.size:])

    for pf in (0, 3, 6, 7):  # LAZ, chunks of fixed and of varying size: the chunk table must be read right
        for sizes in (None, [1, 299, 5000, 40000, 700, 24000]):
            rec = make(p('a.las'), pf, 0, 40 + pf)
            pack(p('a.las'), p('a.laz'), pf, 0, sizes)
            c = run('convert', p('a.laz'), p('a.srp'))
            run('restore', p('a.srp'), p('b.las'))
            check(f'LAZ format {pf}, {"varying" if sizes else "fixed"} chunks', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
            with open(p('b.las'), 'wb'):
                pass
            r = subprocess.run(['node', '--input-type=module', '-e', f"import fs from 'fs'; import {{ Las }} from 'copc'; import {{ lazChunks }} from {json.dumps(pathlib.Path(SRC, 'prepare.mjs').resolve().as_uri())}; const p = {json.dumps(p('a.laz'))}, b = fs.readFileSync(p), H = Las.Header.parse(b); console.log(JSON.stringify(lazChunks(p, b.subarray(0, H.pointDataOffset), H, fs.openSync(p, 'r'))?.map(c => c[0]) || null))"], capture_output=True, text=True, cwd=os.path.join(SRC, '..', '..'))
            check(f'LAZ format {pf} chunk table', r.returncode == 0 and json.loads(r.stdout) == (sizes or [50000, 20000]), (r.stdout + r.stderr)[-300:])

    A, B, C = make(p('e1.las'), 7, 0, 1), make(p('e2.las'), 7, 0, 2, 50000, 3000), make(p('e3.las'), 7, 0, 3, 900, 9000)
    run('convert', '2019=' + p('e1.las'), '2024=' + p('e2.las') + ',' + p('e3.las'), p('l.srp'), '--page=1')
    check('layers verify', *intact(p('l.srp')))
    for i, R in enumerate((A, B, C)):
        run('restore', p('l.srp'), p('b.las'), str(i))
        check(f'layers restore source {i}', same(R, body(load(p('b.las')))))

    raw = bytearray(load(p('l.srp')))
    raw[struct.unpack_from('<Q', raw, 120)[0] + 777] ^= 4
    with open(p('x.srp'), 'wb') as f:
        f.write(raw)
    r = run('verify', p('x.srp'))
    check('one flipped bit is found in one node', r.returncode == 1 and '1 damaged nodes' in r.stdout)

    make(p('s.las'), 3, 0, 9, 3)
    run('convert', p('s.las'), p('s.srp'))
    check('file with 3 points', *intact(p('s.srp')))

    make(p('t.las'), 6, 0, 31, 100000, tight=True)
    c = run('convert', p('t.las'), p('t.srp'))
    check('one node with 100,000 points in a small cube', *(intact(p('t.srp')) if c.returncode == 0 else (False, c.stderr[-300:])))

    for pf in (3, 7):  # a cut-out: the restored header must describe the points that are left
        make(p('a.las'), pf, 0, 20 + pf)
        run('convert', p('a.las'), p('box.srp'), '--box=0,0,200,200')
        run('restore', p('box.srp'), p('b.las'))
        b = load(p('b.las'))
        off, size = struct.unpack_from('<I', b, 96)[0], LEN[pf]
        R = np.frombuffer(b, np.uint8, offset=off).reshape(-1, size)
        xyz = R[:, :12].copy().view('<i4')
        rets = np.bincount(R[:, 14] & (15 if pf > 5 else 7), minlength=16)
        got = struct.unpack_from('<16Q', b, 247) if pf > 5 else struct.unpack_from('<6I', b, 107)
        bounds = np.stack([xyz.max(0), xyz.min(0)], 1).reshape(-1) * .001
        check(f'format {pf} box: header fits the points', 0 < len(R) < 70000 and got == (len(R), *rets[1:16 if pf > 5 else 6]) and np.allclose(struct.unpack_from('<6d', b, 179), bounds, 0, 1e-9))
    r = run('convert', ','.join(f'f{i}.las' for i in range(257)), p('many.srp'))
    check('more than 256 input files are refused', r.returncode != 0 and 'at most 256' in r.stderr)

    before = load(p('l.srp'))
    with open(p('ap.srp'), 'wb') as f:
        f.write(before)
    D, E = make(p('e4.las'), 3, 2, 11, 30000, -50000), make(p('e5.las'), 7, 0, 12, 5000)
    for name in ('e4.las', 'e5.las'):
        r = run('append', p('ap.srp'), p(name))
        check('append ' + name, r.returncode == 0, r.stderr[-300:])
    after = load(p('ap.srp'))
    check('append changes 8 old bytes at most', before[:216] == after[:216] and before[224:] == after[224:len(before)])
    check('appended file verify', *intact(p('ap.srp')))
    for i, R in enumerate((A, B, C, D, E)):
        run('restore', p('ap.srp'), p('b.las'), str(i))
        check(f'appended restore source {i}', same(R, body(load(p('b.las')))))
    with open(p('cut.srp'), 'wb') as f:
        f.write(after[:-9])
    check('cut file is refused', run('verify', p('cut.srp')).returncode != 0)

print(f'{len(failed)} failed' if failed else 'all passed')
sys.exit(1 if failed else 0)
