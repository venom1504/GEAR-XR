"""Verify the viewer against Allen's original CSVs. Python 3.10+, standard library."""
import argparse
import csv
import gzip
import hashlib
import json
import os
import pathlib
import shutil
import struct
import subprocess
import tempfile
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / 'dist/assets/mouse-cells'


def verify(path, expected):
    digest = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            digest.update(chunk)
    if digest.hexdigest() != expected:
        raise ValueError(f'Checksum mismatch for {path}')


def records(cache, name, spec):
    path = cache / (name + '.csv')
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        temp = path.with_suffix('.part')
        with urllib.request.urlopen(spec['url'], timeout=120) as src, temp.open('wb') as dst:
            shutil.copyfileobj(src, dst)
        verify(temp, spec['sha256'])
        temp.replace(path)
    else:
        verify(path, spec['sha256'])
    with path.open(newline='', encoding='utf8') as f:
        yield from csv.DictReader(f)


def audit(cache, data=DATA):
    meta = json.loads((data / 'metadata.json').read_text())
    # Only the pinned local source URLs and checksums can select reference files.
    reference = json.loads((DATA / 'metadata.json').read_text())
    if data != DATA:
        for field in ('dataset', 'point_format', 'point_layout', 'rendered_cells',
                      'uncompressed_bytes', 'point_file'):
            if meta[field] != reference[field]:
                raise SystemExit(f'Unexpected live {field}. Check the dataset release.')
        verify(data.parent / 'mouse-ccf/regions.json',
               hashlib.sha256((DATA.parent / 'mouse-ccf/regions.json').read_bytes()).hexdigest())
    packed = data / meta['point_file']
    verify(packed, meta['point_sha256'])
    with gzip.open(packed) as f:
        raw = f.read()
    if len(raw) != meta['uncompressed_bytes']:
        raise SystemExit('Invalid cell payload length')
    offsets = {k: v['offset'] for k, v in meta['point_layout'].items()}
    regions = {r['value'] for r in json.loads(
        (DATA.parent / 'mouse-ccf/regions.json').read_text())['regions']}
    coords = {}
    for row in records(cache, 'coords', reference['sources']['coords']):
        key = row['cell_label']
        if key in coords:
            raise ValueError(f'Duplicate CCF ID {key}')
        coords[key] = (int(row['parcellation_index']), *(float(row[k]) for k in 'xyz'))
    coord_count = len(coords)
    seen = set()
    i = missing = unknown = errors = 0
    examples = []
    for row in records(cache, 'cells', reference['sources']['cells']):
        key = row['cell_label']
        if key in seen:
            raise ValueError(f'Duplicate metadata ID {key}')
        seen.add(key)
        match = coords.pop(key, None)
        if match is None:
            missing += 1
            continue
        region, *xyz = match
        if region <= 0 or region not in regions:
            unknown += 1
            continue
        # The exporter preserves metadata order. Comparing each row also catches
        # permutations that would silently associate values with the wrong cell.
        start = offsets['ids'] + 16 * i
        actual = str(int.from_bytes(raw[start:start + 16], 'big'))
        position = struct.unpack_from('<fff', raw, offsets['positions'] + 12*i)
        def index(field):
            return struct.unpack_from('<H', raw, offsets[field] + 2*i)[0]
        checks = {
            'id': actual == key,
            'region': index('regions') == region,
            'section': meta['sections'][index('sections')] == row['brain_section_label'],
            'cluster': meta['clusters'][index('clusters')]['alias'] == int(row['cluster_alias']),
            'position': all(abs(a-b) <= 0.0000011 for a, b in zip(position, xyz)),
            'quality': raw[offsets['quality']+i] == (row['high_quality_transfer'] == 'True'),
            'confidence': all(abs(a-float(row[b])) <= 0.0000501 for a, b in zip(
                struct.unpack_from('<ff', raw, offsets['confidence'] + 8*i),
                ['subclass_confidence_score', 'cluster_confidence_score'])),
        }
        if not all(checks.values()):
            errors += 1
            if len(examples) < 10:
                examples.append([i, key, actual, [k for k, ok in checks.items() if not ok]])
        i += 1
    counts = dict(metadata_cells=len(seen), ccf_coordinate_rows=coord_count,
                  metadata_without_registered_coordinates=missing,
                  background_or_unmatched_cells=unknown, rendered_cells=i)
    print(json.dumps(dict(counts=counts, mismatches=errors, examples=examples), indent=2))
    if errors or any(meta[k] != n for k, n in counts.items()):
        raise SystemExit('Source audit failed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=pathlib.Path, default=pathlib.Path.home()/'.cache/gear-abc')
    parser.add_argument('--full', action='store_true', help='Run exhaustive form searches on live sites or the full local viewer suite')
    parser.add_argument('--live', choices=['main', 'prototype'], nargs='?', const='main',
                        help='Test the hosted site in Chrome and audit its downloaded cell data')
    args = parser.parse_args()
    if args.live or args.full:
        env = os.environ.copy()
        bundled = (pathlib.Path.home() / '.cache/codex-runtimes/codex-primary-runtime'
                   / 'dependencies/node/node_modules/playwright')
        if not (ROOT / 'node_modules/playwright').exists() and bundled.is_dir():
            env.setdefault('GEAR_PLAYWRIGHT', str(bundled))
    if args.live:
        host = {'main': 'neuroatlas-xr', 'prototype': 'prototype-xr'}[args.live]
        url = f'https://{host}.onrender.com'
        print(f'LIVE audit of {url}/#mouse', flush=True)
        with tempfile.TemporaryDirectory() as tmp:
            command = ['node', 'scripts/check_live_cells.cjs', url, tmp]
            if args.full:
                command.append('--full')
            if subprocess.run(command, cwd=ROOT, env=env).returncode:
                raise SystemExit(f'FAIL: {url} — live browser checks did not complete successfully.')
            print('Comparing the live cell download with Allen source files...', flush=True)
            audit(args.cache, pathlib.Path(tmp) / 'mouse-cells')
        print(f'PASS: {url} — live source comparison and both ABC modes.')
        raise SystemExit(0)
    print(f'LOCAL audit of {DATA}', flush=True)
    audit(args.cache)
    if args.full:
        subprocess.run(['node', '--test', 'tests/mouse-cells.test.mjs',
                        'tests/mouse-cell-expression.test.mjs'], cwd=ROOT, check=True)
        subprocess.run(['node', 'scripts/check_cell_ids.cjs', '--full'],
                       cwd=ROOT, env=env, check=True)
        print('PASS: source IDs, 3D picking, and cell details in both ABC modes.')
