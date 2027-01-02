"""変換ツール srp-convert（lib/rust）を Python から呼ぶ薄い層。標準ライブラリだけで動く"""
import os, re, shutil, subprocess
from collections.abc import Mapping
from typing import NamedTuple

__all__ = ['SrpError', 'Verified', 'convert', 'append', 'verify', 'restore']


class SrpError(RuntimeError):
    """srp-convert が失敗した。文は srp-convert のエラーのまま"""


class Verified(NamedTuple):
    ok: bool
    points: int
    nodes: int
    parts: int
    index_pages: int
    output: str  # srp-convert の表示。壊れた塊の場所（先頭の10個）もここ


def _program():
    # 環境変数、リポジトリで作ったもの、PATH の順
    exe = 'srp-convert' + ('.exe' if os.name == 'nt' else '')
    built = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rust', 'target', 'release', exe)
    found = os.environ.get('SRP_CONVERT') or (built if os.path.isfile(built) else shutil.which('srp-convert'))
    if not found:
        raise SrpError('srp-convert が見つからない。npm run build:convert で作るか、環境変数 SRP_CONVERT に場所を指定する')
    return found


def _run(*args):
    try:
        return subprocess.run([_program(), *args], capture_output=True, encoding='utf-8', errors='replace')
    except OSError as e:
        raise SrpError(f'srp-convert を起動できない: {e}') from e


def _checked(*args):
    r = _run(*args)
    if r.returncode:
        raise SrpError(r.stderr.strip().removeprefix('error: ') or f'srp-convert が終了コード {r.returncode} で止まった')
    return r.stdout


def _path(p):
    # 相対パスには「./」を付ける。「--」で始まる名前や「=」を含む名前を、srp-convert が指定と読み違えないため
    p = os.fsdecode(p)
    if not p:
        raise ValueError('パスが空')
    return os.path.join('.', p)


def _files(item):
    files = [_path(f) for f in ([item] if isinstance(item, (str, bytes, os.PathLike)) else item)]
    if not files:
        raise ValueError('入力が空')
    for f in files:
        if ',' in f:
            raise ValueError(f'srp-convert は「,」を含むパスを扱えない: {f}')
    return ','.join(files)


def _surveys(inputs):
    if isinstance(inputs, Mapping):
        out = []
        for name, item in inputs.items():
            name = str(name)  # 年などの数もレイヤー名にできる
            if not name or name.startswith('-') or re.search(r'[/\\=]', name):
                raise ValueError(f'レイヤー名に使えない: {name!r}')
            out.append(f'{name}={_files(item)}')
    else:
        items = [inputs] if isinstance(inputs, (str, bytes, os.PathLike)) else inputs
        out = [_files(i) for i in items]
    if not out:
        raise ValueError('入力が空')
    return out


def _options(overlap=True, box=None, page=None, threads=None, dump=None, stats=False):
    out = [] if overlap else ['--no-overlap']
    if stats:
        out.append('--stats')
    if box is not None:
        out.append('--box=' + ','.join(str(float(v)) for v in box))
    if page is not None:
        out.append(f'--page={page}')
    if threads is not None:
        out.append(f'--threads={threads}')
    if dump is not None:
        out.append(f'--dump={_path(dump)}')
    return out


def convert(inputs, output, **options):
    """LAS / LAZ / COPC を .srp に変換し、srp-convert の表示を返す。

    inputs: パス1つ。またはリスト（要素ごとに別のレイヤー。要素をリストにすると1つの計測に統合）。
    または {レイヤー名: パスかパスのリスト}。
    options: overlap=True, box=(minx, miny, maxx, maxy), page, threads, dump, stats=False
    """
    return _checked(*_surveys(inputs), *_options(**options), _path(output))


def append(srp, inputs, **options):
    """既にある .srp に、後から計測を足す。inputs と options は convert と同じ"""
    return _checked('append', _path(srp), *_surveys(inputs), *_options(**options))


def verify(srp, threads=None):
    """全点を元のレコードのチェックサムと比べる。threads は使うコアの数。壊れていたら ok が False。読めないファイルは SrpError"""
    r = _run('verify', _path(srp), *_options(threads=threads))
    m = re.search(r'^(\d+) points in (\d+) nodes, (\d+) parts?, (\d+) index pages: ', r.stdout, re.M)
    if not m or r.returncode not in (0, 1):
        raise SrpError(r.stderr.strip().removeprefix('error: ') or f'srp-convert が終了コード {r.returncode} で止まった')
    return Verified(r.returncode == 0, *map(int, m.groups()), r.stdout)


def restore(srp, las, source=0, threads=None):
    """source 番目（0から）の入力を LAS に戻し、点の数を返す。threads は使うコアの数"""
    out = _checked('restore', _path(srp), _path(las), str(source), *_options(threads=threads))
    return int(re.search(r'^(\d+) points of ', out, re.M).group(1))
