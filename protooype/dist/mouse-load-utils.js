// Count bytes delivered by the stream, not elapsed time or an estimated connection speed.
export async function readMeasuredStream(stream, total, onProgress = () => {}) {
  const known = Number.isSafeInteger(total) && total > 0,
    buffer = known ? new Uint8Array(total) : null,
    chunks = [];
  const reader = stream.getReader();
  let received = 0;
  onProgress(0, known ? total : null);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (known && received + value.byteLength > total)
        throw Error('Downloaded data exceeds its recorded size.');
      if (buffer) buffer.set(value, received);
      else chunks.push(value);
      received += value.byteLength;
      onProgress(received, known ? total : null);
    }
    if (known && received !== total) throw Error('Downloaded data is incomplete.');
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (buffer) return buffer.buffer;
  const result = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result.buffer;
}
export const yieldToPage = () => new Promise((resolve) => setTimeout(resolve, 0));
export async function prepareBatches(count, process, onProgress = () => {}, batchSize = 40000) {
  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    !Number.isSafeInteger(batchSize) ||
    batchSize < 1
  )
    throw Error('Invalid cell preparation batch size.');
  onProgress(0, count);
  await yieldToPage();
  for (let start = 0; start < count; start += batchSize) {
    const end = Math.min(count, start + batchSize);
    process(start, end);
    onProgress(end, count);
    await yieldToPage();
  }
}
