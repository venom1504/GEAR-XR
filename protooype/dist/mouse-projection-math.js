// Each row of a signature gives the loadings of one gene across all patterns.
// The same small system is solved for each cell, with no cell-by-cell matrix.
function prepareBasis(weights) {
  const size = weights[0].length;
  const norms = new Float64Array(size);
  for (const row of weights) {
    for (let j = 0; j < size; j++) norms[j] = Math.hypot(norms[j], row[j]);
  }
  if (norms.some((n) => !n || !Number.isFinite(n))) {
    throw Error('Each NMF pattern needs at least one positive, finite weight.');
  }

  // Work in unit-length columns to make rank tests independent of column scale.
  const rows = weights.map((row) => Float64Array.from(row, (v, j) => v / norms[j]));
  const gram = Array.from({ length: size }, () => new Float64Array(size));
  for (const row of rows) {
    for (let j = 0; j < size; j++) {
      for (let k = 0; k < size; k++) gram[j][k] += row[j] * row[k];
    }
  }

  // Cache Cholesky factors for the active subsets encountered across cells.
  // With at most 8 patterns there are at most 255 nonempty subsets.
  const factors = [];
  function factor(mask) {
    if (factors[mask]) return factors[mask];
    const lower = Array.from({ length: size }, () => new Float64Array(size));
    for (let j = 0; j < size; j++) {
      if (!(mask & (1 << j))) continue;
      for (let k = 0; k <= j; k++) {
        if (!(mask & (1 << k))) continue;
        let s = gram[j][k];
        for (let l = 0; l < k; l++) s -= lower[j][l] * lower[k][l];
        if (j === k && s <= 1e-10) {
          throw Error('NMF patterns must be linearly independent. Remove redundant columns.');
        }
        lower[j][k] = j === k ? Math.sqrt(s) : s / lower[k][k];
      }
    }
    factors[mask] = lower;
    return lower;
  }

  function fit(mask, b, out) {
    const lower = factor(mask);
    out.fill(0);
    for (let j = 0; j < size; j++) {
      if (!(mask & (1 << j))) continue;
      let s = b[j];
      for (let k = 0; k < j; k++) s -= lower[j][k] * out[k];
      out[j] = s / lower[j][j];
    }
    for (let j = size - 1; j >= 0; j--) {
      if (!(mask & (1 << j))) continue;
      let s = out[j];
      for (let k = j + 1; k < size; k++) s -= lower[k][j] * out[k];
      out[j] = s / lower[j][j];
    }
  }

  const full = (1 << size) - 1;
  factor(full); // Validate identifiability even for cells with all-zero measurements.
  const candidate = new Float64Array(size);
  function solve(b, scores, nonnegative) {
    if (!nonnegative || size === 1) return fit(full, b, scores);
    // Lawson-Hanson active set for min ||W scores - expression||², scores >= 0.
    // A negative coefficient changes the optimal fit of the remaining patterns.
    scores.fill(0);
    let mask = 0;
    let tolerance = 0;
    for (let j = 0; j < size; j++) tolerance = Math.max(tolerance, b[j] * 1e-12);
    for (let step = 0; step < 8 * size * size; step++) {
      let entering = -1;
      let best = tolerance;
      for (let j = 0; j < size; j++) {
        if (mask & (1 << j)) continue;
        let gain = b[j];
        for (let k = 0; k < size; k++) gain -= gram[j][k] * scores[k];
        if (gain > best) {
          best = gain;
          entering = j;
        }
      }
      if (entering < 0) return;
      mask |= 1 << entering;
      while (true) {
        fit(mask, b, candidate);
        let fraction = 1;
        let leaving = -1;
        for (let j = 0; j < size; j++) {
          if (candidate[j] >= 0) continue;
          const limit = scores[j] / (scores[j] - candidate[j]);
          if (limit <= fraction) {
            fraction = limit;
            leaving = j;
          }
        }
        if (leaving < 0) {
          scores.set(candidate);
          break;
        }
        // Move to the first boundary, then refit without that pattern.
        for (let j = 0; j < size; j++) {
          scores[j] = Math.max(0, scores[j] + fraction * (candidate[j] - scores[j]));
        }
        scores[leaving] = 0;
        mask &= ~(1 << leaving);
      }
    }
    throw Error('Fixed-weight NMF did not converge. Check for nearly duplicate patterns.');
  }
  return { rows, norms, solve };
}

