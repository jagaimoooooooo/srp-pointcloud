"""Synthetic LAS and LAZ files for the tests, and the converter they go through."""
import os, struct, zlib
import lazrs
import numpy as np

LEN = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67]  # record length of every point format
# srp-convert (lib/rust): npm run build:convert builds it (npm test does first). SRP_CONVERT: another build, or the WebAssembly module (.mjs)
NATIVE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib', 'rust', 'target', 'release', 'srp-convert' + ('.exe' if os.name == 'nt' else ''))
PROG = os.path.abspath(os.environ.get('SRP_CONVERT') or NATIVE)
if PROG.endswith('.mjs'):
    NATIVE = os.path.abspath(NATIVE)
else:
    NATIVE = PROG


def make(path, pf, extra, seed, n=70000, shift=0, tight=False, step=1, offset=0, scanners=False, heap=0):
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
    if step > 1:  # the same places in coarser steps
        rec[:, :12] = (rec[:, :12].copy().view('<i4') // step).view(np.uint8).reshape(n, 12)
    rec[:n // 4] = rec[n // 4:n // 4 * 2]  # exact duplicates
    if n > 4000:
        rec[2000:4000, :12] = rec[2000, :12]  # many points in one place
    if heap:  # far more than one node holds: the nodes on the way down to them are empty (#234)
        rec[4000:4000 + heap, :12] = rec[2000, :12]
    s = 20 if pf > 5 else 18
    rec[:, s:s + 2] = r.integers(1, 4, n).astype('<u2').view(np.uint8).reshape(n, 2)
    if scanners:  # sources 1 and 2 are strips of a scanner with low intensities, 3 of one with high ones, which leaves out most values. Each flies its own lines
        low = rec[:, s] < 3
        rec[:, 12:14] = np.where(low, r.normal(300, 40, n), np.round(r.normal(900, 150, n)) * 9).clip(1, 65535).astype('<u2').view(np.uint8).reshape(n, 2)
        g = {6: 22, 7: 22, 8: 22, 9: 22, 10: 22, 1: 20, 3: 20, 4: 20, 5: 20}.get(pf)
        if g:
            t = np.where(low, 1000, 1500) + rec[:, s] * 100 + np.floor(x * 60) * .01 + y * .008
            rec[:, g:g + 8] = (np.round(t / 2e-6) * 2e-6).astype('<f8').view(np.uint8).reshape(n, 8)
    minor = 4 if pf > 5 else 3 if pf in (4, 5) else 2
    hs = {4: 375, 3: 235, 2: 227}[minor]
    H = bytearray(hs)
    H[0:4] = b'LASF'
    H[24], H[25] = 1, minor
    struct.pack_into('<H', H, 94, hs)
    struct.pack_into('<IIBH', H, 96, hs, 0, pf, size)
    struct.pack_into('<I', H, 107, 0 if pf > 5 else n)
    struct.pack_into('<6d', H, 131, *[.001 * step] * 3, *[offset] * 3)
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


def pack(src, dst, pf, extra, sizes, old=None):
    """LAS -> LAZ. sizes: points per chunk, or None for the usual 50,000
    old: 'no table' leaves out the table of chunks, 'one piece' also the chunks, like the first LAZ writers; for that, `sizes` must be one chunk"""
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
    if old:
        start = struct.unpack_from('<I', head, 96)[0]
        b = bytearray(load(dst))
        del b[struct.unpack_from('<q', b, start)[0]:]
        struct.pack_into('<q', b, start, -1)
        if old == 'one piece':
            del b[start:start + 8]
            struct.pack_into('<H', b, start - len(data), 1)
            struct.pack_into('<I', b, start - len(data) + 12, 50000)  # the writers put this here although it means nothing
        with open(dst, 'wb') as f:
            f.write(b)


def body(b):
    off, = struct.unpack_from('<I', b, 96)
    size, = struct.unpack_from('<H', b, 105)
    n = struct.unpack_from('<Q', b, 247)[0] if b[25] == 4 else struct.unpack_from('<I', b, 107)[0]
    return np.frombuffer(b, np.uint8, n * size, off).reshape(n, size)


def load(path):
    with open(path, 'rb') as f:
        return f.read()


def seal(b, base=0, more=True):
    """makes the checksums in the header of the part at base fit again (version 0.11). more: those of the metadata and the table for the attributes too"""
    u64 = lambda o: base + struct.unpack_from('<Q', b, base + o)[0]
    if more:
        struct.pack_into('<II', b, base + 232, zlib.crc32(b[u64(144):u64(152)]), zlib.crc32(b[u64(200):u64(200) + struct.unpack_from('<I', b, base + 208)[0]]))
    struct.pack_into('<I', b, base + 248, zlib.crc32(bytes(b[base:base + 216] + b[base + 224:base + 248] + b[base + 252:base + 256])))
    return b


def bomb(s, pages=6, padding=b'', count=None, short=0):
    """the file s with another index: pages of 8 empty nodes that all point to the same next page. padding: behind the nodes of the last one. short: how much less than its length is said"""
    node = lambda mask: struct.pack('<6BHIII', mask, 0, 0, 255, 0, 1, 0, 0, 0, 0)  # no points
    def page(nodes, mask, to):
        children = nodes if mask else 0
        return struct.pack('<HHIII4Q', 1, 0, nodes, children, 0, 0, 0, 0, 0) + node(mask) * nodes + to * children
    def packed(raw):
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        return c.compress(raw) + c.flush()
    off, size = struct.unpack_from('<QI', s, 88)
    d = zlib.decompress(s[off:off + size], -15)
    o = 4 + struct.unpack_from('<I', d)[0] + 426 * 128
    out, to = bytearray(s), b''
    for k in range(pages):  # the last one first
        raw = page(8, 255 if k else 0, to)
        if not k:
            raw += padding  # readers stop at the last node
        z = packed(raw)
        to = struct.pack('<QIII', len(out), len(z), len(raw) - short, zlib.crc32(z))
        out += z
    root = page(1, 255, to)
    d = d[:o] + struct.pack('<I', len(root)) + root + d[o + 4 + struct.unpack_from('<I', d, o)[0]:]
    z = packed(d)
    struct.pack_into('<QII', out, 88, len(out), len(z), len(d))
    out += z
    struct.pack_into('<Q', out, 152, len(out))
    struct.pack_into('<I', out, 184, zlib.crc32(z))
    if count:
        struct.pack_into('<Q', out, 16, count)
    struct.pack_into('<I', out, 232, zlib.crc32(out[struct.unpack_from('<Q', out, 144)[0]:]))
    return bytes(seal(out, more=False))
