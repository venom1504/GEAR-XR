"""Independently compare all browser cells with the official CCF coordinate CSV.
Usage: python audit_mouse_cell_coordinates.py --coordinates /external/cache/coords.csv
The large original CSV is deliberately kept outside the repository.
"""
import argparse, collections, csv, gzip, hashlib, json, pathlib, statistics
ROOT = pathlib.Path(__file__).resolve().parents[1]

def audit(path):
    base = ROOT / 'dist/assets/mouse-cells'
    metadata = json.loads((base / 'metadata.json').read_text())
    source = metadata['sources']['coords']
    digest = hashlib.md5(path.read_bytes()).hexdigest()
    assert digest == source['file_hash'], 'Official coordinate CSV does not match pinned manifest'
    compressed = (base / metadata['point_file']).read_bytes()
    assert hashlib.sha256(compressed).hexdigest() == metadata['point_sha256']
    raw = gzip.decompress(compressed)
    layout = metadata['point_layout']
    def array(name, dtype):
        part = layout[name]
        return memoryview(raw)[part['offset']:part['offset'] + part['bytes']].cast(dtype)
    positions, regions, sections, ids = array('positions', 'f'), array('regions', 'H'), array('sections', 'H'), array('ids', 'B')
    n = metadata['rendered_cells']
    lookup = {int.from_bytes(ids[i*16:(i+1)*16], 'big'): i for i in range(n)}
    assert len(lookup) == n, 'Duplicate displayed cell identifiers'
    found = excluded = mismatches = 0
    maximum_error = [0., 0., 0.]
    matched_ids = set()
    with path.open(newline='') as handle:
        for row in csv.DictReader(handle):
            cell_id = int(row['cell_label'])
            i = lookup.get(cell_id)
            if i is None:
                excluded += 1
                continue
            assert cell_id not in matched_ids, 'Duplicate source identifier'
            matched_ids.add(cell_id)
            found += 1
            for axis, key in enumerate(('x', 'y', 'z')):
                maximum_error[axis] = max(maximum_error[axis], abs(float(row[key]) - positions[i*3 + axis]))
            mismatches += int(int(row['parcellation_index']) != regions[i])
    assert found == n, 'A displayed cell is absent from the official coordinate table'
    assert mismatches == 0, 'Source region labels changed'
    assert max(maximum_error) < 1.5e-6, 'Coordinate difference exceeds documented rounding'
    section_stats = {}
    for i, section in enumerate(sections):
        s = section_stats.setdefault(section, {'count': 0, 'sum_ap': 0., 'min_ap': float('inf'), 'max_ap': float('-inf')})
        ap = positions[i*3]
        s['count'] += 1
        s['sum_ap'] += ap
        s['min_ap'] = min(s['min_ap'], ap)
        s['max_ap'] = max(s['max_ap'], ap)
    rows = sorted(({'section': metadata['sections'][section], 'count': s['count'], 'mean_ap_mm': s['sum_ap']/s['count'], 'min_ap_mm': s['min_ap'], 'max_ap_mm': s['max_ap']} for section, s in section_stats.items()), key=lambda r: r['mean_ap_mm'])
    gaps = [b['mean_ap_mm'] - a['mean_ap_mm'] for a, b in zip(rows, rows[1:])]
    return {
        'dataset': metadata['dataset'], 'source_url': source['url'], 'source_md5': digest,
        'source_bytes': path.stat().st_size, 'point_sha256': metadata['point_sha256'],
        'official_coordinate_rows': found + excluded, 'matched_binary_records': found,
        'source_coordinate_rows_excluded': excluded, 'source_region_assignment_mismatches': mismatches,
        'maximum_coordinate_rounding_error_mm_ap_dv_ml': maximum_error,
        'displayed_source_section_count': len(rows),
        'ap_section_mean_gap_mm': {'minimum': min(gaps), 'median': statistics.median(gaps), 'maximum': max(gaps)},
        'interpretation': 'Section means describe the supplied registered, warped sections. Their differences are not tissue thickness or a guaranteed acquisition interval. No cell locations are moved or interpolated.',
        'sections': rows
    }

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--coordinates', required=True, type=pathlib.Path)
    parser.add_argument('--output', type=pathlib.Path, default=ROOT/'research/abc-atlas/coordinate-audit.json')
    args = parser.parse_args()
    result = audit(args.coordinates)
    args.output.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({k: v for k, v in result.items() if k != 'sections'}, indent=2))
