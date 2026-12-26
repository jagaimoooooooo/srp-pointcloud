"""LAS -> SRP -> LAS must give back every byte. Synthetic files, all LAS point formats 0-10.

Covers extra bytes, waveform packets, exact duplicates, dense spots, tiny files, layers, split index pages,
appended surveys, a flipped byte and a file that is cut off. usage: python3 test/roundtrip.py
"""
import json, os, pathlib, struct, subprocess, sys, tempfile
import lazrs
import numpy as np
from las import LEN, body, load, make, pack

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib', 'node')
EXTRA = [0, 5, 0, 3, 0, 2, 4, 0, 0, 1, 0]  # extra bytes added in the test
failed = []


def check(name, ok, note=''):
    print(('ok    ' if ok else 'FAIL  ') + name, note, flush=True)
    if not ok:
        failed.append(name)


def same(a, b):
    return a.shape == b.shape and sorted(map(bytes, a)) == sorted(map(bytes, b))


def run(tool, *args):
    if tool == 'convert' and os.environ.get('SRP_CONVERT'):  # another converter, e.g. lib/rust/target/release/srp-convert
        return subprocess.run([os.path.abspath(os.environ['SRP_CONVERT']), *args], capture_output=True, text=True, timeout=60)
    if tool == 'append' and (os.environ.get('SRP_CONVERT') or '.mjs')[-4:] != '.mjs':  # a program can append as well, the WebAssembly module cannot
        return run('convert', 'append', *args)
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
        r = subprocess.run(['node', os.path.join(os.path.dirname(SRC), '..', 'test', 'point.mjs'), p('a.srp')], capture_output=True, text=True)
        check(f'format {pf} single points', r.returncode == 0, (r.stdout + r.stderr[-300:]).strip())
        run('restore', p('a.srp'), p('b.las'))
        a, b = load(p('a.las')), load(p('b.las'))
        check(f'format {pf} restore', same(rec, body(b)))
        head = 375 if pf > 5 else 235 if pf in (4, 5) else 227
        check(f'format {pf} header and waveforms', a[:head] == b[:head] and a[head + rec.size:] == b[head + rec.size:])

    for pf in (0, 3, 6, 7):  # LAZ, chunks of fixed and of varying size: the chunk table must be read right
        for sizes in (None, [1, 299, 5000, 40000, 700, 24000], [1, 299, 0, 5000, 40000, 700, 24000]):  # the last: an empty chunk, from a writer that closed one twice
            rec = make(p('a.las'), pf, 0, 40 + pf)
            pack(p('a.las'), p('a.laz'), pf, 0, sizes)
            c = run('convert', p('a.laz'), p('a.srp'))
            run('restore', p('a.srp'), p('b.las'))
            check(f'LAZ format {pf}, {("varying, with an empty one" if 0 in sizes else "varying") if sizes else "fixed"} chunks', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
            with open(p('b.las'), 'wb'):
                pass
            r = subprocess.run(['node', '--input-type=module', '-e', f"import fs from 'fs'; import {{ Las }} from 'copc'; import {{ lazChunks }} from {json.dumps(pathlib.Path(SRC, 'laz.mjs').resolve().as_uri())}; const p = {json.dumps(p('a.laz'))}, b = fs.readFileSync(p), H = Las.Header.parse(b); console.log(JSON.stringify((await lazChunks(b.subarray(0, H.pointDataOffset), H, b.length, (at, n) => b.subarray(at, at + n)))?.map(c => c[0]) || null))"], capture_output=True, text=True, cwd=os.path.join(SRC, '..', '..'))
            check(f'LAZ format {pf} chunk table', r.returncode == 0 and json.loads(r.stdout) == ([s for s in sizes if s] if sizes else [50000, 20000]), (r.stdout + r.stderr)[-300:])

    # files of old writers: they can only be unpacked from front to back. The Node.js converter stops at them with an error inside laz-perf
    for pf, old in ((1, 'no table'), (3, 'one piece'), (7, 'no table')) if os.environ.get('SRP_CONVERT') else ():
        rec = make(p('a.las'), pf, 0, 60 + pf, 120000)
        pack(p('a.las'), p('a.laz'), pf, 0, [120000] if old == 'one piece' else None, old)
        c = run('convert', p('a.laz'), p('a.srp'))
        run('restore', p('a.srp'), p('b.las'))
        check(f'LAZ format {pf}, {old}', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
        with open(p('b.las'), 'wb'):
            pass
    # a header that counts fewer points than the file holds. A whole chunk too few (100,000 of 120,000) shows in the chunk table: the Node converter stops (#35).
    # The Rust one has its own cases below (#25, PR #36). One point too few hides in the last chunk of a fixed-size table,
    # which has no counts: only the Rust converter notices it (it checks where reading ends), and only it reads the old writers' files
    rust = [(pf, None, 119999) for pf in (3, 7)] + [(1, 'no table', 119999), (3, 'one piece', 119999), (7, 'no table', 119999)]
    for pf in (3, 7):  # a fixed-size table with one more, empty chunk at its end is a right file. A count that is far too big stops, without using up the memory
        rec = make(p('a.las'), pf, 0, 110 + pf, 100000)
        pack(p('a.las'), p('a.laz'), pf, 0, None)
        b = load(p('a.laz'))
        start, = struct.unpack_from('<I', b, 96)
        table, = struct.unpack_from('<q', b, start)
        vlr = lazrs.LazVlr.new_for_compression(pf, 0, False)
        empty = 4 + 4 * 10 if pf == 7 else 0  # as a writer leaves it: in format 7, the count 0 and the size of each of the 10 layers; before, nothing
        with open(p('a.laz'), 'r+b') as f:
            f.seek(start)
            list_ = lazrs.read_chunk_table(f, vlr)
            f.seek(start)
            f.write(struct.pack('<q', table + empty))
            f.seek(table)
            f.write(bytes(empty))
            lazrs.write_chunk_table(f, [*list_, (0, empty)], vlr)
            f.truncate()
        for q in ('b.las', 'rest.srp'):
            if os.path.exists(p(q)):
                os.remove(p(q))
        c = run('convert', p('a.laz'), p('rest.srp')) if not (os.environ.get('SRP_CONVERT') and pf == 7) else None  # the Rust one still stops on it (#63)
        if c:
            run('restore', p('rest.srp'), p('b.las'))
            check(f'LAZ format {pf}, fixed chunks and an empty one at the end', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
        pack(p('a.las'), p('a.laz'), pf, 0, None)  # the header and the points are right, only the end of the table is lost. laz-perf cannot read it from the front (it crashed): stop and say so
        b = load(p('a.laz'))
        with open(p('few.laz'), 'wb') as f:
            f.write(b[:-6])
        for q in ('b.las', 'rest.srp'):
            if os.path.exists(p(q)):
                os.remove(p(q))
        c = run('convert', p('few.laz'), p('rest.srp'))
        if os.environ.get('SRP_CONVERT'):  # the Rust one reads it from the front
            run('restore', p('rest.srp'), p('b.las'))
            check(f'LAZ format {pf}, fixed chunks, the table cut short, is read', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
        else:
            check(f'LAZ format {pf}, fixed chunks, the table cut short, is refused with a reason', c.returncode != 0 and 'srp-convert' in c.stderr and not os.path.exists(p('rest.srp')), c.stderr[-300:])
        if pf == 7:  # a chunk past the header's count whose first point has a raw X of 0 is not empty: it holds points, and they are not dropped
            make(p('a.las'), pf, 0, 120 + pf, 120000)
            b = bytearray(load(p('a.las')))
            b[375 + 100000 * 36:375 + 100000 * 36 + 4] = bytes(4)
            with open(p('a.las'), 'wb') as f:
                f.write(b)
            pack(p('a.las'), p('few.laz'), pf, 0, None)
            b = bytearray(load(p('few.laz')))
            struct.pack_into('<Q', b, 247, 100000)
            with open(p('few.laz'), 'wb') as f:
                f.write(b)
            if os.path.exists(p('few.srp')):
                os.remove(p('few.srp'))
            c = run('convert', p('few.laz'), p('few.srp'))
            check('LAZ format 7, 20000 points too few in the header, the next chunk beginning at X 0, is noticed', c.returncode != 0 and not os.path.exists(p('few.srp')), c.stderr[-300:])
        for sizes in (None, [30000, 40000, 30000]) if not os.environ.get('SRP_CONVERT') else ():  # the Rust one is not checked for this yet
            pack(p('a.las'), p('a.laz'), pf, 0, sizes)
            b = bytearray(load(p('a.laz')))
            table, = struct.unpack_from('<q', b, start)
            struct.pack_into('<I', b, table + 4, 0xffffffff)
            with open(p('few.laz'), 'wb') as f:
                f.write(b)
            if os.path.exists(p('few.srp')):
                os.remove(p('few.srp'))
            c = run('convert', p('few.laz'), p('few.srp'))
            check(f'LAZ format {pf}, {"varying" if sizes else "fixed"} chunks, a table that says 4294967295 chunks, is refused', c.returncode != 0 and 'chunk' in c.stderr and not os.path.exists(p('few.srp')), c.stderr[-300:])
    for pf, old, n in rust if os.environ.get('SRP_CONVERT') else [(pf, None, 100000) for pf in (3, 7)]:
        make(p('a.las'), pf, 0, 60 + pf, 120000)
        pack(p('a.las'), p('few.laz'), pf, 0, [120000] if old == 'one piece' else None, old)
        b = bytearray(load(p('few.laz')))
        struct.pack_into('<I', b, 247 if pf > 5 else 107, n)
        with open(p('few.laz'), 'wb') as f:
            f.write(b)
        if os.path.exists(p('few.srp')):
            os.remove(p('few.srp'))
        c = run('convert', p('few.laz'), p('few.srp'))
        check(f'LAZ format {pf}, {old or "with a table"}: {120000 - n} point{"s" if 120000 - n > 1 else ""} too few in the header is noticed', c.returncode != 0 and not os.path.exists(p('few.srp')), c.stderr[-300:])
    for pf, sizes, says in ((3, None, 100000), (7, None, 100000), (7, [50000, 20000, 50000], 100000), (7, None, 0)) if os.environ.get('SRP_CONVERT') else ():
        make(p('a.las'), pf, 0, 70 + pf, 120000)  # the header lacks whole chunks
        pack(p('a.las'), p('few.laz'), pf, 0, sizes)
        b = bytearray(load(p('few.laz')))
        struct.pack_into('<Q' if pf > 5 else '<I', b, 247 if pf > 5 else 107, says)
        if not says:
            struct.pack_into('<I', b, 107, 120000)
        with open(p('few.laz'), 'wb') as f:
            f.write(b)
        c = run('convert', p('few.laz'), p('few.srp'))
        check(f'LAZ format {pf}, {"varying" if sizes else "fixed"} chunks: {says} instead of 120000 points in the header is noticed', c.returncode != 0 and not os.path.exists(p('few.srp')), c.stderr[-300:])
    for pf, n in ((3, 100000), (7, 100000), (3, 120000), (7, 120000)) if os.environ.get('SRP_CONVERT') else ():
        rec = make(p('a.las'), pf, 0, 80 + pf, n)
        pack(p('a.las'), p('a.laz'), pf, 0, None)
        whole = load(p('a.laz'))
        start, = struct.unpack_from('<I', whole, 96)
        table, = struct.unpack_from('<q', whole, start)
        lost = whole[:start] + struct.pack('<q', -1) + whole[start + 8:]  # the table is there, its place is lost
        for name, b, good in (('whole', whole, True), ('a table cut short', lost[:table + 9], True), ('a table nobody points to', lost + b'?' * 30, True), ('zeros', lost[:table] + bytes(100001), False), ('a list of other chunks', lost[:table] + lost[table:table + 8] + b'?' * 30, False), ('half of the points as zeros', lost[:table // 2] + bytes(len(lost) - table // 2), False), ('something else', lost[:table] + b'?' * 100, False)):
            with open(p('rest.laz'), 'wb') as f:
                f.write(b)
            for q in ('b.las', 'rest.srp'):
                if os.path.exists(p(q)):
                    os.remove(p(q))
            c = run('convert', p('rest.laz'), p('rest.srp'))
            if good:
                run('restore', p('rest.srp'), p('b.las'))
            check(f'LAZ format {pf}, {n} points, behind them {name}: {"read" if good else "refused"}', (c.returncode == 0 and same(rec, body(load(p('b.las'))))) if good else c.returncode != 0 and not os.path.exists(p('rest.srp')), c.stderr[-300:])
    for pf in (4, 5, 9, 10) if os.environ.get('SRP_CONVERT') else ():
        rec = make(p('a.las'), pf, 0, 90 + pf)
        whole_las, end = load(p('a.las')), (375 if pf > 5 else 235) + rec.size
        for name, n in (('right behind the points', end), ('in the header of the first EVLR', end + 30), ('a byte early', len(whole_las) - 1)):
            with open(p('few.las'), 'wb') as f:
                f.write(whole_las[:n])
            c = run('convert', p('few.las'), p('few.srp'))
            check(f'format {pf} with waveforms, cut off {name}, is refused', c.returncode != 0 and 'waveforms' in c.stderr and not os.path.exists(p('few.srp')), c.stderr[-300:])
            if os.path.exists(p('few.srp')):
                os.remove(p('few.srp'))
    for pf in (9, 10):  # LAS 1.4: the EVLRs counted do not reach the waveforms (#42)
        rec = make(p('a.las'), pf, 0, 92 + pf)
        for says in (0, 1):
            b = bytearray(load(p('a.las')))
            struct.pack_into('<I', b, 243, says)
            with open(p('few.las'), 'wb') as f:
                f.write(b)
            if os.path.exists(p('few.srp')):
                os.remove(p('few.srp'))
            c = run('convert', p('few.las'), p('few.srp'))
            check(f'format {pf}, {says} of 2 EVLRs in the header, the waveforms past them, is refused', c.returncode != 0 and 'waveforms' in c.stderr and not os.path.exists(p('few.srp')), c.stderr[-300:])
        b = bytearray(load(p('a.las')))  # the header points into the first EVLR, where no waveforms begin: nothing is lost, keep the file as it is
        struct.pack_into('<Q', b, 227, struct.unpack_from('<Q', b, 235)[0] + 60)
        with open(p('few.las'), 'wb') as f:
            f.write(b)
        c = run('convert', p('few.las'), p('few.srp'))
        run('restore', p('few.srp'), p('b.las'))
        r, e = load(p('b.las')), 375 + rec.size
        check(f'format {pf}, the waveforms placed inside another EVLR, is read', c.returncode == 0 and r[:375] == b[:375] and r[e:] == b[e:] and same(rec, body(r)), c.stderr[-300:])
        os.remove(p('few.srp'))
    rec = make(p('a.las'), 4, 0, 88)  # waveforms in a file of their own
    b = bytearray(load(p('a.las'))[:235 + rec.size])
    b[6] |= 4
    with open(p('few.las'), 'wb') as f:
        f.write(b)
    c = run('convert', p('few.las'), p('rest.srp'))
    run('restore', p('rest.srp'), p('b.las'))
    check('format 4 with waveforms in another file', c.returncode == 0 and load(p('b.las'))[:235] == b[:235] and same(rec, body(load(p('b.las')))), c.stderr[-300:])
    rec = make(p('a.las'), 7, 0, 87, 120000)
    if os.environ.get('SRP_CONVERT'):  # the writer never came to fill in the header, and the points begin with zeros
        b = bytearray(whole[:start] + struct.pack('<q', -1) + bytes(5000))
        struct.pack_into('<Q', b, 247, 0)
        struct.pack_into('<I', b, 107, 0)
        with open(p('few.laz'), 'wb') as f:
            f.write(b)
        c = run('convert', p('a.las') + ',' + p('few.laz'), p('few.srp'))
        check('a LAZ with data but 0 points in the header is refused', c.returncode != 0 and 'behind the 0 points' in c.stderr and not os.path.exists(p('few.srp')), c.stderr[-300:])
    pack(p('a.las'), p('a.laz'), 7, 0, [50000, 20000, 50000])
    b = load(p('a.laz'))
    start, = struct.unpack_from('<I', b, 96)
    table, = struct.unpack_from('<q', b, start)
    vlr = lazrs.LazVlr.new_for_compression(7, 0, True)
    with open(p('a.laz'), 'r+b') as f:  # a chunk without points is nothing lost
        f.seek(start)
        list_ = lazrs.read_chunk_table(f, vlr)
        f.seek(start)
        f.write(struct.pack('<q', table + 44))
        f.seek(table)
        f.write(bytes(44))
        lazrs.write_chunk_table(f, [*list_, (0, 44)], vlr)
        f.truncate()
    c = run('convert', p('a.laz'), p('rest.srp'))
    run('restore', p('rest.srp'), p('b.las'))
    check('LAZ with an empty chunk', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
    pack(p('a.las'), p('a.laz'), 7, 0, None, 'no table')
    b = load(p('a.laz'))
    with open(p('half.laz'), 'wb') as f:
        f.write(b[:len(b) // 2])
    c = run('convert', p('half.laz'), p('half.srp'))
    check('half a LAZ file is refused', c.returncode != 0 and not os.path.exists(p('half.srp')), c.stderr[-300:])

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
    r = run('append', p('cut.srp'), p('e4.las'))
    check('nothing is appended to a cut file', r.returncode != 0 and load(p('cut.srp')) == after[:-9], r.stderr[-300:])

    if (os.environ.get('SRP_CONVERT') or '.mjs')[-4:] != '.mjs':
        with open(p('rest.srp'), 'wb') as f:  # an append that was killed leaves something behind the last part
            f.write(before + b'x' * 100001)
        run('append', p('rest.srp'), p('e4.las'))
        run('append', p('rest.srp'), p('e5.las'))
        check('the rest of an interrupted append goes away', load(p('rest.srp')) == after)
        for name, length, nx in (('itself', 0, 0), ('a short part', 100, 5000)):  # the pointer of the second part
            b, at = bytearray(after), struct.unpack_from('<Q', after, 216)[0]
            struct.pack_into('<Q', b, at + 152, length)
            struct.pack_into('<Q', b, at + 216, at + nx)
            with open(p('loop.srp'), 'wb') as f:
                f.write(b)
            r = run('append', p('loop.srp'), p('e5.las'))
            check(f'a file whose part points to {name} is refused', r.returncode != 0 and load(p('loop.srp')) == b, r.stderr[-300:])
        for name, less in (('one byte', 1), ('its metadata', None)):  # cutting there would lose what is needed to restore the files
            b = bytearray(after)
            struct.pack_into('<Q', b, at + 152, struct.unpack_from('<Q', b, at + 144)[0] + 4 if less is None else struct.unpack_from('<Q', b, at + 152)[0] - less)
            with open(p('short.srp'), 'wb') as f:
                f.write(b)
            r = run('append', p('short.srp'), p('e5.las'))
            check(f'a part whose length leaves out {name} is refused', r.returncode != 0 and load(p('short.srp')) == b, r.stderr[-300:])

    if (os.environ.get('SRP_CONVERT') or '')[-4:] != '.mjs':
        run('convert', p('e2.las'), p('d.srp'), '--no-overlap', '--dump=' + p('dump'))
        with open(p('dump/nodes.json')) as f:
            nodes = json.load(f)
        at, inside = 0, True
        rec = np.fromfile(p('dump/rec.bin'), np.uint8).reshape(-1, LEN[7])
        for _, d, x, y, z, n, _ in nodes['nodes']:  # every node holds the records that lie in its cube
            v = (rec[at:at + n, :12].copy().view('<i4').reshape(n, 3) - nodes['root']) // 2 ** (nodes['R'] - d)
            inside &= bool((v == [x, y, z]).all())
            at += n
        check('dump', inside and at == len(rec) and same(B, rec))

print(f'{len(failed)} failed' if failed else 'all passed')
sys.exit(1 if failed else 0)
