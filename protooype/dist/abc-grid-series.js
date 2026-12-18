// Sample five levels across the observed AP range, independent of signal strength.
export function coronalLevels(bins, position) {
  const layers = new Map();
  for (const b of bins) {
    if (b.value === null) continue;
    if (!layers.has(b.layer))
      layers.set(b.layer, { layer: b.layer, ap: position(b.layer), bins: [] });
    layers.get(b.layer).bins.push(b);
  }
  const levels = [...layers.values()].sort((a, b) => a.ap - b.ap);
  if (levels.length <= 5) return levels;
  return Array.from({ length: 5 }, (_, i) => levels[Math.floor(((i + 0.5) * levels.length) / 5)]);
}

export function drawCoronal(canvas, ref, bins, step, color, outlines) {
  const { width, height, ids, intensities, ml0, ml1, dv0, dv1 } = ref;
  canvas.width = width * 4;
  canvas.height = height * 4;
  const g = canvas.getContext('2d');
  g.scale(4, 4);
  const tissue = document.createElement('canvas');
  tissue.width = width;
  tissue.height = height;
  const ctx = tissue.getContext('2d');
  const img = ctx.createImageData(width, height);
  for (let i = 0; i < ids.length; i++) {
    if (!ids[i]) continue;
    const v = Math.max(24, intensities[i] * 0.55);
    img.data.set([v, v, v, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  g.drawImage(tissue, 0, 0);
  const x = (c) => Math.round((((c * step - ml0) * width) / (ml1 - ml0)) * 4) / 4;
  const y = (r) => Math.round((((r * step - dv0) * height) / (dv1 - dv0)) * 4) / 4;
  for (const b of bins) {
    g.fillStyle = color(b);
    g.fillRect(x(b.col), y(b.row), x(b.col + 1) - x(b.col), y(b.row + 1) - y(b.row));
  }
  if (outlines) {
    g.fillStyle = 'rgba(255,255,255,.42)';
    for (let i = 0; i < ids.length; i++) {
      if (ids[i] && (ids[i] !== ids[i + 1] || ids[i] !== ids[i + width]))
        g.fillRect(i % width, Math.floor(i / width), 0.75, 0.75);
    }
  }
}
