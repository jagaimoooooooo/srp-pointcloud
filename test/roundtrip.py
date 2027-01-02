"""LAS -> SRP -> LAS must give back every byte. Synthetic files, all LAS point formats 0-10.

Covers extra bytes, waveform packets, exact duplicates, dense spots, tiny files, layers, split index pages,
appended surveys, a flipped byte and a file that is cut off. usage: python3 test/roundtrip.py
"""
import base64, json, os, pathlib, signal, struct, subprocess, sys, tempfile, time, zlib
import lazrs
import numpy as np
try:
    import resource
except ImportError:  # Windows
    resource = None
from las import LEN, NATIVE, PROG, body, bomb, load, make, pack, seal

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib', 'node')  # verify.mjs and restore.mjs: the second reader
WASM = PROG.endswith('.mjs')  # SRP_CONVERT=lib/rust/wasm/convert-node.mjs: the WebAssembly module, without append and --dump
if not os.path.exists(PROG) or not os.path.exists(NATIVE):
    sys.exit(f'{PROG if not os.path.exists(PROG) else NATIVE} が無い。先に npm run build:convert で作る')
EXTRA = [0, 5, 0, 3, 0, 2, 4, 0, 0, 1, 0]  # extra bytes added in the test
failed = []


def check(name, ok, note=''):
    print(('ok    ' if ok else 'FAIL  ') + name, note, flush=True)
    if not ok:
        failed.append(name)


def same(a, b):
    return a.shape == b.shape and sorted(map(bytes, a)) == sorted(map(bytes, b))


def run(tool, *args, preexec_fn=None):
    if tool == 'convert':
        return subprocess.run([*(['node'] if WASM else []), PROG, *args], capture_output=True, text=True, timeout=60, preexec_fn=preexec_fn)
    if tool == 'append':  # the WebAssembly module cannot append: the program does
        return subprocess.run([NATIVE, 'append', *args], capture_output=True, text=True, timeout=60)
    r = subprocess.run(['node', os.path.join(SRC, tool + '.mjs'), *args], capture_output=True, text=True)  # lib/core/format.mjs reads the file as well
    out = [*args]  # the program verifies and restores: it must agree with the Node.js tools
    if tool == 'restore':
        out[1] += '.rs.las'
    q = subprocess.run([NATIVE, tool, *out], capture_output=True, text=True, timeout=120)
    if tool == 'verify':
        ok = q.returncode == r.returncode and q.stdout == r.stdout
    else:
        ok = q.returncode == r.returncode and (r.returncode != 0 or pathlib.Path(args[1]).read_bytes() == pathlib.Path(out[1]).read_bytes())
    check(f'{tool} by the program agrees ({os.path.basename(args[0])})', ok, (q.stdout + q.stderr)[-300:] if not ok else '')
    return r


