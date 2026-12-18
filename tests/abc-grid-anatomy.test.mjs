import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionAnatomy, gridRegionCounts } from '../dist/abc-grid-anatomy.js';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const template = read('../dist/assets/mouse-ccf/template.json');
const meta = read('../dist/assets/mouse-cells/metadata.json');
test('CCF coronal reference uses actual source voxels without a hemisphere flip', () => {
  const raw = gunzipSync(
    readFileSync(new URL('../dist/assets/mouse-ccf/annotation-u16.bin.gz', import.meta.url)),
  );
  const labels = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const volume = new Uint8Array(
    gunzipSync(
      readFileSync(new URL('../dist/assets/mouse-ccf/template-preview-u8.bin.gz', import.meta.url)),
    ),
  );
  const r = sectionAnatomy({
    template,
    labels,
    volume,
    frame: meta.coordinate_frame.ras_affine_from_ccf_mm,
    ap: 6.6,
  });
  assert.equal(r.plane, 131);
  assert.ok(r.ml0 < r.ml1);
  assert.ok(r.dv0 < r.dv1);
  for (const [x, y] of [
    [114, 79],
    [30, 40],
    [170, 90],
  ]) {
    const source = (x * 264 + 131) * 160 + (159 - y);
    assert.equal(r.ids[y * 228 + x], labels[source]);
    assert.equal(r.intensities[y * 228 + x], volume[source]);
  }
  assert.ok(r.ids.some((id) => id > 0));
});
test('square region names use observed-cell source labels and current section/filter', () => {
  const points = {
    positions: new Float32Array([1, 0.01, 0.01, 1, 0.02, 0.02, 1, 0.01, 0.21, 2, 0.01, 0.01]),
    sections: [0, 0, 0, 1],
    regions: [10, 20, 30, 99],
  };
  const r = gridRegionCounts(points, [0, 1, 2, 3], 0, 0.2);
  assert.deepEqual(
    [...r.get('0,0')],
    [
      [10, 1],
      [20, 1],
    ],
  );
  assert.deepEqual([...r.get('1,0')], [[30, 1]]);
  const filtered = gridRegionCounts(points, [1], 0, 0.2);
  assert.deepEqual([...filtered.get('0,0')], [[20, 1]]);
});

test('cube region lookup intersects the same physical AP slab across source sections', () => {
  const points = {
    positions: new Float64Array([0.05, 0.05, 0.05, 0.15, 0.05, 0.05, 0.25, 0.05, 0.05]),
    sections: [0, 1, 1],
    regions: [10, 20, 30],
  };
  const r = gridRegionCounts(points, [0, 1, 2], 0, 0.2, 0);
  assert.deepEqual(
    [...r.get('0,0')],
    [
      [10, 1],
      [20, 1],
    ],
  );
});

import { sectionBounds } from '../dist/abc-grid-anatomy.js';
test('small sections zoom while retaining measured bins outside the anatomy', () => {
  const ref = { ml0: 0, ml1: 10, dv0: 0, dv1: 8, width: 10, height: 8, ids: new Uint16Array(80) };
  const full = sectionBounds(ref, [], 0.05);
  ref.ids[34] = 1;
  const view = sectionBounds(ref, [{ col: 240, row: 128 }], 0.025);
  assert.ok(view.unit > full.unit);
  assert.ok(view.x0 <= 4 && view.x1 >= 6.025 && view.y0 <= 3 && view.y1 >= 4);
  assert.ok(Math.abs((view.x1 - view.x0) * view.unit - 980) < 1e-6);
  assert.ok(Math.abs((view.y1 - view.y0) * view.unit - 640) < 1e-6);
});
