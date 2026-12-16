import test from 'node:test';
import assert from 'node:assert/strict';
import { coronalLevels } from '../dist/abc-grid-series.js';
test('Coronal series follows physical AP order and retains observed zero bins', () => {
  const bins = [
    { layer: 1, value: 0 },
    { layer: 1, value: 4 },
    { layer: 2, value: null },
    { layer: 3, value: 1 },
  ];
  const planes = coronalLevels(bins, (i) => 10 - i);
  assert.deepEqual(
    planes.map((p) => p.ap),
    [7, 9],
  );
  assert.deepEqual(planes[1].bins, bins.slice(0, 2));
  assert.deepEqual(
    coronalLevels([], (i) => i),
    [],
  );
});
test('Five previews span eligible levels regardless of expression intensity', () => {
  const bins = Array.from({ length: 15 }, (_, layer) => ({ layer, value: layer === 0 ? 900 : 1 }));
  assert.deepEqual(
    coronalLevels(bins, (i) => (i + 0.5) * 0.2).map((p) => p.layer),
    [1, 4, 7, 10, 13],
  );
});
