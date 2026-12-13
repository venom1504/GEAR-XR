import {
  sectionGrid,
  geneGridReference,
  applyGridReference,
} from './abc-grid-utils.js?v=context-2';
import { sectionAnatomy, gridRegionCounts } from './abc-grid-anatomy.js';
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const fmt = (x) =>
  x === null || !Number.isFinite(x)
    ? 'N/A'
    : Number(x).toLocaleString(undefined, { maximumFractionDigits: 3 });
const labels = {
  mean: 'Mean log-normalized RNA',
  fraction: 'Fraction above RNA threshold',
  density: 'Cells above threshold / projected mm²',
};
export function createGridAnalysis({
  points,
  metadata,
  template,
  anatomy,
  regions,
  sectionStats,
  genes,
  onGene,
  onSection,
}) {
  const host = el('section', undefined, 'abc-grid-workspace');
  host.hidden = true;
  host.setAttribute('aria-label', 'ABC expression grid analysis');
  const sidebar = el('div', undefined, 'abc-grid-sidebar');
  const main = el('div', undefined, 'abc-grid-main');
  const back = el('button', 'Back to 3D cells');
  back.type = 'button';
  const title = el('h2', 'Expression grid');
  const controls = el('div', undefined, 'abc-grid-controls');
  function select(label, id, options) {
    const l = el('label', label),
      s = el('select'),
      w = el('div');
    s.id = id;
    l.htmlFor = id;
    for (const [v, t] of options) {
      const o = el('option', t);
      o.value = v;
      s.append(o);
    }
    w.append(l, s);
    controls.append(w);
    return s;
  }
  const gene = select('Gene', 'abcGridGene', []);
  const section = select(
    'Coronal position · AP (CCF mm)',
    'abcGridSection',
    metadata.sections.map((s, i) => [
      String(i),
      `${fmt(sectionStats[i].sumAP / sectionStats[i].count)} mm · section ${i + 1}`,
    ]),
  );
  const sectionSlider = el('input');
  sectionSlider.type = 'range';
  sectionSlider.min = '0';
  sectionSlider.max = String(metadata.sections.length - 1);
  sectionSlider.step = '1';
  sectionSlider.setAttribute('aria-label', 'Recorded coronal section');
  section.parentElement.append(sectionSlider);
  const metric = select('Measurement', 'abcGridMetric', Object.entries(labels));
  const scale = select('Color scale', 'abcGridScale', [
    ['z', 'Gene-specific Z-score'],
    ['raw', 'Measured grid value'],
  ]);
  const size = select('Square side length', 'abcGridSize', [
    ['0.2', '200 µm'],
    ['0.1', '100 µm'],
    ['0.5', '500 µm'],
    ['1', '1 mm'],
  ]);
  function number(label, id, value, min, step) {
    const l = el('label', label),
      s = el('input'),
      w = el('div');
    s.type = 'number';
    s.id = id;
    s.value = value;
    s.min = min;
    s.step = step;
    l.htmlFor = id;
    w.append(l, s);
    controls.append(w);
    return s;
  }
  const threshold = number(
    'RNA threshold · strictly greater than',
    'abcGridThreshold',
    '0',
    '0',
    '0.1',
  );
  const thresholdHelp = el(
    'p',
    '0 means any positive recorded signal. This is a display cutoff, not a validated biological expression threshold.',
    'abc-grid-small',
  );
  threshold.parentElement.append(thresholdHelp);
  const minimum = number('Minimum measured cells per square', 'abcGridMinimum', '10', '1', '1');
  const outlines = el('input');
  outlines.type = 'checkbox';
  outlines.checked = true;
  const outlineLabel = el('label', ' Show CCF region outlines');
  outlineLabel.prepend(outlines);
  const advanced = el('details', undefined, 'abc-grid-advanced');
  const settings = el('div', undefined, 'abc-grid-controls');
  settings.append(size.parentElement, threshold.parentElement, minimum.parentElement, outlineLabel);
  advanced.append(el('summary', 'Grid size and detection settings'), settings);
  const filterText = el('p', undefined, 'abc-grid-small');
  const referenceNote = el(
    'p',
    'Reference: this gene’s eligible squares across all sampled sections, using the current region and cell-type filters. Moving between sections keeps the reference fixed. Changing the gene, filters or grid settings recalculates it.',
    'abc-grid-small',
  );
  const source = el('a', 'Allen dataset and sampling');
  source.href = metadata.source_url;
  source.target = '_blank';
  source.rel = 'noreferrer';
  sidebar.append(back, title, controls, advanced, filterText, referenceNote, source);
  const status = el('p');
  status.setAttribute('role', 'status');
  const caption = el('p', undefined, 'abc-grid-caption');
  const charts = el('div', undefined, 'abc-grid-charts');
  const figure = el('figure');
  const heat = el('canvas');
  heat.width = 1200;
  heat.height = 850;
  heat.setAttribute('role', 'img');
  const legend = el('div', undefined, 'abc-grid-legend');
  const legendTitle = el('div'),
    colorbar = el('div', undefined, 'abc-grid-colorbar'),
    ticks = el('div', undefined, 'abc-grid-ticks');
  legend.append(legendTitle, colorbar, ticks);
  figure.append(legend, heat);
  charts.append(figure);
  const coverageNote = el(
    'p',
    'Only source-covered tissue is colored. The gray opposite hemisphere is reference anatomy, not zero expression.',
    'abc-grid-small',
  );
  const picked = el('p', 'Click a square to read its regions and measurements.', 'abc-grid-picked');
  picked.setAttribute('aria-live', 'polite');
  const baseline = el('p', undefined, 'abc-grid-small');
  const anatomyCaption = el(
    'p',
    'Gray anatomy and white outlines: Allen CCF reference at this section’s mean AP position. Registered tissue sections can be warped; outlines provide context, not a new registration of the tissue. Clicked region names come from the observed cells’ source annotations.',
    'abc-grid-small',
  );
  const coverage = el('p', undefined, 'abc-grid-small');
  const download = el('button', 'Download grid values (CSV)');
  download.type = 'button';
  const details = el('details');
  details.append(
    el('summary', 'Definitions and limits'),
    el(
      'p',
      'Mean RNA averages the supplied log2-normalized values, including zeros; it is not a molecule count. Fraction divides cells strictly above the chosen RNA threshold by measured cells in a square. Density divides that above-threshold count by full projected square area; tissue-edge squares are not area corrected, and density also depends on how many cells were sampled.',
    ),
    el(
      'p',
      'Z = (reference value − mean) / sample SD, using equally weighted eligible section-squares across all sampled sections and SD with n−1 denominator. A square at the same ML/DV coordinates in two sections is two observations. Sections with more eligible squares contribute more observations. The baseline is gene-specific and is not a healthy-control population. For mean RNA and fraction, the reference uses those values directly. For density, it uses ln(1 + density) to reduce the influence of highly dense squares. Raw density remains available and is exported separately. Z-scores are descriptive, not significance tests.',
    ),
    el(
      'p',
      'Unobserved and low-count squares stay missing. No interpolation or mirroring. The reference is a 2D CCF projection. The paper reports 10 µm (0.01 mm) tissue thickness, sampled at 200 µm intervals for this animal. Thickness is not section spacing. Multiplying warped CCF area by native thickness does not verify native sampled volume; cells/mm³ also needs the native-area/registration-volume mapping. This prototype therefore reports projected mm², not inferred native mm³.',
    ),
    el(
      'p',
      'Source: Zhuang-ABCA-2, one adult wild-type mouse. Allen removed cells across the unregistered hemisphere’s midline; anterior/posterior sections without 3D CCF registration are not in this registered viewer. Coverage gaps do not mean the gene is absent.',
    ),
  );
  const paper = el('a', 'Zhang et al. (2023) · tissue preparation and registration');
  paper.href = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10719103/';
  paper.target = '_blank';
  paper.rel = 'noreferrer';
  details.append(paper);
  main.append(
    status,
    caption,
    coverageNote,
    charts,
    picked,
    anatomyCaption,
    coverage,
    baseline,
    download,
    details,
  );
  host.append(sidebar, main);
  document.getElementById('mouseAtlas').append(host);
  let context = null,
    result = null,
    rect = null,
    regionCounts = null,
    timer,
    reference = null,
    referenceIndex = null,
    geneReference = null,
    geneReferenceKey = null,
    gridSection = null;
  const byValue = new Map(regions.map((r) => [r.value, r]));
  const button = el('button', 'Expression grid');
  button.type = 'button';
  button.id = 'abcGridOpen';
  button.hidden = true;
  button.disabled = true;
  function close() {
    host.hidden = true;
    button.focus();
  }
  back.onclick = close;
  host.onkeydown = (e) => {
    if (e.key === 'Escape') close();
  };
  function chooseSection(index, syncSlice = true) {
    if (!Number.isInteger(index) || index < 0 || index >= metadata.sections.length) return;
    const changed = gridSection !== index;
    gridSection = index;
    if (changed && syncSlice) onSection(index);
    render();
  }
  button.onclick = () => {
    host.hidden = false;
    // The grid has its own section selection. Never narrow the 3D cell filter.
    let index = context?.section ?? gridSection;
    if (index === null) {
      const counts = new Map();
      for (const i of context.referenceIndices)
        counts.set(points.sections[i], (counts.get(points.sections[i]) || 0) + 1);
      index = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    }
    chooseSection(index);
    back.focus();
  };
  gene.onchange = () => onGene(gene.value);
  section.onchange = () => chooseSection(Number(section.value));
  sectionSlider.oninput = () => chooseSection(Number(sectionSlider.value));
  for (const s of [metric, scale, size, threshold, minimum, outlines]) s.onchange = () => render();
  function paint(v, min, max, z) {
    if (v === null) return '#393939';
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
  function setup() {
    const g = heat.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, heat.width, heat.height);
    g.font = '22px Arial';
    return g;
  }
  function clear(message) {
    result = null;
    rect = null;
    setup();
    status.textContent = message;
    caption.textContent = '';
    baseline.textContent = '';
    coverage.textContent = '';
    picked.textContent = '';
    legend.hidden = true;
    download.disabled = true;
  }
  function render() {
    clearTimeout(timer);
    if (host.hidden || !context) return;
    if (!gene.options.length)
      for (const item of genes()) {
        const o = el('option', item.symbol);
        o.value = item.symbol;
        gene.append(o);
      }
    gene.value = context.gene;
    const min = Number(minimum.value),
      th = Number(threshold.value);
    if (!Number.isInteger(min) || min < 1 || !Number.isFinite(th) || th < 0)
      return clear('Enter a positive whole-number minimum and a non-negative RNA threshold.');
    if (!context.values) return clear(`Loading ${context.gene} measured RNA…`);
    if (gridSection === null)
      return clear('Select one recorded section. Sections are never pooled.');
    section.value = sectionSlider.value = String(gridSection);
    const stat = sectionStats[gridSection],
      ap = stat.sumAP / stat.count;
    result = sectionGrid({
      points,
      values: context.values,
      indices: context.referenceIndices,
      section: gridSection,
      step: Number(size.value),
      minCells: min,
      threshold: th,
      metric: metric.value,
    });
    const referenceKey = [
      context.gene,
      context.referenceKey,
      metric.value,
      size.value,
      minimum.value,
      threshold.value,
    ].join('|');
    if (geneReferenceKey !== referenceKey) {
      geneReference = geneGridReference({
        points,
        values: context.values,
        indices: context.referenceIndices,
        step: Number(size.value),
        minCells: min,
        threshold: th,
        metric: metric.value,
      });
      geneReferenceKey = referenceKey;
    }
    applyGridReference(result, geneReference);
    regionCounts = gridRegionCounts(points, context.referenceIndices, gridSection, result.step);
    if (referenceIndex !== gridSection) {
      reference = sectionAnatomy({
        template,
        ...anatomy,
        frame: metadata.coordinate_frame.ras_affine_from_ccf_mm,
        ap,
      });
      referenceIndex = gridSection;
    }
    const z = scale.value === 'z',
      field = z ? 'z' : 'value',
      data = result.bins.map((b) => b[field]).filter(Number.isFinite);
    const low = z ? -3 : 0,
      high = z ? 3 : Math.max(...data, metric.value === 'fraction' ? 1 : 0.001);
    legend.hidden = false;
    colorbar.style.background = z
      ? 'linear-gradient(to right,rgb(69,117,180),rgb(238,238,238),rgb(210,55,45))'
      : 'linear-gradient(to right,rgb(20,35,50),rgb(38,145,153),rgb(255,221,125))';
    legendTitle.textContent = z
      ? 'SDs from this gene’s sampled-section mean' +
        (metric.value === 'density' ? ' · ln(1 + density)' : '')
      : labels[metric.value];
    ticks.replaceChildren(
      ...(z ? ['−3', '0', '+3'] : [fmt(low), fmt((low + high) / 2), fmt(high)]).map((t) =>
        el('span', t),
      ),
    );
    title.textContent = `${context.gene} · expression grid`;
    status.textContent = `Coronal · AP ${fmt(ap)} mm (CCF origin) · ${fmt(result.cells)} measured cells · ${result.eligible} eligible squares`;
    filterText.textContent = `${context.region} · ${context.cellType}. Change region/type filters in the 3D view; the same filters apply here.`;
    threshold.parentElement.hidden = metric.value === 'mean';
    const um = fmt(result.step * 1000);
    const object =
      metric.value === 'mean'
        ? `average ${context.gene} log-normalized RNA`
        : metric.value === 'fraction'
          ? `fraction of cells with ${context.gene} RNA > ${fmt(th)}`
          : `cells with ${context.gene} RNA > ${fmt(th)} per projected mm²`;
    caption.textContent = `Each square is ${um} × ${um} µm of one coronal section. ${z ? `Red means higher ${object} than this gene’s average across sampled sections; blue means lower. White is near average. Gray means insufficient observations. Colors stop at ±3 SD; exact scores remain in the CSV.` : `Brighter squares have higher ${object}. Gray means insufficient observations.`}`;
    baseline.textContent = `Reference: ${result.referenceCount} eligible squares across ${result.referenceSections} sampled sections, ≥${min} measured cells each; ${context.gene}, current region/type filters. Mean ${fmt(result.mean)}; sample SD ${fmt(result.sd)} · ${result.referenceTransform === 'none' ? labels[metric.value] : result.referenceTransform}.${z && !(result.sd > 0) ? ' Z-score unavailable: at least two squares and nonzero variation are required.' : ''}`;
    coverage.textContent = `Recorded source: ${metadata.sections[gridSection]}. Registered cells span AP ${fmt(stat.minAP)}–${fmt(stat.maxAP)} mm. Only source-covered tissue is colored; unobserved anatomy remains gray. No hemisphere is mirrored or filled.`;
    picked.textContent = 'Click a square to read its regions and measurements.';
    const g = setup(),
      left = 110,
      top = 65;
    const x0 = Math.min(reference.ml0, ...result.bins.map((b) => b.col * result.step)),
      x1 = Math.max(reference.ml1, ...result.bins.map((b) => (b.col + 1) * result.step));
    const y0 = Math.min(reference.dv0, ...result.bins.map((b) => b.row * result.step)),
      y1 = Math.max(reference.dv1, ...result.bins.map((b) => (b.row + 1) * result.step));
    const unit = Math.min(980 / (x1 - x0), 640 / (y1 - y0));
    const X = (x) => left + (x - x0) * unit,
      Y = (y) => top + (y - y0) * unit;
    rect = {
      left,
      top,
      x0,
      y0,
      unit,
      map: new Map(result.bins.map((b) => [`${b.col},${b.row}`, b])),
    };
    const ref = document.createElement('canvas');
    ref.width = reference.width;
    ref.height = reference.height;
    const rg = ref.getContext('2d'),
      im = rg.createImageData(ref.width, ref.height);
    for (let i = 0; i < reference.ids.length; i++) {
      const v = reference.ids[i] ? Math.max(22, reference.intensities[i] * 0.55) : 0;
      im.data.set([v, v, v, 255], i * 4);
    }
    rg.putImageData(im, 0, 0);
    g.drawImage(
      ref,
      X(reference.ml0),
      Y(reference.dv0),
      (reference.ml1 - reference.ml0) * unit,
      (reference.dv1 - reference.dv0) * unit,
    );
    for (const b of result.bins) {
      g.fillStyle = paint(b[field], low, high, z);
      g.fillRect(
        X(b.col * result.step),
        Y(b.row * result.step),
        result.step * unit - 0.6,
        result.step * unit - 0.6,
      );
    }
    if (outlines.checked) {
      g.fillStyle = 'rgba(255,255,255,.5)';
      const dx = (reference.ml1 - reference.ml0) / reference.width,
        dy = (reference.dv1 - reference.dv0) / reference.height;
      for (let y = 0; y < reference.height - 1; y++)
        for (let x = 0; x < reference.width - 1; x++) {
          const i = y * reference.width + x,
            id = reference.ids[i];
          if (id && (reference.ids[i + 1] !== id || reference.ids[i + reference.width] !== id))
            g.fillRect(
              X(reference.ml0 + x * dx),
              Y(reference.dv0 + y * dy),
              Math.max(1, dx * unit),
              Math.max(1, dy * unit),
            );
        }
    }
    g.fillStyle = '#eee';
    g.font = '23px Arial';
    g.fillText('Dorsal (superior)', left, 35);
    g.fillText('Ventral (inferior)', left, top + (y1 - y0) * unit + 65);
    g.fillText('Left hemisphere', left, top + (y1 - y0) * unit + 100);
    g.textAlign = 'right';
    g.fillText('Right hemisphere', left + (x1 - x0) * unit, top + (y1 - y0) * unit + 100);
    g.textAlign = 'left';
    // CCF ML increases left to right. The midsagittal plane is RAS x = 0.
    const frame = metadata.coordinate_frame.ras_affine_from_ccf_mm,
      mid = -frame[0][3] / frame[0][2];
    g.strokeStyle = '#aaa';
    g.setLineDash([5, 6]);
    g.beginPath();
    g.moveTo(X(mid), top);
    g.lineTo(X(mid), top + (y1 - y0) * unit);
    g.stroke();
    g.setLineDash([]);
    g.font = '18px Arial';
    g.fillText('Medial / midline', X(mid) + 8, top + 22);
    for (let t = 0; t <= 4; t++) {
      g.fillText(
        fmt(x0 + ((x1 - x0) * t) / 4),
        left + ((x1 - x0) * unit * t) / 4 - 10,
        top + (y1 - y0) * unit + 28,
      );
      g.fillText(fmt(y0 + ((y1 - y0) * t) / 4), 25, top + ((y1 - y0) * unit * t) / 4);
    }
    g.fillText('CCF ML (mm)', left + ((x1 - x0) * unit) / 2 - 50, top + (y1 - y0) * unit + 50);
    g.fillText('DV (mm)', 8, top - 25);
    heat.setAttribute(
      'aria-label',
      `${context.gene}, coronal AP ${fmt(ap)} mm; ${labels[metric.value]}, ${z ? 'Z-score' : 'raw values'}, with CCF anatomy outlines. Dorsal above, ventral below, left hemisphere on left.`,
    );
    download.disabled = !result.bins.length;
  }
  function inspect(event) {
    if (!rect || !result) return;
    const r = heat.getBoundingClientRect(),
      x = ((event.clientX - r.left) * heat.width) / r.width,
      y = ((event.clientY - r.top) * heat.height) / r.height;
    const col = Math.floor((rect.x0 + (x - rect.left) / rect.unit) / result.step),
      row = Math.floor((rect.y0 + (y - rect.top) / rect.unit) / result.step);
    const b = rect.map.get(`${col},${row}`);
    const counts = regionCounts.get(`${col},${row}`);
    const names = counts
      ? [...counts]
          .sort((a, b) => b[1] - a[1])
          .map(([id, n]) => `${byValue.get(id)?.name || 'Unmapped'} (${n} cells)`)
          .join('; ')
      : '';
    picked.textContent = b
      ? `${names}. Square ML ${fmt(col * result.step)}–${fmt((col + 1) * result.step)} mm, DV ${fmt(row * result.step)}–${fmt((row + 1) * result.step)} mm: ${b.n} measured cells; ${b.positive} above ${result.threshold}; fraction ${fmt(b.fraction)}; mean RNA ${fmt(b.mean)}; density ${fmt(b.density)} cells/projected mm²; Z ${fmt(b.z)}${b.value === null ? ' · below minimum count' : ''}.`
      : 'No observed cells in this square (missing, not zero).';
  }
  heat.onclick = inspect;
  download.onclick = () => {
    if (!result) return;
    const rows = [
      [
        'dataset',
        'gene',
        'source_section',
        'ap_mean_ccf_mm',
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
        'reference_value',
        'z_score',
        'reference_mean',
        'reference_sample_sd',
        'reference_square_count',
        'reference_transform',
        'reference_scope',
        'source_region_counts',
      ],
    ];
    const stat = sectionStats[result.section];
    for (const b of result.bins)
      rows.push([
        metadata.dataset,
        context.gene,
        metadata.sections[result.section],
        stat.sumAP / stat.count,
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
        b.referenceValue,
        b.z,
        result.mean,
        result.sd,
        result.referenceCount,
        result.referenceTransform,
        'all_sampled_sections_same_gene_and_filters',
        JSON.stringify([...(regionCounts.get(`${b.col},${b.row}`) || [])]),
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
    setSection(index) {
      if (gridSection !== index) chooseSection(index, false);
    },
    get isOpen() {
      return !host.hidden;
    },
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
