"""lib/python: 変換、追記、検査、復元を Python から呼び、点のレコードが戻ることと、失敗が例外になることを確かめる"""
import os, struct, sys, tempfile, zlib

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib', 'python'))
import srp_convert as srp
from las import body, make

# npm test と同じ SRP_CONVERT を使う。この試験は別のフォルダーへ移るので絶対パスにする。WebAssembly（.mjs）は SDK から呼べないので、作った srp-convert を使う
if os.environ.get('SRP_CONVERT', '').endswith('.mjs'):
    del os.environ['SRP_CONVERT']
elif os.environ.get('SRP_CONVERT'):
    os.environ['SRP_CONVERT'] = os.path.abspath(os.environ['SRP_CONVERT'])


def fails(kind, f, *args, **kw):
    try:
        f(*args, **kw)
    except kind as e:
        return str(e)
    raise AssertionError(f'{f.__name__}{args} did not fail')


def same(las, rec):
    return sorted(map(bytes, body(open(las, "rb").read()))) == sorted(map(bytes, rec))


with tempfile.TemporaryDirectory() as d:
    os.chdir(d)
    a, b = make('a=1.las', 3, 0, 1, n=9000), make('--b.las', 3, 0, 2, n=7000, shift=500000)  # names the command line would misread
    assert srp.convert('a=1.las', 'x.srp', threads=1, page=64, overlap=False)
    r = srp.verify('x.srp')
    assert r.ok and r.points == 9000 and r.parts == 1 and r.nodes > 0, r
    assert srp.restore('x.srp', 'back.las', threads=2) == 9000 and same('back.las', a)
    srp.append('x.srp', '--b.las')
    assert srp.verify('x.srp', threads=1)[:2] == (True, 16000)
    assert srp.restore('x.srp', 'back.las', 1) == 7000 and same('back.las', b)
    srp.convert({'old': 'a=1.las', 'new': ['--b.las']}, 'y.srp')
    assert srp.verify('y.srp').points == 16000 and srp.restore('y.srp', 'back.las', 1) == 7000 and same('back.las', b)
    srp.convert({2019: 'a=1.las'}, 'n.srp')
    assert srp.verify('n.srp').points == 9000
    srp.convert([['a=1.las', '--b.las']], 'z.srp')
    assert srp.restore('z.srp', 'back.las') + srp.restore('z.srp', 'back2.las', 1) == 16000
    srp.convert('a=1.las', 'c.srp', box=(0, 0, 200, 400), dump='nodes')
    assert 0 < srp.verify('c.srp').points < 9000 and os.path.isfile(os.path.join('nodes', 'rec.bin'))

    srp.convert('a=1.las', 's.srp', stats=True)
    s = open('s.srp', 'rb').read()
    off, size = struct.unpack_from('<QI', s, 88)
    assert b'"stats":{' in zlib.decompress(s[off:off + size], -15)

    assert 'nothing.las' in fails(srp.SrpError, srp.convert, 'nothing.las', 'n.srp')
    fails(srp.SrpError, srp.restore, 'x.srp', 'back.las', 9)
    fails(ValueError, srp.convert, 'a,b.las', 'n.srp')
    fails(ValueError, srp.convert, {'a/b': 'a=1.las'}, 'n.srp')
    fails(ValueError, srp.convert, [], 'n.srp')
    fails(ValueError, srp.convert, {'--no-overlap': 'a=1.las'}, 'n.srp')
    fails(ValueError, srp.convert, 'a=1.las', 'n.srp', dump='')
    os.mkdir('x,y')
    os.chdir('x,y')  # a comma in the folder we are in is not one in the path given
    os.replace(os.path.join('..', 'a=1.las'), 'a=1.las')
    srp.convert('a=1.las', 'n.srp')
    os.replace('a=1.las', os.path.join('..', 'a=1.las'))
    os.chdir('..')
    built, os.environ['SRP_CONVERT'] = os.environ.get('SRP_CONVERT'), os.path.join(d, 'no-such-program')
    fails(srp.SrpError, srp.verify, 'x.srp')
    del os.environ['SRP_CONVERT']
    if built:
        os.environ['SRP_CONVERT'] = built
    fails(srp.SrpError, srp.verify, 'a=1.las')
    data = bytearray(open('y.srp', 'rb').read())
    for i in range(len(data) // 2, len(data) // 2 + 64):
        data[i] ^= 255
    open('bad.srp', 'wb').write(bytes(data))
    try:
        assert not srp.verify('bad.srp').ok
    except srp.SrpError:
        pass
    os.chdir(os.path.dirname(d))

print('python sdk: ok')
