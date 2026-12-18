import { loadRegistered, createCatalog } from './mouse-additional.js';
import * as THREE from 'three';
import { createGridAnalysis } from './abc-grid.js?v=verified-grid-1';
import { readMeasuredStream, prepareBatches, yieldToPage } from './mouse-load-utils.js?v=black-1';
import { createCellExpression } from './mouse-cell-expression.js?v=full-cells-1';
import { regionValues } from './mouse-annotation-utils.js';
import {
  verifiedGridIndices,
  decodeCellPoints,
  makeCellLookup,
  pointAt,
  aggregateTypes,
  matchingCellIndices,
  cellMarkerSettings,
  roundCellFragment,
} from './mouse-cells-utils.js?v=verified-grid-1';
const $ = (id) => document.getElementById(id),
  BASE = 'assets/mouse-cells/';
const count = (n) => n.toLocaleString();
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function link(text, url) {
  const a = el('a', text);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noreferrer';
  return a;
}
export function createMouseCells({
  scene,
  template,
  anatomy,
  regions,
  expression,
  onChange,
  onRender = onChange,
  onEnterABC,
}) {
  let data,
    points,
    pointCloud,
    shown = [],
    selected = null,
    level = 'class',
    type = null,
    mode = 'anatomy',
    pending,
    priorOpacity = null,
    visibility,
    lastColorLevel,
    section = null,
    sectionStats,
    legendEntries = [],
    cellExpression,
    gridAnalysis,
    gridReferenceIndices,
    gridReferenceKey,
    clippingPlane = null,
    colorKind = 'category';
  const byValue = new Map(regions.map((r) => [r.value, r]));
  const abcActive = () => mode === 'cells' || mode === 'genes';
  let modeRequest = 0;
  const geneHost = el('div');
  geneHost.id = 'mouseGeneQuickPanel';
  geneHost.hidden = true;
  geneHost.append(el('p', 'Loading ABC measured gene expression…'));
  ($('mouseRegionInfo').closest('.mouse-region-header') || $('mouseRegionInfo')).after(geneHost);
  const panelTitle = el('h2', 'ABC cell types');
  const toolbar = $('mouseCellControls'),
    panel = $('mouseCellsPanel');
  toolbar.replaceChildren(el('span', 'View data', 'cell-toolbar-label'));
  const group = el('div', undefined, 'cell-mode-buttons');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Mouse data display');
  const buttons = new Map();
  for (const [value, label] of [
    ['anatomy', 'Anatomy'],
    ['genes', 'ABC gene expression'],
    ['cells', 'ABC cell types'],
    ['expression', 'Allen ISH expression'],
  ]) {
    const b = el('button', label);
    b.type = 'button';
    b.id = 'mouseMode' + value;
    b.setAttribute('aria-pressed', String(value === mode));
    b.onclick = () => setMode(value);
    buttons.set(value, b);
    group.append(b);
  }
  const help = el(
    'p',
    'Choose ABC gene expression for measured RNA, or ABC cell types for categorical annotations.',
    'cell-mode-help',
  );
  toolbar.append(group, help);
  const loading = el('section', undefined, 'abc-loading');
  loading.id = 'mouseCellLoading';
  loading.hidden = true;
  const loadingText = el('p');
  loadingText.id = 'mouseCellLoadingText';
  loadingText.setAttribute('role', 'status');
  const loadingBar = el('progress');
  loadingBar.id = 'mouseCellLoadingProgress';
  loadingBar.setAttribute('aria-labelledby', loadingText.id);
  const loadingNote = el('small', 'Loading the full cell dataset.');
  const retry = el('button', 'Retry ABC loading');
  retry.type = 'button';
  retry.hidden = true;
  retry.onclick = () => setMode(mode);
  loading.append(loadingText, loadingBar, loadingNote, retry);
  toolbar.append(loading);
  let loadStage = 'idle',
    lastProgressKey = '';
  function progress(stage, done = null, total = null) {
    loadStage = stage;
    loading.hidden = !abcActive() || stage === 'ready' || stage === 'idle';
    retry.hidden = stage !== 'error';
    loadingBar.hidden = stage === 'error';
    const names = {
      metadata: 'Reading dataset information',
      download: 'Downloading cell data',
      verify: 'Verifying the download',
      unpack: 'Unpacking cell data',
      validate: 'Checking cell records',
      prepare: 'Preparing cell positions',
      render: 'Preparing the 3D display',
      error: 'ABC loading failed',
    };
    const measured = total > 0 && done !== null,
      percent = measured ? Math.floor((done / total) * 100) : null,
      key = stage + ':' + percent;
    if (measured) {
      loadingBar.max = total;
      loadingBar.value = done;
    } else loadingBar.removeAttribute('value');
    if (key !== lastProgressKey) {
      const detail = measured
        ? stage === 'prepare'
          ? `${count(done)} / ${count(total)} cells`
          : `${(done / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`
        : '';
      loadingText.textContent =
        (names[stage] || stage) + (measured ? ` · ${percent}% · ${detail}` : '…');
      lastProgressKey = key;
    }
  }
  panel.hidden = true;
  const status = el('p', 'Select ABC cell types to load the dataset.');
  status.id = 'mouseCellsStatus';
  status.setAttribute('role', 'status');
  panel.append(status);
  const levelLabel = el('label', 'Color cells by'),
    levelSelect = el('select');
  levelSelect.id = 'mouseCellLevel';
  levelLabel.htmlFor = levelSelect.id;
  for (const [value, label] of [
    ['class', 'Cell class · broad groups'],
    ['subclass', 'Cell subclass · finer types'],
    ['neurotransmitter', 'Neurotransmitter annotation'],
  ]) {
    const o = el('option', label);
    o.value = value;
    levelSelect.append(o);
  }
  const searchLabel = el('label', 'Find a cell type'),
    search = el('input');
  search.id = 'mouseCellSearch';
  search.type = 'search';
  search.placeholder = 'e.g. Astro, Pvalb, Glut…';
  searchLabel.htmlFor = search.id;
  const scopeLabel = el('label', undefined, 'mouse-overlay-toggle'),
    scope = el('input');
  scope.type = 'checkbox';
  scope.id = 'mouseCellsRegionOnly';
  scope.checked = true;
  scope.disabled = true;
  scopeLabel.append(scope, document.createTextNode('Limit cells to selected brain region'));
  const all = el('button', 'Show all cell types', 'cell-reset');
  all.id = 'mouseCellReset';
  all.type = 'button';
  const categories = el('div', undefined, 'cell-type-list');
  categories.id = 'mouseCellLegend';
  categories.setAttribute('aria-label', 'Cell type legend and filters');
  const summary = el('p', '');
  summary.id = 'mouseCellCounts';
  summary.setAttribute('aria-live', 'polite');
  const picked = el('div', undefined, 'cell-picked');
  picked.id = 'mouseCellDetails';
  picked.hidden = true;
  const lookupForm = el('form');
  const lookupLabel = el('label', 'Find by source cell ID');
  const lookupInput = el('input');
  lookupInput.id = 'mouseCellId';
  lookupInput.type = 'search';
  lookupInput.placeholder = 'Paste a Zhuang-ABCA-2 cell ID';
  lookupLabel.htmlFor = lookupInput.id;
  const find = el('button', 'Find cell', 'cell-reset');
  find.type = 'submit';
  lookupForm.append(lookupLabel, lookupInput, find);
  picked.setAttribute('aria-live', 'polite');
  let lookup,
    catalog,
    searchRun = 0;
  lookupInput.oninput = () => {
    searchRun++;
    picked.hidden = true;
  };
  lookupForm.onsubmit = async (event) => {
    event.preventDefault();
    const run = ++searchRun;
    lookup ??= makeCellLookup(points);
    const index = lookup(lookupInput.value);
    if (index < 0) {
      picked.hidden = false;
      const id = lookupInput.value.trim();
      const missing = 'No matching cell. Paste a full numeric Zhuang-ABCA-2 source ID.';
      if (!/^[1-9][0-9]{0,38}$/.test(id)) {
        picked.textContent = missing;
        return;
      }
      const loading = el('p', 'Checking source records…');
      picked.replaceChildren(loading);
      try {
        const record = await catalog.find(id);
        if (run !== searchRun) return;
        if (!record) {
          picked.textContent = missing;
          return;
        }
        picked.replaceChildren(
          el(
            'p',
            'Unverified location · No registered CCF position. This cell is excluded from the 3D atlas and spatial grids.',
            'coverage-warning',
          ),
          el(
            'p',
            record.cluster ? 'Cluster: ' + record.cluster : 'No released cell-type annotation.',
          ),
          el('p', 'Section ' + record.section),
          el('p', 'Source cell ID: ' + id),
        );
        picked.scrollIntoView({ block: 'nearest' });
        const symbol = cellExpression.gene?.symbol;
        if (colorKind === 'gene' && symbol) {
          const line = el('p', 'Loading measured RNA…');
          picked.append(line);
          const value = await catalog.value(symbol, record.index);
          if (run === searchRun)
            line.textContent = symbol + ': ' + value.toFixed(6) + ' · measured log2-normalized RNA';
        }
      } catch (e) {
        if (run === searchRun)
          picked.lastElementChild.textContent = 'Could not load source data. ' + e.message;
      }
      return;
    }
    showCell(pointAt(points, index), index);
    if (!visibility[index]) picked.prepend(el('p', 'Outside the current filters.'));
  };
  const note = el(
    'p',
    'Category colors · all eligible registered cell centers. Coverage is uneven and can be one-sided; empty space does not mean a cell type is absent. Counts describe this dataset, not the entire living brain.',
    'cell-explanation',
  );
  const details = el('details');
  details.append(el('summary', 'Dataset, confidence & limitations'));
  const sectionLabel = el('label', 'Recorded tissue section'),
    sectionSelect = el('select');
  sectionSelect.id = 'mouseCellSection';
  sectionLabel.htmlFor = sectionSelect.id;
  const sectionHelp = el('p');
  sectionHelp.id = 'mouseCellSectionHelp';
  const markerLabel = el('label', 'Marker size (display only)'),
    markerSize = el('input'),
    markerReadout = el('output', '1.5 px');
  markerSize.id = 'mouseCellMarkerSize';
  markerSize.type = 'range';
  markerSize.min = '.75';
  markerSize.max = '4';
  markerSize.step = '.25';
  markerSize.value = '1.5';
  markerLabel.htmlFor = markerSize.id;
  markerLabel.append(markerReadout);
  const contextLabel = el('label', undefined, 'mouse-overlay-toggle'),
    contextToggle = el('input');
  contextToggle.type = 'checkbox';
  contextToggle.id = 'mouseCellContext';
  contextToggle.checked = true;
  contextLabel.append(contextToggle, document.createTextNode('Show anatomical context'));
  const selection = el('details');
  selection.id = 'mouseCellSelectionCriteria';
  selection.append(el('summary', 'Which cells have verified locations?'));

  async function load() {
    if (pending) return pending;
    pending = (async () => {
      progress('metadata');
      await yieldToPage();
      status.textContent = 'Loading official Zhuang-ABCA-2 cell annotations…';
      const response = await fetch(BASE + 'metadata.json?v=black-1');
      if (!response.ok) throw Error(`Metadata HTTP ${response.status}`);
      data = await response.json();
      const r = await fetch(BASE + data.point_file);
      if (!r.ok) throw Error(`Cell positions HTTP ${r.status}`);
      const compressed = await readMeasuredStream(
        r.body,
        data.point_compressed_bytes,
        (done, total) => progress('download', done, total),
      );
      progress('verify');
      await yieldToPage();
      const digest = await crypto.subtle.digest('SHA-256', compressed),
        hash = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('');
      if (hash !== data.point_sha256)
        throw Error('Cell download checksum does not match metadata.');
      progress('unpack');
      await yieldToPage();
      const raw = await readMeasuredStream(
        new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')),
        data.uncompressed_bytes,
        (done, total) => progress('unpack', done, total),
      );
      progress('validate');
      await yieldToPage();
      points = decodeCellPoints(raw, data);
      await loadRegistered(points, data);
      const geometry = new THREE.BufferGeometry(),
        positions = new Float32Array(points.length * 3),
        affine = data.coordinate_frame.ras_affine_from_ccf_mm,
        center = template.display_ras_center_mm,
        scale = template.display_scale_world_units_per_mm,
        preview = template.preview_affine_ras_mm;
      visibility = new Uint8Array(points.length);
      sectionStats = data.sections.map(() => ({
        count: 0,
        sumAP: 0,
        minAP: Infinity,
        maxAP: -Infinity,
        sumCoronalVoxel: 0,
      }));
      const gridStats = sectionStats.map((stat) => ({ ...stat }));
      await prepareBatches(
        points.length,
        (start, end) => {
          for (let i = start; i < end; i++) {
            const o = i * 3,
              x = points.positions[o],
              y = points.positions[o + 1],
              z = points.positions[o + 2];
            const rx = affine[0][0] * x + affine[0][1] * y + affine[0][2] * z + affine[0][3],
              ry = affine[1][0] * x + affine[1][1] * y + affine[1][2] * z + affine[1][3],
              rz = affine[2][0] * x + affine[2][1] * y + affine[2][2] * z + affine[2][3];
            positions[o] = (rx - center[0]) * scale;
            positions[o + 1] = (rz - center[2]) * scale;
            positions[o + 2] = -(ry - center[1]) * scale;
            const stat = sectionStats[points.sections[i]];
            stat.count++;
            stat.sumAP += x;
            stat.minAP = Math.min(stat.minAP, x);
            stat.maxAP = Math.max(stat.maxAP, x);
            stat.sumCoronalVoxel += (ry - preview[1][3]) / preview[1][1];
            if (i < data.rendered_cells && points.regions[i]) {
              const gridStat = gridStats[points.sections[i]];
              gridStat.count++;
              gridStat.sumAP += x;
              gridStat.sumCoronalVoxel += (ry - preview[1][3]) / preview[1][1];
            }
          }
        },
        (done, total) => progress('prepare', done, total),
      );
      progress('render');
      await yieldToPage();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute(
        'color',
        new THREE.BufferAttribute(new Float32Array(points.length * 3), 3),
      );
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(points.length), 1));
      geometry.computeBoundingSphere();
      const material = new THREE.PointsMaterial(cellMarkerSettings());
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = roundCellFragment(shader.fragmentShader);
      };
      material.clippingPlanes = clippingPlane ? [clippingPlane] : [];
      material.customProgramCacheKey = () => 'round-depth-cells-v1';
      pointCloud = new THREE.Points(geometry, material);
      pointCloud.renderOrder = 2;
      pointCloud.visible = abcActive();
      scene.add(pointCloud);
      cellExpression = createCellExpression({
        cellMetadata: data,
        onChange() {
          lastColorLevel = null;
          refresh();
        },
      });
      gridAnalysis = createGridAnalysis({
        points,
        metadata: data,
        template,
        anatomy,
        regions,
        sectionStats: gridStats,
        genes: () => cellExpression.genes,
        onGene: (symbol) => cellExpression.selectGene(symbol),
        onSection(index) {
          const stat = gridStats[index];
          $('mousePlane').value = 'coronal';
          $('mousePlane').dispatchEvent(new Event('change'));
          $('mouseSlicePosition').value = Math.round(stat.sumCoronalVoxel / stat.count);
          $('mouseSlicePosition').dispatchEvent(new Event('input'));
        },
      });
      toolbar.append(gridAnalysis.button);
      $('mouseSlicePosition').addEventListener('input', () => {
        if (!gridAnalysis.isOpen || gridAnalysis.isVolume || !gridStats) return;
        const voxel = Number($('mouseSlicePosition').value);
        const nearest = gridStats.reduce(
          (best, stat, i) =>
            Math.abs(stat.sumCoronalVoxel / stat.count - voxel) <
            Math.abs(gridStats[best].sumCoronalVoxel / gridStats[best].count - voxel)
              ? i
              : best,
          0,
        );
        gridAnalysis.setSection(nearest);
      });
      catalog = createCatalog({
        points,
        data,
        select(id) {
          lookupInput.value = id;
          lookupForm.requestSubmit();
        },
      });
      const jump = el('button', 'Find or browse cells');
      jump.onclick = () => {
        lookupInput.focus();
        lookupForm.scrollIntoView({ block: 'center' });
      };
      geneHost.replaceChildren(jump, cellExpression.panel);
      syncModeControls();
      panel.replaceChildren(
        el('div', 'Zhuang-ABCA-2', 'eyebrow'),
        panelTitle,
        status,
        note,
        el(
          'p',
          count(data.additional.total) +
            ' source cells · ' +
            count(data.rendered_cells) +
            ' verified against Allen coordinates and region labels. ' +
            count(data.additional.count) +
            ' have a position only. ' +
            count(data.additional.other) +
            ' have no registered position.',
          'coverage-summary',
        ),
        lookupForm,
        picked,
        catalog.details,
        selection,
        sectionLabel,
        sectionSelect,
        sectionHelp,
        markerLabel,
        markerSize,
        contextLabel,
        scopeLabel,
        levelLabel,
        levelSelect,
        searchLabel,
        search,
        all,
        summary,
        categories,
        details,
      );
      details.append(
        el(
          'p',
          'Common label abbreviations: Glut = glutamatergic, Gaba = GABAergic, NN = non-neuronal, Astro = astrocyte, Oligo = oligodendrocyte, OPC = oligodendrocyte precursor. These are annotation labels, not autism diagnoses.',
        ),
        el(
          'p',
          'Choose categorical cell-type colors or measured gene-expression colors on the same Zhuang-ABCA-2 cells. Each dot marks a cell center, not its shape. The separate ISH mode comes from other specimens.',
        ),
        el(
          'p',
          `${data.dataset} · ${data.donors.length} adult wild-type ${data.donor_sex.join('/')} mouse. Metadata ${data.sources.cells.version}; CCF coordinates ${data.sources.coords.version}; taxonomy ${data.sources.taxonomy.version}.`,
        ),
        el(
          'p',
          `${count(data.metadata_cells)} source metadata cells; ${count(data.joined_registered_cells)} join to CCF coordinates; ${count(data.labeled_registered_cells)} have a known non-background atlas label. ${count(data.metadata_without_registered_coordinates)} metadata cells without registered coordinates and ${count(data.background_or_unmatched_cells)} background/unmatched registered cells are excluded.`,
        ),
        el('p', data.sampling),
        el(
          'p',
          'The source authors filtered metadata by label-transfer confidence. Each selected cell shows its source subclass and cluster confidence. These are assignment scores, not disease probabilities. Categories use the WMB transcriptomic taxonomy; the neurotransmitter label describes an annotation, not a directly measured release event.',
        ),
      );
      for (const text of data.limitations)
        if (!text.startsWith('Only cells in supplied')) details.append(el('p', text));
      details.append(
        link('Official dataset', data.source_url),
        document.createTextNode(' · '),
        link('Allen tutorial', data.tutorial_url),
        document.createTextNode(' · '),
        link('Zhang et al. (2023)', data.paper_url),
        el(
          'p',
          'Data: CC BY 4.0. Derived browser data and reproducible processing are available below.',
        ),
        link('Metadata, counts & source checksums', BASE + 'metadata.json'),
        document.createTextNode(' · '),
        link('Download verified cells (binary)', BASE + data.point_file),
        document.createTextNode(' · '),
        link('Additional records and checksums', 'assets/mouse-additional/release.json'),
        document.createTextNode(' · '),
        link('Methods & access plans', 'assets/mouse-cells/methods.html'),
      );
      selection.append(
        el(
          'p',
          'These are successive selection stages, not conflicting estimates of the same set. Allen’s upstream figures below are rounded; download counts are exact for this pinned release.',
        ),
      );
      const table = el('table'),
        thead = el('thead'),
        head = el('tr');
      head.append(el('th', 'Stage'), el('th', 'Cells'));
      thead.append(head);
      const tbody = el('tbody');
      for (const [stage, n] of [
        ['Allen: segmented cells passing initial quality control', '≈2,100,000'],
        ['Allen: after removing one fractured tissue section', '≈2,000,000'],
        ['Allen: spatially processed expression-matrix set', count(data.additional.total)],
        ['Allen: subclass label-confidence filter', '≈1,500,000'],
        ['Allen: cluster label-confidence filter → released metadata', count(data.metadata_cells)],
        [
          'Atlas: metadata joined by cell ID to supplied CCF coordinates',
          count(data.joined_registered_cells),
        ],
        ['Atlas: verified position and region', count(data.labeled_registered_cells)],
      ]) {
        const row = el('tr');
        row.append(el('td', stage), el('td', n));
        tbody.append(row);
      }
      table.append(thead, tbody);
      selection.append(
        table,
        el(
          'p',
          `${count(data.metadata_without_registered_coordinates)} metadata cells lack a registered-coordinate match; ${count(data.background_or_unmatched_cells)} further registered cells have no usable anatomical label. We apply no extra expression, autism, or confidence cutoff and no display sampling. Numeric confidence thresholds are not specified on the linked description.`,
        ),
        link('Allen’s original count and filtering explanation', data.source_url),
      );
      const allSections = el('option', 'All ' + data.sections.length + ' registered sections');
      allSections.value = 'all';
      sectionSelect.append(allSections);
      data.sections.forEach((name, i) => {
        const stat = sectionStats[i],
          o = el('option', `${name} · ${count(stat.count)} cells`);
        o.value = String(i);
        sectionSelect.append(o);
      });
      sectionSelect.onchange = () => {
        section = sectionSelect.value === 'all' ? null : Number(sectionSelect.value);
        refresh();
        if (section !== null) {
          const stat = sectionStats[section];
          $('mousePlane').value = 'coronal';
          $('mousePlane').dispatchEvent(new Event('change'));
          $('mouseSlicePosition').value = Math.round(stat.sumCoronalVoxel / stat.count);
          $('mouseSlicePosition').dispatchEvent(new Event('input'));
        }
      };
      markerSize.oninput = () => {
        pointCloud.material.size = cellMarkerSettings(markerSize.value).size;
        markerReadout.textContent = pointCloud.material.size + ' px';
        onRender();
      };
      contextToggle.onchange = onChange;
      status.textContent = `${data.dataset} · One adult mouse · ${count(points.length)} eligible registered cells · no display sampling`;
      levelSelect.onchange = () => {
        level = levelSelect.value;
        type = null;
        lastColorLevel = null;
        refresh();
      };
      search.oninput = renderLegend;
      all.onclick = () => {
        type = null;
        search.value = '';
        refresh();
      };
      scope.onchange = refresh;
      refresh();
      if (!document.hidden)
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      progress('ready');
    })().catch((error) => {
      pending = null;
      progress('error');
      loadingText.textContent = 'ABC loading failed: ' + error.message;
      status.textContent = `Cell annotations unavailable: ${error.message}. Anatomy and ISH expression remain available.`;
      throw error;
    });
    return pending;
  }
  function values() {
    return selected && scope.checked ? regionValues(selected) : null;
  }
  function renderLegend() {
    if (!data) return;
    const entries = legendEntries,
      query = search.value.trim().toLowerCase(),
      matches = entries.filter((e) => e.name.toLowerCase().includes(query));
    categories.replaceChildren();
    for (const entry of matches.slice(0, 80)) {
      const b = el('button');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(type === entry.name));
      const swatch = el('span', undefined, 'cell-type-swatch');
      swatch.style.background = entry.color;
      b.append(swatch, el('span', entry.name), el('small', count(entry.count)));
      b.onclick = () => {
        type = type === entry.name ? null : entry.name;
        refresh();
      };
      categories.append(b);
    }
    if (matches.length > 80)
      categories.append(
        el('p', `${matches.length} types match. First 80 shown; search to narrow.`),
      );
    if (!matches.length)
      categories.append(el('p', 'No cell types match this search in the current region.'));
  }
  function refresh() {
    if (!data || !pointCloud) return;
    const regionSet = values();
    shown = matchingCellIndices(points, data.clusters, level, type, regionSet, section);
    visibility.fill(0);
    for (const i of shown) visibility[i] = 1;
    pointCloud.geometry.index.array.set(shown);
    pointCloud.geometry.index.needsUpdate = true;
    pointCloud.geometry.setDrawRange(0, shown.length);
    if (lastColorLevel !== (colorKind === 'gene' ? 'gene' : level)) {
      const palette = data.clusters.map((c) => new THREE.Color(c[level + '_color'] || '#99aabb')),
        colors = pointCloud.geometry.attributes.color.array;
      const expressionColors = cellExpression.palette.map(
          (c) => new THREE.Color(`rgb(${c.join(',')})`),
        ),
        missing = new THREE.Color('#7e8991');
      for (let i = 0; i < points.length; i++) {
        const bin = colorKind === 'gene' ? cellExpression.bin(i) : -1,
          rgb =
            colorKind === 'gene'
              ? bin < 0
                ? missing
                : expressionColors[bin]
              : palette[points.clusters[i]],
          o = i * 3;
        colors[o] = rgb.r;
        colors[o + 1] = rgb.g;
        colors[o + 2] = rgb.b;
      }
      pointCloud.geometry.attributes.color.needsUpdate = true;
      lastColorLevel = colorKind === 'gene' ? 'gene' : level;
    }
    const entries = aggregateTypes(data, level, regionSet, points, section),
      total = entries.reduce((n, e) => n + e.count, 0),
      filtered = type ? entries.find((e) => e.name === type)?.count || 0 : total;
    summary.textContent = `${selected && scope.checked ? selected.name : 'All covered regions'}: ${count(filtered)} source cells${type ? ' · ' + type : ''}. ${count(shown.length)} cell centers ${clippingPlane ? 'match filters (cutaway hides some)' : 'displayed'}; ${count(total)} source cells across all types in this scope.`;
    sectionHelp.textContent =
      section === null
        ? `${data.sections.length} registered coronal sections. Bands and gaps follow source sampling and registration; no cells are filled between sections. Dots mark centers, not cell shapes.`
        : `${data.sections[section]} · ${count(sectionStats[section].count)} eligible source cells before region/type filters. Registered AP range ${sectionStats[section].minAP.toFixed(3)}–${sectionStats[section].maxAP.toFixed(3)} mm. Sections can be warped, not flat; the 2D slice is centered at this section’s mean position.`;
    if (section !== null) summary.textContent += ' Section: ' + data.sections[section] + '.';
    searchLabel.textContent = `Filter by cell ${level} (annotation)`;
    cellExpression?.summarize(shown);
    if (mode === 'genes')
      help.textContent = `Showing ${cellExpression.gene?.symbol || 'Met'} ${cellExpression.estimating ? 'neighbor estimates' : 'RNA'} · Choose another gene in the right panel. All recorded sections are shown unless a section filter is selected.`;
    const referenceKey = `${selected && scope.checked ? selected.value : 'all'}:${level}:${type || 'all'}`;
    if (gridReferenceKey !== referenceKey) {
      gridReferenceKey = referenceKey;
      gridReferenceIndices = verifiedGridIndices(
        points,
        data.rendered_cells,
        section === null
          ? shown
          : matchingCellIndices(points, data.clusters, level, type, regionSet, null),
      );
    }
    gridAnalysis?.update({
      values: cellExpression.values,
      referenceIndices: gridReferenceIndices,
      referenceKey: gridReferenceKey,
      gene: cellExpression.gene?.symbol || '',
      section,
      region: selected && scope.checked ? selected.name : 'All covered regions',
      cellType: type || 'All cell types',
      level,
    });
    note.textContent =
      colorKind === 'gene'
        ? cellExpression.estimating
          ? 'Experimental estimates · Gray dots lack a supported estimate. Click for measured RNA.'
          : 'Continuous measured RNA colors · same registered Zhuang-ABCA-2 cell centers. Gray dots mean unavailable/loading data. Gaps in sampling are retained; this is not protein or autism-specific data.'
        : 'Category colors · all eligible registered cell centers. Coverage is uneven and can be one-sided; empty space does not mean a cell type is absent. Counts describe this dataset, not the entire living brain.';
    legendEntries = entries;
    searchRun++;
    picked.hidden = true;
    lookupInput.value = '';
    renderLegend();
    onChange({ dataOnly: true });
  }
  function syncModeControls() {
    loading.hidden = !abcActive() || loadStage === 'ready' || loadStage === 'idle';
    panel.hidden = !abcActive();
    geneHost.hidden = mode !== 'genes';
    gridAnalysis?.setActive(mode === 'genes');
    levelLabel.hidden = mode !== 'cells';
    levelSelect.hidden = mode !== 'cells';
    panelTitle.textContent =
      mode === 'genes' ? 'Cell filters & source information' : 'ABC cell types';
    panel.setAttribute(
      'aria-label',
      mode === 'genes' ? 'ABC cell filters and source information' : 'ABC Atlas cell types',
    );
    for (const [name, b] of buttons) b.setAttribute('aria-pressed', String(name === mode));
  }
  async function setMode(next) {
    const request = ++modeRequest;
    const wasABC = abcActive();
    mode = next;
    colorKind = mode === 'genes' ? 'gene' : 'category';
    lastColorLevel = null;
    document.body.dataset.mouseMode = mode;
    syncModeControls();
    if (abcActive() && priorOpacity === null) {
      priorOpacity = $('mouseBrainOpacity').value;
      $('mouseBrainOpacity').value = 20;
    }
    if (!abcActive() && priorOpacity !== null) {
      $('mouseBrainOpacity').value = priorOpacity;
      priorOpacity = null;
    }
    $('mouseBrainOpacityValue').textContent = $('mouseBrainOpacity').value + '%';
    expression?.setActive(mode === 'expression');
    if (pointCloud) pointCloud.visible = abcActive();
    if (mode !== 'genes') cellExpression?.setEnabled(false);
    document.querySelector('.mouse-view-heading .eyebrow').textContent =
      mode === 'genes'
        ? 'CLICK A CELL DOT FOR ITS RNA VALUE'
        : mode === 'cells'
          ? 'CLICK A CELL DOT FOR ITS ANNOTATION'
          : 'CLICK A REGION TO IDENTIFY IT';
    help.textContent =
      mode === 'genes'
        ? 'Measured RNA · Zhuang-ABCA-2 MERFISH. Choose a gene at the top of the right panel.'
        : mode === 'cells'
          ? 'Cell-type categories · Zhuang-ABCA-2 MERFISH. Click a dot for its source annotation.'
          : mode === 'expression'
            ? 'Earlier Allen ISH experiments · regional RNA summaries from separate specimens.'
            : 'Anatomical region colors · Allen CCFv3 reference.';
    if (mode === 'genes') {
      geneHost.parentElement.scrollTop = 0;
      if (window.innerWidth <= 850) geneHost.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    if (abcActive() && !wasABC) onEnterABC();
    onChange();
    if (!abcActive()) return;
    try {
      await load();
      if (request !== modeRequest) return;
      if (mode === 'genes') await cellExpression.setEnabled(true);
      if (request === modeRequest) refresh();
    } catch (error) {
      if (request === modeRequest && mode === 'genes')
        geneHost.replaceChildren(el('p', 'ABC expression unavailable: ' + error.message));
      console.error(error);
    }
  }
  $('mouseExpressionColors')?.addEventListener('change', (event) => {
    setMode(event.target.checked ? 'expression' : 'anatomy');
  });
  function showCell(p, index) {
    searchRun++;
    lookupInput.value = p[0];
    const c = data.clusters[p[4]];
    picked.hidden = false;
    picked.replaceChildren(
      el('h3', c.subclass),
      el('p', `${c.class} · ${c.neurotransmitter || 'Unassigned transmitter'}`),
      el('p', `Cluster: ${c.cluster}`),
      el(
        'p',
        `Source region: ${p[5] ? byValue.get(p[5])?.name || p[5] : 'Unassigned'} · Section ${data.sections[p[6]]}`,
      ),
      el(
        'p',
        `Subclass confidence ${p[7].toFixed(4)} · Cluster confidence ${p[8].toFixed(4)} · High-quality transfer: ${p[9] ? 'yes' : 'no'}`,
      ),
      el(
        'p',
        `CCF (AP, DV, ML): ${p
          .slice(1, 4)
          .map((x) => x.toFixed(4))
          .join(', ')} mm`,
      ),
      el('p', `Source cell ID: ${p[0]}`),
    );
    if (!p[5])
      picked.prepend(
        el(
          'p',
          'Unverified region · Allen provides a registered position but no usable brain-region label.',
          'coverage-warning',
        ),
      );
    if (colorKind === 'gene') picked.append(el('p', cellExpression.describe(index)));
    picked.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  return {
    get active() {
      return abcActive();
    },
    get contextVisible() {
      return contextToggle.checked;
    },
    setMode,
    // The atlas clears its region immediately afterwards, triggering a single refresh.
    clearFilters() {
      type = null;
      section = null;
      sectionSelect.value = 'all';
      search.value = '';
      searchRun++;
      picked.hidden = true;
      contextToggle.checked = true;
      gridAnalysis?.resetLocation();
    },
    setRegion(region) {
      selected = region;
      scope.disabled = !region;
      if (data) refresh();
    },
    setClippingPlane(plane) {
      clippingPlane = plane;
      summary.textContent = plane
        ? summary.textContent.replace(
            'cell centers displayed;',
            'cell centers match filters (cutaway hides some);',
          )
        : summary.textContent.replace(
            'cell centers match filters (cutaway hides some);',
            'cell centers displayed;',
          );
      if (!pointCloud) return;
      const material = pointCloud.material;
      if ((material.clippingPlanes?.length || 0) !== (plane ? 1 : 0)) material.needsUpdate = true;
      material.clippingPlanes = plane ? [plane] : [];
    },
    pick(ray, { maxDistance = Infinity, clippingPlane = null } = {}) {
      if (!abcActive() || !pointCloud) return false;
      ray.params.Points.threshold = 0.008;
      const hit = ray
        .intersectObject(pointCloud, false)
        .find(
          (h) =>
            h.distance <= maxDistance + 0.008 &&
            (!clippingPlane || clippingPlane.distanceToPoint(h.point) >= -1e-6),
        );
      if (!hit) return false;
      showCell(pointAt(points, hit.index), hit.index);
      return true;
    },
  };
}
