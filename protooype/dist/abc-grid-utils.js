// CCF coordinates are AP, superior->inferior, left->right, in millimeters.
// Section projections are not native tissue area or sampled tissue volume.
export function sectionGrid({
  points,
  values,
  indices,
  section,
  step = 0.2,
  minCells = 10,
  threshold = 0,
  metric = 'density',
}) {
  if (
    ![0.1, 0.2, 0.5, 1].includes(step) ||
    !Number.isInteger(minCells) ||
    minCells < 1 ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    !['density', 'fraction', 'mean'].includes(metric)
  )
    throw Error('Invalid grid settings');
  const bins = new Map();
  let cells = 0;
  if (values)
    for (const i of indices) {
      if (points.sections[i] !== section || !Number.isFinite(values[i])) continue;
      const x = points.positions[i * 3 + 2],
        y = points.positions[i * 3 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const col = Math.floor(x / step),
        row = Math.floor(y / step),
        key = `${col},${row}`;
      const b = bins.get(key) || { col, row, n: 0, positive: 0, sum: 0 };
      b.n++;
      b.positive += values[i] > threshold ? 1 : 0;
      b.sum += values[i];
      cells++;
      bins.set(key, b);
    }
  const rows = [...bins.values()].sort((a, b) => a.row - b.row || a.col - b.col);
  for (const b of rows) {
    b.area = step * step;
    b.mean = b.sum / b.n;
    b.fraction = b.positive / b.n;
    b.density = b.positive / b.area;
    b.value = b.n >= minCells ? b[metric] : null;
    b.z = null;
  }
  const eligible = rows.filter((b) => b.value !== null);
  const mean = eligible.length ? eligible.reduce((s, b) => s + b.value, 0) / eligible.length : null;
  const sd =
    eligible.length > 1
      ? Math.sqrt(eligible.reduce((s, b) => s + (b.value - mean) ** 2, 0) / (eligible.length - 1))
      : null;
  if (sd > 0) for (const b of eligible) b.z = (b.value - mean) / sd;
  return {
    bins: rows,
    cells,
    eligible: eligible.length,
    mean,
    sd,
    step,
    metric,
    minCells,
    threshold,
    section,
  };
}
export function histogram(values, count = 12) {
  const v = values.filter(Number.isFinite);
  if (!v.length) return { bins: [], min: null, max: null };
  const min = Math.min(...v),
    max = Math.max(...v),
    width = max === min ? 1 : (max - min) / count;
  const bins = Array.from({ length: max === min ? 1 : count }, () => 0);
  for (const x of v) bins[Math.min(bins.length - 1, Math.floor((x - min) / width))]++;
  return { bins, min, max: max === min ? min + 1 : max };
}
