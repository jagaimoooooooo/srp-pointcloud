"""Damaged files: many small SRP files with one thing broken in each. Nothing may crash, hang or pass wrong points as right.

- srp-convert verify and the Node.js reader end by themselves, one file after the other
- damage that no checksum was made to fit is always noticed
- when one of them says that all records are identical, it gives back exactly the points of the sources (#165). Not asked where the
  checksum of a header or of the extra data at the end was made to fit the damage (*), nor of the pointer to the next part, which has none
A panic inside srp-convert is not seen here: it ends as an ordinary refusal (run in lib/rust/src/read.rs).
Case i of a file is the same on every run. usage: python3 test/fuzz.py [cases per file, default 300] [first case, default 0]
"""
import hashlib, json, os, random, struct, subprocess, sys, tempfile, time, zlib
from las import NATIVE, body, load, make, seal

HERE = os.path.dirname(os.path.abspath(__file__))
CASES, FIRST = int(sys.argv[1]) if len(sys.argv) > 1 else 300, int(sys.argv[2]) if len(sys.argv) > 2 else 0
LOOSE = ('header*', 'extra*', 'next part')  # where wrong points can pass as right, see above
BATCH, LIMIT = 25, 20  # files per Node.js process, seconds for one file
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


def broken(good, units, name, i):
    """case i: the damaged file, and what was done to it"""
    r, b = random.Random(f'{name} {i}'), bytearray(good)
    base = r.choice([0, struct.unpack_from('<Q', good, 216)[0]])
    all_ = regions(good, base)
    what, lo, hi = r.choice([*all_, ('cut', 0, 0), ('index', 0, 0), ('index', 0, 0)])
    if what == 'cut':
        n = r.randrange(len(good))
        return b[:n], what, f'at {n}'
    if what != 'index':
        note = hurt(r, b, lo, hi)
        if r.random() < .6 and what != 'directory':  # with checksums that fit again: a wrong writer, and the only way to the checks behind them
            for at, n in units:
                if at < hi and at + n > lo:
                    struct.pack_into('<I', b, at + n, zlib.crc32(b[at:at + n]))
            try:
                seal(b, base, more=what != 'header')
            except struct.error:  # a place outside of the file
                pass
            what += '*'
        elif what == 'header' and b[:base + 216] + b[base + 224:] == good[:base + 216] + good[base + 224:]:
            what = 'next part'
        return b, what, note
    # inside the index, with a checksum that fits again: a wrong writer, or the only way to the checks behind the checksum
    _, lo, hi = all_[1]
    d = bytearray(zlib.decompress(good[lo:hi], -15))
    jl = struct.unpack_from('<I', d)[0]
    tables = 4 + jl + 426 * 128
    note = hurt(r, d, *r.choice([(0, 4 + jl), (4 + jl, tables), (tables, len(d)), (tables, len(d))]))
    return repack(good, base, d), what, note


def points(rec):
    return hashlib.sha1(b''.join(sorted(map(bytes, rec)))).hexdigest()


def program(*args, limit=LIMIT):
    return subprocess.run(args, capture_output=True, encoding='utf-8', errors='replace', timeout=limit)


def convert(*args):
    return program(NATIVE, *args)


def reader(files):
    """what fuzz.mjs says about each file. One that stops Node.js costs its own line, not those of the files behind it"""
    said = []
    while len(said) < len(files):
        try:
            q = program('node', os.path.join(HERE, 'fuzz.mjs'), *files[len(said):], limit=LIMIT + 2 * len(files))
            out, end = q.stdout, f'ended with {q.returncode}: {q.stderr[-300:]}'
        except subprocess.TimeoutExpired as e:
            out, end = e.stdout or b'', 'hangs'
            out = out if isinstance(out, str) else out.decode('utf-8', 'replace')  # bytes, but not on Windows
        said += [json.loads(line) for line in out.split('\n')[:-1]]  # not splitlines: a message may hold other line ends
        if len(said) < len(files):
            said.append([None, 0, end, []])
    return said


def repack(good, base, d):
    """the file with the index d in place of its own, behind everything else, and with a checksum that fits"""
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    b, z = bytearray(good), c.compress(bytes(d)) + c.flush()
    struct.pack_into('<QII', b, base + 88, len(b) - base, len(z), len(d))
    struct.pack_into('<I', b, base + 184, zlib.crc32(z))
    return seal(b + z, base, more=False)


