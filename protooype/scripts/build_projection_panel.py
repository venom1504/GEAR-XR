"""Build companion manifests and gene files without changing demo or grid assets."""
import gzip
import hashlib
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import h5py
import numpy as np

root = Path(__file__).resolve().parents[1]
assets = root / 'dist/assets'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build(dataset, source):
    base = assets / ('abc1' if dataset == 1 else '')
    directory = base / 'mouse-cell-expression'
    demo = json.loads((directory / 'metadata.json').read_text())
    known = {g['symbol']: g for g in demo['genes']}
    cells = json.loads((base / 'mouse-cells/metadata.json').read_text())
    assert demo['cell_point_sha256'] == cells['point_sha256']
    count = demo['included_cells']
    out = directory / 'panel'
    out.mkdir(exist_ok=True)
    records = []

    def record(symbol, identifier, data):
        if symbol in known:
            gene = known[symbol]
            assert identifier == gene['identifier'] and digest(data) == gene['sha256']
            return dict(symbol=symbol, identifier=identifier, file=gene['file'], sha256=digest(data))
        name = identifier + '.f32.gz'
        (out / name).write_bytes(data)
        return dict(symbol=symbol, identifier=identifier, file='panel/'+name, sha256=digest(data))

    if dataset == 2:
        original = root.parent / 'dist/assets/mouse-cell-expression'
        m = json.loads((original / 'metadata.json').read_text())
        assert m['cell_point_sha256'] == cells['point_sha256'] and m['included_cells'] == count
        for g in m['genes']:
            data = (original / g['file']).read_bytes()
            assert digest(data) == g['sha256']
            if g['symbol'] in known:
                existing = (directory / known[g['symbol']]['file']).read_bytes()
                assert gzip.decompress(data) == gzip.decompress(existing)
                data = existing
            records.append(record(g['symbol'], g['identifier'], data))
    else:
        with source.open('rb') as f:
            assert hashlib.file_digest(f, 'sha256').hexdigest() == demo['sources']['matrix']['sha256']
        blocks = []
        for b in cells['chunks']:
            compressed = (base/'mouse-cells'/b['file']).read_bytes()
            assert digest(compressed) == b['sha256']
            raw = gzip.decompress(compressed)
            blocks.append(raw[27*b['count']:43*b['count']])
        ids = np.frombuffer(b''.join(blocks), 'V16')
        assert len(ids) == count
        order = ids.argsort()
        keys = ids[order]
        assert not (keys[1:] == keys[:-1]).any()
        src = np.full(count, -1, dtype=np.int64)
        with h5py.File(source, 'r') as f, ThreadPoolExecutor(6) as pool:
            labels = f['obs/cell_label']
            for start in range(0, len(labels), 100000):
                batch = labels[start:start+100000]
                labels16 = np.frombuffer(b''.join(int(x).to_bytes(16,'big') for x in batch),'V16')
                pos = np.minimum(keys.searchsorted(labels16), count-1)
                hit = np.flatnonzero(keys[pos] == labels16)
                rows = order[pos[hit]]
                assert np.all(src[rows] < 0) and len(np.unique(rows)) == len(rows)
                src[rows] = start + hit
            assert np.all(src >= 0)
            print('Verified', count, 'cell IDs', flush=True)
            x = f['X']
            assert x.shape == (len(labels),1122) and f['uns/normalization'][()] == b'log2p'
            features = list(zip(f['var/gene_symbol'].asstr()[:], f['var/gene_identifier'].asstr()[:]))
            def write(pair, vector):
                symbol, identifier = pair
                assert np.isfinite(vector).all() and vector.min() >= 0
                raw = vector.astype('<f4', copy=False).tobytes()
                if symbol in known:
                    data = (directory / known[symbol]['file']).read_bytes()
                else:
                    data = gzip.compress(raw, compresslevel=4, mtime=0)
                assert gzip.decompress(data) == raw
                return record(symbol, identifier, data)
            futures = []
            for start in range(0,1122,10):
                slab = x[:,start:start+10][src].T.copy()
                futures.extend(pool.submit(write,features[start+i],v) for i,v in enumerate(slab))
                if len(futures)>=20 or start+10>=1122:
                    records.extend(task.result() for task in futures)
                    futures.clear()
                if start%100==0: print(start,flush=True)
    assert len(records)==1122
    assert {(g['symbol'],g['identifier']) for g in records} == {(g['gene_symbol'],g['gene_identifier']) for g in demo['panel']}
    manifest = {k:demo[k] for k in ('dataset','cell_point_sha256','included_cells')}
    manifest['genes'] = records
    aggregate(directory, manifest)
    (out/'index.json').write_text(json.dumps(manifest, separators=(',',':'))+'\n')
    print('Completed', dataset, len(records), flush=True)


def aggregate(directory, manifest):
    total = np.zeros(manifest['included_cells'], np.float64)
    detected = np.zeros(len(total), np.float32)
    for g in manifest['genes']:
        data = (directory / g['file']).read_bytes()
        assert digest(data) == g['sha256']
        v = np.frombuffer(gzip.decompress(data), '<f4')
        assert len(v) == len(total) and np.isfinite(v).all() and v.min() >= 0
        total += v
        detected += v > 0
    manifest['aggregates'] = {}
    for key, values in [('binary', detected), ('sum', total), ('mean', total / len(manifest['genes']))]:
        data = gzip.compress(values.astype('<f4').tobytes(), compresslevel=4, mtime=0)
        path = 'panel/' + key + '.f32.gz'
        (directory / path).write_bytes(data)
        manifest['aggregates'][key] = dict(file=path, sha256=digest(data))


if __name__ == '__main__':
    build(2, None)
    build(1, Path(sys.argv[1]))
