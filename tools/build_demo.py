"""Demo data of the site: the same points in the same octree as SRP, COPC and 3D Tiles 1.1 (plain and meshopt).

usage: python3 tools/build_demo.py [--source cut.copc.laz] [--out dir]
--source  a COPC file with point format 7 and colour (default: the current site/public/demo-copc.bin)
--out     where the files go (default: site/public)
The converter thins the points in the order of the input, so another order of the same points gives a slightly different tree.
"""
import argparse, json, os, shutil, struct, subprocess, tempfile
import lazrs
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PUBLIC = os.path.join(ROOT, 'site', 'public')
RL = 36  # record length of point format 7


def node(script, *args):
    subprocess.run(['node', '--max-old-space-size=6000', os.path.join(ROOT, script), *args], check=True)


def spread(v):
    v = v.astype(np.uint64)
    for s, m in ((16, 0x30000ff), (8, 0x300f00f), (4, 0x30c30c3), (2, 0x9249249)):
        v = (v | v << np.uint64(s)) & np.uint64(m)
    return v


def morton_order(J, rec):
    """Morton order inside every node: the best order for meshopt, and for LAZ chunks where many points share one GPS time."""
    o = 0
    for _, d, x, y, z, n, _ in J['nodes']:
        if not n:
            continue
        r = rec[o:o + n]
        side = 2 ** (J['R'] - d)
        q = (r[:, :12].copy().view('<i4').reshape(n, 3) - np.array(J['root']) - np.array([x, y, z]) * side) >> max(0, J['R'] - d - 10)
        assert q.min() >= 0 and q.max() < 1024
        key = spread(q[:, 0]) | spread(q[:, 1]) << np.uint64(1) | spread(q[:, 2]) << np.uint64(2)
        rec[o:o + n] = r[np.argsort(key, kind='stable')]
        o += n
    assert o == len(rec)


def write_copc(J, rec, head, out):
    """COPC with exactly the nodes of the SRP tree. head: the first 1736 bytes (header and VLRs) of the source."""
    vlr = lazrs.LazVlr.new_for_compression(7, 0, use_variable_size_chunks=True)
    f = open(out, 'wb+')
    f.write(head)
    c = lazrs.LasZipCompressor(f, vlr)
    o = 0
    for *_, n, _ in J['nodes']:
        if n:
            r = rec[o:o + n]
            gps = np.frombuffer(r[:, 22:30].tobytes(), '<f8')
            c.compress_many(r[np.argsort(gps, kind='stable')].tobytes())
            c.finish_current_chunk()
            o += n
    c.done()
    f.flush()
    f.seek(len(head))
    table = lazrs.read_chunk_table(f, vlr)
    at, entries, i = len(head) + 8, [], 0
    for _, d, x, y, z, n, _ in J['nodes']:
        if n:
            assert table[i][0] == n
            entries.append((d, x, y, z, at, table[i][1], n))
            at += table[i][1]
            i += 1
        else:
            entries.append((d, x, y, z, 0, 0, 0))
    f.seek(0, 2)
    end = f.tell()
    pages = b''.join(struct.pack('<iiiiQii', *e) for e in entries)
    f.write(struct.pack('<H16sHQ32s', 0, b'copc', 1000, len(pages), b'EPT Hierarchy') + pages)
    s, of = J['scale'], J['offset']
    lo = [J['root'][a] * s[a] + of[a] for a in range(3)]
    hi = [J['max'][a] * s[a] + of[a] for a in range(3)]
    half = 2 ** J['R'] * s[0] / 2
    H = bytearray(head)
    struct.pack_into('<QI', H, 235, end, 1)
    struct.pack_into('<Q', H, 247, len(rec))
    struct.pack_into('<15Q', H, 255, len(rec), *[0] * 14)
    struct.pack_into('<6d', H, 179, hi[0], lo[0], hi[1], lo[1], hi[2], lo[2])
    struct.pack_into('<5d2Q2d', H, 375 + 54, lo[0] + half, lo[1] + half, lo[2] + half, half, 2 * half / 128, end + 60, len(pages), 0, 0)
    H[589 + 54:589 + 54 + 46] = bytes(vlr.record_data())
    f.seek(0)
    f.write(H)
    f.close()


def split_tiles(tmp, out, mode, parts):
    """All .glb tiles of one kind in one or two files, so that every file stays below the upload limits."""
    blob = open(os.path.join(tmp, f'{mode}.bin'), 'rb').read()
    J = json.load(open(os.path.join(tmp, f'{mode}.json')))
    cut = [0] + ([next(o for o, _ in J['tiles'] if o >= len(blob) / 2)] if parts == 2 else []) + [len(blob)]
    files = []
    for i in range(len(cut) - 1):
        files.append(f'tiles-{mode}-{i}.bin')
        open(os.path.join(out, files[-1]), 'wb').write(blob[cut[i]:cut[i + 1]])
    tiles = []
    for o, n in J['tiles']:
        p = max(i for i in range(len(files)) if cut[i] <= o)
        tiles.append([p, o - cut[p], n])
    json.dump({'tilesetBytes': J['tilesetBytes'], 'files': files, 'sizes': [cut[i + 1] - cut[i] for i in range(len(files))], 'tiles': tiles},
              open(os.path.join(out, f'tiles-{mode}.json'), 'w'), separators=(',', ':'))


if __name__ == '__main__':
    a = argparse.ArgumentParser()
    a.add_argument('--source', default=os.path.join(PUBLIC, 'demo-copc.bin'))
    a.add_argument('--out', default=PUBLIC)
    a = a.parse_args()
    os.makedirs(a.out, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='srp-demo-') as tmp:
        src = os.path.join(tmp, 'demo.copc.laz')
        shutil.copy(a.source, src)
        head = open(src, 'rb').read(1736)
        assert head[:4] == b'LASF' and struct.unpack_from('<I', head, 96)[0] == 1736 and head[104] & 63 == 7, 'needs a COPC file with point format 7 and no further VLRs before the points'
        node('src/convert.mjs', src, os.path.join(tmp, 'demo.srp'), '--no-overlap', '--dump=' + tmp)
        J, rec = json.load(open(os.path.join(tmp, 'nodes.json'))), np.fromfile(os.path.join(tmp, 'rec.bin'), np.uint8).reshape(-1, RL)
        morton_order(J, rec)
        rec.tofile(os.path.join(tmp, 'rec.bin'))
        write_copc(J, rec, head, os.path.join(tmp, 'demo-copc.bin'))
        node('tools/demo_tiles.mjs', tmp)
        shutil.copy(os.path.join(tmp, 'demo.srp'), os.path.join(a.out, 'demo-srp.bin'))
        shutil.copy(os.path.join(tmp, 'demo-copc.bin'), os.path.join(a.out, 'demo-copc.bin'))
        split_tiles(tmp, a.out, 'plain', 2)
        split_tiles(tmp, a.out, 'meshopt', 1)
    for f in sorted(os.listdir(a.out)):
        if f.startswith(('demo-', 'tiles-')):
            print(f'{os.path.getsize(os.path.join(a.out, f)):>10}  {f}')
