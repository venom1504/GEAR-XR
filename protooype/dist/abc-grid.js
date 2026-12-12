import { sectionGrid, histogram } from './abc-grid-utils.js';
const el = (tag, text) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
};
const fmt = (x) =>
  x === null ? 'N/A' : Number(x).toLocaleString(undefined, { maximumFractionDigits: 3 });
const labels = {
  density: 'Cells above threshold / projected mm²',
  fraction: 'Fraction of cells above threshold',
  mean: 'Mean Allen log2-normalized RNA',
};
export function createGridAnalysis({ points, metadata, onSection }) {
  const host = el('section');
  host.className = 'abc-grid-workspace';
  host.hidden = true;
  host.setAttribute('aria-label', 'ABC expression grid analysis');
  const title = el('h2', 'Understand expression by area'),
    back = el('button', 'Back to 3D cells');
  back.type = 'button';
  const intro = el(
    'p',
    'Compare equal-sized squares in one recorded section. Choose a gene in the right panel; the grid and graph update together. Grid colors describe squares; 3D colors describe individual cells.',
  );
  const controls = el('div');
  controls.className = 'abc-grid-controls';
  function select(label, id, options) {
    const l = el('label', label),
      s = el('select');
    s.id = id;
    l.htmlFor = id;
    for (const [v, t] of options) {
      const o = el('option', t);
      o.value = v;
      s.append(o);
    }
    const w = el('div');
    w.append(l, s);
    controls.append(w);
    return s;
  }
  const section = select(
    'Recorded section',
    'abcGridSection',
    metadata.sections.map((s, i) => [String(i), s]),
  );
  const metric = select('Measurement', 'abcGridMetric', Object.entries(labels));
  const scale = select('Colors and graph', 'abcGridScale', [
    ['raw', 'Measured grid value'],
    ['z', 'Z-score within this section'],
  ]);
  const size = select('Square side length', 'abcGridSize', [
    ['0.2', '0.2 mm (200 µm)'],
    ['0.1', '0.1 mm (100 µm)'],
    ['0.5', '0.5 mm'],
    ['1', '1 mm'],
  ]);
  function number(label, id, value, min, step) {
    const l = el('label', label),
      s = el('input');
    s.type = 'number';
    s.id = id;
    s.value = value;
    s.min = min;
    s.step = step;
    l.htmlFor = id;
    const w = el('div');
    w.append(l, s);
    controls.append(w);
    return s;
  }
  const threshold = number(
    'RNA threshold (value > threshold)',
    'abcGridThreshold',
    '0',
    '0',
    '0.1',
  );
  const minimum = number('Minimum cells per square', 'abcGridMinimum', '10', '1', '1');
  const advanced = el('details');
  advanced.className = 'abc-grid-advanced';
  const settings = el('div');
  settings.className = 'abc-grid-controls';
  settings.append(size.parentElement, threshold.parentElement, minimum.parentElement);
  advanced.append(el('summary', 'Grid size, threshold and minimum count'), settings);
  const jumps = el('div');
  jumps.className = 'abc-grid-jumps';
  const toGrid = el('button', 'Show grid'),
    toGraph = el('button', 'Show graph');
  toGrid.type = toGraph.type = 'button';
  jumps.append(toGrid, toGraph);
  const meaning = el('p');
  const status = el('p');
  status.setAttribute('role', 'status');
  const legend = el('p');
  legend.className = 'abc-grid-legend';
  const colorbar = el('div');
  colorbar.className = 'abc-grid-colorbar';
  colorbar.setAttribute('aria-hidden', 'true');
  const charts = el('div');
  charts.className = 'abc-grid-charts';
  function canvas(name) {
    const f = el('figure'),
      c = el('canvas');
    c.width = 1200;
    c.height = 760;
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', name);
    f.append(el('figcaption', name), c);
    charts.append(f);
    return c;
  }
  const heat = canvas('Section grid · CCF coordinates (mm)'),
    graph = canvas('Distribution across eligible grid squares');
  toGrid.onclick = () => heat.parentElement.scrollIntoView({ block: 'start' });
  toGraph.onclick = () => graph.parentElement.scrollIntoView({ block: 'start' });
  const picked = el('p', 'Point to a square to read its measurements.');
  picked.setAttribute('aria-live', 'polite');
  const baseline = el('p'),
    download = el('button', 'Download grid values (CSV)');
  download.type = 'button';
  const details = el('details');
  details.append(
    el('summary', 'Definitions and limits'),
    el(
      'p',
      'Density = cells with RNA strictly above the threshold ÷ full projected square area. Coordinates are registered CCF left–right and superior–inferior positions, not native tissue area. Boundary squares are not tissue-area corrected. Filters select a subset of eligible source cells; this is not a census of all tissue cells.',
    ),
    el(
      'p',
      'Mean RNA averages the supplied log2-normalized values including zeros. Do not sum these log values as molecule counts. Z = (square value − reference mean) / sample standard deviation. Every eligible square in this section and the current region/type filters has equal weight. Changing filters, grid size, threshold or minimum count changes the reference. Z-scores are descriptive, not significance tests or cross-species normalization.',
    ),
    el(
      'p',
      'Empty squares and squares below the minimum count are missing, not measured zero. No interpolation or mirroring. Volume density (mm³) is not offered because sampled tissue volume is not verified. Registered sections can be warped; this is a 2D projection.',
    ),
  );
  const source = el('a', 'Allen Zhuang-ABCA-2 source');
  source.href = metadata.source_url;
  source.target = '_blank';
  source.rel = 'noreferrer';
  details.append(source);
  host.append(
    back,
    title,
    intro,
    controls,
    advanced,
    jumps,
    status,
    meaning,
    colorbar,
    legend,
    charts,
    picked,
    baseline,
    download,
    details,
  );
  document.querySelector('.mouse-view').append(host);
  let context = null,
    result = null,
    timer,
    rect = null;
  const button = el('button', 'Grid & graph');
  button.type = 'button';
  button.id = 'abcGridOpen';
  button.hidden = true;
  button.disabled = true;
  button.onclick = () => {
    host.hidden = false;
    if (context?.section === null) {
      const counts = new Map();
      for (const i of context.indices)
        counts.set(points.sections[i], (counts.get(points.sections[i]) || 0) + 1);
      const first = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
      onSection(first);
    }
    render();
  };
  back.onclick = () => {
    host.hidden = true;
    button.focus();
  };
  section.onchange = () => onSection(Number(section.value));
  for (const s of [metric, scale, size, threshold, minimum]) s.onchange = () => render();
  function paint(v, min, max, z) {
    if (v === null) return '#292929';
    const t = Math.max(0, Math.min(1, (v - min) / (max - min || 1)));
    const stops = z
      ? [
          [69, 117, 180],
          [238, 238, 238],
          [210, 55, 45],
        ]
      : [
          [20, 35, 50],
          [38, 145, 153],
          [255, 221, 125],
        ];
    const j = t <= 0.5 ? 0 : 1,
      f = j === 0 ? t * 2 : (t - 0.5) * 2;
    return `rgb(${stops[j].map((a, k) => Math.round(a + (stops[j + 1][k] - a) * f)).join(',')})`;
  }
  function setup(c) {
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    g.font = '24px Arial';
    g.fillStyle = '#ddd';
    return g;
  }
  function clear() {
    result = null;
    rect = null;
    setup(heat);
    setup(graph);
    legend.textContent = '';
    meaning.textContent = '';
    baseline.textContent = '';
    picked.textContent = '';
    download.disabled = true;
  }
  function render() {
    clearTimeout(timer);
    if (host.hidden || !context) return;
    const min = Number(minimum.value),
      th = Number(threshold.value);
    if (!Number.isInteger(min) || min < 1 || !Number.isFinite(th) || th < 0) {
      clear();
      status.textContent =
        'Enter a positive whole-number minimum and a non-negative RNA threshold.';
      return;
    }
    if (!context.values) {
      clear();
      status.textContent = 'Loading measured RNA…';
      return;
    }
    if (context.section === null) {
      clear();
      status.textContent =
        'Select one recorded section to make an area grid; sections are never pooled.';
      return;
    }
    section.value = String(context.section);
    result = sectionGrid({
      points,
      values: context.values,
      indices: context.indices,
      section: context.section,
      step: Number(size.value),
      minCells: min,
      threshold: th,
      metric: metric.value,
    });
    const z = scale.value === 'z',
      field = z ? 'z' : 'value',
      data = result.bins.map((b) => b[field]).filter(Number.isFinite),
      low = z ? -3 : 0,
      high = z ? 3 : Math.max(...data, metric.value === 'fraction' ? 1 : 0.001);
    colorbar.style.background = z
      ? 'linear-gradient(to right,rgb(69,117,180),rgb(238,238,238),rgb(210,55,45))'
      : 'linear-gradient(to right,rgb(20,35,50),rgb(38,145,153),rgb(255,221,125))';
    title.textContent = `${context.gene} · expression by area`;
    status.textContent = `${metadata.sections[context.section]} · ${fmt(result.cells)} cells · ${context.region} · ${context.cellType} · ${result.eligible} eligible squares · each square ${fmt(result.step ** 2)} projected mm².`;
    meaning.textContent = z
      ? 'Z = 0 is the average eligible square. +1 is one standard deviation above average; −1 is one below. Blue is below average; white is near average; red is above.'
      : metric.value === 'density'
        ? 'Brighter squares contain more cells above your RNA threshold per projected area. This depends on both cell abundance and the fraction expressing the gene.'
        : metric.value === 'fraction'
          ? 'Brighter squares have a larger fraction of measured cells above your RNA threshold. 0.5 means half the cells.'
          : 'Brighter squares have a higher average normalized RNA value across measured cells, including zeros.';
    legend.textContent = `${z ? 'Z-score (unitless)' : labels[metric.value]}: ${fmt(low)} → ${fmt(high)}${z ? ' · colors clipped at ±3; CSV retains exact scores.' : ''} · dark gray = insufficient/no observations.`;
    baseline.textContent = `Reference: ${result.eligible} squares with ≥${min} measured cells, current section and filters. Mean ${fmt(result.mean)}; sample SD ${fmt(result.sd)} (${labels[metric.value]}). ${z && !(result.sd > 0) ? 'Z-score unavailable: at least two eligible squares and nonzero variation are required.' : ''}`;
    picked.textContent = 'Point to or click a square for cell counts, raw values and its Z-score.';
    const g = setup(heat);
    rect = null;
    if (result.bins.length) {
      const cols = result.bins.map((b) => b.col),
        rows = result.bins.map((b) => b.row),
        x0 = Math.min(...cols),
        y0 = Math.min(...rows),
        nx = Math.max(...cols) - x0 + 1,
        ny = Math.max(...rows) - y0 + 1;
      const u = Math.min(980 / nx, 570 / ny),
        left = 110,
        top = 45;
      rect = {
        x0,
        y0,
        nx,
        ny,
        u,
        left,
        top,
        map: new Map(result.bins.map((b) => [`${b.col},${b.row}`, b])),
      };
      g.fillStyle = '#171717';
      g.fillRect(left, top, nx * u, ny * u);
      for (const b of result.bins) {
        g.fillStyle = paint(b[field], low, high, z);
        g.fillRect(left + (b.col - x0) * u, top + (b.row - y0) * u, u - 0.7, u - 0.7);
      }
      g.fillStyle = '#ddd';
      for (let t = 0; t <= 4; t++) {
        g.fillText(
          fmt((x0 + (nx * t) / 4) * result.step),
          left + (nx * u * t) / 4 - 15,
          top + ny * u + 35,
        );
        g.fillText(fmt((y0 + (ny * t) / 4) * result.step), 8, top + (ny * u * t) / 4 + 8);
      }
      g.fillText('CCF left → right (mm)', left, 715);
      g.fillText('CCF superior → inferior (mm)', left, 751);
    }
    const h = histogram(data),
      gg = setup(graph);
    if (h.bins.length) {
      const max = Math.max(...h.bins),
        w = 970 / h.bins.length;
      for (let i = 0; i < h.bins.length; i++) {
        const bh = (h.bins[i] / max) * 540;
        gg.fillStyle = '#a8c6d6';
        gg.fillRect(130 + i * w, 600 - bh, w - 2, bh);
      }
      gg.fillStyle = '#ddd';
      for (let i = 0; i <= 4; i++) {
        gg.fillText(fmt(h.min + ((h.max - h.min) * i) / 4), 120 + (970 * i) / 4, 640);
        gg.fillText(fmt((max * i) / 4), 25, 608 - (540 * i) / 4);
      }
      gg.fillText(z ? 'Grid Z-score' : 'Grid value · ' + labels[metric.value], 115, 710);
      gg.fillText('Number of grid squares', 115, 30);
    } else {
      gg.fillText('No eligible values. Broaden filters or lower the minimum.', 30, 180);
    }
    heat.setAttribute(
      'aria-label',
      `${context.gene} grid: ${result.eligible} eligible squares, ${labels[metric.value]}, ${z ? 'Z-score' : 'measured value'}. Exact values available in CSV.`,
    );
    graph.setAttribute(
      'aria-label',
      `Histogram of ${data.length} eligible squares; horizontal axis ${z ? 'Z-score' : labels[metric.value]}, vertical axis square count.`,
    );
    download.disabled = !result.bins.length;
  }
  function inspect(event) {
    if (!rect || !result) return;
    const r = heat.getBoundingClientRect(),
      x = ((event.clientX - r.left) * heat.width) / r.width,
      y = ((event.clientY - r.top) * heat.height) / r.height;
    const col = rect.x0 + Math.floor((x - rect.left) / rect.u),
      row = rect.y0 + Math.floor((y - rect.top) / rect.u);
    const b = rect.map.get(`${col},${row}`);
    picked.textContent = b
      ? `Square ML ${fmt(col * result.step)}–${fmt((col + 1) * result.step)} mm, DV ${fmt(row * result.step)}–${fmt((row + 1) * result.step)} mm: ${b.n} measured cells; ${b.positive} above ${result.threshold}; density ${fmt(b.density)} cells/projected mm²; fraction ${fmt(b.fraction)}; mean RNA ${fmt(b.mean)}; Z ${fmt(b.z)}${b.value === null ? ' · below minimum count' : ''}.`
      : 'No observed cells in this square (missing, not zero).';
  }
  heat.onpointermove = inspect;
  heat.onclick = inspect;
  download.onclick = () => {
    if (!result) return;
    const rows = [
      [
        'dataset',
        'gene',
        'section',
        'region_filter',
        'cell_type_level',
        'cell_type_filter',
        'metric',
        'square_side_mm',
        'min_cells',
        'rna_threshold',
        'ccf_ml_min_mm',
        'ccf_dv_min_mm',
        'projected_area_mm2',
        'measured_cells',
        'cells_above_threshold',
        'fraction_above',
        'mean_log2_rna',
        'cells_per_projected_mm2',
        'eligible',
        'grid_value',
        'z_score',
        'reference_mean',
        'reference_sample_sd',
        'reference_square_count',
      ],
    ];
    for (const b of result.bins)
      rows.push([
        metadata.dataset,
        context.gene,
        metadata.sections[result.section],
        context.region,
        context.level,
        context.cellType,
        result.metric,
        result.step,
        result.minCells,
        result.threshold,
        b.col * result.step,
        b.row * result.step,
        b.area,
        b.n,
        b.positive,
        b.fraction,
        b.mean,
        b.density,
        b.value !== null,
        b.value,
        b.z,
        result.mean,
        result.sd,
        result.eligible,
      ]);
    const blob = new Blob(
        [
          rows
            .map((r) => r.map((v) => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(','))
            .join('\n'),
        ],
        { type: 'text/csv' },
      ),
      url = URL.createObjectURL(blob),
      a = el('a');
    a.href = url;
    a.download = `ABC-${context.gene}-${metadata.sections[result.section]}-grid.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return {
    button,
    update(next) {
      context = next;
      result = null;
      download.disabled = true;
      button.disabled = !next.values;
      if (!host.hidden) {
        clearTimeout(timer);
        timer = setTimeout(render, 60);
      }
    },
    setActive(active) {
      button.hidden = !active;
      if (!active) host.hidden = true;
    },
  };
}
