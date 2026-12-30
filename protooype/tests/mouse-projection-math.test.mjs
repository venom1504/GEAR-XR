import test from 'node:test';
import assert from 'node:assert/strict';
import { projectCells } from '../dist/mouse-projection-math.js';

import { expressionBin, expressionPalette } from '../dist/mouse-cell-expression-utils.js';

const vectors = [
  [1, 0, 5, 0],
  [0, 6, 9, 0],
  [0, 0, 14, 0],
].map((v) => new Float32Array(v));
const basis = [
  [1, 0],
  [0, 3],
  [1, 3],
];
const run = (algorithm, weights) => projectCells({ algorithm, vectors, weights });
const expected = (...scores) => scores.map((s) => new Float32Array(s));

test('PCA projects signed loadings without centering or changing cell order or input data', () => {
  const original = structuredClone(vectors);
  const weights = [
    [2, 0],
    [-1, 0.5],
    [0, -1],
  ];
  assert.deepEqual(run('pca', weights), expected([2, -6, 1, 0], [0, 3, -9.5, 0]));
  assert.deepEqual(run('pca', null), expected([1, 6, 28, 0]));
  assert.deepEqual(vectors, original);
});

test('Binary Gene Count counts each detected gene once, including tiny positive values', () => {
  assert.deepEqual(run('binary'), expected([1, 1, 3, 0]));
  const tiny = new Float32Array([0, 1e-15, 10]);
  assert.deepEqual(projectCells({ algorithm: 'binary', vectors: [tiny] }), expected([0, 1, 1]));
  assert.throws(() => run('binary', basis), /unweighted/);
});

test('least squares solves jointly and keeps negative coefficients and original pattern scales', () => {
  assert.deepEqual(run('ls', basis), expected([2 / 3, -2, 5, 0], [-1 / 9, 4 / 3, 3, 0]));
});

test('fixed-gene NMF refits overlapping patterns under nonnegativity instead of clipping', () => {
  assert.deepEqual(run('nmf', basis), expected([0.5, 0, 5, 0], [0, 1, 3, 0]));
  for (const algorithm of ['nmf', 'ls']) {
    assert.deepEqual(run(algorithm, [[2], [0], [0]]), expected([0.5, 0, 2.5, 0]));
  }
});

test('eight-pattern nonnegative refits satisfy the least-squares optimality conditions', () => {
  let seed = 123;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const weights = Array.from({ length: 16 }, () => Array.from({ length: 8 }, random));
  const data = weights.map(() => Float32Array.from({ length: 64 }, () => random() ** 4));
  const out = projectCells({ algorithm: 'nmf', vectors: data, weights });
  for (let i = 0; i < data[0].length; i++) {
    const residuals = weights.map(
      (row, g) => row.reduce((s, w, j) => s + w * out[j][i], 0) - data[g][i],
    );
    for (let j = 0; j < out.length; j++) {
      const gradient = weights.reduce((s, row, g) => s + row[j] * residuals[g], 0);
      assert.ok(out[j][i] >= 0);
      assert.ok(out[j][i] > 0 ? Math.abs(gradient) < 1e-6 : gradient >= -1e-6);
    }
  }
});

test('ill-defined signatures and invalid expression inputs fail explicitly', () => {
  assert.throws(() => run('unknown'), /algorithm/);
  assert.throws(() => run('pca', [[1], [NaN], [1]]), /finite/);
  assert.throws(() => run('pca', [[1], [2, 3], [1]]), /rows/);
  assert.throws(() => run('pca', [[1]]), /one row/);
  assert.throws(
    () =>
      run(
        'pca',
        vectors.map(() => Array(9).fill(1)),
      ),
    /1 to 8/,
  );
  assert.throws(() => run('pca', [[1e100], [0], [0]]), /range/);
  for (const algorithm of ['ls', 'nmf']) {
    assert.throws(() => run(algorithm), /requires gene weights/);
    assert.throws(() => run(algorithm, [[1], [-1], [0]]), /nonnegative/);
    assert.throws(() => run(algorithm, [[0], [0], [0]]), /positive/);
    assert.throws(
      () =>
        run(algorithm, [
          [2, 1],
          [4, 2],
          [1, 0.5],
        ]),
      /linearly independent/,
    );
  }
  assert.throws(
    () => projectCells({ algorithm: 'pca', vectors: [vectors[0], new Float32Array(1)] }),
    /cell count/,
  );
  for (const bad of [-1, Infinity, NaN]) {
    assert.throws(
      () => projectCells({ algorithm: 'binary', vectors: [new Float32Array([bad])] }),
      /Invalid measured/,
    );
  }
});

test('progress is bounded, monotone and reaches completion', () => {
  const progress = [];
  projectCells({
    algorithm: 'pca',
    vectors: [new Float32Array(50000)],
    onProgress: (f) => progress.push(f),
  });
  assert.ok(progress.length > 1);
  assert.equal(progress.at(-1), 1);
  progress.forEach((f, i) => assert.ok(f > (progress[i - 1] ?? 0) && f <= 1));
});

test('signed display separates negative scores, zero and missing values without changing the RNA scale', () => {
  assert.equal(expressionBin(-1, 2, -2), 64);
  assert.equal(expressionBin(0, 2, -2), 128);
  assert.equal(expressionBin(2, 2, -2), 255);
  assert.equal(expressionBin(NaN, 2, -2), -1);
  assert.equal(expressionBin(0, 0, 0), 0);
  assert.equal(expressionBin(-1, 2), -1);
  const ramp = expressionPalette(true);
  assert.ok(ramp[0][2] > ramp[0][0] && ramp[255][0] > ramp[255][2]);
});
