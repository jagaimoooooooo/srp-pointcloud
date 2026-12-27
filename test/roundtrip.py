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


def run(tool, *args, env=None):
    if tool == 'convert' and os.environ.get('SRP_CONVERT'):  # another converter, e.g. lib/rust/target/release/srp-convert
        return subprocess.run([os.path.abspath(os.environ['SRP_CONVERT']), *args], capture_output=True, text=True, timeout=60)
    if tool == 'append' and (os.environ.get('SRP_CONVERT') or '.mjs')[-4:] != '.mjs':  # a program can append as well, the WebAssembly module cannot
        return run('convert', 'append', *args)
    r = subprocess.run(['node', os.path.join(SRC, tool + '.mjs'), *args], capture_output=True, text=True, env=env)
    prog = os.environ.get('SRP_CONVERT') or '.mjs'
    if tool in ('verify', 'restore') and prog[-4:] != '.mjs' and env is None:  # the program verifies and restores as well: it must agree with the Node.js tools
        out = [*args]
        if tool == 'restore':
            out[1] += '.rs.las'
        q = subprocess.run([os.path.abspath(prog), tool, *out], capture_output=True, text=True, timeout=120)
        if tool == 'verify':
            ok = q.returncode == r.returncode and q.stdout == r.stdout
        else:
            ok = q.returncode == r.returncode and (r.returncode != 0 or pathlib.Path(args[1]).read_bytes() == pathlib.Path(out[1]).read_bytes())
        check(f'{tool} by the program agrees ({os.path.basename(args[0])})', ok, (q.stdout + q.stderr)[-300:] if not ok else '')
    return r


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

    for pf in (3, 7):  # a VLR runs past the start of the points, its length or the count is off: both tools keep the bytes as they are (#73)
        rec = make(p('a.las'), pf, 0, 100 + pf, 5000)
        a = load(p('a.las'))
        hs, = struct.unpack_from('<H', a, 94)
        one = lambda size, data: struct.pack('<H16sHH32s', 0, b'test', 1, size, b'') + data
        for name, vl, count in (('a VLR says 100 bytes, 10 are there', one(100, b'x' * 10), 1), ('a VLR too many, 30 bytes left', one(6, b'abcdef') + b'y' * 30, 2), ('a VLR too many, 10 bytes left', one(6, b'abcdef') + b'y' * 10, 2), ('a VLR too many, nothing left', one(6, b'abcdef'), 2), ('a VLR named, none there', b'', 1)):
            b = bytearray(a[:hs]) + vl + a[hs:]
            struct.pack_into('<II', b, 96, hs + len(vl), count)
            with open(p('vlr.las'), 'wb') as f:
                f.write(b)
            c = run('convert', p('vlr.las'), p('vlr.srp'))
            r = run('restore', p('vlr.srp'), p('b.las')) if c.returncode == 0 else c
            out = load(p('b.las')) if r.returncode == 0 else b''
            check(f'format {pf}, {name}: restored', r.returncode == 0 and out[:hs + len(vl)] == bytes(b[:hs + len(vl)]) and same(rec, body(out)), (c.stderr + r.stderr)[-300:])

    for pf in (0, 3, 6, 7):  # LAZ, chunks of fixed and of varying size: the chunk table must be read right
        for sizes in (None, [1, 299, 5000, 40000, 700, 24000]):
            rec = make(p('a.las'), pf, 0, 40 + pf)
            pack(p('a.las'), p('a.laz'), pf, 0, sizes)
            c = run('convert', p('a.laz'), p('a.srp'))
            run('restore', p('a.srp'), p('b.las'))
            check(f'LAZ format {pf}, {"varying" if sizes else "fixed"} chunks', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
            with open(p('b.las'), 'wb'):
                pass
            r = subprocess.run(['node', '--input-type=module', '-e', f"import fs from 'fs'; import {{ Las }} from 'copc'; import {{ lazChunks }} from {json.dumps(pathlib.Path(SRC, 'laz.mjs').resolve().as_uri())}; const p = {json.dumps(p('a.laz'))}, b = fs.readFileSync(p), H = Las.Header.parse(b); console.log(JSON.stringify((await lazChunks(b.subarray(0, H.pointDataOffset), H, b.length, (at, n) => b.subarray(at, at + n)))?.map(c => c[0]) || null))"], capture_output=True, text=True, cwd=os.path.join(SRC, '..', '..'))
            check(f'LAZ format {pf} chunk table', r.returncode == 0 and json.loads(r.stdout) == (sizes or [50000, 20000]), (r.stdout + r.stderr)[-300:])

    # files of old writers: they can only be unpacked from front to back. The Node.js converter stops at them with an error inside laz-perf
    for pf, old in ((1, 'no table'), (3, 'one piece'), (7, 'no table')) if os.environ.get('SRP_CONVERT') else ():
        rec = make(p('a.las'), pf, 0, 60 + pf, 120000)
        pack(p('a.las'), p('a.laz'), pf, 0, [120000] if old == 'one piece' else None, old)
        c = run('convert', p('a.laz'), p('a.srp'))
        run('restore', p('a.srp'), p('b.las'))
        check(f'LAZ format {pf}, {old}', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
        with open(p('b.las'), 'wb'):
            pass
    for pf, old in ((3, None), (7, None), (1, 'no table'), (3, 'one piece'), (7, 'no table')) if os.environ.get('SRP_CONVERT') else ():
        make(p('a.las'), pf, 0, 60 + pf, 120000)
        pack(p('a.las'), p('few.laz'), pf, 0, [120000] if old == 'one piece' else None, old)
        b = bytearray(load(p('few.laz')))
        struct.pack_into('<I', b, 247 if pf > 5 else 107, 119999)
        with open(p('few.laz'), 'wb') as f:
            f.write(b)
        c = run('convert', p('few.laz'), p('few.srp'))
        check(f'LAZ format {pf}, {old or "with a table"}: a point too few in the header is noticed', c.returncode != 0 and not os.path.exists(p('few.srp')), c.stderr[-300:])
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

    if not os.environ.get('SRP_CONVERT'):  # a disk that gets full, or writes in small pieces, while the output is written (#62)
        with open(p('disk.cjs'), 'w') as f:
            f.write("""const fs = require('fs'), { openSync, writeSync } = fs, { DISK: name, ROOM: room } = process.env, seen = new Set(); let left = +room;
fs.openSync = (p, ...a) => { const fd = openSync(p, ...a); if (new RegExp(name).test(p)) seen.add(fd); else seen.delete(fd); return fd; };
if (process.env.STUCK) fs.renameSync = () => { throw Object.assign(new Error('rename failed'), { code: process.env.STUCK }); };
let broken = false; const sync = fs.fsyncSync; fs.fsyncSync = fd => { if (process.env.UNSURE && seen.has(fd) && !broken && linked) { broken = true; throw new Error('EIO'); } return sync(fd); }; let linked = false;
const readFile = fs.readFileSync; if (process.env.MOUNTED) fs.readFileSync = (p, ...a) => p === '/proc/self/mountinfo' ? `36 35 8:1 /x ${process.env.MOUNTED.replace(/ /g, '\\\\040')} rw - ext4 /dev/sda1 rw\\n` : readFile(p, ...a);
fs.writeSync = (fd, b, o = 0, n = b.length - o, at = null) => { if (!seen.has(fd)) return writeSync(fd, b, o, n, at); if (b.length === 8) linked = true; if (left <= 0) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); n = Math.min(n, left, 50000); left -= n; return writeSync(fd, b, o, n, at); };""")
        disk = lambda name, room: {**os.environ, 'DISK': name, 'ROOM': str(room), 'NODE_OPTIONS': '--require ' + json.dumps(p('disk.cjs').replace(os.sep, '/'))}
        old = load(p('ap.srp'))
        for tool, name, args in (('append', 'full[.]srp$', [p('full.srp'), p('e4.las')]), ('convert', '(full|out)[.]srp$', [p('e4.las'), p('full.srp')])):
            for room in (100000, 1e12):
                with open(p('full.srp'), 'wb') as f:
                    f.write(before if tool == 'append' else old)
                r = run(tool, *args, env=disk(name, room))
                if room < 1e12:
                    check(f'{tool}, the disk gets full: the old file stays', r.returncode != 0 and 'ENOSPC' in r.stderr and load(p('full.srp')) == (before if tool == 'append' else old) and not [q for q in os.listdir(T) if q.startswith('full.srp.')], r.stderr[-300:])
                else:
                    ok = r.returncode == 0 and run('restore', p('full.srp'), p('b.las'), '3' if tool == 'append' else '0', env=disk('b[.]las$', room)).returncode == 0
                    check(f'{tool} and restore, writes in small pieces', ok and same(D, body(load(p('b.las')))) and intact(p('full.srp'))[0], r.stderr[-300:])
        with open(p('full.srp'), 'wb') as f:
            f.write(before)
        r = run('append', p('full.srp'), p('e4.las'), env={**disk('full[.]srp$', 1e12), 'UNSURE': '1'})
        check('append, the disk fails after the pointer is written: back to the old file', r.returncode != 0 and 'EIO' in r.stderr and load(p('full.srp')) == before, r.stderr[-300:])
        r = run('convert', p('e4.las'), p('full.srp'), env={**disk('out[.]srp$', 1e12), 'STUCK': 'EPERM'})
        left = [q for q in os.listdir(T) if q.startswith('full.srp.')]
        check('convert, the new file cannot take the name: both stay', r.returncode != 0 and load(p('full.srp')) == before and len(left) == 1 and os.listdir(p(left[0])) == ['out.srp'] and intact(p(left[0] + '/out.srp'))[0], r.stderr[-300:])
        if os.name != 'nt':  # a file that is mounted by itself cannot be replaced: it is written into
            with open(p('full.srp'), 'wb') as f:
                f.write(before)
            r = run('convert', p('e5.las'), p('full.srp'), env={**disk('^$', 1e12), 'STUCK': 'EBUSY', 'MOUNTED': os.path.realpath(p('full.srp'))})
            with open(p('b.las'), 'wb'):
                pass
            run('restore', p('full.srp'), p('b.las'))
            check('convert onto a mounted file writes into it', r.returncode == 0 and same(E, body(load(p('b.las')))), r.stderr[-300:])
        with open(p('cut1.srp'), 'wb') as f:  # cut right behind the first part, whose pointer leads past the end
            f.write(after[:len(before)])
        r = run('append', p('cut1.srp'), p('e5.las'))
        check('nothing is appended when a later part is missing', r.returncode != 0 and load(p('cut1.srp')) == after[:len(before)], r.stderr[-300:])
        if os.name != 'nt':  # the output keeps its permissions, and a link stays a link, also when its file is not there yet
            os.chmod(p('full.srp'), 0o640)
            os.symlink('full.srp', p('link.srp'))
            os.symlink('new.srp', p('link2.srp'))
            for out, real in (('full.srp', 'full.srp'), ('link.srp', 'full.srp'), ('link2.srp', 'new.srp')):
                with open(p('b.las'), 'wb'):
                    pass
                r = run('convert', p('e5.las'), p(out))
                run('restore', p(real), p('b.las'))
                check(f'convert onto {out}', r.returncode == 0 and os.path.islink(p(out)) == (out != real) and not os.path.islink(p(real)) and (real == 'new.srp' or os.stat(p(real)).st_mode & 0o777 == 0o640) and same(E, body(load(p('b.las')))), r.stderr[-300:])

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
