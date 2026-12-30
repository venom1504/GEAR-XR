import { decodeExpression } from './mouse-cell-expression-utils.js?v=projection-1';
import { fetchVector } from './mouse-expression-data.js';
import { projectCells } from './mouse-projection-math.js';

self.onmessage = async ({ data: { base, count, algorithm, genes, weights } }) => {
  try {
    const vectors = [];
    // Keep only the requested vectors. Row order was checked against the cell
    // release before the job started and each file has its own pinned digest.
    for (const gene of genes) {
      self.postMessage({
        progress: (0.5 * vectors.length) / genes.length,
        message: 'Checking ' + gene.symbol + '…',
      });
      const raw = await fetchVector(base + gene.file, gene.sha256);
      vectors.push(decodeExpression(raw, count));
    }
    let last = -1;
    const message = 'Scoring ' + count.toLocaleString() + ' cells…';
    const onProgress = (fraction) => {
      const percent = Math.floor(50 + 50 * fraction);
      if (percent <= last) return;
      last = percent;
      self.postMessage({ progress: percent / 100, message });
    };
    onProgress(0);
    const scores = projectCells({ algorithm, vectors, weights, onProgress });
    const results = scores.map((values) => {
      // Keep signed coefficients intact. The color range stays fixed across filters.
      let negative = false,
        maximum = 0;
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (!Number.isFinite(v))
          throw Error('Score outside the supported range. Rescale the weights.');
        if (v < 0) negative = true;
        maximum = Math.max(maximum, Math.abs(v));
      }
      if (algorithm === 'binary') maximum = genes.length;
      return { values, minimum: negative ? -maximum : 0, maximum };
    });
    self.postMessage(
      { results },
      scores.map((v) => v.buffer),
    );
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
