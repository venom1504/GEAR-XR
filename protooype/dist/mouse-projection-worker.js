import { decodeExpression } from './mouse-cell-expression-utils.js?v=projection-1';
import { fetchVector } from './mouse-expression-data.js';
import { createProjector } from './mouse-projection-math.js?v=panel-1';

self.onmessage = async ({ data: { base, count, algorithm, genes, weights, aggregate } }) => {
  try {
    let scores;
    if (aggregate) {
      self.postMessage({ progress: 0.25, message: 'Loading verified full-panel scores…' });
      scores = [
        decodeExpression(await fetchVector(base + aggregate.file, aggregate.sha256), count),
      ];
    } else {
      const job = createProjector({ algorithm, weights, cells: count, genes: genes.length });
      let done = 0;
      // Keep only the requested vectors. Row order was checked against the cell
      // release before the job started and each file has its own pinned digest.
      for (const gene of genes) {
        self.postMessage({
          progress: (0.95 * done) / genes.length,
          message: gene.symbol + ' · ' + (done + 1) + ' of ' + genes.length,
        });
        const raw = await fetchVector(base + gene.file, gene.sha256);
        job.add(decodeExpression(raw, count));
        done++;
      }
      let last = -1;
      const message = 'Scoring ' + count.toLocaleString() + ' cells…';
      const onProgress = (fraction) => {
        const percent = Math.floor(95 + 5 * fraction);
        if (percent <= last) return;
        last = percent;
        self.postMessage({ progress: percent / 100, message });
      };
      onProgress(0);
      scores = job.finish(onProgress);
    }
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
