import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionGrid } from '../dist/abc-grid-utils.js';
function fixture() {
  return {
    points: {
      positions: new Float64Array([
        1, 0.01, 0.01, 1, 0.02, 0.02, 1, 0.01, 0.21, 1, 0.02, 0.22, 1, 0.01, 0.41, 2, 0.01, 0.01,
      ]),
      sections: new Uint16Array([0, 0, 0, 0, 0, 1]),
    },
    values: new Float32Array([0, 2, 4, 6, 8, 100]),
    indices: [0, 1, 2, 3, 4, 5],
    section: 0,
    step: 0.2,
    minCells: 2,
    metric: 'density',
    logDensity: false,
  };
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
test('section-only density uses full projected area; low-count square is missing', () => {
  const r = sectionGrid(fixture());
  assert.equal(r.cells, 5);
  assert.equal(r.eligible, 2);
  close(r.bins[0].area, 0.04);
  close(r.bins[0].density, 25);
  close(r.bins[1].density, 50);
  assert.equal(r.bins[2].value, null);
  assert.equal(r.bins[2].z, null);
  close(r.mean, 37.5);
  close(r.sd, Math.sqrt(312.5));
  close(r.bins[0].z, -Math.SQRT1_2);
  close(r.bins[1].z, Math.SQRT1_2);
});
test('mean includes zeros and fraction uses strict threshold', () => {
  const f = fixture(),
    m = sectionGrid({ ...f, metric: 'mean' }),
    r = sectionGrid({ ...f, metric: 'fraction', threshold: 4 });
  assert.equal(m.bins[0].mean, 1);
  assert.equal(m.bins[1].mean, 5);
  assert.equal(r.bins[0].fraction, 0);
  assert.equal(r.bins[1].fraction, 0.5);
});
test('filters define the reference; constant and singleton scores are unavailable', () => {
  let r = sectionGrid({ ...fixture(), indices: [0, 1], metric: 'mean' });
  assert.equal(r.eligible, 1);
  assert.equal(r.sd, null);
  assert.equal(r.bins[0].z, null);
  r = sectionGrid({ ...fixture(), values: new Float32Array([1, 1, 1, 1, 1, 1]), metric: 'mean' });
  assert.equal(r.sd, 0);
  assert.ok(r.bins.every((b) => b.z === null));
});
test('nonfinite RNA is missing, zero is observed, negative coordinates use floor', () => {
  const f = fixture();
  f.values[1] = NaN;
  f.points.positions[2] = -0.01;
  const r = sectionGrid({ ...f, minCells: 1 });
  assert.equal(r.cells, 4);
  assert.equal(r.bins[0].col, -1);
  assert.equal(r.bins[0].value, 0);
});
test('Z-scores center on zero with sample variance one', () => {
  const r = sectionGrid({ ...fixture(), minCells: 1 });
  const z = r.bins.map((b) => b.z);
  close(
    z.reduce((a, b) => a + b),
    0,
  );
  close(z.reduce((a, b) => a + b * b, 0) / (z.length - 1), 1);
});
test('grid size changes denominator and aggregation, never section pooling', () => {
  const r = sectionGrid({ ...fixture(), step: 1 });
  assert.equal(r.bins.length, 1);
  assert.equal(r.bins[0].n, 5);
  assert.equal(r.bins[0].density, 4);
  assert.equal(r.bins[0].z, null);
});
test('invalid settings reject instead of fabricating values', () => {
  for (const change of [
    { step: 0 },
    { minCells: 0 },
    { minCells: 1.2 },
    { threshold: -1 },
    { threshold: NaN },
    { metric: 'molecules' },
  ])
    assert.throws(() => sectionGrid({ ...fixture(), ...change }));
});
test('real ABC Met grid conserves measured cells and threshold counts without filling gaps', async () => {
  const { readFile } = await import('node:fs/promises'),
    { gunzipSync } = await import('node:zlib'),
    { decodeCellPoints } = await import('../dist/mouse-cells-utils.js');
  const base = new URL('../dist/assets/', import.meta.url),
    meta = JSON.parse(await readFile(new URL('mouse-cells/metadata.json', base), 'utf8'));
  const unpack = async (path) => {
    const b = gunzipSync(await readFile(new URL(path, base)));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const points = decodeCellPoints(await unpack('mouse-cells/cells.bin.gz'), meta),
    values = new Float32Array(await unpack('mouse-cell-expression/Met.f32.gz'));
  const counts = new Uint32Array(meta.sections.length);
  for (const s of points.sections) counts[s]++;
  const section = counts.indexOf(Math.max(...counts)),
    indices = [];
  let positives = 0;
  for (let i = 0; i < points.length; i++)
    if (points.sections[i] === section) {
      indices.push(i);
      positives += values[i] > 0 ? 1 : 0;
    }
  const r = sectionGrid({ points, values, indices, section, minCells: 10 });
  assert.equal(r.cells, counts[section]);
  assert.equal(
    r.bins.reduce((s, b) => s + b.n, 0),
    indices.length,
  );
  assert.equal(
    r.bins.reduce((s, b) => s + b.positive, 0),
    positives,
  );
  for (const b of r.bins) {
    close(b.density * b.area, b.positive);
    assert.equal(b.value === null, b.n < 10);
  }
  assert.ok(r.eligible > 20);
  assert.ok(r.sd > 0);
  console.log(
    `Real Met: ${meta.sections[section]}, ${r.cells} cells, ${positives} above zero, ${r.eligible} eligible squares.`,
  );
});

test('default analysis is mean log RNA, including zero-valued cells', () => {
  const f = fixture();
  delete f.metric;
  delete f.logDensity;
  const r = sectionGrid(f);
  assert.equal(r.metric, 'mean');
  close(r.bins[0].value, 1);
  close(r.bins[1].value, 5);
  assert.equal(r.referenceTransform, 'none');
});
test('density Z uses log1p reference but retains raw density for display/export', () => {
  const r = sectionGrid({ ...fixture(), logDensity: true });
  const transformed = r.bins.filter((b) => b.value !== null).map((b) => Math.log1p(b.density));
  close(r.mean, (transformed[0] + transformed[1]) / 2);
  close(r.bins[0].density, 25);
  close(r.bins[0].value, 25);
  close(r.bins[0].referenceValue, Math.log1p(25));
  close(r.bins[0].z, -Math.SQRT1_2);
});

test('gene reference spans sampled sections without pooling overlapping section squares', async () => {
  const { geneGridReference, applyGridReference } = await import('../dist/abc-grid-utils.js');
  const f = fixture();
  const options = { ...f, metric: 'mean', minCells: 1 };
  const ref = geneGridReference(options);
  // First section has three squares (1,5,8); second has one (100).
  assert.equal(ref.count, 4);
  assert.equal(ref.sections, 2);
  close(ref.mean, 28.5);
  const a = applyGridReference(sectionGrid({ ...options, section: 0 }), ref);
  const b = applyGridReference(sectionGrid({ ...options, section: 1 }), ref);
  close(a.mean, b.mean);
  close(a.sd, b.sd);
  close(b.bins[0].z, (100 - ref.mean) / ref.sd);
  const filtered = geneGridReference({ ...options, indices: [0, 1, 2, 3, 4] });
  assert.equal(filtered.count, 3);
  assert.equal(filtered.sections, 1);
  close(filtered.mean, 14 / 3);
  const differentGene = geneGridReference({
    ...options,
    values: new Float32Array([10, 10, 10, 10, 10, 10]),
  });
  assert.equal(differentGene.mean, 10);
  assert.equal(differentGene.sd, 0);
});

test('3D cube density uses AP, DV and ML, with cubic millimeters as denominator', () => {
  const points = {
    positions: new Float64Array([
      0.05, 0.05, 0.05, 0.15, 0.05, 0.05, 0.25, 0.05, 0.05, 0.05, 0.25, 0.05,
    ]),
    sections: [0, 1, 1, 0],
  };
  const values = new Float32Array([1, 0, 2, 3]);
  const r = sectionGrid({
    points,
    values,
    indices: [0, 1, 2, 3],
    section: null,
    gridMode: 'volume',
    apBin: 0,
    step: 0.2,
    minCells: 1,
    metric: 'density',
  });
  assert.equal(r.cells, 3);
  assert.equal(r.bins.length, 2);
  const a = r.bins.find((b) => b.row === 0);
  assert.equal(a.n, 2);
  assert.equal(a.positive, 1);
  close(a.volume, 0.008);
  close(a.density, 125);
  assert.equal(a.sourceSections.size, 2);
  const all = sectionGrid({
    points,
    values,
    indices: [0, 1, 2, 3],
    section: null,
    gridMode: 'volume',
    step: 0.2,
    minCells: 1,
    metric: 'density',
  });
  assert.equal(all.cells, 4);
  assert.equal(all.bins.length, 3);
  assert.equal(
    all.bins.reduce((n, b) => n + b.n, 0),
    4,
  );
});
test('volume gene reference spans observed cubes without filling unobserved space', async () => {
  const { geneGridReference, applyGridReference } = await import('../dist/abc-grid-utils.js');
  const options = {
    points: { positions: new Float64Array([0.05, 0.05, 0.05, 0.25, 0.05, 0.05]), sections: [0, 1] },
    values: [1, 0],
    indices: [0, 1],
    gridMode: 'volume',
    minCells: 1,
    step: 0.2,
    metric: 'density',
  };
  const ref = geneGridReference(options);
  assert.equal(ref.count, 2);
  assert.equal(ref.sections, 2);
  const a = applyGridReference(sectionGrid({ ...options, apBin: 0 }), ref);
  const b = applyGridReference(sectionGrid({ ...options, apBin: 1 }), ref);
  assert.equal(a.mean, b.mean);
  assert.equal(a.sd, b.sd);
  close(a.bins[0].z, Math.SQRT1_2);
  close(b.bins[0].z, -Math.SQRT1_2);
  const missing = sectionGrid({ ...options, apBin: 2 });
  assert.equal(missing.bins.length, 0);
});

test('heatmaps separate recorded sections while volume combines their cells by location', async () => {
  const { geneGridReference, gridView } = await import('../dist/abc-grid-utils.js');
  const input = {
    points: {
      positions: [0.01, 0.01, 0.01, 0.02, 0.01, 0.01, 0.03, 0.01, 0.01],
      sections: [0, 1, 1],
    },
    values: [1, 1, 1],
    indices: [0, 1, 2],
    threshold: 0,
    minCells: 1,
    step: 0.2,
    metric: 'density',
  };
  const sections = geneGridReference({ ...input, gridMode: 'section' });
  const cubes = geneGridReference({ ...input, gridMode: 'volume' });
  const a = gridView(sections, 0),
    b = gridView(sections, 1),
    c = gridView(cubes, null);
  close(a.bins[0].density, 25);
  close(b.bins[0].density, 50);
  close(c.bins[0].density, 375);
  assert.equal(a.referenceCount, 2);
  assert.equal(a.mean, b.mean);
  assert.equal(c.referenceCount, 1);
  assert.equal(a.bins[0].volume, null);
  assert.throws(() => gridView(cubes, 1));
  assert.throws(() => gridView(sections, null));
});

test('fine grids preserve mixed regions, source sections and one-cell measurements', () => {
  const points = {
    sections: [1, 2, 2],
    regions: [4, 4, 7],
    positions: new Float64Array([1.01, 0.01, 0.01, 1.01, 0.01, 0.02, 1.01, 0.01, 0.03]),
  };
  const input = {
    points,
    values: [0, 1, 2],
    indices: [0, 1, 2],
    section: null,
    gridMode: 'volume',
  };
  const large = sectionGrid(input);
  assert.equal(large.step, 0.05);
  assert.equal(large.bins.length, 1);
  assert.deepEqual(
    [...large.bins[0].regionCounts],
    [
      [4, 2],
      [7, 1],
    ],
  );
  assert.deepEqual([...large.bins[0].sourceSections], [1, 2]);
  const small = sectionGrid({ ...input, step: 0.025 });
  assert.deepEqual(
    small.bins.map((b) => b.value),
    [0.5, 2],
  );
  close(small.bins[0].volume, 0.025 ** 3);
  const flat = sectionGrid({ ...input, step: 0.025, gridMode: 'section', section: 1 });
  assert.equal(flat.bins[0].value, 0);
  assert.equal(flat.bins[0].volume, null);
});

test('progressive grid builds preserve bins and report ordered progress at both spacings', async () => {
  const { gridReferenceSteps, geneGridReference } = await import('../dist/abc-grid-utils.js');
  for (const step of [0.025, 0.05])
    for (const gridMode of ['section', 'volume']) {
      const input = {
        ...fixture(),
        step,
        gridMode,
        indices: Array.from({ length: 33000 }, (_, i) => i % 6),
      };
      const work = gridReferenceSteps(input);
      let state,
        previous = 0,
        updates = 0;
      while (!(state = work.next()).done) {
        assert.ok(state.value >= previous && state.value <= 1);
        previous = state.value;
        updates++;
      }
      assert.ok(updates >= 6);
      assert.deepEqual(state.value, geneGridReference(input));
      assert.equal(state.value.cells, input.indices.length);
    }
});
