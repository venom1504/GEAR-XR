import { createCubeViewer } from './abc-grid-3d.js?v=grid-9';
import { coronalLevels, drawCoronal } from './abc-grid-series.js?v=grid-9';
import { sectionGrid, geneGridReference, applyGridReference } from './abc-grid-utils.js?v=grid-9';
import { sectionAnatomy } from './abc-grid-anatomy.js?v=volume-5';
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
  onAP,
}) {
  const host = el('section', undefined, 'abc-grid-workspace');
  host.hidden = true;
  host.setAttribute('aria-label', 'ABC expression grid analysis');
  const sidebar = el('div', undefined, 'abc-grid-sidebar');
  const main = el('div', undefined, 'abc-grid-main');
  const back = el('button', 'Back to ABC cells');
  back.type = 'button';
  let spatial3D = true;
  const switcher = el('div', undefined, 'abc-grid-switch');
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', 'Expression grid view');
  const gridLink = el('button', '3D grid'),
    mapLink = el('button', '2D heatmaps');
  gridLink.id = 'abcGridVolume';
  mapLink.id = 'abcGridMaps';
  gridLink.type = mapLink.type = 'button';
  switcher.append(gridLink, mapLink);
  let mapSample = 'volume';
  function changeView(volume) {
    if (spatial3D !== volume) {
      if (volume) mapSample = geometry.value;
      spatial3D = volume;
      geometry.value = volume ? 'volume' : mapSample;
      render();
    }
    main.scrollIntoView({ block: 'start' });
  }
  gridLink.onclick = () => changeView(true);
  mapLink.onclick = () => changeView(false);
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
    'Coronal location · AP (CCF mm)',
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
  const geometry = select('Sample by', 'abcGridSample', [
    ['volume', 'Coronal slab · mm³'],
    ['section', 'Recorded section · mm²'],
  ]);
  const slabWrap = el('div'),
    slabLabel = el('label', 'Coronal position · AP (CCF mm)'),
    slabSlider = el('input');
  slabSlider.type = 'range';
  slabSlider.id = 'abcGridSlab';
  slabSlider.step = '1';
  slabLabel.htmlFor = slabSlider.id;
  slabWrap.append(slabLabel, slabSlider);
  controls.append(slabWrap);
  const metric = select('Measurement', 'abcGridMetric', Object.entries(labels));
  metric.value = 'density';
  const scale = select('Color scale', 'abcGridScale', [
    ['z', 'Gene-specific Z-score'],
    ['raw', 'Measured grid value'],
  ]);
  scale.value = 'z';
  const size = select('Grid spacing', 'abcGridSize', [
    ['0.2', '0.2 mm (200 µm)'],
    ['0.1', '0.1 mm (100 µm)'],
    ['0.5', '0.5 mm (500 µm)'],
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
  const minimum = number('Minimum measured cells per grid bin', 'abcGridMinimum', '10', '1', '1');
  const outlines = el('input');
  outlines.type = 'checkbox';
  outlines.checked = true;
  const outlineLabel = el('label', ' Show CCF region outlines');
  outlineLabel.prepend(outlines);
  const advanced = el('details', undefined, 'abc-grid-advanced');
  const settings = el('div', undefined, 'abc-grid-controls');
  settings.append(
    geometry.parentElement,
    size.parentElement,
    threshold.parentElement,
    minimum.parentElement,
    outlineLabel,
  );
  advanced.append(el('summary', 'Sampling and grid settings'), settings);
  const filterText = el('p', undefined, 'abc-grid-small');
  const referenceNote = el(
    'p',
    'Measured values show the selected quantity in its own units. Z-scores show how far each value is above or below this gene’s average across all sampled levels, in standard deviations.',
    'abc-grid-small',
  );
  scale.parentElement.append(referenceNote);
  const source = el('a', 'Allen dataset and sampling');
  source.href = metadata.source_url;
  source.target = '_blank';
  source.rel = 'noreferrer';
  const jumps = el('div', undefined, 'abc-grid-jumps');
  jumps.append(back);
  sidebar.append(jumps, title, controls, advanced, filterText, source);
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
  const key = el('div', undefined, 'abc-coverage-key');
  const gray = el('span', 'Gray · no matching cells');
  const sparse = el('span');
  key.append(gray, sparse);
  legend.append(key);
  const cubeViewer = createCubeViewer({
    template,
    frame: metadata.coordinate_frame.ras_affine_from_ccf_mm,
    onPick: inspectCube,
  });
  const series = el('div', undefined, 'abc-series');
  const levels = el('div', undefined, 'abc-levels');
  const heading = el('div');
  series.append(heading, levels);
  figure.append(legend, series, heat, cubeViewer.host);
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
      'Mean RNA averages the supplied log2-normalized values, including zeros; it is not a molecule count. Fraction divides cells strictly above the chosen RNA threshold by measured cells in a square. 2D density divides that above-threshold count by full projected square area; 3D density divides it by full CCF cube volume; tissue-edge squares are not area corrected, and density also depends on how many cells were sampled.',
    ),
    el(
      'p',
      'Z = (reference value − mean) / sample SD, using equally weighted eligible section-squares across all sampled sections and SD with n−1 denominator. For sections, a square at the same ML/DV coordinates in two sections is two observations. For slabs, every cell belongs to one AP/DV/ML cube; source sections can contribute to the same cube. The reference uses all eligible observed cubes. Sections with more eligible squares contribute more observations. The baseline is gene-specific and is not a healthy-control population. For mean RNA and fraction, the reference uses those values directly. For either area or volume density, it uses ln(1 + density) to reduce the influence of highly dense squares. Raw density remains available and is exported separately. Z-scores are descriptive, not significance tests.',
    ),
    el(
      'p',
      'Unobserved and low-count squares stay missing. No interpolation or mirroring. The 2D reference is a CCF projection; the slab reference is a CCF cube grid. The paper reports 10 µm (0.01 mm) tissue thickness, sampled at 200 µm intervals for this animal. Thickness is not section spacing. Multiplying warped CCF area by native thickness does not verify native sampled volume; cells/mm³ also needs the native-area/registration-volume mapping. The recorded section mode reports projected mm². The slab mode counts recorded cell centers inside CCF cubes and divides by cube volume. It reports sampled cells/CCF mm³, not native tissue density or a sampling-corrected cell census. Unobserved cubes are missing, not zero; no gaps are interpolated.',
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
  const kim = el('a', 'Kim et al. (2017), Fig. 2A');
  kim.href = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5870827/#F2';
  kim.target = '_blank';
  kim.rel = 'noreferrer';
  details.append(paper, el('p', 'Coronal layout adapted from '));
  details.lastChild.append(
    kim,
    '. These maps use Zhuang MERFISH RNA and the grid settings above. Kim et al. counted labeled interneurons in 100 µm diameter spheres.',
  );

  const viewHeader = el('div', undefined, 'abc-grid-view-header');
  viewHeader.append(switcher, status);
  main.append(
    viewHeader,
    caption,
    charts,
    picked,
    coverageNote,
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
    timer,
    reference = null,
    referenceIndex = null,
    geneReference = null,
    geneReferenceKey = null,
    gridSection = null,
    volumeAP = null;
  const byValue = new Map(regions.map((r) => [r.value, r]));
  const button = el('button', 'Expression grid');
  button.type = 'button';
  button.id = 'abcGridOpen';
  button.hidden = true;
  button.disabled = true;
  function resetLocation() {
    gridSection = null;
    volumeAP = null;
    host.scrollTop = 0;
  }
  function close() {
    host.hidden = true;
    cubeViewer.show(false);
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
    volumeAP = sectionStats[index].sumAP / sectionStats[index].count;
    if (changed && syncSlice && !spatial3D) onSection(index);
    render();
  }
  button.onclick = () => {
    host.hidden = false;
    spatial3D = true;
    geometry.value = 'volume';
    host.scrollTop = 0;
    // The grid has its own section selection. Never narrow the 3D cell filter.
    let index = context?.section ?? gridSection;
    if (index === null) {
      const counts = new Map();
      for (const i of context.referenceIndices)
        counts.set(points.sections[i], (counts.get(points.sections[i]) || 0) + 1);
      index = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    }
    if (geometry.value === 'volume' && context.section === null && volumeAP !== null)
      chooseSlab(volumeAP);
    else chooseSection(index);
    back.focus();
  };
  slabSlider.oninput = () => chooseSlab((Number(slabSlider.value) + 0.5) * Number(size.value));
  function chooseSlab(ap) {
    volumeAP = ap;
    if (!spatial3D) onAP?.(ap);
    render();
  }
  gene.onchange = () => onGene(gene.value);
  section.onchange = () => chooseSection(Number(section.value));
  sectionSlider.oninput = () => chooseSection(Number(sectionSlider.value));
  for (const s of [metric, scale, size, threshold, minimum, outlines]) s.onchange = () => render();
  geometry.onchange = () => {
    if (geometry.value === 'section') {
      const distance = (stat) => Math.abs(stat.sumAP / stat.count - volumeAP);
      chooseSection(
        sectionStats.reduce(
          (best, stat, i) => (distance(stat) < distance(sectionStats[best]) ? i : best),
          0,
        ),
      );
    } else chooseSlab(sectionStats[gridSection].sumAP / sectionStats[gridSection].count);
  };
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
          [44, 43, 132],
          [141, 37, 117],
          [255, 64, 36],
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
    cubeViewer.show(false);
    heat.hidden = true;
    setup();
    status.textContent = message;
    caption.textContent = '';
    coverageNote.textContent = '';
    baseline.textContent = '';
    coverage.textContent = '';
    picked.textContent = '';
    legend.hidden = series.hidden = true;
    anatomyCaption.textContent = '';
    download.disabled = true;
  }
  function render() {
    clearTimeout(timer);
    if (host.hidden || !context) return;
    gridLink.setAttribute('aria-pressed', String(spatial3D));
    mapLink.setAttribute('aria-pressed', String(!spatial3D));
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
      volumeMode = geometry.value === 'volume',
      selectedAP = volumeAP ?? stat.sumAP / stat.count,
      apBin = volumeMode ? Math.floor(selectedAP / Number(size.value)) : null,
      ap = volumeMode ? (apBin + 0.5) * Number(size.value) : selectedAP,
      densityUnit = volumeMode ? 'sampled cells/CCF mm³' : 'cells/projected mm²',
      binName = volumeMode ? 'cubes' : 'squares';

    geometry.parentElement.hidden = spatial3D;
    key.hidden = spatial3D;
    heat.hidden = spatial3D;
    if (!spatial3D) cubeViewer.show(false);
    section.parentElement.hidden = volumeMode;
    slabWrap.hidden = spatial3D || !volumeMode;
    slabLabel.textContent = 'Coronal position · AP ' + fmt(ap) + ' mm';
    slabSlider.min = String(
      Math.floor(Math.min(...sectionStats.map((s) => s.minAP)) / Number(size.value)),
    );
    slabSlider.max = String(
      Math.floor(Math.max(...sectionStats.map((s) => s.maxAP)) / Number(size.value)),
    );
    slabSlider.value = String(apBin ?? 0);
    metric.querySelector('option[value="density"]').textContent = volumeMode
      ? 'Density · sampled cells/CCF mm³'
      : labels.density;
    result = sectionGrid({
      points,
      values: context.values,
      indices: context.referenceIndices,
      section: gridSection,
      gridMode: geometry.value,
      apBin,
      step: Number(size.value),
      minCells: min,
      threshold: th,
      metric: metric.value,
    });
    const referenceKey = [
      context.gene,
      context.referenceKey,
      geometry.value,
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
        gridMode: geometry.value,
        step: Number(size.value),
        minCells: min,
        threshold: th,
        metric: metric.value,
      });
      geneReferenceKey = referenceKey;
    }
    applyGridReference(result, geneReference);
    if (spatial3D) {
      result.bins = geneReference.bins;
      result.cells = geneReference.cells;
      result.eligible = geneReference.count;
      result.apBin = null;
    }
    if (referenceIndex !== `${geometry.value}|${ap}`) {
      reference = sectionAnatomy({
        template,
        ...anatomy,
        frame: metadata.coordinate_frame.ras_affine_from_ccf_mm,
        ap,
      });
      referenceIndex = `${geometry.value}|${ap}`;
    }
    const z = scale.value === 'z',
      field = z ? 'z' : 'value';
    const low = z ? -3 : 0,
      high = z ? 3 : Math.max(result.referenceMax || 0, metric.value === 'fraction' ? 1 : 0.001);
    legend.hidden = false;
    colorbar.style.background = z
      ? 'linear-gradient(to right,rgb(69,117,180),rgb(238,238,238),rgb(210,55,45))'
      : 'linear-gradient(to right,rgb(44,43,132),rgb(141,37,117),rgb(255,64,36))';
    legendTitle.textContent = z
      ? 'SDs from this gene’s sampled-grid mean' +
        (metric.value === 'density' ? ' · ln(1 + density)' : '')
      : metric.value === 'density'
        ? densityUnit
        : labels[metric.value];
    legendTitle.textContent = context.gene + ' · ' + legendTitle.textContent;
    ticks.replaceChildren(
      ...(z ? ['−3', '0', '+3'] : [fmt(low), fmt((low + high) / 2), fmt(high)]).map((t) =>
        el('span', t),
      ),
    );
    title.textContent = `${context.gene} · expression grid`;
    status.textContent = `${volumeMode ? 'Coronal slab · AP ' + fmt(apBin * result.step) + '–' + fmt((apBin + 1) * result.step) : 'Coronal section · AP ' + fmt(ap)} mm (CCF origin) · ${fmt(result.cells)} measured cells · ${result.eligible} eligible squares`;
    filterText.textContent = `${context.region} · ${context.cellType}. Change region/type filters in the 3D view; the same filters apply here.`;
    threshold.parentElement.hidden = metric.value === 'mean';
    const um = fmt(result.step * 1000);
    const object =
      metric.value === 'mean'
        ? `average ${context.gene} log-normalized RNA`
        : metric.value === 'fraction'
          ? `fraction of cells with ${context.gene} RNA > ${fmt(th)}`
          : `cells with ${context.gene} RNA > ${fmt(th)} per ${volumeMode ? 'CCF mm³' : 'projected mm²'}`;
    const noScore = z && !(result.sd > 0);
    gray.textContent = noScore ? 'Gray · no score available' : 'Gray · no matching cells';
    sparse.textContent = 'Hatched · fewer than ' + min + ' cells';
    sparse.hidden = min === 1;
    caption.textContent = noScore
      ? 'Z-scores need at least two eligible squares with different values. Choose measured grid value to see available data.'
      : !result.eligible
        ? 'No squares meet your filters here. Try another position or lower the minimum cell count.'
        : (volumeMode ? um + ' µm thick slab · ' : '') +
          um +
          ' × ' +
          um +
          ' µm squares · ' +
          object +
          '. ' +
          (z
            ? 'Blue is below average, white near average and red above average.'
            : 'Blue shows lower values and red higher values.');
    coverageNote.textContent =
      'Gray shows reference anatomy without matching measurements. This dataset covers mainly one hemisphere. Gaps and filters can also leave areas gray. A measured zero still gets a color.';
    baseline.textContent = `Reference: ${result.referenceCount} eligible ${binName} across ${result.referenceSections} sampled sections, ≥${min} measured cells each; ${context.gene}, current region/type filters. Mean ${fmt(result.mean)}; sample SD ${fmt(result.sd)} · ${result.referenceTransform === 'none' ? (metric.value === 'density' ? densityUnit : labels[metric.value]) : result.referenceTransform}.${z && !(result.sd > 0) ? ' Z-score unavailable: at least two squares and nonzero variation are required.' : ''}`;
    coverage.textContent = volumeMode
      ? 'The slab includes only registered cells within its depth. Tissue between sections was not continuously sampled.'
      : metadata.sections[gridSection] +
        ' · registered AP ' +
        fmt(stat.minAP) +
        '–' +
        fmt(stat.maxAP) +
        ' mm.';
    picked.textContent =
      'Click a square to inspect its source regions, measured value and Z-score.';
    series.hidden = false;
    const planes = coronalLevels(geneReference.bins, (layer) =>
      volumeMode
        ? (layer + 0.5) * result.step
        : sectionStats[layer].sumAP / sectionStats[layer].count,
    );
    heading.textContent = planes.length
      ? 'Anterior → posterior (mm)'
      : 'No bins meet the minimum cell count.';
    levels.replaceChildren();
    for (const plane of planes) {
      const tile = el('button');
      tile.type = 'button';
      const preview = el('canvas');
      const ref = sectionAnatomy({
        template,
        ...anatomy,
        frame: metadata.coordinate_frame.ras_affine_from_ccf_mm,
        ap: plane.ap,
      });
      drawCoronal(
        preview,
        ref,
        plane.bins,
        result.step,
        (b) => paint(b[field], low, high, z),
        outlines.checked,
      );
      tile.append(preview, el('span', 'AP ' + fmt(plane.ap)));
      tile.setAttribute('aria-label', 'Enlarge coronal map at AP ' + fmt(plane.ap) + ' mm');
      if (!spatial3D && plane.layer === (volumeMode ? apBin : gridSection))
        tile.setAttribute('aria-current', 'true');
      tile.onclick = () => {
        spatial3D = false;
        if (volumeMode) chooseSlab(plane.ap);
        else chooseSection(plane.layer);
        heat.tabIndex = -1;
        heat.focus({ preventScroll: true });
        heat.scrollIntoView({ block: 'nearest' });
      };
      levels.append(tile);
    }
    if (spatial3D) {
      rect = null;
      status.textContent =
        context.gene +
        ' · ' +
        fmt(result.eligible) +
        ' eligible cubes across ' +
        result.referenceSections +
        ' sections · ' +
        fmt(result.cells) +
        ' measured cells';
      if (!noScore)
        caption.textContent =
          um + ' µm cubes · ' + object + '. Choose a coronal preview to inspect a 2D heatmap.';
      coverageNote.textContent =
        'The gray outline shows reference anatomy. Only sampled cubes meeting the minimum cell count are shown.';
      anatomyCaption.textContent = '';
      picked.textContent = 'Click a cube to inspect its regions and measurements.';
      cubeViewer.update({
        sourceBins: result.bins,
        step: result.step,
        field,
        color: (b) => paint(b[field], low, high, z),
        key: referenceKey + '|' + field,
      });
      download.disabled = !result.bins.length;
      return;
    }
    anatomyCaption.textContent = outlines.checked
      ? 'White outlines show Allen reference regions. Region names come from the recorded cells.'
      : '';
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
    const hatch = el('canvas');
    hatch.width = hatch.height = 8;
    const h = hatch.getContext('2d');
    h.fillStyle = '#242424';
    h.fillRect(0, 0, 8, 8);
    h.fillStyle = '#989898';
    for (let i = 0; i < 8; i++) h.fillRect(i, 7 - i, 1, 1);
    const pattern = g.createPattern(hatch, 'repeat');
    for (const b of result.bins) {
      g.fillStyle = b.value === null ? pattern : paint(b[field], low, high, z);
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
    // Calibrated in the same CCF millimeters as the bin geometry, not screen mm.
    const barRight = left + (x1 - x0) * unit,
      barLeft = barRight - unit;
    g.strokeStyle = '#eee';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(barLeft, 44);
    g.lineTo(barRight, 44);
    g.moveTo(barLeft, 37);
    g.lineTo(barLeft, 51);
    g.moveTo(barRight, 37);
    g.lineTo(barRight, 51);
    g.stroke();
    g.font = '20px Arial';
    g.textAlign = 'right';
    g.fillText(`1 mm · ${fmt(1 / result.step)} squares`, barRight, 25);
    g.textAlign = 'left';
    g.font = '23px Arial';
    g.lineWidth = 1;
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
      `${context.gene}, coronal AP ${fmt(ap)} mm; ${metric.value === 'density' ? densityUnit : labels[metric.value]}, ${z ? 'Z-score' : 'raw values'}${outlines.checked ? ', with CCF anatomy outlines' : ''}. Dorsal above, ventral below, left hemisphere on left.`,
    );
    download.disabled = !result.bins.length;
  }
  function inspectCube(b) {
    if (!result || !b) return;
    const names = [...b.regionCounts]
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `${byValue.get(id)?.name || id} (${n} cells)`)
      .join('; ');
    picked.textContent = `${names}. Cube AP ${fmt(b.layer * result.step)}–${fmt((b.layer + 1) * result.step)} mm; ML ${fmt(b.col * result.step)}–${fmt((b.col + 1) * result.step)} mm; DV ${fmt(b.row * result.step)}–${fmt((b.row + 1) * result.step)} mm. ${b.n} measured cells; ${b.positive} above ${result.threshold}; density ${fmt(b.density)} sampled cells/CCF mm³; mean RNA ${fmt(b.mean)}; fraction ${fmt(b.fraction)}; Z ${fmt(b.z)}. Volume ${fmt(b.volume)} mm³.`;
  }
  function inspect(event) {
    if (!rect || !result) return;
    const r = heat.getBoundingClientRect(),
      x = ((event.clientX - r.left) * heat.width) / r.width,
      y = ((event.clientY - r.top) * heat.height) / r.height;
    const col = Math.floor((rect.x0 + (x - rect.left) / rect.unit) / result.step),
      row = Math.floor((rect.y0 + (y - rect.top) / rect.unit) / result.step);
    const b = rect.map.get(`${col},${row}`);
    const volumeMode = result.gridMode === 'volume';
    const counts = b?.regionCounts;
    const names = counts
      ? [...counts]
          .sort((a, b) => b[1] - a[1])
          .map(([id, n]) => `${byValue.get(id)?.name || 'Unmapped'} (${n} cells)`)
          .join('; ')
      : '';
    if (b && b.value === null) {
      picked.textContent =
        names +
        ' · ' +
        b.n +
        ' measured cells. At least ' +
        result.minCells +
        ' are required to color this square.';
      return;
    }
    picked.textContent = b
      ? `${names}. ${volumeMode ? 'Cube AP ' + fmt(result.apBin * result.step) + '–' + fmt((result.apBin + 1) * result.step) + ' mm; ' : ''}ML ${fmt(col * result.step)}–${fmt((col + 1) * result.step)} mm, DV ${fmt(row * result.step)}–${fmt((row + 1) * result.step)} mm: ${b.n} measured cells; ${b.positive} above ${result.threshold}; fraction ${fmt(b.fraction)}; mean RNA ${fmt(b.mean)}; density ${fmt(b.density)} ${volumeMode ? 'sampled cells/CCF mm³' : 'cells/projected mm²'}; ${volumeMode ? 'volume ' + fmt(b.volume) + ' mm³; ' + b.sourceSections.size + ' source sections; ' : ''}Z ${fmt(b.z)}.`
      : 'No matching cells here. Gray anatomy has no expression value for this selection.';
  }
  heat.onclick = inspect;
  download.onclick = () => {
    if (!result) return;
    const rows = [
      [
        'dataset',
        'gene',
        'navigation_source_section',
        'navigation_ap_mean_ccf_mm',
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
        'reference_bin_count',
        'reference_transform',
        'reference_scope',
        'source_region_counts',
        'grid_dimensions',
        'ccf_ap_min_mm',
        'ccf_ap_max_mm',
        'ccf_cube_volume_mm3',
        'sampled_cells_per_ccf_mm3',
        'source_section_ids',
      ],
    ];
    const stat = sectionStats[result.section];
    for (const b of result.bins)
      rows.push([
        metadata.dataset,
        context.gene,
        result.gridMode === 'volume' ? null : metadata.sections[result.section],
        result.gridMode === 'volume' ? null : stat.sumAP / stat.count,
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
        result.gridMode === 'section' ? b.density : null,
        b.value !== null,
        b.value,
        b.referenceValue,
        b.z,
        result.mean,
        result.sd,
        result.referenceCount,
        result.referenceTransform,
        result.gridMode === 'volume'
          ? 'all_observed_ccf_cubes_same_gene_and_filters'
          : 'all_sampled_sections_same_gene_and_filters',
        JSON.stringify([...b.regionCounts]),
        result.gridMode,
        result.gridMode === 'volume' ? b.layer * result.step : null,
        result.gridMode === 'volume' ? (b.layer + 1) * result.step : null,
        b.volume,
        result.gridMode === 'volume' ? b.density : null,
        [...b.sourceSections].map((i) => metadata.sections[i]).join(';'),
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
    const location = spatial3D
      ? 'full-volume'
      : result.gridMode === 'volume'
        ? 'AP-' + (result.apBin * result.step).toFixed(2)
        : metadata.sections[result.section];
    a.download = `ABC-${context.gene}-${location}-grid.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return {
    button,
    resetLocation,
    setSection(index) {
      if (gridSection !== index) chooseSection(index, false);
    },
    get isVolume() {
      return geometry.value === 'volume';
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
      if (!active) {
        host.hidden = true;
        cubeViewer.show(false);
      }
    },
  };
}
