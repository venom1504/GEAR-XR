import { createCubeViewer } from './abc-grid-3d.js?v=stream-1';
import { coronalLevels, drawCoronal } from './abc-grid-series.js?v=progress-1';
import { gridView } from './abc-grid-utils.js?v=stream-1';
import { gridLoader } from './abc-grid-loader.js';
import { sectionAnatomy, sectionBounds } from './abc-grid-anatomy.js?v=progress-1';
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
  density: 'Density · cells/mm²',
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
  const body = el('div', undefined, 'abc-grid-body');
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
  function changeView(volume) {
    if (spatial3D !== volume) {
      spatial3D = volume;
      if (!volume) onSection(gridSection);
      render();
    }
    main.scrollTop = 0;
    // On phones the controls and chart share a scroll area below the view switch.
    if (body.clientHeight) body.scrollTop = main.offsetTop;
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
  const metric = select('Measurement', 'abcGridMetric', Object.entries(labels));
  metric.value = 'mean';
  const scale = select('Color scale', 'abcGridScale', [
    ['z', 'Gene-specific Z-score'],
    ['raw', 'Measured grid value'],
  ]);
  scale.value = 'z';
  const spacing = el('fieldset', undefined, 'abc-spacing');
  spacing.id = 'abcGridSize';
  spacing.append(el('legend', 'Grid settings'));
  const choices = el('div');
  let step = 0.05;
  for (const microns of [25, 50]) {
    const option = el('button', microns + ' µm');
    option.type = 'button';
    option.value = String(microns / 1000);
    option.setAttribute('aria-pressed', String(microns === 50));
    option.onclick = () => {
      if (step === Number(option.value)) return;
      step = Number(option.value);
      for (const item of choices.children)
        item.setAttribute('aria-pressed', String(item === option));
      main.scrollTop = 0;
      render();
    };
    choices.append(option);
  }
  spacing.append(choices);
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
  const minimum = number('Minimum measured cells per grid bin', 'abcGridMinimum', '1', '1', '1');
  const outlines = el('input');
  outlines.type = 'checkbox';
  outlines.checked = true;
  const outlineLabel = el('label', ' Show CCF region outlines');
  outlineLabel.prepend(outlines);
  const advanced = el('details', undefined, 'abc-grid-advanced');
  const settings = el('div', undefined, 'abc-grid-controls');
  settings.append(threshold.parentElement, minimum.parentElement, outlineLabel);
  advanced.append(el('summary', 'Advanced settings'), settings);
  const filterText = el('p', undefined, 'abc-grid-small');
  const referenceNote = el(
    'p',
    'Z-score shows how far a bin is from this gene’s average across all sampled sections, in standard deviations. Grids always use measured RNA.',
    'abc-grid-small',
  );
  const measuredNote = el(
    'p',
    'Measured grid value shows the selected measurement in its original units.',
    'abc-grid-small',
  );
  scale.parentElement.append(referenceNote, measuredNote);
  const source = el('a', 'Allen dataset and sampling');
  source.href = metadata.source_url;
  source.target = '_blank';
  source.rel = 'noreferrer';
  const jumps = el('div', undefined, 'abc-grid-jumps');
  jumps.append(back);
  sidebar.append(jumps, title, spacing, controls, advanced, filterText, source);
  const status = el('p');
  status.setAttribute('role', 'status');
  const caption = el('p', undefined, 'abc-grid-caption');
  const charts = el('div', undefined, 'abc-grid-charts');
  const figure = el('figure');
  const heat = el('canvas');
  heat.width = 2400;
  heat.height = 1700;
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
  const densityHelp = el('p');
  details.append(
    el('summary', 'Definitions and limits'),
    densityHelp,
    el(
      'p',
      'Mean RNA includes recorded zeros. Fraction is the share of measured cells above the RNA threshold. Cells with no measurements are never filled in.',
    ),
    el(
      'p',
      'Z-scores compare eligible bins for one gene across all sampled sections using the sample standard deviation. Each bin has equal weight. Density uses ln(1 + density) before standardization. Mean RNA and fraction use their original values.',
    ),
    el(
      'p',
      'Source: ' +
        metadata.dataset +
        ', one adult wild-type mouse. Allen removed cells across the unregistered hemisphere’s midline; anterior/posterior sections without 3D CCF registration are not in this registered viewer. Coverage gaps do not mean the gene is absent.',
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
  details.lastChild.append(kim, '. These maps use Zhuang MERFISH RNA and the grid settings above.');

  const viewHeader = el('div', undefined, 'abc-grid-view-header');
  viewHeader.append(switcher, status);
  main.append(
    el(
      'p',
      metadata.dataset +
        ' · Verified cells only · Measured RNA from cells with registered coordinates and a known brain region. No neighbor estimates.',
      'abc-grid-small abc-grid-verified',
    ),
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
  body.append(sidebar, main);
  const loading = el('div', undefined, 'abc-grid-loading');
  const message = el('span'),
    progress = el('progress');
  loading.hidden = true;
  progress.max = 100;
  progress.setAttribute('aria-label', 'Grid calculation');
  const percent = el('strong');
  message.setAttribute('aria-live', 'polite');
  loading.append(message, percent, progress);
  viewHeader.append(loading);
  host.append(viewHeader, body);
  document.getElementById('mouseAtlas').append(host);
  let context = null,
    result = null,
    rect = null,
    reference = null,
    referenceIndex = null,
    sectionRef = null,
    volumeRef = null,
    geneReferenceKey = null,
    gridSection = null;
  const byValue = new Map(regions.map((r) => [r.value, r]));
  const button = el('button', 'Expression grid');
  button.type = 'button';
  button.id = 'abcGridOpen';
  button.hidden = true;
  button.disabled = true;
  function resetLocation() {
    gridSection = null;

    body.scrollTop = main.scrollTop = sidebar.scrollTop = 0;
  }
  function close() {
    cancel();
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
    gridSection = index;
    if (syncSlice && !spatial3D) onSection(index);
    render();
  }
  button.onclick = () => {
    host.hidden = false;
    spatial3D = true;
    body.scrollTop = main.scrollTop = sidebar.scrollTop = 0;
    // The grid has its own section selection. Never narrow the 3D cell filter.
    let index = context?.section ?? gridSection;
    if (index === null) {
      const counts = new Uint32Array(metadata.sections.length);
      const order = [];
      for (const i of context.referenceIndices) {
        const id = points.sections[i];
        if (!counts[id]++) order.push(id);
      }
      index = order.sort((a, b) => counts[b] - counts[a])[0] ?? 0;
    }
    chooseSection(index);
    back.focus();
  };
  let geneRequest = 0,
    fetching = false;
  gene.onchange = async () => {
    const request = ++geneRequest;
    fetching = true;
    try {
      await onGene(gene.value);
    } finally {
      if (request === geneRequest) {
        fetching = false;
        if (!host.hidden && !context?.values) render();
      }
    }
  };
  section.onchange = () => chooseSection(Number(section.value));
  sectionSlider.oninput = () => chooseSection(Number(sectionSlider.value));
  for (const s of [metric, scale, threshold, minimum, outlines]) s.onchange = () => render();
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
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, heat.width / 2, heat.height / 2);
    g.font = '22px Arial';
    return g;
  }
  function clear(message) {
    result = null;
    rect = null;
    cubeViewer.show(false);
    cubeViewer.resetData();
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
  let activeJob, previewKey;
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  function setBusy(busy) {
    status.hidden = busy;
    loading.hidden = !busy;
    main.setAttribute('aria-busy', String(busy));
    download.disabled = busy || !result?.bins.length;
  }
  function report(fraction, label) {
    const text = context.gene + ' · ' + Math.round(step * 1000) + ' µm · ' + label;
    if (message.textContent !== text) message.textContent = text;
    if (fraction === null) {
      progress.removeAttribute('value');
      percent.textContent = '';
    } else {
      const value = Math.min(100, Math.round(fraction * 100));
      if (value !== progress.value || !progress.hasAttribute('value')) progress.value = value;
      if (percent.textContent !== value + '%') percent.textContent = value + '%';
    }
    if (loading.hidden) setBusy(true);
  }
  function cancel() {
    activeJob?.abort();
    setBusy(false);
  }
  async function render() {
    cancel();
    activeJob = new AbortController();
    const { signal } = activeJob;
    try {
      await renderGrid(signal);
    } catch (error) {
      if (signal.aborted) return;
      clear('Unable to update grid. ' + error.message);
      console.error(error);
    } finally {
      if (!signal.aborted && !(fetching && !context?.values)) setBusy(false);
    }
  }
  async function renderGrid(signal) {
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
    if (!context.values) {
      clear(
        fetching
          ? ''
          : `Unable to load ${context.gene} RNA. Try another gene or check the connection.`,
      );
      if (fetching) report(null, 'Loading measured RNA');
      return;
    }
    if (gridSection === null)
      return clear('Select one recorded section. Sections are never pooled.');
    section.value = sectionSlider.value = String(gridSection);
    const stat = sectionStats[gridSection],
      ap = stat.sumAP / stat.count,
      densityUnit = spatial3D ? 'sampled cells/CCF mm³' : 'cells/mm² (projected)',
      binName = spatial3D ? 'cubes' : 'squares';
    key.hidden = spatial3D;
    heat.hidden = spatial3D;
    if (!spatial3D) cubeViewer.show(false);
    section.parentElement.hidden = spatial3D;
    outlineLabel.hidden = spatial3D;
    metric.querySelector('option[value="density"]').textContent = spatial3D
      ? 'Density · sampled cells/CCF mm³'
      : labels.density;
    densityHelp.textContent = spatial3D
      ? 'Density counts sampled cells above the RNA threshold per CCF mm³. Recorded sections have gaps, so this is not a census of native tissue.'
      : 'Each map uses one recorded section. Density divides the number of cells above the RNA threshold by the full projected area of the square in mm². Partial squares at tissue edges use the same area.';
    const options = {
      points,
      values: context.values,
      indices: context.referenceIndices,
      step,
      minCells: min,
      threshold: th,
      metric: metric.value,
    };
    const referenceKey = [
      context.gene,
      context.referenceKey,
      metric.value,
      step,
      minimum.value,
      threshold.value,
    ].join('|');
    if (geneReferenceKey !== referenceKey) {
      sectionRef = volumeRef = result = previewKey = null;
      levels.replaceChildren();
      cubeViewer.resetData();
      geneReferenceKey = referenceKey;
    }
    if (!spatial3D && referenceIndex !== gridSection) {
      reference = sectionAnatomy({
        template,
        ...anatomy,
        frame: metadata.coordinate_frame.ras_affine_from_ccf_mm,
        ap,
      });
      referenceIndex = gridSection;
    }
    const z = scale.value === 'z',
      field = z ? 'z' : 'value';
    const volumeKey = referenceKey + '|' + field;
    const pending = !sectionRef || (spatial3D && (!volumeRef || !cubeViewer.has(volumeKey)));
    title.textContent = `${context.gene} · expression grid`;
    if (pending) {
      result = rect = null;
      picked.textContent =
        baseline.textContent =
        coverage.textContent =
        coverageNote.textContent =
        anatomyCaption.textContent =
          '';
      status.textContent = '';
      caption.textContent = spatial3D
        ? 'Cell positions only · Rotate or zoom while measurements load.'
        : 'Recorded section · Coverage preview while measurements load.';
      // Reserve the scale's space so the controls stay under the pointer
      // when the gray preview is replaced by the completed measurements.
      legend.hidden = false;
      legend.classList.add('abc-placeholder');
      legend.setAttribute('aria-hidden', 'true');
      series.hidden = false;
      if (!sectionRef) heading.textContent = 'Preparing sections…';
      report(0, 'Preparing grid');
      if (spatial3D) cubeViewer.preview(options);
      else {
        const samples = [];
        for (const i of options.indices) {
          if (points.sections[i] === gridSection && Number.isFinite(options.values[i]))
            samples.push({
              col: Math.floor(points.positions[3 * i + 2] / step),
              row: Math.floor(points.positions[3 * i + 1] / step),
            });
        }
        drawHeat(samples);
        heat.setAttribute('aria-label', 'Cell coverage preview. Measurements are loading.');
      }
      await nextFrame();
      signal.throwIfAborted();
    }
    async function drawSections() {
      series.hidden = false;
      const planes = coronalLevels(
        sectionRef.table.eligibleSections.map((layer) => ({ layer, value: 0 })),
        (i) => sectionStats[i].sumAP / sectionStats[i].count,
      );
      const mapHigh = z ? 3 : Math.max(sectionRef.max, metric.value === 'fraction' ? 1 : 0.001);
      heading.textContent = planes.length ? '2D sections · AP (mm)' : 'No eligible section squares';
      if (spatial3D && planes.length)
        heading.append(
          el(
            'div',
            z
              ? 'Section Z · −3 to +3'
              : '0–' +
                  fmt(mapHigh) +
                  ' ' +
                  (metric.value === 'density' ? 'cells/mm²' : labels[metric.value]),
          ),
        );
      const tileKey = [referenceKey, field, outlines.checked].join('|');
      if (previewKey !== tileKey) {
        previewKey = null;
        levels.replaceChildren();
        for (const plane of planes) {
          if (pending && !spatial3D)
            report(0.8 + levels.children.length * 0.035, 'Drawing sections');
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
            sectionRef.bins.forSection(plane.layer).filter((b) => b.value !== null),
            step,
            (b) => paint(b[field], z ? -3 : 0, mapHigh, z),
            outlines.checked,
          );
          tile.append(preview, el('span', 'AP ' + fmt(plane.ap)));
          tile.setAttribute('aria-label', 'Enlarge coronal map at AP ' + fmt(plane.ap) + ' mm');
          tile.dataset.layer = String(plane.layer);
          tile.onclick = () => {
            spatial3D = false;
            chooseSection(plane.layer);
            heat.tabIndex = -1;
            heat.focus({ preventScroll: true });
            main.scrollTop = 0;
            if (body.clientHeight) body.scrollTop = main.offsetTop;
          };
          levels.append(tile);
          if (pending) {
            await nextFrame();
            signal.throwIfAborted();
          }
        }
        previewKey = tileKey;
      }
      for (const tile of levels.children) {
        if (!spatial3D && Number(tile.dataset.layer) === gridSection)
          tile.setAttribute('aria-current', 'true');
        else tile.removeAttribute('aria-current');
      }
    }
    const needSections = !sectionRef;
    if (needSections || (spatial3D && !volumeRef)) {
      const loader = gridLoader(options, signal);
      try {
        if (needSections) {
          const squares = await loader.calculate('section', (fraction) =>
            report(fraction * (spatial3D ? 0.35 : 0.8), 'Calculating section values'),
          );
          signal.throwIfAborted();
          sectionRef = squares;
        }
        if (spatial3D && !volumeRef) {
          const start = needSections ? 0.35 : 0;
          const [cubes] = await Promise.all([
            loader.calculate('volume', (fraction) =>
              report(start + fraction * (0.82 - start), 'Calculating cube values'),
            ),
            drawSections(),
          ]);
          signal.throwIfAborted();
          volumeRef = cubes;
        } else await drawSections();
      } finally {
        loader.close();
      }
    } else await drawSections();
    signal.throwIfAborted();
    result = gridView(spatial3D ? volumeRef : sectionRef, spatial3D ? null : gridSection);
    const low = z ? -3 : 0,
      high = z ? 3 : Math.max(result.referenceMax || 0, metric.value === 'fraction' ? 1 : 0.001);
    legend.hidden = false;
    legend.classList.remove('abc-placeholder');
    legend.removeAttribute('aria-hidden');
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
    status.textContent = `Recorded section · AP ${fmt(ap)} mm (CCF) · ${fmt(result.cells)} measured cells · ${result.eligible.toLocaleString()} eligible squares`;
    filterText.textContent = `${context.region} · ${context.cellType}. Change region/type filters in the 3D view; the same filters apply here.`;
    threshold.parentElement.hidden = metric.value === 'mean';
    const um = fmt(result.step * 1000);
    const object =
      metric.value === 'mean'
        ? `average ${context.gene} log-normalized RNA`
        : metric.value === 'fraction'
          ? `fraction of cells with ${context.gene} RNA > ${fmt(th)}`
          : `cells with ${context.gene} RNA > ${fmt(th)} per ${spatial3D ? 'CCF mm³' : 'projected mm²'}`;
    const noScore = z && !(result.sd > 0);
    gray.textContent = noScore ? 'Gray · no score available' : 'Gray · no matching cells';
    sparse.textContent = 'Hatched · fewer than ' + min + ' cells';
    sparse.hidden = min === 1;
    caption.textContent = noScore
      ? `Z-scores need at least two eligible ${binName} with different values. Choose measured grid value to see available data.`
      : !result.eligible
        ? 'No squares meet your filters here. Try another position or lower the minimum cell count.'
        : um +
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
    baseline.textContent = `Reference: ${result.referenceCount} eligible ${binName} across ${result.referenceSections} sampled sections, ≥${min} measured cell${min === 1 ? '' : 's'} each; ${context.gene}, current region/type filters. Mean ${fmt(result.mean)}; sample SD ${fmt(result.sd)} · ${result.referenceTransform === 'none' ? (metric.value === 'density' ? densityUnit : labels[metric.value]) : result.referenceTransform}.${z && !(result.sd > 0) ? ` Z-score unavailable: at least two ${binName} and nonzero variation are required.` : ''}`;
    coverage.textContent = spatial3D
      ? 'Recorded sections are separated by gaps.'
      : metadata.sections[gridSection] +
        ' · registered AP ' +
        fmt(stat.minAP) +
        '–' +
        fmt(stat.maxAP) +
        ' mm.';
    picked.textContent =
      'Click a square to inspect its source regions, measured value and Z-score.';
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
      const cubes = cubeViewer.update({
        result,
        field,
        color: (v) => paint(v, low, high, z),
        key: volumeKey,
      });
      let last = performance.now(),
        first = true;
      for (const fraction of cubes) {
        report(0.82 + 0.18 * fraction, 'Drawing cubes');
        if (first || performance.now() - last >= 8 || fraction === 1) {
          await nextFrame();
          signal.throwIfAborted();
          first = false;
          last = performance.now();
        }
      }
      return;
    }
    anatomyCaption.textContent = outlines.checked
      ? 'White outlines show Allen reference regions. Region names come from the recorded cells.'
      : '';
    drawHeat(result.bins, (b) => paint(b[field], low, high, z));
    heat.setAttribute(
      'aria-label',
      `${context.gene}, coronal AP ${fmt(ap)} mm; ${metric.value === 'density' ? densityUnit : labels[metric.value]}, ${z ? 'Z-score' : 'raw values'}${outlines.checked ? ', with CCF anatomy outlines' : ''}. Dorsal above, ventral below, left hemisphere on left.`,
    );
    if (pending) {
      report(1, 'Heatmap ready');
      await nextFrame();
    }
  }
  function drawHeat(bins, color) {
    const g = setup(),
      left = 110,
      top = 65;
    const { x0, x1, y0, y1, unit } = sectionBounds(reference, bins, step);
    const X = (x) => left + (x - x0) * unit,
      Y = (y) => top + (y - y0) * unit;
    if (color)
      rect = {
        left,
        top,
        x0,
        y0,
        unit,
        map: new Map(bins.map((b) => [`${b.col},${b.row}`, b])),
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
    const pixelEdge = (v) => Math.round(v * 2) / 2;
    for (const b of bins) {
      g.fillStyle = !color ? '#97a7b6' : b.value === null ? pattern : color(b);
      // Shared pixel edges prevent seams without filling unsampled squares.
      const x = pixelEdge(X(b.col * step)),
        y = pixelEdge(Y(b.row * step));
      g.fillRect(x, y, pixelEdge(X((b.col + 1) * step)) - x, pixelEdge(Y((b.row + 1) * step)) - y);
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
    g.fillText(`1 mm · ${fmt(1 / step)} squares`, barRight, 25);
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
    if (mid >= x0 && mid <= x1) g.fillText('Medial / midline', X(mid) + 8, top + 22);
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
  }
  function inspectCube(b) {
    if (!loading.hidden || !result || !b) return;
    const names = [...b.regionCounts]
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `${id ? byValue.get(id)?.name || id : 'Unverified region'} (${n} cells)`)
      .join('; ');
    picked.textContent = `${names}. Cube AP ${fmt(b.layer * result.step)}–${fmt((b.layer + 1) * result.step)} mm; ML ${fmt(b.col * result.step)}–${fmt((b.col + 1) * result.step)} mm; DV ${fmt(b.row * result.step)}–${fmt((b.row + 1) * result.step)} mm. ${b.n} measured cells; ${b.positive} above ${result.threshold}; density ${fmt(b.density)} sampled cells/CCF mm³; mean RNA ${fmt(b.mean)}; fraction ${fmt(b.fraction)}; Z ${fmt(b.z)}. Volume ${b.volume.toPrecision(4)} mm³.`;
  }
  function inspect(event) {
    if (!loading.hidden || !rect || !result) return;
    const r = heat.getBoundingClientRect(),
      x = ((event.clientX - r.left) * heat.width) / (2 * r.width),
      y = ((event.clientY - r.top) * heat.height) / (2 * r.height);
    const col = Math.floor(
        (rect.x0 + ((Math.floor(x * 2) + 0.5) / 2 - rect.left) / rect.unit) / result.step,
      ),
      row = Math.floor(
        (rect.y0 + ((Math.floor(y * 2) + 0.5) / 2 - rect.top) / rect.unit) / result.step,
      );
    const b = rect.map.get(`${col},${row}`);

    const counts = b?.regionCounts;
    const names = counts
      ? [...counts]
          .sort((a, b) => b[1] - a[1])
          .map(
            ([id, n]) =>
              `${id ? byValue.get(id)?.name || 'Unmapped' : 'Unverified region'} (${n} cells)`,
          )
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
      ? `${names}. ML ${fmt(col * result.step)}–${fmt((col + 1) * result.step)} mm, DV ${fmt(row * result.step)}–${fmt((row + 1) * result.step)} mm: ${b.n} measured cells; ${b.positive} above ${result.threshold}; fraction ${fmt(b.fraction)}; mean RNA ${fmt(b.mean)}; density ${fmt(b.density)} cells/mm² (projected); Z ${fmt(b.z)}.`
      : 'No matching cells here. Gray anatomy has no expression value for this selection.';
  }
  heat.onclick = inspect;
  download.onclick = () => {
    if (!result) return;
    const header = [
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
    ];
    // Exclude columns for the other view, even when the values would be blank.
    const excluded = spatial3D
      ? [
          'projected_area_mm2',
          'cells_per_projected_mm2',
          'navigation_source_section',
          'navigation_ap_mean_ccf_mm',
        ]
      : ['ccf_ap_min_mm', 'ccf_ap_max_mm', 'ccf_cube_volume_mm3', 'sampled_cells_per_ccf_mm3'];
    const keep = header.map((_, i) => i).filter((i) => !excluded.includes(header[i]));
    if (spatial3D) header[header.indexOf('square_side_mm')] = 'cube_side_mm';
    // A fine 3D grid can have nearly a million rows. Bound the working
    // strings and avoid constructing a single browser-sized CSV string.
    const chunks = [];
    let lines = [];
    function append(row) {
      lines.push(
        keep.map((i) => '"' + String(row[i] ?? '').replaceAll('"', '""') + '"').join(',') + '\n',
      );
      if (lines.length === 4096) {
        chunks.push(new Blob(lines));
        lines = [];
      }
    }
    append(header);
    const stat = sectionStats[result.section];
    for (const b of result.bins)
      append([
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
    const blob = new Blob([...chunks, ...lines], { type: 'text/csv' }),
      url = URL.createObjectURL(blob),
      a = el('a');
    a.href = url;
    const location = spatial3D ? 'full-volume' : metadata.sections[result.section];
    a.download = `${metadata.dataset}-${context.gene}-${location}-grid.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return {
    button,
    dispose() {
      cancel();
      cubeViewer.dispose();
      button.remove();
      host.remove();
    },
    resetLocation,
    setSection(index) {
      if (gridSection !== index) chooseSection(index, false);
    },
    get isVolume() {
      return spatial3D;
    },
    get isOpen() {
      return !host.hidden;
    },
    update(next) {
      cancel();
      context = next;
      result = null;
      download.disabled = true;
      button.disabled = !next.values;
      if (!host.hidden) render();
    },
    setActive(active) {
      button.hidden = !active;
      if (!active) {
        cancel();
        host.hidden = true;
        cubeViewer.show(false);
      }
    },
  };
}
