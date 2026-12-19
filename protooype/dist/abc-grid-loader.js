import { openGrid, packedSteps } from './abc-grid-packed.js';

// One short-lived worker shares inputs between the square and cube passes.
// Never transfer the live atlas buffers. They also contain IDs and annotations.
export function gridLoader(options, signal) {
  let worker,
    sent = false;
  try {
    worker = new Worker(new URL('./abc-grid-worker.js', import.meta.url), { type: 'module' });
  } catch {}
  function close() {
    worker?.terminate();
    worker = null;
  }
  async function calculate(mode, report) {
    signal.throwIfAborted();
    if (worker) {
      try {
        const table = await new Promise((resolve, reject) => {
          const abort = () => reject(signal.reason);
          signal.addEventListener('abort', abort, { once: true });
          worker.onmessage = ({ data }) => {
            if (data.progress !== undefined) {
              if (!signal.aborted) report(data.progress);
              return;
            }
            signal.removeEventListener('abort', abort);
            if (data.error) reject(new Error(data.error));
            else resolve(data.table);
          };
          worker.onerror = (event) => {
            event.preventDefault();
            signal.removeEventListener('abort', abort);
            reject(new Error(event.message || 'Grid worker unavailable'));
          };
          if (sent) worker.postMessage({ mode });
          else {
            const input = {
              ...options,
              points: {
                positions: options.points.positions.slice(),
                sections: options.points.sections.slice(),
              },
              indices: new Uint32Array(options.indices),
              values: options.values.slice(),
            };
            worker.postMessage({ mode, input }, [
              input.points.positions.buffer,
              input.points.sections.buffer,
              input.indices.buffer,
              input.values.buffer,
            ]);
            sent = true;
          }
        });
        signal.throwIfAborted();
        return openGrid(table, options);
      } catch (error) {
        close();
        signal.throwIfAborted();
        console.warn('Grid worker unavailable. Retrying in batches.', error);
      }
    }
    const work = packedSteps({ ...options, gridMode: mode });
    let start = performance.now(),
      state;
    while (!(state = work.next()).done) {
      report(state.value);
      if (performance.now() - start >= 8) {
        await new Promise(requestAnimationFrame);
        signal.throwIfAborted();
        start = performance.now();
      }
    }
    return openGrid(state.value, options);
  }
  signal.addEventListener('abort', close, { once: true });
  return { calculate, close };
}