def index(s, base=0):
    """the JSON in the index of the part that starts at base"""
    off, size = struct.unpack_from('<QI', s, base + 88)
    d = zlib.decompressobj(-15).decompress(s[base + off:base + off + size])
    return json.loads(d[4:4 + struct.unpack_from('<I', d)[0]])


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

    # files of old writers: they can only be unpacked from front to back
    for pf, old in ((1, 'no table'), (3, 'one piece'), (7, 'no table')):
        rec = make(p('a.las'), pf, 0, 60 + pf, 120000)
        pack(p('a.las'), p('a.laz'), pf, 0, [120000] if old == 'one piece' else None, old)
        c = run('convert', p('a.laz'), p('a.srp'))
        run('restore', p('a.srp'), p('b.las'))
        check(f'LAZ format {pf}, {old}', c.returncode == 0 and same(rec, body(load(p('b.las')))), c.stderr[-300:])
        with open(p('b.las'), 'wb'):
            pass
    for pf, old in ((3, None), (7, None), (1, 'no table'), (3, 'one piece'), (7, 'no table')):
        make(p('a.las'), pf, 0, 60 + pf, 120000)
        pack(p('a.las'), p('few.laz'), pf, 0, [120000] if old == 'one piece' else None, old)
        b = bytearray(load(p('few.laz')))
        struct.pack_into('<I', b, 247 if pf > 5 else 107, 119999)
        with open(p('few.laz'), 'wb') as f:
            f.write(b)
        c = run('convert', p('few.laz'), p('few.srp'))
        check(f'LAZ format {pf}, {old or "with a table"}: a point too few in the header is noticed', c.returncode != 0 and not os.path.exists(p('few.srp')), c.stderr[-300:])
    for pf, sizes, says in ((3, None, 100000), (7, None, 100000), (7, [50000, 20000, 50000], 100000), (7, None, 0)):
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
    for pf, n in ((3, 100000), (7, 100000), (3, 120000), (7, 120000)):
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
    for pf in (3, 7):  # --stats: ranges and counts in the index, over the points kept (#182)
        rec = make(p('a.las'), pf, 0, 90 + pf)
        old = pf < 6
        cls = rec[:, 15] & 31 if old else rec[:, 16]
        col = lambda at, t: rec[:, at:at + np.dtype(t).itemsize].copy().view(t).ravel()
        run('convert', p('a.las'), p('plain.srp'))
        for threads in ('1', '4'):
            run('convert', p('a.las'), p('a%s.srp' % threads), '--stats', '--threads=' + threads)
        info = lambda name: index(load(p(name)))
        s, t = info('a1.srp')['stats'], col(20 if old else 22, '<f8')
        t = t[np.isfinite(t)]
        ret = rec[:, 14] & (7 if old else 15)
        span = lambda v: [int(v.min()), int(v.max())]
        check(f'format {pf} stats', s['classes'] == {str(c): int(n) for c, n in zip(*np.unique(cls, return_counts=True))}
              and s['returns'] == [int((ret == i).sum()) for i in range(1, 8 if old else 16)]
              and s['intensity'] == span(col(12, '<u2')) and s['pointSourceId'] == span(col(18 if old else 20, '<u2'))
              and s['gpsTime'] == [float(t.min()), float(t.max())], str(s)[:300])
        check(f'format {pf} stats: the same with 1 and 4 cores', load(p('a1.srp')) == load(p('a4.srp')))
        check(f'format {pf} stats: only with the option', 'stats' not in info('plain.srp'))
        run('convert', p('a.las'), p('cut.srp'), '--stats', '--box=0,0,200,200')  # over the points kept, not over the input
        run('restore', p('cut.srp'), p('b.las'))
        b = load(p('b.las'))
        kept = np.frombuffer(b, np.uint8, offset=struct.unpack_from('<I', b, 96)[0]).reshape(-1, rec.shape[1])
        s = info('cut.srp')['stats']
        check(f'format {pf} stats with --box', 0 < len(kept) < len(rec) and sum(s['classes'].values()) == len(kept)
              and s['intensity'] == span(kept[:, 12:14].copy().view('<u2')), str(s)[:300])
        more = make(p('m.las'), pf, 0, 190 + pf, 5000)
        r = run('append', p('plain.srp'), p('m.las'), '--stats')  # each part has its own
        s = load(p('plain.srp'))
        nxt = struct.unpack_from('<Q', s, 216)[0]
        check(f'format {pf} stats of an appended part', r.returncode == 0 and nxt > 0 and 'stats' not in index(s)
              and sum(index(s, nxt)['stats']['classes'].values()) == len(more), r.stderr[-300:])
    rec = make(p('a.las'), 7, 3, 86)  # names and types of extra bytes (#183)
    one = lambda kind, opt, name, scale: struct.pack('<2xBB32s76x3d3d32x', kind, opt, name, scale, 0, 0, 5.0, 0, 0)
    d = one(3, 8 | 16, b'Reflectance', 0.01) + one(1, 0, b'flag', 0)
    v = struct.pack('<H16sHH32s', 0, b'LASF_Spec', 4, len(d), b'') + d
    b = bytearray(load(p('a.las')))
    b[375:375] = v
    struct.pack_into('<II', b, 96, 375 + len(v), 1)
    with open(p('eb.las'), 'wb') as f:
        f.write(b)
    c = run('convert', p('eb.las'), p('eb.srp'))
    got = None
    if c.returncode == 0:
        s = load(p('eb.srp'))
        off, size = struct.unpack_from('<QI', s, 88)
        x = zlib.decompressobj(-15).decompress(s[off:off + size])
        got = json.loads(x[4:4 + struct.unpack_from('<I', x)[0]]).get('extra')
    check('the names of extra bytes are in the index', got == [{'name': 'Reflectance', 'type': 'u16', 'offset': 36, 'scale': 0.01, 'add': 5}, {'name': 'flag', 'type': 'u8', 'offset': 38}], c.stderr[-300:])
    rec = make(p('a.las'), 7, 5, 85)  # in an EVLR; an array of 2 bytes is passed over, and a scale that is not a number is left out
    d = one(11, 0, b'pair', 0) + one(3, 8, b'Amplitude', float('nan'))
    b = bytearray(load(p('a.las')))
    struct.pack_into('<QI', b, 235, len(b), 1)
    b += struct.pack('<H16sHQ32s', 0, b'LASF_Spec', 4, len(d), b'') + d
    with open(p('eb.las'), 'wb') as f:
        f.write(b)
    c = run('convert', p('eb.las'), p('eb.srp'))
    got = None
    if c.returncode == 0:
        s = load(p('eb.srp'))
        off, size = struct.unpack_from('<QI', s, 88)
        x = zlib.decompressobj(-15).decompress(s[off:off + size])
        got = json.loads(x[4:4 + struct.unpack_from('<I', x)[0]]).get('extra')
    check('extra bytes described in an EVLR are in the index', got == [{'name': 'Amplitude', 'type': 'u16', 'offset': 38}], c.stderr[-300:])

    make(p('a.las'), 7, 0, 87)  # the coordinate system in an EVLR, as LAS 1.4 allows (#184)
    text = b'PROJCS["test"]\0'
    b = bytearray(load(p('a.las')))
    struct.pack_into('<QI', b, 235, len(b), 1)
    b += struct.pack('<H16sHQ32s', 0, b'LASF_Projection', 2112, len(text), b'') + text
    with open(p('wkt.las'), 'wb') as f:
        f.write(b)
    c = run('convert', p('wkt.las'), p('wkt.srp'))
    wkt = index(load(p('wkt.srp')))['wkt'] if c.returncode == 0 else None
    check('a coordinate system in an EVLR is in the index', wkt == 'PROJCS["test"]', c.stderr[-300:])

    def geotiff(keys, where, wkt=False, cut=0, then=None):
        """an LAS with a GeoKeyDirectory in a VLR or an EVLR -> what the index says"""
        data = struct.pack('<%dH' % (4 + 4 * len(keys)), 1, 1, 0, len(keys), *[v for k, value in keys for v in (k, 0, 1, value)])
        data = data[:len(data) - cut]
        make(p('g.las'), 7, 0, 88, 3000)
        b = bytearray(load(p('g.las')))
        records = [(34735, data)] + ([(2112, b'PROJCS["w"]\0')] if wkt else []) + ([(34735, then)] if then is not None else [])
        if where == 'vlr':
            hs, = struct.unpack_from('<H', b, 94)
            vl = b''.join(struct.pack('<H16sHH32s', 0, b'LASF_Projection', i, len(d), b'') + d for i, d in records)
            b[hs:hs] = vl
            struct.pack_into('<II', b, 96, hs + len(vl), len(records))
        else:
            struct.pack_into('<QI', b, 235, len(b), len(records))
            b += b''.join(struct.pack('<H16sHQ32s', 0, b'LASF_Projection', i, len(d), b'') + d for i, d in records)
        with open(p('g.las'), 'wb') as f:
            f.write(b)
        c = run('convert', p('g.las'), p('g.srp'))
        return index(load(p('g.srp'))) if c.returncode == 0 else {}

    projected, geographic = [(1024, 1), (3072, 6676)], [(1024, 2), (2048, 6668)]
    for name, keys, where, want in (('projected, in a VLR', projected, 'vlr', 6676), ('projected, in an EVLR', projected, 'evlr', 6676), ('geographic', geographic, 'vlr', 6668),
                                    ('both keys', projected + [(2048, 6668)], 'vlr', 6676), ('geographic with a projected code left', geographic + [(3072, 6676)], 'vlr', 6668), ('a system of its own', [(1024, 1), (2048, 6668), (3072, 32767)], 'vlr', None),
                                    ('projected without its code', [(1024, 1), (2048, 6668)], 'vlr', None)):
        j = geotiff(keys, where)
        check(f'GeoTIFF keys, {name}', j.get('wkt', '') is None and j.get('epsg') == want, str(j.get('epsg')))  # #184
    j = geotiff([(2048, 6668), (3072, 6676)], 'vlr', cut=8)  # it names two keys and ends after the first
    check('GeoTIFF keys, a directory that is cut off', j.get('wkt', '') is None and 'epsg' not in j, str(j.get('epsg')))
    for where in ('vlr', 'evlr'):
        j = geotiff(projected, where, then=b'\1\0')  # a second directory that cannot be read (#201)
        check(f'GeoTIFF keys, a broken second directory in an {where.upper()}', j.get('epsg') == 6676, str(j.get('epsg')))
    j = geotiff(projected, 'vlr', wkt=True)
    check('GeoTIFF keys beside a WKT are left out', j.get('wkt') == 'PROJCS["w"]' and 'epsg' not in j)
    for pf in (4, 5, 9, 10):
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
    # the writer never came to fill in the header, and the points begin with zeros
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
    for pf, extra in ((6, 0), (7, 0), (7, 8)):  # chunks of a fixed size and an empty one at the end: its count, 0, and the size of each layer, all zeros (#63)
        rec = make(p('e63.las'), pf, extra, 110 + pf + extra, 100000)
        pack(p('e63.las'), p('e63.laz'), pf, extra, None)
        b = load(p('e63.laz'))
        start, = struct.unpack_from('<I', b, 96)
        table, = struct.unpack_from('<q', b, start)
        vlr, empty = lazrs.LazVlr.new_for_compression(pf, extra, False), 4 + 4 * ({6: 9, 7: 10}[pf] + extra)
        with open(p('e63.laz'), 'r+b') as f:
            f.seek(start)
            list_ = lazrs.read_chunk_table(f, vlr)
            f.seek(start)
            f.write(struct.pack('<q', table + empty))
            f.seek(table)
            f.write(bytes(empty))
            lazrs.write_chunk_table(f, [*list_, (0, empty)], vlr)
            f.truncate()
        c = run('convert', p('e63.laz'), p('e63.srp'))
        run('restore', p('e63.srp'), p('e63b.las'))
        check(f'LAZ format {pf}, {extra} extra bytes, fixed chunks and an empty one at the end', c.returncode == 0 and same(rec, body(load(p('e63b.las')))), c.stderr[-300:])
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
    # as many layers as there can be: their trees have numbers up to 511 (#257)
    R = [make(p(f'n{i}.las'), 7, 0, 500 + i, 300) for i in range(256)]
    # as on macOS: a process may open 256 files until it asks for more
    few = resource and (lambda: resource.setrlimit(resource.RLIMIT_NOFILE, (256, resource.getrlimit(resource.RLIMIT_NOFILE)[1])))
    r = run('convert', *[f'{i}={p(f"n{i}.las")}' for i in range(256)], p('n.srp'), preexec_fn=few)
    check('256 layers (#257)', *(intact(p('n.srp')) if r.returncode == 0 else (False, r.stderr[-300:])))
    if r.returncode == 0:
        n = [0] * 256
        for t in index(load(p('n.srp')))['trees']:
            n[t['layer']] += t['points']
        check('every layer has its own points', n == [300] * 256)
        for i in (0, 127, 128, 255):
            run('restore', p('n.srp'), p('b.las'), str(i))
            check(f'256 layers restore source {i}', same(R[i], body(load(p('b.las')))))

    for pf, page in (3, 4096), (7, 1):
        R = make(p('heap.las'), pf, 0, 70 + pf, 100000, heap=70000)
        r = run('convert', p('heap.las'), p('heap.srp'), f'--page={page}')
        check(f'70,000 points in one place, format {pf} (#234)', r.returncode == 0 and intact(p('heap.srp'))[0], r.stderr[-300:])
        run('restore', p('heap.srp'), p('b.las'))
        check(f'70,000 points in one place restore, format {pf}', same(R, body(load(p('b.las')))))

    raw = bytearray(load(p('l.srp')))
    raw[struct.unpack_from('<Q', raw, 120)[0] + 777] ^= 4
    with open(p('x.srp'), 'wb') as f:
        f.write(raw)
    r = run('verify', p('x.srp'))
    check('one flipped bit is found in one node', r.returncode == 1 and '1 damaged nodes' in r.stdout)
    r = run('restore', p('x.srp'), p('x.las'))  # without the check it wrote wrong points and said nothing
    check('a damaged file is not restored', r.returncode != 0 and 'checksum' in r.stderr and not os.path.exists(p('x.las')) and not os.path.exists(p('x.las.rs.las')), r.stderr[-300:])

    at, size = struct.unpack_from('<QQ', raw, 120)[0], len(raw)
    for i in range(1, 9):  # many damaged nodes: the answer names them in the order of the file, with any number of cores
        raw[at + (size - at) * i // 10] ^= 4
    with open(p('x.srp'), 'wb') as f:
        f.write(raw)
    said = [[(q.returncode, q.stdout, q.stderr) for q in (subprocess.run([NATIVE, *a, f'--threads={n}'], capture_output=True, text=True, timeout=60) for a in (['verify', p('x.srp')], ['restore', p('x.srp'), p('x.las')]))] for n in (1, 4)]
    check('damaged nodes are reported alike with 1 and 4 cores', said[0] == said[1] and said[0][0][1].count('damaged: level') > 1 and 'checksum' in said[0][1][2], said)

    r = subprocess.run(['node', os.path.join(os.path.dirname(SRC), '..', 'test', 'damaged.mjs'), p('l.srp')], capture_output=True, text=True)
    check('a node with keys outside of it is stopped, the others still decode', r.returncode == 0, (r.stdout + r.stderr[-300:]).strip())
    r = subprocess.run(['node', os.path.join(os.path.dirname(SRC), '..', 'test', 'reread.mjs'), p('l.srp')], capture_output=True, text=True)
    check('an index page that could not be read adds nothing, and can be read again (#277)', r.returncode == 0, (r.stdout + r.stderr[-300:]).strip())
    if not WASM:  # it is about the program and Node.js, not about how the file was made
        r = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fuzz.py')], capture_output=True, text=True)
        check('900 damaged files: no crash, no endless loop, no wrong points (#165)', r.returncode == 0, (r.stdout[-3000:] + r.stderr[-300:]).strip())

    # files with steps of 1 mm, 1 cm and 2.5 cm in one: the low bits that the coarser ones leave out are not written (#70)
    fine = lambda b: struct.unpack_from('<Q', b, 224)[0] - struct.unpack_from('<Q', b, 120)[0]
    R = [make(p('g0.las'), 7, 0, 41, 30000), make(p('g1.las'), 7, 0, 42, 60000, 1000000, step=10, offset=-.003), make(p('g2.las'), 7, 0, 43, 40000, -3000000, step=25, offset=.007)]
    run('convert', ','.join(p(f'g{i}.las') for i in range(3)), p('g.srp'), '--page=1')
    check('coarse steps verify', *intact(p('g.srp')))
    b = load(p('g.srp'))
    check('the file is of version 0.11', b[4:6] == b'\0\x0b')
    for i, rec in enumerate(R):
        run('restore', p('g.srp'), p('b.las'), str(i))
        check(f'coarse steps restore source {i}', same(rec, body(load(p('b.las')))))
    make(p('g3.las'), 7, 0, 42, 60000, 1000000)
    run('convert', p('g0.las') + ',' + p('g3.las'), p('h.srp'))
    run('convert', p('g0.las') + ',' + p('g1.las'), p('g.srp'))
    b, c = load(p('g.srp')), load(p('h.srp'))
    check('coarse steps make the exact low bits smaller, one step does not', fine(b) < .8 * fine(c), f'{fine(b)} {fine(c)}')
    r = subprocess.run(['node', os.path.join(os.path.dirname(SRC), '..', 'test', 'point.mjs'), p('g.srp')], capture_output=True, text=True)
    check('coarse steps single points', r.returncode == 0, (r.stdout + r.stderr[-300:]).strip())
    r = run('append', p('h.srp'), p('g0.las') + ',' + p('g1.las'))
    ok, note = intact(p('h.srp'))
    check('a part with coarse steps behind one without', r.returncode == 0 and ok and ' 2 parts' in note, r.stderr[-300:] + note)

    # two scanners with intensities of their own are told apart. Alone, each of the two files has one
    for pf in (1, 3, 7):
        R = make(p('s.las'), pf, 0, 61, 40000, scanners=True)
        r = run('convert', p('s.las'), p('s.srp'), '--no-overlap')
        check(f'format {pf}: two scanners are found', r.returncode == 0 and '2 scanners' in r.stdout, r.stdout[-300:] + r.stderr[-300:])
        check(f'format {pf}: two scanners verify', *intact(p('s.srp')))
        run('restore', p('s.srp'), p('b.las'))
        check(f'format {pf}: two scanners restore', same(R, body(load(p('b.las')))))
        r = subprocess.run(['node', os.path.join(os.path.dirname(SRC), '..', 'test', 'point.mjs'), p('s.srp')], capture_output=True, text=True)
        check(f'format {pf}: two scanners, single points', r.returncode == 0, (r.stdout + r.stderr[-300:]).strip())

    # small files that the converters of versions 0.8 to 0.10 wrote from synthetic points: they still open, and a new part can follow
    for name, data in json.loads(load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'old.json'))).items():
        with open(p('old.srp'), 'wb') as f:
            f.write(base64.b64decode(data))
        check(f'version {name} verify', *intact(p('old.srp')))
        c, d = run('restore', p('old.srp'), p('b.las')), run('append', p('old.srp'), p('g0.las'))
        ok, note = intact(p('old.srp'))
        check(f'version {name} restore, and a part of version 0.11 behind it', c.returncode == 0 and d.returncode == 0 and ok and ' 2 parts' in note, c.stderr[-300:] + d.stderr[-300:] + note)

    # no RGB and intensities below 256: the display colour holds them, and the intensity region is empty
    make(p('i.las'), 6, 0, 51, 30000)
    raw = bytearray(load(p('i.las')))
    at = struct.unpack_from('<I', raw, 96)[0]
    raw[at + 13::30] = bytes(len(raw[at + 13::30]))
    with open(p('i.las'), 'wb') as f:
        f.write(raw)
    run('convert', p('i.las'), p('i.srp'))
    check('no intensity region verify', *intact(p('i.srp')))
    b = load(p('i.srp'))
    check('no intensity region is empty', b[128:136] == b[136:144])
    run('restore', p('i.srp'), p('b.las'))
    check('no intensity region restore', same(body(load(p('i.las'))), body(load(p('b.las')))))

    make(p('g4.las'), 7, 0, 44, 40000, 1000000, step=10)  # colours in two places and coarse steps in one file
    make(p('g5.las'), 7, 0, 45, 40000)
    run('convert', p('g5.las') + ',' + p('g4.las'), p('g.srp'))
    b = load(p('g.srp'))
    ok, note = intact(p('g.srp'))
    at, size = struct.unpack_from('<QI', b, 88)
    check('coarse steps with colours', ok and b[4:6] == b'\0\x0b' and b'"steps":' in zlib.decompressobj(-15).decompress(b[at:at + size]), note)
    r = run('append', p('h.srp'), p('g4.las'))
    ok, note = intact(p('h.srp'))
    check('a third part', r.returncode == 0 and ok and ' 3 parts' in note, r.stderr[-300:] + note)

    rec = make(p('e.las'), 2, 0, 46, 20000)  # 8-bit colours: they sit in the lower bytes
    rec[:, 21:26:2] = 0
    b = load(p('e.las'))
    with open(p('e.las'), 'wb') as f:
        f.write(b[:-rec.size] + rec.tobytes())
    run('convert', p('e.las'), p('e.srp'))
    run('restore', p('e.srp'), p('b.las'))
    check('8-bit colours restore', same(rec, body(load(p('b.las')))))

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
    # both readers give the same reason: cut right behind the first part, and a header with a wrong number of points or nodes or a length that cannot be
    for what, b, why in (('cut behind the first part', after[:len(before)], 'incomplete copy'), ('wrong number of points', bytes(seal(bytearray(before[:8] + struct.pack('<Q', struct.unpack_from('<Q', before, 8)[0] - 1) + before[16:]))), 'the file is damaged'),
                         *((f'wrong number of nodes ({n:+}, part {k})', bytes(seal(bytearray(s[:o] + struct.pack('<Q', struct.unpack_from('<Q', s, o)[0] + n) + s[o + 8:]), o - 16)), 'as many nodes as its header says') for k, s, o in ((1, before, 16), (2, after, struct.unpack_from('<Q', after, 216)[0] + 16)) for n in (1, -1)),
                         ('a feature of a newer version', bytes(seal(bytearray(before[:240] + b'\1' + before[241:]), more=False)), 'needs a newer'),
                         ('length 0', bytes(seal(bytearray(before[:152] + bytes(8) + before[160:]), more=False)), 'the file is damaged')):
        with open(p('bad.srp'), 'wb') as f:
            f.write(b)
        for q in (run('verify', p('bad.srp')), subprocess.run([NATIVE, 'verify', p('bad.srp')], capture_output=True, text=True)):
            check(f'{what} is refused', q.returncode == 1 and any(why in line for line in q.stderr.split('\n') if line.lower().startswith('error: ')), q.stderr[-300:])  # not the line of code that Node.js shows above the message
    # pages of empty nodes that all point to the same next page: 6 pages make 300 thousand nodes, each one more 8 times as many. Both readers stop at the number in the header (#221)
    with open(p('bad.srp'), 'wb') as f:
        f.write(bomb(before))
    for q in (run('verify', p('bad.srp')), subprocess.run([NATIVE, 'verify', p('bad.srp')], capture_output=True, text=True, timeout=60)):
        check('pages that multiply empty nodes are refused', q.returncode == 1 and any('as many nodes as its header says' in line for line in q.stderr.split('\n') if line.lower().startswith('error: ')), q.stderr[-300:])
    with open(p('bad.srp'), 'wb') as f:  # one large page, pointed to 8 times: more is read than the part holds (#223)
        f.write(bomb(before, 2, padding=os.urandom(len(before)), count=1000))
    for q in (run('verify', p('bad.srp')), subprocess.run([NATIVE, 'verify', p('bad.srp')], capture_output=True, text=True, timeout=60)):
        check('a large page read over and over is refused', q.returncode == 1 and any('index pages are larger than the part' in line for line in q.stderr.split('\n') if line.lower().startswith('error: ')), q.stderr[-300:])
    with open(p('bad.srp'), 'wb') as f:  # one short page that unpacks to a thousand times its length (#229)
        f.write(bomb(before, 1, padding=bytes(20 * len(before) + (1 << 20)), count=1000))
    for q in (run('verify', p('bad.srp')), subprocess.run([NATIVE, 'verify', p('bad.srp')], capture_output=True, text=True, timeout=60)):
        check('a page that unpacks to far more than the part is refused', q.returncode == 1 and any('index pages are larger than the part' in line for line in q.stderr.split('\n') if line.lower().startswith('error: ')), q.stderr[-300:])
    with open(p('new.srp'), 'wb') as f:
        f.write(seal(bytearray(before[:240] + b'\1' + before[241:]), more=False))
    r, size = run('append', p('new.srp'), p('e4.las')), os.path.getsize(p('new.srp'))
    check('nothing is appended to a file that needs a newer converter', r.returncode != 0 and 'newer' in r.stderr and size == len(before), r.stderr[-300:])
    r = run('append', p('cut.srp'), p('e4.las'))
    check('nothing is appended to a cut file', r.returncode != 0 and load(p('cut.srp')) == after[:-9], r.stderr[-300:])

    if os.name != 'nt':  # an append waits while another one writes. Without that, one of two at once was lost
        import fcntl
        with open(p('two.srp'), 'wb') as f:
            f.write(before)
        with open(p('two.srp'), 'rb') as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            q = subprocess.Popen([NATIVE, 'append', p('two.srp'), p('e4.las')], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
            try:
                q.wait(5)
            except subprocess.TimeoutExpired:
                pass
            waited = q.poll() is None and load(p('two.srp')) == before
        error = q.communicate(timeout=120)[1]
        check('an append waits for the one that is writing, then adds', waited and q.returncode == 0 and 'waiting' in error and len(load(p('two.srp'))) > len(before), error[-300:])

    if os.name != 'nt' and os.geteuid():  # root may write every file
        with open(p('locked.srp'), 'wb') as f:
            f.write(before)
        os.chmod(p('locked.srp'), 0o444)
        r = run('append', p('locked.srp'), p('no-input.las'))
        check('a file that cannot be written is refused before the conversion', r.returncode != 0 and 'nothing was added' in r.stderr, r.stderr[-300:])

    with open(p('rest.srp'), 'wb') as f:  # an append that was killed leaves something behind the last part
        f.write(before + b'x' * 100001)
    run('append', p('rest.srp'), p('e4.las'))
    run('append', p('rest.srp'), p('e5.las'))
    check('the rest of an interrupted append goes away', load(p('rest.srp')) == after)
    for name, length, nx in (('itself', 0, 0), ('a short part', 100, 5000)):  # the pointer of the second part
        b, at = bytearray(after), struct.unpack_from('<Q', after, 216)[0]
        struct.pack_into('<Q', b, at + 152, length)
        struct.pack_into('<Q', b, at + 216, at + nx)
        seal(b, at, more=False)
        with open(p('loop.srp'), 'wb') as f:
            f.write(b)
        r = run('append', p('loop.srp'), p('e5.las'))
        check(f'a file whose part points to {name} is refused', r.returncode != 0 and load(p('loop.srp')) == b, r.stderr[-300:])
    for name, less in (('one byte', 1), ('its metadata', None)):  # cutting there would lose what is needed to restore the files
        b = bytearray(after)
        struct.pack_into('<Q', b, at + 152, struct.unpack_from('<Q', b, at + 144)[0] + 4 if less is None else struct.unpack_from('<Q', b, at + 152)[0] - less)
        seal(b, at)
        with open(p('short.srp'), 'wb') as f:
            f.write(b)
        r = run('append', p('short.srp'), p('e5.las'))
        check(f'a part whose length leaves out {name} is refused', r.returncode != 0 and load(p('short.srp')) == b, r.stderr[-300:])

    if WASM:  # the same care for what is there already as the program takes below (#74, #280)
        os.mkdir(p('keepw'))
        k = lambda name: p('keepw/' + name)
        make(k('in.las'), 7, 0, 60, 3000)
        las = load(k('in.las'))
        for name, link in (('another input file', None), ('a hard link to the input', os.link), ('a symbolic link to the input', os.symlink)):
            try:
                link(k('in.las'), k('out.las')) if link else pathlib.Path(k('out.las')).write_bytes(las)
            except OSError:  # Windows lets only some users make symbolic links
                continue
            r = run('convert', k('in.las'), k('out.las'))
            check(f'convert onto {name} is refused', r.returncode != 0 and 'error: ' in r.stderr and load(k('in.las')) == las == load(k('out.las')) and sorted(os.listdir(p('keepw'))) == ['in.las', 'out.las'], r.stderr[-300:])
            os.remove(k('out.las'))
        if os.name == 'posix':  # the workers share the inputs: 60 files for each of 8 workers would be too many here (#272)
            import resource
            las = [make(k(f'{i}.las'), 7, 0, 800 + i, 300) for i in range(60)]
            r = subprocess.run(['node', PROG, ','.join(k(f'{i}.las') for i in range(60)), k('many.srp'), '--threads=8'], capture_output=True, text=True, timeout=60, preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_NOFILE, (400, 400)))
            few = subprocess.run(['node', PROG, ','.join(k(f'{i}.las') for i in range(60)), k('few.srp'), '--threads=2'], capture_output=True, text=True, timeout=60, preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_NOFILE, (60, 60)))
            check('too few open files: says so and leaves no folder behind', few.returncode == 1 and few.stderr.startswith('error: EMFILE') and not [f for f in os.listdir(p('keepw')) if 'tmp' in f], few.stderr[-300:])
            check('60 inputs where a process may open 400 files (#272)', *(intact(k('many.srp')) if r.returncode == 0 else (False, r.stderr[-300:])))
            run('restore', k('many.srp'), p('b.las'), '59')
            check('60 inputs, the last one restored', same(las[59], body(load(p('b.las')))))
            for n in os.listdir(p('keepw')):
                if n != 'in.las':
                    os.remove(k(n))
            names = lambda: sorted(os.listdir(p('keepw')))
            prog = lambda *args, files=None, size=None: subprocess.run(['node', PROG, *args], capture_output=True, text=True, timeout=60, restore_signals=False, preexec_fn=lambda: [
                resource.setrlimit(what, (most, most)) for what, most in ((resource.RLIMIT_NOFILE, files), (resource.RLIMIT_FSIZE, size)) if most])
            prog(k('in.las'), k('old.srp'))
            old = load(k('old.srp'))
            os.chmod(k('old.srp'), 0o640)
            os.symlink('old.srp', k('sym.srp'))
            os.mkdir(k('sub'))
            b = bytearray(load(k('in.las'))) + struct.pack('<H16sHQ32s', 0, b'test', 7, 3000000, b'') + np.random.default_rng(1).bytes(3000000)
            struct.pack_into('<QI', b, 235, len(b) - 3000060, 1)  # the output is much larger than each of the files in between
            pathlib.Path(k('big.las')).write_bytes(b)
            before = names()
            r = prog(k('big.las'), k('old.srp'), size=2000000)
            check('no room for the output: the older file stays (#280)', r.returncode == 1 and load(k('old.srp')) == old and names() == before, r.stderr[-300:])
            for name, out, says in (('a folder', 'sub', 'a folder has this name'), ('in no folder', 'none/a.srp', k('none/a.srp') + ': ENOENT'), ('a name with a slash at the end', 'new.srp/', 'needs a file name')):
                r = prog(k('in.las'), k(out))
                check(f'an output that is {name} is refused first', r.returncode == 1 and says in r.stderr and not r.stdout and r.stderr.count('\n') == 1 and names() == before, r.stderr[-300:])
            os.chmod(k('old.srp'), 0o440)
            if not os.access(k('old.srp'), os.W_OK):  # root may write to everything
                r = prog(k('in.las'), k('old.srp'))
                check('a write-protected output is refused first', r.returncode == 1 and not r.stdout and load(k('old.srp')) == old and names() == before, r.stderr[-300:])
            os.chmod(k('old.srp'), 0o640)
            os.makedirs(k('other/sub'))  # ".." behind a linked folder
            os.symlink('other/sub', k('dir'))
            r = prog(k('in.las'), k('dir/../made.srp'))
            check('an output behind a link with ".."', r.returncode == 0 and os.listdir(k('other')) != ['sub'] and load(k('other/made.srp')) == old and not os.path.exists(k('made.srp')), r.stderr[-300:])
            os.remove(k('other/made.srp'))
            r = prog(k('in.las'), k('dir/../in.las'))
            check('the same with the name of the input', r.returncode == 0 and load(k('other/in.las')) == old, r.stderr[-300:])
            for n in ('dir', 'other/in.las'):
                os.remove(k(n))
            os.rmdir(k('other/sub'))
            os.rmdir(k('other'))
            r = prog('append', k('old.srp'), k('in.las'))
            check('append says that it needs the program', r.returncode == 1 and 'needs the program' in r.stderr, r.stderr[-300:])
            r = prog(k('in.las'), '/dev/stdout')
            check('a pipe as the output is refused', r.returncode == 1 and 'a pipe cannot be the output' in r.stderr and not r.stdout, r.stderr[-300:])
            r = prog(k('in.las') + ',' + k('typo.las'), k('new.srp'))
            check('an input that is not there is named as it was given', r.returncode == 1 and k('typo.las') in r.stderr and names() == before, r.stderr[-300:])
            r = prog(k('in.las'), k('new.srp'), '--threads=24', files=1024)
            check('24 cores where a process may open 1024 files', r.returncode == 0 and load(k('new.srp')) == old, r.stderr[-300:])
            os.remove(k('new.srp'))
            r = prog(k('big.las'), k('sym.srp'))
            check('an older output is replaced through a link and keeps its permissions', r.returncode == 0 and os.path.islink(k('sym.srp')) and load(k('old.srp')) != old and os.stat(k('old.srp')).st_mode & 0o777 == 0o640 and names() == before, r.stderr[-300:])
            check('convert into a device', prog(k('in.las'), '/dev/null').returncode == 0)
            make(k('long.las'), 7, 0, 65, 400000)
            old, before = load(k('old.srp')), names()
            q = subprocess.Popen(['node', PROG, k('long.las'), k('old.srp')], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            q.stdout.readline()  # the conversion runs
            q.send_signal(signal.SIGINT)
            q.wait(60)
            q.stdout.close()
            check('stopped by Ctrl+C: the older file stays', q.returncode == 130 and load(k('old.srp')) == old and names() == before, f'{q.returncode} {names()}')

    if not WASM:  # what is there already is not lost by a wrong name or a failure (#74, #83)
        os.mkdir(p('keep'))
        k = lambda name: p('keep/' + name)
        prog = lambda *args, **more: subprocess.run([PROG, *args], capture_output=True, text=True, timeout=120, **more)
        put = lambda name, b: pathlib.Path(k(name)).write_bytes(b)
        names = lambda: sorted(os.listdir(p('keep')))
        rec = make(k('in.las'), 7, 0, 60, 30000)
        las = load(k('in.las'))
        prog(k('in.las'), k('old.srp'))
        srp = load(k('old.srp'))
        for name, link in (('another input file', None), ('a hard link to the input', os.link), ('a symbolic link to the input', os.symlink)):
            try:
                link(k('in.las'), k('out.las')) if link else put('out.las', las)
            except OSError:  # Windows lets only some users make symbolic links
                continue
            r = prog(k('in.las'), k('out.las'))
            check(f'convert onto {name} is refused', r.returncode != 0 and 'error: ' in r.stderr and load(k('in.las')) == las == load(k('out.las')) and names() == ['in.las', 'old.srp', 'out.las'], r.stderr[-300:])
            os.remove(k('out.las'))
        os.link(k('old.srp'), k('link.srp'))
        for name in ('old.srp', 'link.srp'):
            r = prog('restore', k('old.srp'), k(name))
            check(f'restore onto the file it reads is refused ({name})', r.returncode != 0 and load(k('old.srp')) == srp and names() == ['in.las', 'link.srp', 'old.srp'], r.stderr[-300:])

        other = make(k('new.las'), 7, 0, 61, 20000)  # an older output is replaced as a whole. Another name of it, e.g. in a backup, keeps the old one
        if os.name != 'nt':
            os.chmod(k('old.srp'), 0o640)
        r = prog(k('new.las'), k('old.srp'))
        q = prog('restore', k('old.srp'), k('back.las'))
        check('convert onto an older output', r.returncode == q.returncode == 0 and same(other, body(load(k('back.las')))) and load(k('link.srp')) == srp and names() == ['back.las', 'in.las', 'link.srp', 'new.las', 'old.srp'], (r.stderr + q.stderr)[-300:])
        if os.name != 'nt':
            check('it keeps its permissions', os.stat(k('old.srp')).st_mode & 0o777 == 0o640)
            os.symlink('old.srp', k('sym.srp'))
            os.symlink('later.srp', k('sym2.srp'))
            r, q = prog(k('in.las'), k('sym.srp')), prog(k('in.las'), k('sym2.srp'))
            check('a link stays a link, also to a file that is not there yet', r.returncode == q.returncode == 0 and os.path.islink(k('sym.srp')) and os.path.islink(k('sym2.srp')) and load(k('old.srp')) == load(k('later.srp')) == srp, (r.stderr + q.stderr)[-300:])
            os.chmod(k('later.srp'), 0o444)
            if not os.access(k('later.srp'), os.W_OK):  # root may write to everything
                r = prog(k('new.las'), k('later.srp'))
                check('a write-protected file is not replaced', r.returncode != 0 and load(k('later.srp')) == srp, r.stderr[-300:])
            r = prog('restore', k('link.srp'), '/dev/null')
            check('restore into a device', r.returncode == 0, r.stderr[-300:])

        make(k('new.las'), 9, 0, 62, 20000)  # with waveforms, which restore writes behind the points
        prog(k('new.las'), k('link.srp'))
        before = names()
        b = bytearray(load(k('link.srp')))
        meta, = struct.unpack_from('<Q', b, 144)
        size, = struct.unpack_from('<I', b, meta)
        at, = [q for q in json.loads(b[meta + 4:meta + 4 + size])['blocks'] if q['name'] == 'evlr 0']
        b[meta + 4 + size + at['offset']] = 255  # no kind of deflate block begins like this
        seal(b)
        put('link.srp', b)
        put('back.las', las)
        r = prog('restore', k('link.srp'), k('back.las'))
        check('restore fails half way: the older file stays', r.returncode != 0 and load(k('back.las')) == las and names() == before, r.stderr[-300:])
        node = lambda out: subprocess.run(['node', os.path.join(SRC, 'restore.mjs'), k('link.srp'), k(out)], capture_output=True, text=True, timeout=120)
        r = node('back.las')  # the Node.js tool too (#162)
        check('restore.mjs fails half way: the older file stays', r.returncode != 0 and load(k('back.las')) == las and names() == before, r.stderr[-300:])
        if os.name != 'nt':  # a link to a file that is not there yet: nothing half written at its end (#199)
            os.symlink('gone.las', k('dangling.las'))
            for tool, q in (('restore', prog('restore', k('link.srp'), k('dangling.las'))), ('restore.mjs', node('dangling.las'))):
                check(f'{tool} fails half way through a link to no file: nothing is left', q.returncode != 0 and os.path.islink(k('dangling.las')) and names() == sorted(before + ['dangling.las']), f'{names()} {q.stderr[-300:]}')
            os.remove(k('dangling.las'))
        if os.name != 'nt':  # Ctrl+C in the middle: the old file stays, nothing is left over (#162)
            make(k('many.las'), 7, 0, 64, 400000)
            prog(k('many.las'), k('many.srp'))
            put('old.las', las)
            q = subprocess.Popen(['node', os.path.join(SRC, 'restore.mjs'), k('many.srp'), k('old.las')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            for _ in range(2000):  # send it when the draft has begun
                if q.poll() is not None or any(n.startswith('.srp-tmp-') for n in names()):
                    break
                time.sleep(.005)
            q.send_signal(signal.SIGINT)
            q.wait(60)
            check('restore.mjs stopped by Ctrl+C: the older file stays', q.returncode == 130 and load(k('old.las')) == las and not any(n.startswith('.srp-tmp-') for n in names()), str(q.returncode))
            make(k('flat.las'), 3, 0, 65, 20000)  # LAS 1.2: written from front to back, the points last
            prog(k('flat.las'), k('flat.srp'))
            size = os.path.getsize(k('flat.las'))
            flat = lambda out, **o: subprocess.run(['node', os.path.join(SRC, 'restore.mjs'), k('flat.srp'), out], capture_output=True, timeout=120, **o)
            r = flat('/dev/stdout')
            check('restore.mjs into a pipe', r.returncode == 0 and r.stdout[:4] == b'LASF' and len(r.stdout) > size, r.stderr.decode()[-300:])
            import resource
            r = flat(k('old.las'), preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (size - 10, size - 10)), restore_signals=False)
            check('restore.mjs, no room for the last bytes: the older file stays', r.returncode != 0 and load(k('old.las')) == las and not any(n.startswith('.srp-tmp-') for n in names()), r.stderr.decode()[-300:])
            for n in ('many.las', 'many.srp', 'old.las', 'flat.las', 'flat.srp'):
                os.remove(k(n))
        now = load(k('old.srp'))  # not srp: the part above that would put it back does not run on Windows
        r = node('old.srp')
        check('restore.mjs onto an SRP file is refused', r.returncode != 0 and 'there is an SRP file' in r.stderr and load(k('old.srp')) == now and names() == before, r.stderr[-300:])
        if os.name != 'nt':
            import resource
            os.symlink('sub', k('dir'))  # the end of a chain of links, behind a linked folder
            os.mkdir(k('sub'))
            os.symlink('../made.las', k('sub/inner.las'))
            os.symlink('dir/inner.las', k('chain.las'))
            prog(k('in.las'), k('fresh.srp'))
            for tool, restore in (('restore', lambda *a: prog('restore', *a)), ('restore.mjs', lambda *a: subprocess.run(['node', os.path.join(SRC, 'restore.mjs'), *a], capture_output=True, text=True, timeout=120))):
                q = restore(k('fresh.srp'), k('chain.las'))
                check(f'{tool} through links to no file: they stay links, the file is made', q.returncode == 0 and os.path.islink(k('chain.las')) and os.path.islink(k('sub/inner.las')) and load(k('made.las'))[:4] == b'LASF', q.stderr[-300:])
                os.remove(k('made.las'))
            for n in ('chain.las', 'sub/inner.las', 'dir', 'fresh.srp'):
                os.remove(k(n))
            os.rmdir(k('sub'))
            os.makedirs(k('other/sub'))  # ".." behind a linked folder: the folder above where the link leads, not where it stands
            os.symlink('other/sub', k('dir'))
            os.symlink('dir/../made.las', k('up.las'))
            put('made.las', b'not the output')
            prog(k('in.las'), k('fresh.srp'))
            for tool, restore in (('restore', lambda *a: prog('restore', *a)), ('restore.mjs', lambda *a: subprocess.run(['node', os.path.join(SRC, 'restore.mjs'), *a], capture_output=True, text=True, timeout=120))):
                for state in ('no file', 'a file'):
                    q = restore(k('fresh.srp'), k('up.las'))
                    check(f'{tool} through a link with "..", {state} there', q.returncode == 0 and load(k('other/made.las'))[:4] == b'LASF' and load(k('made.las')) == b'not the output', q.stderr[-300:])
                os.remove(k('other/made.las'))
            for n in ('up.las', 'dir', 'made.las', 'fresh.srp'):
                os.remove(k(n))
            os.rmdir(k('other/sub'))
            os.rmdir(k('other'))
            make(k('new.las'), 7, 0, 63, 20000)
            b = bytearray(load(k('new.las'))) + struct.pack('<H16sHQ32s', 0, b'test', 7, 3000000, b'') + np.random.default_rng(1).bytes(3000000)
            struct.pack_into('<QI', b, 235, len(b) - 3000060, 1)  # the output is much larger than each of the files in between
            put('new.las', b)
            old = load(k('old.srp'))
            r = prog(k('new.las'), k('old.srp'), preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (2000000, 2000000)), restore_signals=False)
            check('convert, no room for the output: the older file stays', r.returncode != 0 and load(k('old.srp')) == old and names() == before, r.stderr[-300:])
            r = prog(k('new.las'), k('old.srp'))
            check('the same with room', r.returncode == 0 and load(k('old.srp')) != old and names() == before, r.stderr[-300:])

    if not WASM:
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
