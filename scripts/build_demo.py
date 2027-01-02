"""Demo data of the site: the same points in the same octree as SRP, COPC and 3D Tiles 1.1 (plain and meshopt).

usage: python3 scripts/build_demo.py [--source 08ND8704_org.laz] [--out dir]
--source  LAS, LAZ or COPC with point format 7, or LAS/LAZ with point format 2 or 3, which scripts/to_format7.py moves to 7 first
          (default: the tile of the site, VIRTUAL SHIZUOKA 08ND8704, CC BY 4.0, 48 MB from the public bucket. Then compare with scripts/demo-data.sha256)
--out     where the files go (default: viewer)
The converter thins the points in the order of the input, so another order of the same points gives a slightly different tree:
the site's files come from the original LAZ, not from demo-copc.bin.
"""
import argparse, json, os, shutil, struct, subprocess, sys, tempfile, time, urllib.request
import lazrs
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from to_format7 import read_head, read_points, to_format7, wkt_only

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PUBLIC = os.path.join(ROOT, 'viewer')
RL = 36  # record length of point format 7
TILE = 'https://virtual-shizuoka.s3.ap-northeast-1.amazonaws.com/JGD2024/2021/02/LP/Original/08/ND/87/08ND8704_org.laz'  # as in build_center.mjs


def fetch(url, out, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=60) as r, open(out, 'wb') as f:
                shutil.copyfileobj(r, f)
                want = int(r.headers['Content-Length'])
            if os.path.getsize(out) != want:  # a connection that is cut off ends like a complete one
                raise OSError(f'{os.path.getsize(out)} of {want} bytes')
            return
        except OSError as e:  # also URLError and timeouts
            if i == tries - 1:
                raise
            print(f'{e}: trying again', flush=True)
            time.sleep(5 * 2 ** i)


def node(script, *args):
    subprocess.run(['node', '--max-old-space-size=12000', os.path.join(ROOT, script), *args], check=True)


def srp(*args):  # the converter srp-convert (lib/rust), as scripts/srp.mjs finds it
    exe = os.environ.get('SRP_CONVERT') or os.path.join(ROOT, 'lib', 'rust', 'target', 'release', 'srp-convert' + ('.exe' if os.name == 'nt' else ''))
    if not os.environ.get('SRP_CONVERT'):  # brought up to date: cargo does nothing when it is current
        subprocess.run(['cargo', 'build', '--locked', '--release', '--quiet', '--manifest-path', os.path.join(ROOT, 'lib', 'rust', 'Cargo.toml'), '--target-dir', os.path.join(ROOT, 'lib', 'rust', 'target')], check=True)
    subprocess.run([os.path.abspath(exe), *args], check=True)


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


def copc_head(src, crs, laz):
    """LAS 1.4 header (375) + COPC info VLR (214) + laszip VLR (54 + len(laz)) + the CRS VLRs of the source. The numbers are filled in by write_copc."""
    vb = b''.join(struct.pack('<H16sHH32s', 0, u.ljust(16, b'\0'), r, len(d), desc) + d for u, r, desc, d in crs)
    H = bytearray(375)
    H[:375] = src[:375]
    struct.pack_into('<H', H, 6, (struct.unpack_from('<H', src, 6)[0] & 1) | 16)
    H[58:90] = b'build_demo.py'.ljust(32, b'\0')
    struct.pack_into('<HIIBH', H, 94, 375, 589 + 54 + len(laz) + len(vb), 2 + len(crs), 7 | 128, RL)
    H[107:131] = b'\0' * 24
    H += struct.pack('<H16sHH32s', 0, b'copc', 1, 160, b'COPC info VLR') + b'\0' * 160
    H += struct.pack('<H16sHH32s', 0, b'laszip encoded', 22204, len(laz), b'lazrs') + bytes(laz)
    return bytes(H + vb)


def write_copc(J, rec, src, crs, out):
    """COPC with exactly the nodes of the SRP tree. src: the LAS 1.4 header of the source, crs: its CRS VLRs."""
    vlr = lazrs.LazVlr.new_for_compression(7, 0, use_variable_size_chunks=True)
    head = copc_head(src, crs, vlr.record_data())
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
    ret = rec[:, 14] & 15
    struct.pack_into('<15Q', H, 255, *[int(np.count_nonzero(ret == r)) for r in range(1, 16)])
    struct.pack_into('<6d', H, 179, hi[0], lo[0], hi[1], lo[1], hi[2], lo[2])
    gps = np.frombuffer(rec[:, 22:30].tobytes(), '<f8')
    struct.pack_into('<5d2Q2d', H, 375 + 54, lo[0] + half, lo[1] + half, lo[2] + half, half, 2 * half / 128, end + 60, len(pages), gps.min(), gps.max())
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
    shutil.copyfile(os.path.join(tmp, f'{mode}.tileset.json'), os.path.join(out, f'tiles-{mode}.tileset.json'))  # the same tileset for CesiumJS; keys name its glb
    json.dump({'tilesetBytes': J['tilesetBytes'], 'files': files, 'sizes': [cut[i + 1] - cut[i] for i in range(len(files))], 'tiles': tiles, 'keys': J['keys'], 'origin': J['origin']},
              open(os.path.join(out, f'tiles-{mode}.json'), 'w'), separators=(',', ':'))


if __name__ == '__main__':
    a = argparse.ArgumentParser()
    a.add_argument('--source', default=None)
    a.add_argument('--out', default=PUBLIC)
    a = a.parse_args()
    os.makedirs(a.out, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='srp-demo-') as tmp:
        if not a.source:
            a.source = os.path.join(tmp, os.path.basename(TILE))
            print('fetching', TILE, flush=True)
            fetch(TILE, a.source)
        head, vlrs, pf, rl, _ = read_head(a.source)
        if pf & 63 in (2, 3):
            print('point format', pf & 63, '-> 7 (scripts/to_format7.py)')
            head, out = to_format7(*read_points(a.source), a.source)
            src = os.path.join(tmp, 'demo.las')
            with open(src, 'wb') as f:
                f.write(head)
                f.write(out.tobytes())
            del out
        else:
            assert pf & 63 == 7 and rl == RL, f'point format {pf & 63} ({rl} bytes): needs 2, 3 or 7 without extra bytes'
            src = os.path.join(tmp, 'demo.laz' if pf & 128 else 'demo.las')
            shutil.copy(a.source, src)
        crs = wkt_only(vlrs, None if pf & 63 in (2, 3) else a.source)  # format 2 and 3: to_format7 has warned already
        srp(src, os.path.join(tmp, 'demo.srp'), '--no-overlap', '--dump=' + tmp)
        J, rec = json.load(open(os.path.join(tmp, 'nodes.json'))), np.fromfile(os.path.join(tmp, 'rec.bin'), np.uint8).reshape(-1, RL)
        morton_order(J, rec)
        rec.tofile(os.path.join(tmp, 'rec.bin'))
        write_copc(J, rec, head, crs, os.path.join(tmp, 'demo-copc.bin'))
        node('scripts/demo_tiles.mjs', tmp)
        shutil.copy(os.path.join(tmp, 'demo.srp'), os.path.join(a.out, 'demo-srp.bin'))
        shutil.copy(os.path.join(tmp, 'demo-copc.bin'), os.path.join(a.out, 'demo-copc.bin'))
        split_tiles(tmp, a.out, 'plain', 2)
        split_tiles(tmp, a.out, 'meshopt', 1)
    for f in sorted(os.listdir(a.out)):
        if f.startswith(('demo-', 'tiles-')):
            print(f'{os.path.getsize(os.path.join(a.out, f)):>10}  {f}')
