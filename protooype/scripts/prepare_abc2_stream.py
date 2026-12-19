"""Build progressive ABCA-2 blocks without changing the original viewer/gene order."""
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from spatial_chunks import partition, publish


def build(folder):
    meta = json.loads((folder / 'metadata.json').read_text())
    packed = (folder / meta['point_file']).read_bytes()
    if hashlib.sha256(packed).hexdigest() != meta['point_sha256']:
        raise ValueError('ABCA-2 source checksum mismatch')
    raw = gzip.decompress(packed)
    n = meta['rendered_cells']
    arrays = {}
    for name, field in meta['point_layout'].items():
        dtype = np.dtype(field['dtype']).newbyteorder('<')
        arrays[name] = np.frombuffer(raw, dtype, field['bytes'] // dtype.itemsize,
                                     field['offset']).reshape(n, -1)
    order, lengths = partition(arrays['positions'], depth=4)
    indexed = {name: values[order] for name, values in arrays.items()}
    indexed['rows'] = order.astype('<u4')
    index = dict(rendered_cells=n, indexed=True, source_sha256=meta['point_sha256'],
                 hash_scope='uncompressed', point_sha256=hashlib.sha256(raw).hexdigest())
    publish(folder, indexed, lengths, index)
    del index['point_file']
    (folder / 'stream.json').write_text(json.dumps(index, indent=2) + '\n')


if __name__ == '__main__':
    build(Path(__file__).resolve().parents[1] / 'dist/assets/mouse-cells')
