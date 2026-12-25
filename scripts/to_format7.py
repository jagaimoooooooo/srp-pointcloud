"""LAS/LAZ with point format 2 or 3 -> uncompressed LAS 1.4 with point format 7, the same points in the same order.

usage: python3 scripts/to_format7.py in.laz out.las
COPC holds only the point formats 6 to 8, so the comparison demo needs format 7. Every field moves as it is, except:
- scan angle: whole degrees -> units of 0.006 degrees, rounded (1 degree = 166.67 units). This is the one lossy step
- classification flags (synthetic, key-point, withheld): the top 3 bits of the classification byte -> bits 0 to 2 of the flag byte
- scan direction and edge of flight line: bits 6 and 7 of the return byte -> bits 6 and 7 of the flag byte
- format 2 has no GPS time: it becomes 0
Extra bytes and the extra-bytes VLR are not carried over; other VLRs and the EVLRs are dropped as well, except a WKT CRS (VLR or EVLR 2112),
which becomes a VLR. A CRS in GeoTIFF keys only is dropped with a warning: format 7 allows WKT alone, and this script does not convert one into the other.
"""
import struct, sys
import lazrs
import numpy as np

RL7 = 36


def read_head(path):
    """The header (bytes), the VLRs [(user, id, description, data)], the point format byte, the record length and the point count."""
    with open(path, 'rb') as f:
        b = f.read(375)
        assert b[:4] == b'LASF', f'{path}: not a LAS file'
        hs, off, nv = struct.unpack_from('<HII', b, 94)
        f.seek(0)
        b = f.read(off)
    pf, rl = b[104], struct.unpack_from('<H', b, 105)[0]
    n = struct.unpack_from('<Q', b, 247)[0] if b[25] >= 4 and hs >= 375 else 0
    n = n or struct.unpack_from('<I', b, 107)[0]
    vlrs, at = [], hs
    for _ in range(nv):
        user, rid, ln, desc = struct.unpack_from('<16sHH32s', b, at + 2)
        vlrs.append((user.rstrip(b'\0'), rid, desc, b[at + 54:at + 54 + ln]))
        at += 54 + ln
    if b[25] >= 4 and hs >= 375:  # LAS 1.4 writers may keep the WKT in an EVLR: small ones join the list
        at, ne = struct.unpack_from('<QI', b, 235)
        with open(path, 'rb') as f:
            for _ in range(ne if at else 0):
                f.seek(at)
                user, rid, ln, desc = struct.unpack('<16sHQ32s', f.read(60)[2:])
                if ln < 65536:
                    vlrs.append((user.rstrip(b'\0'), rid, desc, f.read(ln)))
                at += 60 + ln
    return b[:hs], vlrs, pf, rl, n


def wkt_only(vlrs, path=None):
    """The CRS for LAS 1.4 with point format 6 or more: the WKT VLR (2112). GeoTIFF keys are not allowed there, and are not converted"""
    if path is not None and any(u == b'LASF_Projection' and r in (34735, 34736, 34737) for u, r, *_ in vlrs) and not any(u == b'LASF_Projection' and r == 2112 for u, r, *_ in vlrs):
        print(f'warning: {path}: the CRS is only in GeoTIFF keys, which point format 7 cannot carry. The output has no CRS', file=sys.stderr)
    return [v for v in vlrs if v[0] == b'LASF_Projection' and v[1] == 2112]


def read_points(path):
    """The header (bytes), the VLRs, the point format and the records (n, RL) of a LAS or LAZ file."""
    head, vlrs, pf, rl, n = read_head(path)
    off = struct.unpack_from('<I', head, 96)[0]
    if pf & 128:
        laz = next(d for u, r, _, d in vlrs if u == b'laszip encoded' and r == 22204)
        out = bytearray(n * rl)
        with open(path, 'rb') as f:  # the chunk table offset counts from the start of the file
            f.seek(off)
            lazrs.ParLasZipDecompressor(f, laz).decompress_many(out)
        rec = np.frombuffer(out, np.uint8)
    else:
        rec = np.fromfile(path, np.uint8, n * rl, offset=off)
    return head, vlrs, pf & 63, rec.reshape(n, rl)


def to_format7(head, vlrs, pf, rec, path='the input'):
    assert pf in (2, 3), f'point format {pf}: only 2 and 3 are handled'
    n = len(rec)
    out = np.zeros((n, RL7), np.uint8)
    out[:, 0:14] = rec[:, 0:14]  # X, Y, Z, intensity
    bits, cls = rec[:, 14], rec[:, 15]
    out[:, 14] = (bits & 7) | (bits >> 3 & 7) << 4  # return number, number of returns
    out[:, 15] = (cls >> 5) | (bits & 0xc0)  # flags, channel 0, scan direction, edge
    out[:, 16] = cls & 31
    out[:, 17] = rec[:, 17]  # user data
    angle = np.rint(rec[:, 16].view(np.int8).astype(np.float64) / 0.006).astype('<i2')
    out[:, 18:20] = angle.view(np.uint8).reshape(n, 2)
    out[:, 20:22] = rec[:, 18:20]  # point source ID
    if pf == 3:
        out[:, 22:30], out[:, 30:36] = rec[:, 20:28], rec[:, 28:34]
    else:
        out[:, 30:36] = rec[:, 20:26]
    crs = wkt_only(vlrs, path)
    ret = out[:, 14] & 15
    by_return = [int(np.count_nonzero(ret == r)) for r in range(1, 16)]
    H = bytearray(375)
    H[:94] = head[:94]
    H[6:8] = struct.pack('<H', (struct.unpack_from('<H', head, 6)[0] & 1) | 16)  # GPS time kind, and WKT (required for format 7)
    H[24], H[25] = 1, 4
    H[58:90] = b'to_format7.py'.ljust(32, b'\0')
    vb = b''.join(struct.pack('<H16sHH32s', 0, u.ljust(16, b'\0'), r, len(d), desc) + d for u, r, desc, d in crs)
    struct.pack_into('<HIIBH', H, 94, 375, 375 + len(vb), len(crs), 7, RL7)
    H[111:131] = b'\0' * 20  # legacy counts stay 0 for format 7
    H[131:227] = head[131:227]  # scale, offset, bounds
    struct.pack_into('<QQIQ15Q', H, 227, 0, 0, 0, n, *by_return)
    return bytes(H) + vb, out


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    head, vlrs, pf, rec = read_points(sys.argv[1])
    H, out = to_format7(head, vlrs, pf, rec, sys.argv[1])
    with open(sys.argv[2], 'wb') as f:
        f.write(H)
        f.write(out.tobytes())
    print(f'{len(out)} points, format {pf} -> 7, {len(H) + out.nbytes} bytes')
