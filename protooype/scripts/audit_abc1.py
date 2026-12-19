"""Reconstruct prototype Zhuang-ABCA-1 blocks and independently check all rows by ID."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

import h5py
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'dist/assets/abc1'


def verify(path, sha):
    with path.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != sha:
            raise ValueError(f'Checksum mismatch: {path}')


def audit(cache):
    cells = ASSETS/'mouse-cells'
    genes = ASSETS/'mouse-cell-expression'
    meta = json.loads((cells/'metadata.json').read_text())
    panel = json.loads((genes/'metadata.json').read_text())
    n = meta['rendered_cells']
    raw = bytearray(meta['uncompressed_bytes'])
    fields = {}
    for key, spec in meta['point_layout'].items():
        dtype = np.dtype(spec['dtype']).newbyteorder('<')
        fields[key] = np.frombuffer(raw, dtype, spec['bytes']//dtype.itemsize, spec['offset']).reshape(n, -1)
    for chunk in meta['chunks']:
        file = cells/chunk['file']
        verify(file, chunk['sha256'])
        pos = 0
        block = gzip.decompress(file.read_bytes())
        start = chunk['start']
        for field in fields.values():
            view = field[start:start+chunk['count']]
            view[:] = np.frombuffer(block, view.dtype, view.size, pos).reshape(view.shape)
            pos += view.nbytes
        assert pos == len(block)
    assert hashlib.sha256(raw).hexdigest() == meta['point_sha256'] == panel['cell_point_sha256']
    ids = pd.Index([str(int.from_bytes(row, 'big')) for row in fields['ids']])
    assert ids.is_unique
    for name in ['coords', 'cells']:
        verify(cache/(name+'.csv'), meta['sources'][name]['sha256'])
    coords = pd.read_csv(cache/'coords.csv', dtype={'cell_label': str}).set_index('cell_label')
    assert coords.index.is_unique
    ontology = json.loads((ASSETS.parent/'mouse-ccf/regions.json').read_text())['regions']
    known = coords.parcellation_index.isin([r['value'] for r in ontology if r['value']>0])
    assert known.sum() == n
    registered = coords.loc[ids]
    np.testing.assert_array_equal(registered.parcellation_index.values, fields['regions'][:,0])
    np.testing.assert_allclose(registered[['x','y','z']].values, fields['positions'], atol=1.1e-6, rtol=0)
    del coords,registered,known
    labels = pd.read_csv(cache/'cells.csv',dtype={'cell_label':str},usecols=['cell_label','cluster_alias','brain_section_label','high_quality_transfer','subclass_confidence_score','cluster_confidence_score']).set_index('cell_label')
    assert labels.index.is_unique
    labels = labels.loc[ids]
    np.testing.assert_array_equal(labels.cluster_alias.values,np.array([c['alias'] for c in meta['clusters']])[fields['clusters'][:,0]])
    np.testing.assert_array_equal(labels.brain_section_label.values,np.array(meta['sections'])[fields['sections'][:,0]])
    np.testing.assert_array_equal(labels.high_quality_transfer.values,fields['quality'][:,0])
    np.testing.assert_allclose(labels[['subclass_confidence_score','cluster_confidence_score']].values,fields['confidence'],atol=0.0000501,rtol=0)
    del labels
    print(f'Checked {n:,} IDs, positions, regions, sections, clusters and confidence records.')
    path = cache/'Zhuang-ABCA-1-log2.h5ad'
    verify(path,panel['sources']['matrix']['sha256'])
    with h5py.File(path) as f:
        source = pd.Index(f['obs/cell_label'].asstr()[:])
        rows = ids.get_indexer(source)
        assert source.is_unique and (rows>=0).sum() == n
        symbols = f['var/gene_symbol'].asstr()[:].tolist()
        columns = [symbols.index(g['symbol']) for g in panel['genes']]
        assert [f['var/gene_identifier'].asstr()[j] for j in columns] == [g['identifier'] for g in panel['genes']]
        values = np.empty((len(columns), n),dtype='<f4')
        for vector,gene in zip(values,panel['genes']):
            file = genes/gene['file']
            verify(file,gene['sha256'])
            vector[:] = np.frombuffer(gzip.decompress(file.read_bytes()),'<f4')
        matrix = f['X']
        for i in range(0,len(rows),16384):
            idx = rows[i:i+16384]
            mask = idx>=0
            np.testing.assert_array_equal(matrix[i:i+16384,:][mask][:,columns],values[:,idx[mask]].T)
    print(f'Checked {values.size:,} measured expression values against original H5AD. No mismatches.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache',type=Path,required=True)
    audit(parser.parse_args().cache)
