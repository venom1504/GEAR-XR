import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
const read = (name) =>
  readFileSync(
    new URL(
      (name.startsWith('mouse-neighbors/') ? '../research/' : '../dist/assets/') + name,
      import.meta.url,
    ),
  );
test('estimate vectors are separate, hash-bound to measured genes, and reproduce spatial neighbors', () => {
  const meta = JSON.parse(read('mouse-cells/metadata.json'));
  const panel = JSON.parse(read('mouse-cell-expression/metadata.json'));
  const info = JSON.parse(read('mouse-neighbors/metadata.json'));
  assert.equal(info.cell_sha256, meta.point_sha256);
  const cells = gunzipSync(read('mouse-cells/cells.bin.gz'));
  const field = (name, T) =>
    new T(
      cells.buffer,
      cells.byteOffset + meta.point_layout[name].offset,
      meta.point_layout[name].bytes / T.BYTES_PER_ELEMENT,
    );
  const xyz = field('positions', Float32Array),
    region = field('regions', Uint16Array),
    section = field('sections', Uint16Array);
  const samples = [0, 35420, 311749, 818484, 903452].map((i) => {
    const neighbors = [];
    for (let j = 0; j < section.length; j++) {
      if (i === j || region[j] !== region[i] || section[j] !== section[i]) continue;
      const distance = Math.hypot(...[0, 1, 2].map((k) => xyz[3 * i + k] - xyz[3 * j + k]));
      if (distance < 0.05) neighbors.push({ j, distance });
    }
    return [i, neighbors.sort((a, b) => a.distance - b.distance).slice(0, 8)];
  });
  // The research estimates cover the original marker subset only.
  assert.equal(Object.keys(info.genes).length, 20);
  for (const [symbol, record] of Object.entries(info.genes)) {
    const g = panel.genes.find((gene) => gene.symbol === symbol);
    assert.ok(g, symbol);
    assert.equal(record.source, g.sha256);
    const blob = read('mouse-neighbors/' + g.file);
    assert.equal(createHash('sha256').update(blob).digest('hex'), record.sha256);
    const pred = gunzipSync(blob),
      measured = gunzipSync(read('mouse-cell-expression/' + g.file));
    assert.equal(pred.length, section.length * 4);
    for (const [i, neighbors] of samples) {
      const expected =
        neighbors.length < 3
          ? NaN
          : neighbors.reduce((s, { j }) => s + measured.readFloatLE(j * 4), 0) / neighbors.length;
      assert.equal(pred.readFloatLE(i * 4), Math.fround(expected));
    }
  }
});
