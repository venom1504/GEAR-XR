import { sha256 } from './abc-block.js?v=abc2-stream-1';

// The viewer and projection worker must verify the same compressed bytes.
export async function fetchVector(url, expectedHash, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error('Expression HTTP ' + response.status);
  const compressed = await response.arrayBuffer();
  if ((await sha256(compressed)) !== expectedHash) throw Error('Expression checksum mismatch.');
  return new Response(
    new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
}
