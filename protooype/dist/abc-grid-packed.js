// Keep the full filtered cohort in numeric columns. Only a selected section,
// a picked cube or an exported row needs an object with source annotations.
const batch = 32768;
function measurement(t, i) {
  if (t.metric === 'mean') return t.sum[i] / t.n[i];
  if (t.metric === 'fraction') return t.positive[i] / t.n[i];
  return t.positive[i] / (t.volume ?? t.area);
}
function transform(t, value) {
  return t.transform === 'none' ? value : Math.log1p(value);
}
export function gridScore(t, i, z) {
  const v = measurement(t, i);
  return z ? (transform(t, v) - t.mean) / t.sd : v;
}

// Open addressing maps a coordinate triple to its first-seen bin. Keep
// insertion and addition order identical to the reference Map implementation.
export function* packedSteps({
  points,
  values,
  indices,
  step,
  minCells,
  threshold,
  metric,
  gridMode,
}) {
  const volume = gridMode === 'volume';
  if (
    !['volume', 'section'].includes(gridMode) ||
    !['mean', 'fraction', 'density'].includes(metric) ||
    ![0.025, 0.05].includes(step) ||
    !Number.isInteger(minCells) ||
    minCells < 1 ||
    !Number.isFinite(threshold) ||
    threshold < 0
  )
    throw Error('Invalid grid settings');
  const size = indices.length;
  const slots = new Uint32Array(2 ** Math.ceil(Math.log2(Math.max(2, size * 1.5))));
  const mask = slots.length - 1;
  const layer = new Int16Array(size),
    row = new Int16Array(size),
    col = new Int16Array(size);
  const n = new Uint32Array(size),
    positive = new Uint32Array(size),
    sum = new Float64Array(size);
  // Links are one-based offsets into the filtered cell list. Zero ends a chain.
  const head = new Uint32Array(size),
    tail = new Uint32Array(size),
    next = new Uint32Array(size);
  let length = 0,
    cells = 0;
  for (let k = 0; k < size; k++) {
    if (k % batch === 0) yield (0.65 * k) / size;
    const i = indices[k],
      v = values[i],
      l = volume ? Math.floor(points.positions[3 * i] / step) : points.sections[i];
    const x = Math.floor(points.positions[3 * i + 2] / step),
      y = Math.floor(points.positions[3 * i + 1] / step);
    if (!Number.isFinite(v) || !Number.isFinite(l) || !Number.isFinite(x) || !Number.isFinite(y))
      continue;
    if (Math.max(Math.abs(l), Math.abs(x), Math.abs(y)) > 32767)
      throw Error('Grid outside CCF range');
    let slot = (Math.imul(l, 73856093) ^ Math.imul(x, 19349663) ^ Math.imul(y, 83492791)) & mask;
    let j = slots[slot] - 1;
    while (j !== -1 && (layer[j] !== l || col[j] !== x || row[j] !== y)) {
      slot = (slot + 1) & mask;
      j = slots[slot] - 1;
    }
    if (j === -1) {
      j = length++;
      slots[slot] = j + 1;
      layer[j] = l;
      col[j] = x;
      row[j] = y;
      head[j] = k + 1;
    } else next[tail[j] - 1] = k + 1;
    tail[j] = k + 1;
    n[j]++;
    positive[j] += v > threshold ? 1 : 0;
    sum[j] += v;
    cells++;
  }
  const table = {
    gridMode,
    step,
    metric,
    threshold,
    minCells,
    cells,
    length,
    area: step * step,
    volume: volume ? step ** 3 : null,
    transform:
      metric === 'density'
        ? 'ln(1 + sampled cells/' + (volume ? 'CCF mm³' : 'projected mm²') + ')'
        : 'none',
    layer,
    row,
    col,
    n,
    positive,
    sum,
    head,
    next,
  };
  let total = 0,
    count = 0,
    max = 0;
  const sections = new Set(),
    layerCounts = new Map();
  // The volume needs an instance-to-bin index. For heatmaps build an index
  // by section instead, so sliding one plane never scans the full brain.
  const order = new Uint32Array(length);
  for (let j = 0; j < length; j++) {
    if (j % batch === 0) yield 0.65 + (0.2 * j) / length;
    if (!volume) layerCounts.set(layer[j], (layerCounts.get(layer[j]) || 0) + 1);
    if (n[j] < minCells) continue;
    const value = measurement(table, j);
    max = Math.max(max, value);
    total += transform(table, value);
    if (volume) {
      order[count] = j;
      layerCounts.set(layer[j], (layerCounts.get(layer[j]) || 0) + 1);
      for (let k = head[j]; k; k = next[k - 1]) sections.add(points.sections[indices[k - 1]]);
    } else sections.add(layer[j]);
    count++;
  }
  const mean = count ? total / count : null;
  const starts = new Map(),
    cursor = new Map();
  if (!volume) {
    let start = 0;
    for (const [id, num] of layerCounts) {
      starts.set(id, start);
      cursor.set(id, start);
      start += num;
    }
  }
  let variance = 0;
  for (let j = 0; j < length; j++) {
    if (j % batch === 0) yield 0.85 + (0.15 * j) / length;
    if (!volume) {
      const id = layer[j],
        offset = cursor.get(id);
      order[offset] = j;
      cursor.set(id, offset + 1);
    }
    if (n[j] >= minCells) variance += (transform(table, measurement(table, j)) - mean) ** 2;
  }
  const sd = count > 1 ? Math.sqrt(variance / (count - 1)) : null;
  return {
    ...table,
    count,
    mean,
    sd,
    max,
    sections: sections.size,
    eligibleSections: [...sections],
    order,
    starts,
    layerCounts,
  };
}

export function openGrid(table, { points, indices }) {
  const t = table;
  function bin(i) {
    const n = t.n[i],
      positive = t.positive[i],
      value = n >= t.minCells ? measurement(t, i) : null;
    const referenceValue = value === null ? null : transform(t, value);
    const source = t.head[i];
    return {
      layer: t.layer[i],
      col: t.col[i],
      row: t.row[i],
      section: points.sections[indices[source - 1]],
      n,
      positive,
      sum: t.sum[i],
      mean: t.sum[i] / n,
      fraction: positive / n,
      area: t.area,
      volume: t.volume,
      density: positive / (t.volume ?? t.area),
      value,
      referenceValue,
      z: value !== null && t.sd > 0 ? (referenceValue - t.mean) / t.sd : null,
      get regionCounts() {
        const result = new Map();
        for (let k = source; k; k = t.next[k - 1]) {
          const id = points.regions?.[indices[k - 1]];
          if (id !== undefined) result.set(id, (result.get(id) || 0) + 1);
        }
        return result;
      },
      get sourceSections() {
        const result = new Set();
        for (let k = source; k; k = t.next[k - 1]) result.add(points.sections[indices[k - 1]]);
        return result;
      },
    };
  }
  const bins = {
    length: t.length,
    *[Symbol.iterator]() {
      for (let i = 0; i < t.length; i++) yield bin(i);
    },
    forSection(id) {
      const start = t.starts.get(id);
      if (start === undefined) return [];
      return Array.from(t.order.subarray(start, start + t.layerCounts.get(id)), bin);
    },
  };
  const {
    gridMode,
    step,
    threshold,
    minCells,
    metric,
    cells,
    mean,
    sd,
    count,
    max,
    sections,
    transform: description,
  } = t;
  return {
    table,
    bin,
    bins,
    gridMode,
    step,
    threshold,
    minCells,
    metric,
    cells,
    mean,
    sd,
    count,
    max,
    sections,
    transform: description,
  };
}
