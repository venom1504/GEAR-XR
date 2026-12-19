import { packedSteps } from './abc-grid-packed.js';
let input;
self.onmessage = ({ data }) => {
  try {
    if (data.input) input = data.input;
    const steps = packedSteps({ ...input, gridMode: data.mode });
    let state;
    while (!(state = steps.next()).done) self.postMessage({ progress: state.value });
    const table = state.value;
    const buffers = Object.values(table)
      .filter(ArrayBuffer.isView)
      .map((array) => array.buffer);
    self.postMessage({ table }, buffers);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
