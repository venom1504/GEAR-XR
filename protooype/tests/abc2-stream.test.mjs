import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { assemble, validateBlocks, unpack, sha256 } from '../dist/abc-block.js';

const file = (name) => readFileSync(new URL('../dist/assets/mouse-cells/' + name, import.meta.url));
test('ABCA-2 spatial blocks restore the exact original rows in any arrival order', async () => {
  const source = JSON.parse(file('metadata.json'));
  const meta = { ...source, ...JSON.parse(file('stream.json')) };
  validateBlocks(meta);
  const packed = file(source.point_file);
  assert.equal(await sha256(packed), meta.source_sha256);
  assert.equal(meta.source_sha256, source.point_sha256);
  assert.equal(meta.rendered_cells, 1035684);
  assert.ok(meta.chunks[0].count < meta.rendered_cells / 20);
  const target = new ArrayBuffer(meta.uncompressed_bytes);
  const seen = new Uint8Array(meta.rendered_cells);
  const frame = {
    center: [0, 0, 0],
    scale: 1,
    affine: meta.coordinate_frame.ras_affine_from_ccf_mm,
  };
  for (const block of [...meta.chunks].reverse()) {
    const { raw } = await unpack(file(block.file), block, frame);
    const rows = assemble(target, meta, block, raw);
    for (const row of rows) assert.equal(seen[row]++, 0);
  }
  assert.ok(seen.every((x) => x === 1));
  assert.equal(await sha256(target), meta.point_sha256);
  assert.ok(Buffer.from(target).equals(gunzipSync(packed)));
});
