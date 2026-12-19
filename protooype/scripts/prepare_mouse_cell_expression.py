"""Extract measured Zhuang-ABCA-2 expression for the existing browser cells.

Usage: python prepare_mouse_cell_expression.py --cache /tmp/gear-abc
Requires numpy and h5py. Downloads only official manifest-pinned inputs.
The large source matrix stays in the external cache, never in Git.
"""
import argparse, csv, gzip, hashlib, json, pathlib, urllib.request
import h5py
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
GENES = 'Met Slc17a7 Slc17a6 Slc32a1 Gad2 Pvalb Reln Aqp4 Aldh1l1 Sox10 Cux2 Rorb Calb1 Calb2 Chat Th Slc6a3 Slc6a4 Drd1 Drd2'.split()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', type=pathlib.Path, required=True)
    ap.add_argument('--abc1', action='store_true')
    args = ap.parse_args()
    dataset = 'Zhuang-ABCA-1' if args.abc1 else 'Zhuang-ABCA-2'
    assets = ROOT / 'dist/assets' / ('abc1' if args.abc1 else '')
    args.cache.mkdir(parents=True, exist_ok=True)
    out = assets / 'mouse-cell-expression'
    out.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((ROOT/'research/abc-atlas/manifest-20250531.json').read_text())
    listing = manifest['file_listing'][dataset]
    matrix = listing['expression_matrices'][dataset]['log2']['files']['h5ad']
    genes = listing['metadata']['gene']['files']['csv']
    sources = {}
    for name, info, filename in [('matrix', matrix, f'{dataset}-log2.h5ad'), ('genes', genes, 'gene.csv')]:
        path = args.cache/filename
        if not path.exists() or path.stat().st_size != info['size']:
            urllib.request.urlretrieve(info['url'], path)
        assert hashlib.file_digest(path.open('rb'), 'md5').hexdigest() == info['file_hash'], name
        sources[name] = {**info, 'sha256': hashlib.file_digest(path.open('rb'), 'sha256').hexdigest()}
    metadata = json.loads((assets/'mouse-cells/metadata.json').read_text())
    payload = gzip.decompress((args.cache/'cells.bin.gz' if args.abc1 else assets/'mouse-cells'/metadata['point_file']).read_bytes())
    if args.abc1:
        assert hashlib.sha256(payload).hexdigest() == metadata['point_sha256']
    ids_spec = metadata['point_layout']['ids']
    n = metadata['rendered_cells']
    ids = [str(int.from_bytes(payload[ids_spec['offset']+i*16:ids_spec['offset']+(i+1)*16], 'big')) for i in range(n)]
    panel = list(csv.DictReader((args.cache/'gene.csv').open()))
    with h5py.File(args.cache/f'{dataset}-log2.h5ad') as f:
        obs = f['obs/cell_label'].asstr()[:]
        lookup = {s:i for i,s in enumerate(obs)}
        assert len(lookup) == len(obs), 'Duplicate source cell IDs'
        rows = np.array([lookup.get(s, -1) for s in ids])
        assert (rows >= 0).all(), 'Every displayed cell must join to a measured matrix row'
        symbols = f['var/gene_symbol'].asstr()[:].tolist()
        identifiers = f['var/gene_identifier'].asstr()[:].tolist()
        assert set(symbols) == {g['gene_symbol'] for g in panel}
        assert f['uns/normalization'][()].decode() == 'log2p'
        assert f['X'].shape == (len(obs), len(symbols))
        manifest_out = {'dataset':dataset, 'matrix_cells':len(obs), 'matrix_genes':len(symbols), 'included_cells':n,
            'matched_cells':int((rows>=0).sum()), 'cell_point_sha256':metadata['point_sha256'],
            'format':'little-endian-float32-gzip', 'units':'Allen log2-normalized RNA expression', 'source_normalization':'log2p',
            'selection':'20 measured genes: Met (overlap with the current human candidate panel) and 19 neuronal/glial marker or receptor genes. No imputed or substituted genes.',
            'alignment':'Exact cell_label join to the existing cell binary order; all eligible displayed cells match.',
            'license':'CC BY 4.0', 'source_url':metadata['source_url'], 'tutorial_url':metadata['tutorial_url'], 'sources':sources,
            'genes':[], 'panel':panel, 'human_panel_overlap':['MET'],
            'limitations':['One adult wild-type mouse; not human, developmental, or autism-specific data.',
              'Measured RNA, not protein abundance. Values are the supplied log2 matrix without further biological normalization.',
              'Zero is a recorded matrix value, not proof of biological absence. A gene outside the measured panel is unavailable, not zero.',
              'Color scale is fixed per gene across all included cells; values above its 99th percentile are saturated for visibility.',
              'Only 20 of the 1122 measured genes are packaged for this demo. Missing human candidate genes are not inferred.']}
        fixtures = []
        check_indices = np.unique(np.linspace(0,n-1,32,dtype=int))
        # Read each compressed HDF5 row block once for the whole packaged panel.
        columns = [symbols.index(symbol) for symbol in GENES]
        selected = np.empty((len(obs), len(columns)), dtype='<f4')
        del lookup
        x = f['X']
        for i in range(0, len(obs), 16384):
            selected[i:i+16384] = x[i:i+16384, :][:, columns]
        for j, symbol in enumerate(GENES):
            column = symbols.index(symbol)
            original = selected[:, j]
            values = original[rows].astype('<f4')
            assert np.isfinite(values).all() and (values >= 0).all()
            blob = gzip.compress(values.tobytes(), mtime=0)
            filename = symbol+'.f32.gz'
            (out/filename).write_bytes(blob)
            high = float(np.percentile(values,99))
            if high <= 0: high = float(values.max()) or 1
            record = {'symbol':symbol, 'identifier':identifiers[column], 'file':filename,
                'sha256':hashlib.sha256(blob).hexdigest(), 'bytes':len(blob), 'count':n,
                'minimum':float(values.min()), 'maximum':float(values.max()), 'color_max':high,
                'nonzero_cells':int(np.count_nonzero(values)), 'mean':float(values.mean(dtype=np.float64))}
            manifest_out['genes'].append(record)
            fixtures.append({'gene':symbol,'column':column,'records':[{'index':int(i),'cell_id':ids[i],
                'source_row':int(rows[i]),'source_value':float(original[rows[i]])} for i in check_indices]})
            print(symbol, len(blob), 'bytes; joined',n,'cells',flush=True)
        (out/'metadata.json').write_text(json.dumps(manifest_out,indent=2)+'\n')
        (ROOT/'research/abc-atlas'/('abc1-expression-verification.json' if args.abc1 else 'expression-verification.json')).write_text(json.dumps(fixtures,indent=2)+'\n')

if __name__ == '__main__': main()
