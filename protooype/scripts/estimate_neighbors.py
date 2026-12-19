"""Precompute exploratory spatial estimates for the packaged panel (NumPy, SciPy)."""
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

ASSETS = Path(__file__).resolve().parents[1] / 'dist/assets'


def checked(path, expected):
    payload = path.read_bytes()
    if hashlib.sha256(payload).hexdigest() != expected:
        raise ValueError(f'Checksum mismatch for {path}')
    return gzip.decompress(payload)


def neighbors(xyz, sections, regions):
    n = len(xyz)
    # Extra axes separate every pair of different sections or regions by >=1 mm.
    coords = np.column_stack((xyz, sections, regions)).astype(float)
    _, ids = cKDTree(coords).query(coords, k=9, distance_upper_bound=.05, workers=4)
    ids[ids == np.arange(n)[:, None]] = n
    # Move self to the end even if multiple cells share a coordinate.
    ids = np.take_along_axis(ids, np.argsort(ids == n, kind='stable'), axis=1)
    return ids[:, :8].astype(np.int32)


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--abc1-cache', type=Path)
    cache = parser.parse_args().abc1_cache
    assets = ASSETS / ('abc1' if cache else '')
    cells = assets / 'mouse-cells'
    expr = assets / 'mouse-cell-expression'
    out = assets / 'mouse-neighbors'
    out.mkdir(exist_ok=True)
    meta = json.loads((cells / 'metadata.json').read_text())
    panel = json.loads((expr / 'metadata.json').read_text())
    if panel['cell_point_sha256'] != meta['point_sha256']:
        raise ValueError('Wrong cell release')
    if cache:
        raw = gzip.decompress((cache/'cells.bin.gz').read_bytes())
        assert hashlib.sha256(raw).hexdigest() == meta['point_sha256']
    else:
        raw = checked(cells / 'cells.bin.gz', meta['point_sha256'])

    def field(name):
        f = meta['point_layout'][name]
        dtype = np.dtype(f['dtype']).newbyteorder('<')
        return np.frombuffer(raw, dtype, f['bytes'] // dtype.itemsize, f['offset'])

    xyz = field('positions').reshape(-1, 3)
    ids = neighbors(xyz, field('sections'), field('regions'))
    counts = (ids < len(xyz)).sum(axis=1)
    valid = counts >= 3
    manifest = dict(cell_sha256=meta['point_sha256'], supported=int(valid.sum()), genes={})
    for gene in panel['genes']:
        x = np.frombuffer(checked(expr / gene['file'], gene['sha256']), '<f4')
        if len(x) != len(xyz) or not np.isfinite(x).all():
            raise ValueError('Invalid measured vector')
        sums = np.append(x, np.float32(0))[ids].sum(axis=1, dtype=float)
        y = np.full(x.shape, np.nan, dtype='<f4')
        y[valid] = sums[valid] / counts[valid]
        blob = gzip.compress(y.tobytes(), compresslevel=4, mtime=0)
        (out / gene['file']).write_bytes(blob)
        baseline = (x.sum(dtype=float) - x[valid]) / (len(x) - 1)
        manifest['genes'][gene['symbol']] = dict(
            source=gene['sha256'], sha256=hashlib.sha256(blob).hexdigest(),
            rmse=float(np.sqrt(np.mean((y[valid] - x[valid])**2))),
            global_rmse=float(np.sqrt(np.mean((baseline - x[valid])**2))))
    (out / 'metadata.json').write_text(json.dumps(manifest, indent=2)+'\n')
    print(manifest['supported'], 'supported cells')


if __name__ == '__main__':
    main()
