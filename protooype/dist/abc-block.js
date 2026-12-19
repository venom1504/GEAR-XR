// Byte offsets in each block are packed. The assembled array has aligned fields.
export async function sha256(buffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
}
export function validateBlocks(meta) {
  let offset = 0,
    bytes = 0;
  for (const block of meta.chunks) {
    if (
      block.start !== offset ||
      !Number.isSafeInteger(block.count) ||
      block.count <= 0 ||
      !/^block-\d+\.bin\.gz$/.test(block.file)
    )
      throw Error('Invalid spatial block index');
    offset += block.count;
    bytes += block.bytes;
  }
  if (
    offset !== meta.rendered_cells ||
    bytes !== meta.point_compressed_bytes ||
    meta.hash_scope !== 'uncompressed'
  )
    throw Error('Incomplete spatial block index');
}
export function assemble(target, meta, block, raw) {
  let offset = 0;
  for (const field of Object.values(meta.point_layout)) {
    const stride = field.bytes / meta.rendered_cells,
      length = block.count * stride;
    if (!Number.isInteger(stride) || offset + length > raw.byteLength)
      throw Error('Invalid block length');
    new Uint8Array(target, field.offset + block.start * stride, length).set(
      new Uint8Array(raw, offset, length),
    );
    offset += length;
  }
  if (offset !== raw.byteLength) throw Error('Unexpected block data');
}
export async function unpack(bytes, block, template) {
  if (bytes.byteLength !== block.bytes || (await sha256(bytes)) !== block.sha256)
    throw Error('Cell block checksum mismatch');
  const raw = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
  const world = new Float32Array(block.count * 3),
    xyz = new Float32Array(raw, 0, world.length);
  const { center, scale, affine: a } = template;
  for (let i = 0; i < world.length; i += 3) {
    // Verified PIR source axes -> RAS -> viewer.
    world[i] = (xyz[i + 2] + a[0][3] - center[0]) * scale;
    world[i + 1] = (-xyz[i + 1] + a[2][3] - center[2]) * scale;
    world[i + 2] = (xyz[i] - a[1][3] + center[1]) * scale;
  }
  return { raw, world };
}
