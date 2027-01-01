"""Damaged files: many small SRP files with one thing broken in each. Nothing may crash, hang or pass wrong points as right.

- srp-convert verify and the Node.js reader end by themselves, one file after the other
- when one of them says that all records are identical, it gives back exactly the points of the sources. Not asked of damage
  to the header and the extra data at the end, which have no checksum (#162)
Case i of a file is the same on every run. usage: python3 test/fuzz.py [cases per file, default 300] [first case, default 0]
"""
import hashlib, json, os, random, struct, subprocess, sys, tempfile, time, zlib
from las import NATIVE, body, load, make, pack

HERE = os.path.dirname(os.path.abspath(__file__))
CASES, FIRST = int(sys.argv[1]) if len(sys.argv) > 1 else 300, int(sys.argv[2]) if len(sys.argv) > 2 else 0
BATCH, LIMIT = 100, 20  # files per Node.js process, seconds for one file
ODD = [0, 1, 2, 0x7f, 0x80, 0xff, 0xffff, 0x7fffffff, 0x80000000, 0xffffffff, 2**53, 2**63 - 1, 2**64 - 1]


def regions(s, base=0):
    """name, start and end of everything in the part that starts at base"""
    u64 = lambda o: base + struct.unpack_from('<Q', s, base + o)[0]
    at = {'core': u64(112), 'fine': u64(120), 'class': u64(224), 'style': u64(128), 'cold': u64(136), 'extra': u64(144)}
    names, ends = list(at), [*list(at.values())[1:], u64(152)]
    return [('header', base, base + 256), ('directory', u64(88), u64(88) + struct.unpack_from('<I', s, base + 96)[0]), *((n, at[n], e) for n, e in zip(names, ends) if e > at[n])]


def hurt(r, b, lo, hi):
    """breaks b[lo:hi] in one way"""
    kind, at = r.choice(['bit', 'byte', 'number', 'noise', 'copy', 'zero']), r.randrange(lo, hi)
    n = min(r.choice([2, 4, 8, 64, 512]), hi - at)
    if kind == 'bit':
        b[at] ^= 1 << r.randrange(8)
    elif kind == 'byte':
        b[at] = r.randrange(256)
    elif kind == 'number':  # a length, a count or a place that cannot be
        w = r.choice([w for w in (1, 2, 4, 8) if w <= hi - at] or [1])
        at -= (at - lo) % w
        b[at:at + w] = (r.choice(ODD) & 256**w - 1).to_bytes(w, 'little')
    elif kind == 'noise':
        b[at:at + n] = r.randbytes(n)
    elif kind == 'copy':
        q = r.randrange(lo, hi - n + 1)
        b[at:at + n] = b[q:q + n]
    else:
        b[at:at + n] = bytes(n)
    return f'{kind} at {at - lo}'


def broken(good, name, i):
    """case i: the damaged file, and what was done to it"""
    r, b = random.Random(f'{name} {i}'), bytearray(good)
    base = r.choice([0, struct.unpack_from('<Q', good, 216)[0]])
    all_ = regions(good, base)
    what, lo, hi = r.choice([*all_, ('cut', 0, 0), ('index', 0, 0), ('index', 0, 0)])
    if what == 'cut':
        n = r.randrange(len(good))
        return b[:n], what, f'at {n}'
    if what != 'index':
        return b, what, hurt(r, b, lo, hi)
    # inside the index, with a checksum that fits again: a wrong writer, or the only way to the checks behind the checksum
    _, lo, hi = all_[1]
    d = bytearray(zlib.decompress(good[lo:hi], -15))
    jl = struct.unpack_from('<I', d)[0]
    tables = 4 + jl + 426 * 128
    note = hurt(r, d, *r.choice([(0, 4 + jl), (4 + jl, tables), (tables, len(d)), (tables, len(d))]))
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    z = c.compress(bytes(d)) + c.flush()
    struct.pack_into('<QII', b, base + 88, len(b) - base, len(z), len(d))
    struct.pack_into('<I', b, base + 184, zlib.crc32(z))
    return b + z, what, note