// Returns unscaled, per-pattern scores in the original cell order. PCA projects
// supplied loadings directly. No centering, clipping or training occurs here.
export function projectCells({ algorithm, vectors, weights = null, onProgress }) {
  const job = createProjector({
    algorithm,
    weights,
    cells: vectors?.[0]?.length,
    genes: vectors?.length,
  });
  for (const v of vectors) job.add(v);
  return job.finish(onProgress);
}

// Accumulate Wᵀx one gene at a time. Even the full panel needs only one
// double-precision accumulator per pattern per cell, plus the current vector.
export function createProjector({ algorithm, weights = null, cells, genes }) {
  if (!['pca', 'ls', 'nmf', 'binary'].includes(algorithm))
    throw Error('Unknown projection algorithm.');
  if (!cells || !genes) throw Error('Expression vectors must share a nonempty cell count.');
  const binary = algorithm === 'binary';
  const fitBasis = algorithm === 'ls' || algorithm === 'nmf';
  if (binary && weights !== null)
    throw Error('Binary Gene Count requires an unweighted gene list.');
  if (fitBasis && weights === null) throw Error('NMF requires gene weights.');
  const patterns = weights === null ? 1 : weights?.[0]?.length;
  if (weights !== null) {
    if (!Array.isArray(weights) || weights.length !== genes || !patterns || patterns > 8) {
      throw Error('Provide one row per gene and 1 to 8 pattern columns.');
    }
    for (const row of weights) {
      if (row?.length !== patterns || (!Array.isArray(row) && !ArrayBuffer.isView(row))) {
        throw Error('All rows must have the same number of finite weights.');
      }
      for (const n of row) {
        if (!Number.isFinite(n)) throw Error('All weights must be finite.');
        if (fitBasis && n < 0) throw Error('NMF gene weights must be nonnegative.');
      }
    }
  }

  const basis = fitBasis ? prepareBasis(weights) : null;
  const rows = basis?.rows ?? weights;
  const totals = Array.from({ length: patterns }, () => new Float64Array(cells));
  let seen = 0;
  return {
    add(vector) {
      if (seen >= genes || !(vector instanceof Float32Array) || vector.length !== cells)
        throw Error('Expression vectors must share the same cell count.');
      const row = rows?.[seen];
      for (let i = 0; i < cells; i++) {
        const x = vector[i];
        if (!Number.isFinite(x) || x < 0) throw Error('Invalid measured expression value.');
        if (x === 0) continue;
        if (!row) totals[0][i] += binary ? 1 : x;
        else for (let j = 0; j < patterns; j++) totals[j][i] += row[j] * x;
      }
      seen++;
    },
    finish(onProgress) {
      if (seen !== genes) throw Error('Incomplete gene panel.');
      const result = Array.from({ length: patterns }, () => new Float32Array(cells));
      const sums = new Float64Array(patterns);
      const scores = new Float64Array(patterns);
      for (let i = 0; i < cells; i++) {
        for (let j = 0; j < patterns; j++) sums[j] = totals[j][i];
        if (basis) basis.solve(sums, scores, algorithm === 'nmf');
        for (let j = 0; j < patterns; j++) {
          result[j][i] = basis ? scores[j] / basis.norms[j] : sums[j];
          if (!Number.isFinite(result[j][i]))
            throw Error('Score out of range. Rescale the pattern weights.');
        }
        if ((i + 1) % 16384 === 0 || i + 1 === cells) onProgress?.((i + 1) / cells);
      }
      return result;
    },
  };
}