failed, count, slow, differ = [], {}, 0, 0
with tempfile.TemporaryDirectory(prefix='srp-fuzz-') as T:
    p = lambda name: os.path.join(T, name)
    # RGB and waveforms, no waveforms but extra bytes and two scanners, no colour; index split or not; every file with an appended part
    for name, pf, extra, more in [('format 5', 5, 0, '--page=4'), ('format 7', 7, 2, '--page=4096'), ('format 1', 1, 0, '--page=1')]:
        want = [points(make(p(f'{i}.las'), pf, extra, 40 + i, n=3000, scanners=pf == 7)) for i in (0, 1)]
        for args in (['0.las', 'a.srp', more], ['append', 'a.srp', '1.las', more]):
            r = convert(*(p(a) if a[-4:] in ('.las', '.srp') else a for a in args))
            if r.returncode:
                sys.exit(f'{name}: {r.stderr}')
        good = load(p('a.srp'))
        whole = [good, *(repack(good, regions(good, b)[0][1], zlib.decompress(good[slice(*regions(good, b)[1][1:])], -15)) for b in (0, struct.unpack_from('<Q', good, 216)[0]))]
        for k, b in enumerate(whole):  # a reader that refuses everything would pass all that follows
            with open(p(f'whole{k}.srp'), 'wb') as f:
                f.write(b)
            if convert('verify', p(f'whole{k}.srp')).returncode:
                sys.exit(f'{name}: srp-convert refuses the undamaged file {k}')
        for k, (bad, _, why, sums) in enumerate(reader([p(f'whole{k}.srp') for k in range(len(whole))])):
            if bad != 0 or sums != want:
                sys.exit(f'{name}: the Node.js reader refuses the undamaged file {k}, or reads other points: {why}')
        units = json.loads(program('node', os.path.join(HERE, 'fuzz.mjs'), '--units', p('a.srp')).stdout)
        for start in range(FIRST, FIRST + CASES, BATCH):
            todo = []
            for i in range(start, min(start + BATCH, FIRST + CASES)):
                b, what, note = broken(good, units, name, i)
                with open(p(f'{i}.srp'), 'wb') as f:
                    f.write(b)
                wrong, t = [], time.time()
                try:
                    q = convert('verify', p(f'{i}.srp'))
                    code = q.returncode
                    if code not in (0, 1):
                        wrong.append(f'verify ended with {code}: {q.stderr[-300:]}')
                except subprocess.TimeoutExpired:
                    code = None
                    wrong.append('verify hangs')
                slow = max(slow, time.time() - t)
                if code == 0 and what not in LOOSE:
                    for k in (0, 1):
                        try:
                            q = convert('restore', p(f'{i}.srp'), p('b.las'), str(k))
                        except subprocess.TimeoutExpired:
                            wrong.append(f'restore of source {k} hangs')
                            continue
                        if q.returncode or points(body(load(p('b.las')))) != want[k]:
                            wrong.append(f'verify says identical, but source {k} is not: {q.stderr[-300:]}')
                seen = b != good and what[-1] != '*' and what not in ('index', 'next part')  # a checksum tells it
                if code == 0 and seen:
                    wrong.append('verify does not notice the damage')
                todo.append((i, what, note, code, wrong, seen))
            for (i, what, note, code, wrong, seen), (bad, ms, why, sums) in zip(todo, reader([p(f'{c[0]}.srp') for c in todo])):
                slow = max(slow, ms / 1000)
                if bad is None:
                    wrong.append(f'the Node.js reader {why}')
                elif ms > 1000 * LIMIT:
                    wrong.append(f'the Node.js reader takes {ms / 1000:.0f} s')
                elif bad == 0 and what not in LOOSE and sums != want:
                    wrong.append('the Node.js reader says identical, but the points are not')
                if bad == 0 and seen:
                    wrong.append('the Node.js reader does not notice the damage')
                differ += None not in (bad, code) and bad != code
                found, total = count.get(what, (0, 0))
                count[what] = (found + bool(code), total + 1)
                if wrong:
                    failed.append(i)
                    print(f'FAIL  {name}, case {i}, {what}, {note}: ' + '; '.join(wrong), flush=True)
                os.remove(p(f'{i}.srp'))
print(', '.join(f'{k} {a}/{b}' for k, (a, b) in sorted(count.items())), f'damaged files refused. Slowest {slow:.1f} s, the two readers disagree on {differ}, {len(failed)} wrong')
sys.exit(bool(failed))