def points(rec):
    return hashlib.sha1(b''.join(sorted(map(bytes, rec)))).hexdigest()


def program(*args):
    return subprocess.run([NATIVE, *args], capture_output=True, text=True, errors='replace', timeout=LIMIT)


failed, count, slow = [], {}, 0
with tempfile.TemporaryDirectory(prefix='srp-fuzz-') as T:
    p = lambda name: os.path.join(T, name)
    # RGB and waveforms, classes and times, no colour; index split or not; every file with an appended part
    for name, pf, extra, more in [('format 3', 3, 0, '--page=4'), ('format 7', 7, 2, '--page=4096'), ('format 1', 1, 0, '--page=1')]:
        want = [points(make(p(f'{i}.las'), pf, extra, 40 + i, n=3000)) for i in (0, 1)]
        for args in (['0.las', 'a.srp', more], ['append', 'a.srp', '1.las', more]):
            r = program(*(p(a) if a[-4:] in ('.las', '.srp') else a for a in args))
            if r.returncode:
                sys.exit(f'{name}: {r.stderr}')
        good = open(p('a.srp'), 'rb').read()
        for start in range(FIRST, FIRST + CASES, BATCH):
            todo = []
            for i in range(start, min(start + BATCH, FIRST + CASES)):
                b, what, note = broken(good, name, i)
                with open(p(f'{i}.srp'), 'wb') as f:
                    f.write(b)
                wrong, t = [], time.time()
                try:
                    q = program('verify', p(f'{i}.srp'))
                    code = q.returncode
                    if code not in (0, 1):
                        wrong.append(f'verify ended with {code}: {q.stderr[-300:]}')
                except subprocess.TimeoutExpired:
                    code = None
                    wrong.append('verify hangs')
                slow = max(slow, time.time() - t)
                if code == 0 and what not in ('header', 'extra'):
                    for k in (0, 1):
                        q = program('restore', p(f'{i}.srp'), p('b.las'), str(k))
                        if q.returncode or points(body(load(p('b.las')))) != want[k]:
                            wrong.append(f'verify says identical, but source {k} is not: {q.stderr[-300:]}')
                todo.append((i, what, note, code, wrong))
            said, out = [], ''
            while len(said) < len(todo):  # a file that stops Node.js costs its own line, not those of the files behind it
                try:
                    q = subprocess.run(['node', os.path.join(HERE, 'fuzz.mjs'), *(p(f'{c[0]}.srp') for c in todo[len(said):])], capture_output=True, text=True, timeout=LIMIT * 3)
                    out, end = q.stdout, f'ended with {q.returncode}: {q.stderr[-300:]}'
                except subprocess.TimeoutExpired as e:
                    out, end = (e.stdout or b'').decode(), 'hangs'
                said += map(json.loads, out.splitlines())
                if len(said) < len(todo):
                    said.append([None, 0, end, []])
            for (i, what, note, code, wrong), (bad, ms, why, sums) in zip(todo, said):
                slow = max(slow, ms / 1000)
                if bad is None:
                    wrong.append(f'the Node.js reader {why}')
                elif bad == 0 and what not in ('header', 'extra') and sums != want:
                    wrong.append('the Node.js reader says identical, but the points are not')
                found, total = count.get(what, (0, 0))
                count[what] = (found + bool(code), total + 1)
                if wrong:
                    failed.append(i)
                    print(f'FAIL  {name}, case {i}, {what}, {note}: ' + '; '.join(wrong), flush=True)
                os.remove(p(f'{i}.srp'))
print(', '.join(f'{k} {a}/{b}' for k, (a, b) in sorted(count.items())), f'damaged files refused. Slowest {slow:.1f} s, {len(failed)} wrong')
sys.exit(bool(failed))
