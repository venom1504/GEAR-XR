"""Extract measured Zhuang-ABCA-2 expression for the existing browser cells.

Usage: python prepare_mouse_cell_expression.py --cache /tmp/gear-abc
Requires numpy and h5py. Downloads only official manifest-pinned inputs.
The large source matrix stays in the external cache, never in Git.
"""
import argparse, csv, gzip, hashlib, json, pathlib, urllib.request
import h5py
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', type=pathlib.Path, required=True)
    ap.add_argument('--vectors', type=pathlib.Path, help='Optional cached gzip vectors in H5AD column order')
    args = ap.parse_args()
    if not __debug__:
        raise SystemExit('Source validation requires assertions')
    args.cache.mkdir(parents=True, exist_ok=True)
    out = ROOT / 'dist/assets/mouse-cell-expression'
    out.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((ROOT/'research/abc-atlas/manifest-20250531.json').read_text())
    listing = manifest['file_listing']['Zhuang-ABCA-2']
    matrix = listing['expression_matrices']['Zhuang-ABCA-2']['log2']['files']['h5ad']
    genes = listing['metadata']['gene']['files']['csv']
    sources = {}
    for name, info, filename in [('matrix', matrix, 'Zhuang-ABCA-2-log2.h5ad'), ('genes', genes, 'gene.csv')]:
        path = args.cache/filename
        if not path.exists() or path.stat().st_size != info['size']:
            urllib.request.urlretrieve(info['url'], path)
        assert hashlib.file_digest(path.open('rb'), 'md5').hexdigest() == info['file_hash'], name
        sources[name] = {**info, 'sha256': hashlib.file_digest(path.open('rb'), 'sha256').hexdigest()}
    metadata = json.loads((ROOT/'dist/assets/mouse-cells/metadata.json').read_text())
    payload = gzip.decompress((ROOT/'dist/assets/mouse-cells'/metadata['point_file']).read_bytes())
    assert hashlib.sha256((ROOT/'dist/assets/mouse-cells'/metadata['point_file']).read_bytes()).hexdigest() == metadata['point_sha256']
    ids_spec = metadata['point_layout']['ids']
    n = metadata['rendered_cells']
    ids = [str(int.from_bytes(payload[ids_spec['offset']+i*16:ids_spec['offset']+(i+1)*16], 'big')) for i in range(n)]
    panel = list(csv.DictReader((args.cache/'gene.csv').open()))
    with h5py.File(args.cache/'Zhuang-ABCA-2-log2.h5ad') as f:
        obs = f['obs/cell_label'].asstr()[:]
        lookup = {s:i for i,s in enumerate(obs)}
        assert len(lookup) == len(obs), 'Duplicate source cell IDs'
        rows = np.array([lookup.get(s, -1) for s in ids])
        assert (rows >= 0).all(), 'Every displayed cell must join to a measured matrix row'
        symbols = f['var/gene_symbol'].asstr()[:].tolist()
        identifiers = f['var/gene_identifier'].asstr()[:].tolist()
        assert len(set(s.casefold() for s in symbols)) == len(symbols) == len(set(identifiers)) == 1122
        assert set(zip(symbols,identifiers)) == {(g['gene_symbol'],g['gene_identifier']) for g in panel}
        assert f['uns/normalization'][()].decode() == 'log2p'
        assert f['X'].shape == (len(obs), len(symbols))
        manifest_out = {'dataset':'Zhuang-ABCA-2', 'matrix_cells':len(obs), 'matrix_genes':len(symbols), 'included_cells':n,
            'matched_cells':int((rows>=0).sum()), 'cell_point_sha256':metadata['point_sha256'],
            'format':'little-endian-float32-gzip', 'units':'Allen log2-normalized RNA expression', 'source_normalization':'log2p',
            'selection':'All 1,122 measured Zhuang-ABCA-2 genes, loaded individually on demand.',
            'alignment':'Exact cell_label join to the existing cell binary order; all eligible displayed cells match.',
            'license':'CC BY 4.0', 'source_url':metadata['source_url'], 'tutorial_url':metadata['tutorial_url'], 'sources':sources,
            'genes':[], 'panel':panel, 'human_panel_overlap':['MET'],
            'limitations':['One adult wild-type male mouse; not human, developmental, or autism-specific data.',
              'Measured RNA, not protein abundance. Values are the supplied log2 matrix without further biological normalization.',
              'Zero is a recorded matrix value, not proof of biological absence. A gene outside the measured panel is unavailable, not zero.',
              'Color scale is fixed per gene across all included cells; values above its 99th percentile are saturated for visibility.',
              'For sparse genes with a zero 99th percentile, the color limit uses the measured maximum or 1 for an all-zero vector.']}
        fixtures = []
        check_indices = np.unique(np.linspace(0,n-1,32,dtype=int))
        x = f['X']
        width = min(64, x.chunks[1] if x.chunks else 32)
        for column, symbol in enumerate(symbols):
            assert symbol and all(c.isalnum() or c in '._-' for c in symbol)
            if column % width == 0:
                block = x[:,column:column+width]
            original = block[:, column % width]
            values = original[rows].astype('<f4')
            assert np.isfinite(values).all() and (values >= 0).all()
            filename = symbol+'.f32.gz'
            target = out/filename
            raw = values.tobytes()
            if target.exists() and gzip.decompress(target.read_bytes()) == raw:
                blob = target.read_bytes()
            else:
                blob = ((args.vectors/f'{column}.f32.gz').read_bytes() if args.vectors
                        else gzip.compress(raw, compresslevel=9, mtime=0))
                if gzip.decompress(blob) != raw:
                    raise ValueError(f'Cached column mismatch for {symbol}')
                target.write_bytes(blob)
            high = float(np.percentile(values,99))
            if high <= 0: high = float(values.max()) or 1
            record = {'symbol':symbol, 'identifier':identifiers[column], 'file':filename,
                'sha256':hashlib.sha256(blob).hexdigest(), 'bytes':len(blob), 'count':n,
                'minimum':float(values.min()), 'maximum':float(values.max()), 'color_max':high,
                'nonzero_cells':int(np.count_nonzero(values)), 'mean':float(values.mean(dtype=np.float64))}
            manifest_out['genes'].append(record)
            fixtures.append({'gene':symbol,'column':column,'records':[{'index':int(i),'cell_id':ids[i],
                'source_row':int(rows[i]),'source_value':float(original[rows[i]])} for i in check_indices]})
            if column % 100 == 0:
                print(column+1, symbol, 'verified against', n, 'source rows', flush=True)
        manifest_out['genes'].sort(key=lambda g: g['symbol'].casefold())
        print('Verified', len(fixtures), 'genes', flush=True)
        (out/'metadata.json').write_text(json.dumps(manifest_out,indent=2)+'\n')
        (ROOT/'research/abc-atlas/expression-verification.json').write_text(json.dumps(fixtures,indent=2)+'\n')

if __name__ == '__main__': main()
