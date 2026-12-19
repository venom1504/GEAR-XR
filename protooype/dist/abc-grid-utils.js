// Most fine bins have just one region and section. Allocate collections only
// for mixed bins or when reading the details for inspection/export.
class Bin {
  referenceValue = null;
  z = null;
  value = null;
  density = null;
  volume = null;
  fraction = null;
  mean = null;
  area = null;
  constructor(section, layer, col, row, region) {
    this.section = section;
    this.layer = layer;
    this.col = col;
    this.row = row;
    this.region = region;
    this.sections = null;
    this.regions = null;
    this.n = this.positive = this.sum = 0;
  }
  get sourceSections() {
    return this.sections ?? new Set([this.section]);
  }
  get regionCounts() {
    return this.regions ?? new Map(this.region === undefined ? [] : [[this.region, this.n]]);
  }
  add(section, region, value, threshold) {
    if (section !== this.section) (this.sections ??= new Set([this.section])).add(section);
    if (this.regions || region !== this.region) {
      this.regions ??= new Map([[this.region, this.n]]);
      this.regions.set(region, (this.regions.get(region) || 0) + 1);
    }
    this.n++;
    this.positive += value > threshold ? 1 : 0;
    this.sum += value;
  }
}
// CCF coordinates are AP, superior->inferior, left->right, in millimeters.
// Section projections are not native tissue area or sampled tissue volume.
// The browser can pause between batches. Tests and offline consumers can
// exhaust the same calculation synchronously.
function finish(work) {
  let state;
  do {
    state = work.next();
  } while (!state.done);
  return state.value;
}
export function sectionGrid(options) {
  return finish(sectionSteps(options));
}
function* sectionSteps({
  points,
  values,
  indices,
  section,
  step = 0.05,
  minCells = 1,
  threshold = 0,
  metric = 'mean',
  logDensity = true,
  gridMode = 'section',
  apBin = null,
}) {
  if (
    ![0.025, 0.05, 0.1, 0.2, 0.5, 1].includes(step) ||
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
  let cells = 0,
    visited = 0;
  if (values)
    for (const i of indices) {
      if (++visited % 16384 === 0) yield (0.65 * visited) / indices.length;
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
        key = (layer * 2048 + col) * 2048 + row; // CCF spans < 600 bins per axis at 25 µm
      const b = bins.get(key) || new Bin(points.sections[i], layer, col, row, points.regions?.[i]);
      b.add(points.sections[i], points.regions?.[i], values[i], threshold);
      cells++;
      bins.set(key, b);
    }
  yield 0.65;
  const rows = [...bins.values()];
  bins.clear();
  if (section !== null) rows.sort((a, b) => a.row - b.row || a.col - b.col);
  let processed = 0;
  for (const b of rows) {
    if (++processed % 16384 === 0) yield 0.65 + (0.15 * processed) / rows.length;
    b.area = step * step;
    b.mean = b.sum / b.n;
    b.fraction = b.positive / b.n;
    b.volume = gridMode === 'volume' ? step ** 3 : null;
    b.density = b.positive / (b.volume ?? b.area);
    b.value = b.n >= minCells ? b[metric] : null;
    b.referenceValue =
      b.value === null ? null : metric === 'density' && logDensity ? Math.log1p(b.value) : b.value;
  }
  yield 0.8;
  const eligible = rows.filter((b) => b.value !== null);
  const mean = eligible.length
    ? eligible.reduce((s, b) => s + b.referenceValue, 0) / eligible.length
    : null;
  yield 0.86;
  const sd =
    eligible.length > 1
      ? Math.sqrt(
          eligible.reduce((s, b) => s + (b.referenceValue - mean) ** 2, 0) / (eligible.length - 1),
        )
      : null;
  yield 0.91;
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
  return finish(gridReferenceSteps(options));
}
export function* gridReferenceSteps(options) {
  const r = yield* sectionSteps({ ...options, section: null, apBin: null });
  yield 0.96;
  const sections = new Set();
  for (const b of r.bins)
    if (b.value !== null) {
      sections.add(b.section);
      if (b.sections) for (const id of b.sections) sections.add(id);
    }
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
    sections: sections.size,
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
  const bins = volume
    ? ref.bins
    : ref.bins.forSection
      ? ref.bins.forSection(section)
      : ref.bins.filter((b) => b.layer === section);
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
