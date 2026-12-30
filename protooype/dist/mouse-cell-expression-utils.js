// Source values are retained; only their display color is clipped at a fixed percentile.
export function decodeExpression(buffer, count) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== count * 4)
    throw Error('Expression payload length mismatch.');
  const values = new Float32Array(buffer);
  for (const x of values)
    if (!Number.isFinite(x) || x < 0) throw Error('Invalid measured expression value.');
  return values;
}
export function expressionBin(value, maximum, minimum = 0) {
  if (!Number.isFinite(value) || value < minimum) return -1;
  return Math.round(Math.min(1, (value - minimum) / (maximum - minimum || 1)) * 255);
}
export function expressionPalette(signed = false) {
  const stops = signed
    ? [
        [103, 186, 255],
        [54, 112, 172],
        [28, 40, 52],
        [191, 101, 42],
        [255, 207, 114],
      ]
    : [
        [28, 40, 52],
        [38, 77, 120],
        [37, 146, 153],
        [238, 168, 68],
        [255, 243, 190],
      ];
  return Array.from({ length: 256 }, (_, i) => {
    const t = (i / 255) * 4,
      k = Math.min(3, Math.floor(t)),
      f = t - k;
    return stops[k].map((v, c) => Math.round(v + (stops[k + 1][c] - v) * f));
  });
}
export function expressionSummary(values, indices) {
  let sum = 0,
    n = 0,
    nonzero = 0;
  if (values)
    for (const i of indices) {
      const x = values[i];
      if (!Number.isFinite(x)) continue;
      sum += x;
      n++;
      if (x > 0) nonzero++;
    }
  return { count: n, nonzero, mean: n ? sum / n : null };
}
