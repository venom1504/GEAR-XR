import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { createProjector } from '../dist/mouse-projection-math.js';

for (const n of [1, 2]) {
  test(
    'ABCA-' + n + ' full projection panel matches all source gene IDs and verified cell order',
    () => {
      const dir = new URL(
        '../dist/assets/' + (n === 1 ? 'abc1/' : '') + 'mouse-cell-expression/',
        import.meta.url,
      );
      const read = (path) => readFileSync(new URL(path, dir));
      const meta = JSON.parse(read('metadata.json'));
      const m = JSON.parse(read('panel/index.json'));
      assert.equal(m.dataset, meta.dataset);
      assert.equal(m.cell_point_sha256, meta.cell_point_sha256);
      assert.equal(m.included_cells, meta.included_cells);
      assert.equal(m.genes.length, 1122);
      assert.deepEqual(
        new Map(m.genes.map((g) => [g.identifier, g.symbol])),
        new Map(meta.panel.map((g) => [g.gene_identifier, g.gene_symbol])),
      );
      const checked = (g) => {
        const bytes = read(g.file);
        assert.equal(createHash('sha256').update(bytes).digest('hex'), g.sha256, g.file);
        return bytes;
      };
      for (const g of m.genes) checked(g);
      const values = (key) => {
        const data = gunzipSync(checked(m.aggregates[key]));
        assert.equal(data.length, 4 * m.included_cells);
        return new Float32Array(data.buffer, data.byteOffset, m.included_cells);
      };
      const binary = values('binary'),
        mean = values('mean'),
        sum = values('sum');
      for (let i = 0; i < sum.length; i++) {
        assert(Number.isInteger(binary[i]) && binary[i] >= 0 && binary[i] <= 1122);
        assert(Math.abs(mean[i] - sum[i] / 1122) < 1e-6);
      }
    },
  );
}
test('streaming projection consumes a single reusable buffer and rejects incomplete input', () => {
  const job = createProjector({ algorithm: 'pca', genes: 1122, cells: 2 });
  const buffer = new Float32Array(2);
  assert.throws(() => job.finish(), /Incomplete/);
  for (let i = 0; i < 1122; i++) {
    buffer[0] = i;
    buffer[1] = 1;
    job.add(buffer);
  }
  assert.deepEqual([...job.finish()[0]], [(1122 * 1121) / 2, 1122]);
});
