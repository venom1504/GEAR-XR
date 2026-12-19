import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { assemble, validateBlocks, unpack } from '../dist/abc-block.js';
import {
  decodeCellPoints,
  pointAt,
  makeCellLookup,
  ccfToRas,
  rasToWorld,
} from '../dist/mouse-cells-utils.js';
const file = (path) => readFileSync(new URL('../' + path, import.meta.url));
const read = (path) => JSON.parse(file(path));
const base = 'dist/assets/abc1/';
const data = read(base + 'mouse-cells/metadata.json');
const panel = read(base + 'mouse-cell-expression/metadata.json');
const sha = (b) => createHash('sha256').update(b).digest('hex');
test('ABCA-1 blocks cover the registered labeled cohort once, even when loaded in reverse', async () => {
  validateBlocks(data);
  assert.equal(data.rendered_cells, 2563364);
  assert.equal(
    data.rendered_cells + data.background_or_unmatched_cells,
    data.joined_registered_cells,
  );
  assert.equal(data.sections.length, 129);
  assert.equal(data.donors[0], 'Zhuang-ABCA-1');
  const target = new ArrayBuffer(data.uncompressed_bytes);
  const template = read('dist/assets/mouse-ccf/template.json');
  const affine = data.coordinate_frame.ras_affine_from_ccf_mm;
  const frame = {
    affine,
    center: template.display_ras_center_mm,
    scale: template.display_scale_world_units_per_mm,
  };
  for (const block of [...data.chunks].reverse()) {
    const bytes = file(base + 'mouse-cells/' + block.file);
    const { raw, world } = await unpack(bytes, block, frame);
    assemble(target, data, block, raw);
    const xyz = new Float32Array(raw, 0, 3);
    const reference = rasToWorld(ccfToRas(xyz, affine), template);
    assert.deepEqual([...world.slice(0, 3)], reference.map(Math.fround));
  }
  assert.equal(sha(Buffer.from(target)), data.point_sha256);
  const points = decodeCellPoints(target, data);
  const find = makeCellLookup(points);
  for (const fixture of read('research/abc-atlas/abc1-verification-cells.json')) {
    const i = find(fixture.cell_id);
    assert(i >= 0);
    const p = pointAt(points, i);
    assert.equal(p[0], fixture.cell_id);
    assert.equal(p[5], fixture.source.parcellation_index);
    assert.equal(data.sections[p[6]], fixture.source.brain_section_label);
  }
  assert.equal(panel.cell_point_sha256, data.point_sha256);
  assert.equal(panel.matrix_cells, 4167870);
  assert.equal(panel.genes.length, 20);
  assert.notEqual(
    panel.cell_point_sha256,
    read('dist/assets/mouse-cells/metadata.json').point_sha256,
  );
  const fixtures = read('research/abc-atlas/abc1-expression-verification.json');
  const neighbors = read(base + 'mouse-neighbors/metadata.json');
  assert.equal(neighbors.cell_sha256, data.point_sha256);
  for (const g of panel.genes) {
    const bytes = file(base + 'mouse-cell-expression/' + g.file);
    assert.equal(sha(bytes), g.sha256);
    const values = gunzipSync(bytes);
    assert.equal(values.length, 4 * points.length);
    for (const r of fixtures.find((x) => x.gene === g.symbol).records) {
      assert.equal(pointAt(points, r.index)[0], r.cell_id);
      assert.equal(values.readFloatLE(r.index * 4), r.source_value);
    }
    const estimate = neighbors.genes[g.symbol];
    assert.equal(estimate.source, g.sha256);
    assert.equal(sha(file(base + 'mouse-neighbors/' + g.file)), estimate.sha256);
  }
});
test('Bad block bytes and gaps in the manifest are rejected', async () => {
  assert.throws(() => validateBlocks({ ...data, chunks: data.chunks.slice(1) }));
  const block = data.chunks[0];
  const corrupt = file(base + 'mouse-cells/' + block.file);
  corrupt[42] ^= 1;
  await assert.rejects(unpack(corrupt, block, {}), /checksum/);
});
