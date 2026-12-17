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
  metric = 'mean',
  logDensity = true,
  gridMode = 'section',
  apBin = null,
}) {
  if (
    ![0.1, 0.2, 0.5, 1].includes(step) ||
    !Number.isInteger(minCells) ||
    minCells < 1 ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    !['density', 'fraction', 'mean'].includes(metric) ||
    !['section', 'volume'].includes(gridMode) ||
    (apBin !== null && !Number.isInteger(apBin))
  )
    throw Error('Invalid grid settings');
  const bins = new Map();
  let cells = 0;
  if (values)
    for (const i of indices) {
      const layer =
        gridMode === 'volume' ? Math.floor(points.positions[i * 3] / step) : points.sections[i];
      const selectedLayer = gridMode === 'volume' ? apBin : section;
      if (
        !Number.isFinite(layer) ||
        (selectedLayer !== null && layer !== selectedLayer) ||
        !Number.isFinite(values[i])
      )
        continue;
      const x = points.positions[i * 3 + 2],
        y = points.positions[i * 3 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const col = Math.floor(x / step),
        row = Math.floor(y / step),
        key = `${layer},${col},${row}`;
      const b = bins.get(key) || {
        section: points.sections[i],
        layer,
        sourceSections: new Set(),
        regionCounts: new Map(),
        col,
        row,
        n: 0,
        positive: 0,
        sum: 0,
      };
      b.n++;
      b.sourceSections.add(points.sections[i]);
      if (points.regions)
        b.regionCounts.set(points.regions[i], (b.regionCounts.get(points.regions[i]) || 0) + 1);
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
    b.volume = gridMode === 'volume' ? step ** 3 : null;
    b.density = b.positive / (b.volume ?? b.area);
    b.value = b.n >= minCells ? b[metric] : null;
    b.z = null;
  }
  for (const b of rows)
    b.referenceValue =
      b.value === null ? null : metric === 'density' && logDensity ? Math.log1p(b.value) : b.value;
  const eligible = rows.filter((b) => b.value !== null);
  const mean = eligible.length
    ? eligible.reduce((s, b) => s + b.referenceValue, 0) / eligible.length
    : null;
  const sd =
    eligible.length > 1
      ? Math.sqrt(
          eligible.reduce((s, b) => s + (b.referenceValue - mean) ** 2, 0) / (eligible.length - 1),
        )
      : null;
  if (sd > 0) for (const b of eligible) b.z = (b.referenceValue - mean) / sd;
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
    gridMode,
    apBin,
    referenceTransform:
      metric === 'density' && logDensity
        ? `ln(1 + sampled cells/${gridMode === 'volume' ? 'CCF mm³' : 'projected mm²'})`
        : 'none',
  };
}

// Each section/square remains a distinct observation; never collapse matching
// ML/DV squares across slices into one bin.
export function geneGridReference(options) {
  const r = sectionGrid({ ...options, section: null, apBin: null });
  return {
    bins: r.bins,
    gridMode: r.gridMode,
    step: r.step,
    threshold: r.threshold,
    minCells: r.minCells,
    metric: r.metric,
    cells: r.cells,
    mean: r.mean,
    sd: r.sd,
    count: r.eligible,
    max: r.bins.reduce((m, b) => (b.value === null ? m : Math.max(m, b.value)), 0),
    sections: new Set(r.bins.filter((b) => b.value !== null).flatMap((b) => [...b.sourceSections]))
      .size,
    transform: r.referenceTransform,
  };
}
export function applyGridReference(result, reference) {
  result.mean = reference.mean;
  result.sd = reference.sd;
  result.referenceCount = reference.count;
  result.referenceMax = reference.max;
  result.referenceSections = reference.sections;
  for (const b of result.bins)
    b.z =
      b.value !== null && reference.sd > 0
        ? (b.referenceValue - reference.mean) / reference.sd
        : null;
  return result;
}

// A 2D view selects a recorded section after computing its all-section baseline.
// A 3D view keeps every sampled CCF cube. Never project cubes into a heatmap.
export function gridView(ref, section) {
  const volume = ref.gridMode === 'volume';
  if (volume ? section !== null : !Number.isInteger(section))
    throw Error('Grid dimension mismatch');
  const bins = volume ? ref.bins : ref.bins.filter((b) => b.layer === section);
  return {
    ...ref,
    section,
    bins,
    cells: volume ? ref.cells : bins.reduce((n, b) => n + b.n, 0),
    eligible: volume ? ref.count : bins.filter((b) => b.value !== null).length,
    referenceCount: ref.count,
    referenceMax: ref.max,
    referenceSections: ref.sections,
    referenceTransform: ref.transform,
  };
}
