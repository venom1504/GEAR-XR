"""Deterministic, non-overlapping overview and balanced spatial leaf blocks."""
import gzip
import hashlib
import numpy as np


def partition(xyz, depth=5):
    rng = np.random.default_rng(20250531)
    def split(idx, remaining):
        if remaining == 0:
            rng.shuffle(idx)
            yield idx
            return
        axis = np.ptp(xyz[idx], axis=0).argmax()
        mid = len(idx)//2
        ordered = idx[np.argpartition(xyz[idx, axis], mid)]
        yield from split(ordered[:mid], remaining-1)
        yield from split(ordered[mid:], remaining-1)
    leaves = list(split(np.arange(len(xyz)), depth))
    preview = np.concatenate([a[::32] for a in leaves])
    groups = [preview] + [a[np.arange(len(a)) % 32 != 0] for a in leaves]
    order = np.concatenate(groups)
    assert np.array_equal(np.sort(order), np.arange(len(xyz)))
    return order, [len(group) for group in groups]


def publish(folder, arrays, lengths, metadata):
    chunks = []
    start = 0
    n = metadata['rendered_cells']
    for number, count in enumerate(lengths):
        parts = [a.reshape(n, -1)[start:start+count].tobytes() for a in arrays.values()]
        xyz = arrays['positions'][start:start+count]
        blob = gzip.compress(b''.join(parts), compresslevel=4, mtime=0)
        filename = f'block-{number:02d}.bin.gz'
        (folder/filename).write_bytes(blob)
        chunks.append(dict(file=filename, start=start, count=count, bytes=len(blob),
                           sha256=hashlib.sha256(blob).hexdigest(),
                           min=xyz.min(axis=0).tolist(), max=xyz.max(axis=0).tolist()))
        start += count
    assert start == n
    metadata.update(chunks=chunks, point_compressed_bytes=sum(c['bytes'] for c in chunks),
                    point_file=None, sampling='All eligible cells are included. During navigation a deterministic subset is drawn. Counts and grids use all matching cells.')
