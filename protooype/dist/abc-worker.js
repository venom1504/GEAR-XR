import { unpack } from './abc-block.js';
self.onmessage = async ({ data: { id, bytes, block, frame } }) => {
  try {
    const { raw, world } = await unpack(bytes, block, frame);
    self.postMessage({ id, raw, world }, [raw, world.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
