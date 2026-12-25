"""The relay server gives back exact coordinates, colours and attributes. Makes small COPC files (point formats 6, 7, 8, with a
hierarchy page of its own for one branch) and leaves the checks to relay.mjs. usage: python3 test/relay.py"""
import json, os, struct, subprocess, sys, tempfile, threading
import lazrs
import numpy as np
from browser import serve
from las import make as las, pack

HERE = os.path.dirname(os.path.abspath(__file__))
LEN = {6: 30, 7: 36, 8: 38}


def make(path, pf, low_colour):
    r = np.random.default_rng(pf)
    half, scale, offset = 100.0, .01, np.array([1000., 2000., 0.])  # cube 200 m, side 20,000 units: not a power of two
    nodes = {(0, 0, 0, 0): 3000, (1, 0, 0, 0): 2500, (1, 1, 1, 0): 1800, (2, 0, 1, 0): 4000, (2, 3, 3, 1): 1, (3, 7, 7, 3): 700}
    paged = [(2, 3, 3, 1), (3, 7, 7, 3)]
    recs = []
    for (d, x, y, z), n in nodes.items():
        side = 20000 / 2 ** d
        rec = r.integers(0, 256, (n, LEN[pf]), dtype=np.uint8)
        xyz = np.floor((np.array([x, y, z]) + r.random((n, 3)) * [1, 1, .4]) * side).astype('<i4') - [10000, 10000, 0]
        rec[:, :12] = xyz.astype('<i4').view(np.uint8).reshape(n, 12)
        rec[:, 14] = 0x11
        if pf > 6:
            rec[:, 30:36] = (r.integers(0, 256, (n, 3)) * (1 if low_colour else 257)).astype('<u2').view(np.uint8).reshape(n, 6)
        recs.append(rec[np.argsort(rec[:, 22:30].copy().view('<f8').reshape(-1), kind='stable')])
    vlr = lazrs.LazVlr.new_for_compression(pf, 0, use_variable_size_chunks=True)
    laz = bytes(vlr.record_data())
    head = 375 + 54 + 160 + 54 + len(laz)
    with open(path, 'wb+') as f:
        f.write(b'\0' * head)
        c = lazrs.LasZipCompressor(f, vlr)
        for rec in recs:
            c.compress_many(rec.tobytes())
            c.finish_current_chunk()
        c.done()
        f.flush()
        f.seek(head)
        at, entry = head + 8, {}
        for key, (n, size) in zip(nodes, lazrs.read_chunk_table(f, vlr)):
            assert n == nodes[key]
            entry[key] = struct.pack('<iiiiQii', *key, at, size, n)
            at += size
        f.seek(0, 2)
        end = f.tell()
        sub = b''.join(entry[k] for k in paged)
        root = b''.join(e for k, e in entry.items() if k not in paged) + struct.pack('<iiiiQii', *paged[0], end + 60, len(sub), -1)
        f.write(struct.pack('<H16sHQ32s', 0, b'copc', 1000, len(sub) + len(root), b'EPT Hierarchy') + sub + root)
        total, xyz = sum(nodes.values()), np.concatenate([q[:, :12] for q in recs]).view('<i4').reshape(-1, 3)
        lo, hi = xyz.min(0) * scale + offset, xyz.max(0) * scale + offset
        H = bytearray(375)
        H[0:4] = b'LASF'
        H[6:8] = struct.pack('<H', 16)
        H[24], H[25] = 1, 4
        struct.pack_into('<HIIBH', H, 94, 375, head, 2, pf | 128, LEN[pf])
        struct.pack_into('<6d', H, 131, scale, scale, scale, *offset)
        struct.pack_into('<6d', H, 179, hi[0], lo[0], hi[1], lo[1], hi[2], lo[2])
        struct.pack_into('<QI', H, 235, end, 1)
        struct.pack_into('<2Q', H, 247, total, total)
        info = struct.pack('<5d2Q2d', *(offset + [0, 0, half]), half, 2 * half / 128, end + 60 + len(sub), len(root), 0, 0).ljust(160, b'\0')
        f.seek(0)
        f.write(bytes(H) + struct.pack('<H16sHH32s', 0, b'copc', 1, 160, b'') + info + struct.pack('<H16sHH32s', 0, b'laszip encoded', 22204, len(laz), b'') + laz)
    np.concatenate(recs).tofile(path + '.rec')
    return {'pf': pf, 'RL': LEN[pf], 'colour': 0 if low_colour else 1, 'nodes': [[*k, n] for k, n in nodes.items()]}


with tempfile.TemporaryDirectory(prefix='srp-relay-') as T:
    out = {name: make(os.path.join(T, name + '.copc.laz'), pf, low) for name, pf, low in (('six', 6, False), ('seven', 7, False), ('eight', 8, True))}
    with open(os.path.join(T, 'broken.laz'), 'wb') as f:
        f.write(b'LASF' + b'\0' * 500)
    with open(os.path.join(T, 'cases.json'), 'w') as f:
        json.dump(out, f)
    P = os.path.join(T, 'plain')
    os.mkdir(P)
    plain = {}
    for name, pf, extra, sizes in (('las0', 0, 0, 0), ('las3', 3, 3, 0), ('las7', 7, 0, 0), ('laz1', 1, 0, None), ('laz3', 3, 0, [9000, 21000, 1, 39999]), ('laz7', 7, 2, None)):
        src, dst = os.path.join(T, name + '.las'), os.path.join(P, name + ('.las' if sizes == 0 else '.laz'))
        rec = las(src, pf, extra, 40 + pf + len(plain))
        os.rename(src, dst) if sizes == 0 else (pack(src, dst, pf, extra, sizes), os.remove(src))
        rec.tofile(os.path.join(T, name + '.rec'))
        plain[name] = {'pf': pf, 'RL': rec.shape[1]}
    with open(os.path.join(P, 'las3.las'), 'rb') as f, open(os.path.join(P, 'short.las'), 'wb') as g:
        g.write(f.read()[:100000])
    with open(os.path.join(T, 'plain.json'), 'w') as f:
        json.dump(plain, f)
    web = serve(T).replace('index.html', 'seven.copc.laz')
    sys.exit(subprocess.run(['node', os.path.join(HERE, 'relay.mjs'), T, web]).returncode)
