import test from 'node:test';
import assert from 'node:assert/strict';
import { openGrid, packedSteps, gridScore } from '../dist/abc-grid-packed.js';
import { geneGridReference, gridView } from '../dist/abc-grid-utils.js';

function compare(input) {
  const work = packedSteps(input);
  let state,
    last = 0;
  while (!(state = work.next()).done) {
    assert(state.value >= last && state.value <= 1);
    last = state.value;
  }
  const ref = openGrid(state.value, input),
    expected = geneGridReference(input);
  for (const key of ['cells', 'count', 'sections', 'mean', 'sd', 'max', 'transform'])
    assert.equal(ref[key], expected[key], key);
  for (const layer of input.gridMode === 'volume' ? [null] : [0, 1, 2, 3, 999]) {
    const actual = gridView(ref, layer),
      old = gridView(expected, layer);
    assert.equal(actual.cells, old.cells);
    assert.equal(actual.eligible, old.eligible);
    const bins = [...actual.bins];
    assert.equal(bins.length, old.bins.length);
    bins.forEach((b, i) => {
      for (const key of [
        'n',
        'mean',
        'fraction',
        'positive',
        'layer',
        'row',
        'col',
        'area',
        'volume',
        'density',
        'value',
        'referenceValue',
        'z',
        'section',
        'sourceSections',
        'regionCounts',
      ])
        assert.deepEqual(b[key], old.bins[i][key], key);
    });
  }
  if (input.gridMode === 'volume') {
    const ids = ref.table.order.slice(0, ref.count);
    assert.equal(new Set(ids).size, ref.count);
    for (const i of ids) {
      assert.equal(gridScore(ref.table, i, false), expected.bins[i].value);
      if (ref.sd > 0) assert.equal(gridScore(ref.table, i, true), expected.bins[i].z);
    }
  }
}
const input = {
  points: {
    positions: [
      0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.03, 0.026, 0.01, 0.03, 0.1, 0.01, -0.02,
      0.1, 0.01, -0.02, 0.01, 0.01, 0.01, 0.01, 0.01, 0.11,
    ],
    sections: [0, 1, 0, 2, 2, 2, 0, 3],
    regions: [3, 11, 2, 2, 4, 7, 9, 10],
  },
  indices: [4, 5, 0, 1, 6, 3, 2, 7],
  values: [0, 2, 1.5, 3, 0, 0, 2, NaN],
  threshold: 1.5,
};
for (const gridMode of ['volume', 'section'])
  test('Packed ' + gridMode + ' matches the original grid, annotations and reference', () => {
    for (const step of [0.025, 0.05])
      for (const metric of ['mean', 'density', 'fraction'])
        for (const minCells of [1, 2, 20]) {
          const opts = { ...input, metric, step, minCells, gridMode };
          compare(opts);
          compare({ ...opts, indices: [0, 6] });
          compare({ ...opts, indices: [] });
        }
  });

test('The batched fallback keeps a complete reference and honors cancellation', async () => {
  const { gridLoader } = await import('../dist/abc-grid-loader.js');
  const options = { ...input, gridMode: 'volume', step: 0.025, metric: 'mean', minCells: 1 };
  const ctl = new AbortController();
  const loader = gridLoader(options, ctl.signal);
  const actual = await loader.calculate('volume', () => {});
  const reference = geneGridReference(options);
  assert.equal(actual.count, reference.count);
  assert.equal(actual.sd, reference.sd);
  ctl.abort();
  await assert.rejects(
    loader.calculate('section', () => {}),
    { name: 'AbortError' },
  );
  loader.close();
});
