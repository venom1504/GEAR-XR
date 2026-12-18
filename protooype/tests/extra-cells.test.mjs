import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import {
  verifiedGridIndices,
  decodeCellPoints,
  makeCellLookup,
  pointAt,
} from '../dist/mouse-cells-utils.js';
import { appendRegistered, catalogFrom, sparseValue } from '../dist/mouse-additional.js';
const read = (name) => readFileSync(new URL('../dist/assets/' + name, import.meta.url));
const r = JSON.parse(read('mouse-additional/release.json'));
function unpack(record) {
  const bytes = read('mouse-additional/' + record.file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), record.sha256);
  const raw = gunzipSync(bytes);
  assert.equal(raw.length, record.bytes);
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
}
test('Each source ID resolves to exactly one registered or unplaced record', () => {
  const meta = JSON.parse(read('mouse-cells/metadata.json'));
  const base = gunzipSync(read('mouse-cells/' + meta.point_file));
  const p = decodeCellPoints(
    base.buffer.slice(base.byteOffset, base.byteOffset + base.length),
    meta,
  );
  appendRegistered(p, meta, r, unpack(r.registered));
  const eligible = verifiedGridIndices(
    p,
    meta.rendered_cells,
    Uint32Array.from({ length: p.length }, (_, i) => i),
  );
  assert.equal(eligible.length, 1035684);
  assert.ok(eligible.every((index, i) => index === i));
  const find = makeCellLookup(p);
  assert.equal(p.length, 1056520);
  assert.equal(r.total, 1915594);
  assert.equal(r.typed, 170888);
  for (let i = 0; i < p.length; i++) {
    const row = pointAt(p, i);
    assert.equal(find(row[0]), i);
    assert.equal(row[5] === 0, i >= meta.rendered_cells);
    assert.ok(meta.clusters[row[4]] && meta.sections[row[6]]);
  }
  const c = catalogFrom(unpack(r.catalog), r);
  for (let i = 0; i < r.other; i++) {
    const rec = c.record(i);
    assert.equal(c.lookup(rec.id), i);
    assert.equal(find(rec.id), -1);
    assert.ok(rec.section);
    assert.equal(Boolean(rec.cluster), i < r.typed);
  }
});
test('All packaged genes have aligned supplemental measurements', () => {
  const expr = JSON.parse(read('mouse-cell-expression/metadata.json'));
  assert.equal(r.matrix, expr.sources.matrix.sha256);
  for (const { symbol } of expr.genes) {
    const values = new Float32Array(unpack(r.genes[symbol]));
    assert.equal(values.length, r.count);
    assert.ok(values.every((x) => Number.isFinite(x) && x >= 0));
    const raw = unpack(r.sparse[symbol]),
      n = raw.byteLength / 8;
    const row = new Uint32Array(raw, 0, n),
      val = new Float32Array(raw, 4 * n, n);
    for (let j = 0; j < n; j++) {
      assert.ok(row[j] < r.other && (!j || row[j - 1] < row[j]));
      assert.ok(Number.isFinite(val[j]) && val[j] > 0);
      assert.equal(sparseValue(raw, row[j]), val[j]);
    }
    if (row[0] > 0) assert.equal(sparseValue(raw, 0), 0);
  }
});
