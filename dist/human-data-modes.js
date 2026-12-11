import {
  probesForGene,
  summarizeHumanRna,
  rnaColor,
  RNA_COLORS,
  filterHumanCells,
  filterHumanIsh,
  csv,
  sourceIshImageUrl,
  fitIshImage,
} from './human-data-utils.js';
const $ = (id) => document.getElementById(id);
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const number = (x) => (x === null || x === undefined ? 'No measurement' : x.toFixed(2));
const link = (url, label) =>
  `<a href="${esc(url)}" target="_blank" rel="noreferrer">${esc(label)}</a>`;
function options(select, rows, value) {
  select.replaceChildren(
    ...rows.map(([id, label]) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = label;
      return o;
    }),
  );
  if (rows.some(([id]) => String(id) === String(value))) select.value = value;
}
function download(name, content) {
  const u = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
const titles = {
  hpa: 'Regional candidates',
  anatomy: 'Anatomy',
  allen: 'Allen regional RNA',
  cells: 'Human cell types',
  ish: 'Human autism-study sections',
};
export class HumanDataModes {
  constructor(api) {
    this.api = api;
    this.mode = 'hpa';
    this.token = 0;
    this.data = {};
    this.promises = {};
    this.gene = 'TBR1';
    this.donor = 'all';
    this.opacity = 1;
    this.selected = null;
    $('humanMode').onchange = () => this.setMode($('humanMode').value);
    document.querySelectorAll('#humanModeButtons button').forEach((button) => {
      button.disabled = false;
      button.onclick = () => this.setMode(button.dataset.humanMode);
    });
    $('humanStudyFullscreen').onclick = () => $('fullscreen').click();
    this.resizeObserver = new ResizeObserver(() => {
      if (this.mode === 'cells' && this.data.cells) this.drawCells();
      if (this.mode === 'ish') this.layoutIshImage();
    });
    this.resizeObserver.observe($('humanCellCanvas'));
    this.resizeObserver.observe($('humanIshImageFrame'));
  }
  get studyView() {
    return this.mode === 'cells' || this.mode === 'ish';
  }
  async load(key, path) {
    if (this.data[key]) return this.data[key];
    if (!this.promises[key])
      this.promises[key] = fetch(path)
        .then((r) => {
          if (!r.ok) throw Error(`Could not load ${key} data (${r.status})`);
          return r.json();
        })
        .then((d) => (this.data[key] = d))
        .catch((e) => {
          delete this.promises[key];
          throw e;
        });
    return this.promises[key];
  }
  async setMode(mode) {
    const token = ++this.token;
    this.mode = mode;
    $('humanMode').value = mode;
    document
      .querySelectorAll('#humanModeButtons button')
      .forEach((button) =>
        button.setAttribute('aria-pressed', String(button.dataset.humanMode === mode)),
      );
    document.body.dataset.humanMode = mode;
    const url = new URL(location.href);
    if (mode === 'hpa') url.searchParams.delete('humanMode');
    else url.searchParams.set('humanMode', mode);
    history.replaceState(null, '', url);
    $('humanLegacyPanel').hidden = mode !== 'hpa';
    $('humanDataPanel').hidden = mode === 'hpa';
    $('humanStudyView').hidden = !this.studyView;
    $('humanIshViewer').hidden = mode !== 'ish';
    $('humanCellViewer').hidden = mode !== 'cells';
    $('humanStudyTitle').textContent = titles[mode];
    $('headline').textContent = mode === 'hpa' ? 'Human cortex' : titles[mode];
    $('intro').textContent = {
      hpa: 'Regional RNA measurements for 20 autism-associated genes.',
      anatomy: 'Explore the labeled human cortical surface.',
      allen: 'View one gene’s measured RNA across cortical regions.',
      cells: 'Explore published adult human cell-type annotations.',
      ish: 'Browse real gene-expression tissue sections from childhood donors.',
    }[mode];
    $('humanDataControls').replaceChildren();
    $('humanDataPanel').textContent = 'Loading source data…';
    $('humanModeNote').textContent = '';
    document.querySelector('.right').scrollTop = 0;
    this.api.restoreView();
    this.api.paint(null, this.opacity);
    if (mode === 'hpa') {
      this.api.native();
      return;
    }
    try {
      if (mode === 'anatomy' || mode === 'allen')
        await this.load('rna', 'assets/human-allen/expression.json');
      if (mode === 'cells') await this.load('cells', 'assets/human-cells/cells.json');
      if (mode === 'ish') await this.load('ish', 'assets/human-ish/experiments.json');
      if (token !== this.token) return;
      if (mode === 'anatomy' || mode === 'allen') this.buildSurfaceControls();
      if (mode === 'cells') this.buildCellControls();
      if (mode === 'ish') this.buildIshControls();
      this.refresh();
    } catch (e) {
      if (token !== this.token) return;
      $('humanDataPanel').replaceChildren();
      const p = document.createElement('p');
      p.textContent = e.message;
      const retry = document.createElement('button');
      retry.textContent = 'Retry';
      retry.onclick = () => this.setMode(mode);
      $('humanDataPanel').append(p, retry);
    }
  }
  setRegion(p) {
    this.selected = p;
    if (this.mode === 'allen' || this.mode === 'anatomy') this.refresh();
  }
  field(id, label, tag = 'select') {
    const l = document.createElement('label');
    l.htmlFor = id;
    l.textContent = label;
    const input = document.createElement(tag);
    input.id = id;
    $('humanDataControls').append(l, input);
    return input;
  }
  buildSurfaceControls() {
    if (this.mode === 'allen') {
      const g = this.field('humanRnaGene', 'Gene (20 autism-associated genes)', 'input');
      g.type = 'search';
      g.value = this.gene;
      g.setAttribute('list', 'humanGeneOptions');
      g.autocomplete = 'off';
      const dl = document.createElement('datalist');
      dl.id = 'humanGeneOptions';
      for (const gene of this.data.rna.genes) {
        const o = document.createElement('option');
        o.value = gene;
        dl.append(o);
      }
      $('humanDataControls').append(dl);
      const go = document.createElement('button');
      go.textContent = 'Show gene';
      go.onclick = () => {
        const gene = g.value.trim().toUpperCase();
        if (!this.data.rna.genes.includes(gene)) {
          $('humanModeNote').textContent = 'Choose one of the 20 listed genes.';
          return;
        }
        this.gene = gene;
        this.buildProbeOptions();
        this.refresh();
      };
      g.onkeydown = (e) => {
        if (e.key === 'Enter') go.click();
      };
      $('humanDataControls').append(go);
      this.field('humanRnaProbe', 'Microarray probe').onchange = () => this.refresh();
      this.buildProbeOptions();
      const d = this.field('humanRnaDonor', 'Donor');
      options(
        d,
        [
          ['all', 'All donors · equal donor weights'],
          ...this.data.rna.donors.map((d) => [String(d.id), `${d.name} · ${d.age}`]),
        ],
        this.donor,
      );
      d.onchange = () => {
        this.donor = d.value;
        this.refresh();
      };
    }
    const opacity = this.field('humanSurfaceOpacity', 'Cortex opacity', 'input');
    opacity.type = 'range';
    opacity.min = '0.15';
    opacity.max = '1';
    opacity.step = '0.05';
    opacity.value = this.opacity;
    opacity.setAttribute('aria-valuetext', `${Math.round(this.opacity * 100)} percent`);
    const out = document.createElement('output');
    out.id = 'humanOpacityValue';
    out.textContent = `${Math.round(this.opacity * 100)}%`;
    $('humanDataControls').append(out);
    opacity.oninput = () => {
      this.opacity = Number(opacity.value);
      out.textContent = `${Math.round(this.opacity * 100)}%`;
      opacity.setAttribute('aria-valuetext', `${Math.round(this.opacity * 100)} percent`);
      this.refresh();
    };
  }
  buildProbeOptions() {
    const ps = probesForGene(this.data.rna, this.gene);
    options(
      $('humanRnaProbe'),
      ps.map((p) => [String(p.id), `${p.id} · ${p.name}`]),
      String(ps[0].id),
    );
  }
  refresh() {
    if (this.mode === 'anatomy' && this.data.rna) this.renderAnatomy();
    if (this.mode === 'allen' && this.data.rna) this.renderRna();
    if (this.mode === 'cells' && this.data.cells) this.renderCells();
    if (this.mode === 'ish' && this.data.ish) this.renderIsh();
  }
  refreshSurface() {
    if (this.mode === 'anatomy' || this.mode === 'allen') this.refresh();
  }
  regionTitle() {
    return this.selected
      ? `${this.api.pretty(this.selected)} · ${this.selected.userData.hemisphere}`
      : 'Select a cortical region';
  }
  renderAnatomy() {
    $('humanModeNote').textContent =
      'DKT cortical regions. Click the surface or select a region below.';
    this.api.paint(
      (p) => this.data.rna.anatomical_colors[p.userData.name] || '#bcbcbc',
      this.opacity,
    );
    $('humanDataPanel').innerHTML =
      `<h2>${esc(this.regionTitle())}</h2><p>BigBrain reference cortex with DKT labels. Colors identify anatomical parcels.</p><p>Opacity: ${Math.round(this.opacity * 100)}%.</p><h3>Sources</h3><p>${link('https://www.bigbrainproject.org/', 'BigBrain')} · ${link('assets/ATLAS_REFERENCES.txt', 'DKT and registration credits')}</p><p>${link('assets/NeuroAtlas_BigBrain_Cortex.glb', 'Cortical model (.glb)')}</p>`;
    this.api.caption('DKT region colors · BigBrain cortex');
  }
  renderRna() {
    const d = this.data.rna;
    this.rnaSummary = summarizeHumanRna(d, $('humanRnaProbe').value, this.donor);
    const s = this.rnaSummary,
      r = this.selected ? s.regions[this.selected.userData.id] : null;
    this.api.paint(
      (p) => rnaColor(s.regions[p.userData.id]?.value ?? null, s.min, s.max),
      this.opacity,
    );
    $('humanModeNote').textContent =
      'Adult reference RNA · six donors, ages 24–57. Select a gene, donor and cortical region.';
    const panel = $('humanDataPanel');
    panel.innerHTML = `<h2>${esc(this.regionTitle())}</h2><h3>${esc(this.gene)} RNA</h3><div class="human-measure">${number(r?.value ?? null)}</div><p>log₂ normalized microarray signal</p>
      <div class="human-rna-scale" style="background:linear-gradient(to right,${RNA_COLORS.join(',')})"></div><div class="human-scale-ends"><span>${number(s.min)}</span><span>${number(s.max)}</span></div><p class="human-small">Scale spans mapped regions for this probe and donor selection. Gray = no mapped measurement.</p>
      <p>${r?.sampleCount || 0} tissue samples · ${r?.donorCount || 0} donor${r?.donorCount === 1 ? '' : 's'} in this parcel. ${Object.values(s.regions).filter((r) => r.value !== null).length}/${Object.keys(s.regions).length} cortical parcels have mapped values for this selection.</p>
      <p class="human-small">Same-named source anatomy; approximate parcel match. Samples are not spatially registered to BigBrain.</p>
      <details><summary>Source measurements and mapping</summary><p>${esc(r?.mapping.source_names.join('; ') || 'No conservative anatomical match for this parcel.')}</p>
      <p>Probe ${s.probe.id} (${esc(s.probe.name)}). ${esc(s.probe['gene-name'])}.</p>
      <p>Average samples within each donor, then average donor means equally. No probes are pooled. Detection/reliability filtering has not been applied. This scale measures RNA signal, not nTPM.</p>
      <table><thead><tr><th>Donor</th><th>n</th><th>Mean</th></tr></thead><tbody>${(r?.donorMeans || []).map((a) => `<tr><td>${esc(d.donors.find((x) => x.id === a.id)?.name)}</td><td>${a.n}</td><td>${number(a.mean)}</td></tr>`).join('')}</tbody></table></details>
      <p>${link(d.documentation_url, 'Allen microarray methods')} · ${link('methods.html#human-data', 'Data and limitations')}</p><button id="humanRnaDownload">Download regional source values (CSV)</button>`;
    $('humanRnaDownload').onclick = () =>
      download(
        `${this.gene}-probe-${s.probe.id}-${this.selected?.userData.id || 'region'}.csv`,
        csv([
          ['gene', 'probe_id', 'well_id', 'donor', 'donor_age', 'source_structure', 'log2_signal'],
          ...(r?.samples || []).map((x) => [
            this.gene,
            s.probe.id,
            x.sample.well,
            x.donor.name,
            x.donor.age,
            x.structure.name,
            x.value,
          ]),
        ]),
      );
    this.api.caption(`${this.gene} · Allen adult RNA · log₂ microarray signal`);
  }
  buildCellControls() {
    const d = this.data.cells;
    options(
      this.field('humanCellDonor', 'Donor'),
      [
        ['all', 'All eight donors'],
        ...d.donors.map((x) => [x.id, `${x.id} · ${x.count.toLocaleString()} nuclei`]),
      ],
      'all',
    );
    options(
      this.field('humanCellClass', 'Cell class'),
      [
        ['all', 'All cell classes'],
        ...[...new Set(d.types.map((t) => t.class))].sort().map((x) => [x, x]),
      ],
      'all',
    );
    options(
      this.field('humanCellColor', 'Color by'),
      [
        ['class', 'Cell class'],
        ['subclass', 'Subclass'],
        ['type', 'Transcriptomic type'],
      ],
      'class',
    );
    this.field('humanCellType', 'Transcriptomic type');
    this.cellType = 'all';
    this.updateCellTypeOptions();
    $('humanCellDonor').onchange = () => this.renderCells();
    $('humanCellColor').onchange = () => this.renderCells();
    $('humanCellClass').onchange = () => {
      this.cellType = 'all';
      this.updateCellTypeOptions();
      this.renderCells();
    };
    $('humanCellType').onchange = () => {
      this.cellType = $('humanCellType').value;
      this.renderCells();
    };
    const id = this.field('humanNucleusSearch', 'Find nucleus by source ID', 'input');
    id.type = 'search';
    id.placeholder = 'e.g. F1S4_160106_001_B01';
    const find = document.createElement('button');
    find.textContent = 'Find nucleus';
    find.onclick = () => {
      const c = d.cells.find((c) => c[0] === id.value.trim());
      if (c) {
        $('humanCellDonor').value = 'all';
        $('humanCellClass').value = 'all';
        this.cellType = 'all';
        this.updateCellTypeOptions();
        this.renderCells();
        this.selectedCell = c;
        this.drawCells();
        this.showCell(c);
      } else $('humanModeNote').textContent = 'No matching source nucleus ID.';
    };
    id.onkeydown = (e) => {
      if (e.key === 'Enter') find.click();
    };
    $('humanDataControls').append(find);
    $('humanCellCanvas').onclick = (e) => {
      const rect = $('humanCellCanvas').getBoundingClientRect(),
        x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      let best = null,
        dist = 144;
      for (const p of this.plotPoints || []) {
        const a = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (a < dist) {
          dist = a;
          best = p.cell;
        }
      }
      if (best) {
        this.selectedCell = best;
        this.drawCells();
        this.showCell(best);
      }
    };
  }
  updateCellTypeOptions() {
    const c = $('humanCellClass').value;
    options(
      $('humanCellType'),
      [
        ['all', 'All matching types'],
        ...this.data.cells.types.flatMap((t, i) =>
          c === 'all' || t.class === c ? [[String(i), t.name]] : [],
        ),
      ],
      this.cellType,
    );
  }
  renderCells() {
    const d = this.data.cells;
    this.filteredCells = filterHumanCells(d, {
      donor: $('humanCellDonor').value,
      className: $('humanCellClass').value,
      type: this.cellType,
    });
    this.selectedCell = null;
    $('humanModeNote').textContent =
      'Adult MTG reference nuclei. Dot positions show t-SNE expression similarity, not brain locations.';
    $('humanCellCount').textContent =
      `${this.filteredCells.length.toLocaleString()} / ${d.record_count.toLocaleString()} nuclei · 75 source types`;
    const counts = new Map();
    for (const c of this.filteredCells) counts.set(c[3], (counts.get(c[3]) || 0) + 1);
    const colorKey = $('humanCellColor').value;
    const values = [
      ...new Set(d.types.map((t) => (colorKey === 'type' ? t.name : t[colorKey]))),
    ].sort();
    const base = {
      GABAergic: '#e49759',
      Glutamatergic: '#61bdd5',
      'Non-neuronal': '#bb93d8',
      'Non neuronal': '#bb93d8',
    };
    this.cellColors = Object.fromEntries(
      values.map((v, i) => [
        v,
        colorKey === 'class' ? base[v] || '#bb93d8' : `hsl(${(i * 137.508) % 360} 62% 64%)`,
      ]),
    );
    this.typeColor = (t) => this.cellColors[colorKey === 'type' ? t.name : t[colorKey]];
    $('humanDataPanel').innerHTML =
      `<h2>Human MTG cell types</h2><p>Middle temporal gyrus · adult reference donors</p><p>${this.filteredCells.length.toLocaleString()} nuclei shown. Color: ${esc(colorKey)}.</p>
      <div id="humanCellLegend" class="human-cell-legend">${values.map((v) => `<span><i style="background:${this.cellColors[v]}"></i>${esc(v)}</span>`).join('')}</div>
      <div id="humanNucleusDetail" aria-live="polite"><p>Select a dot to inspect its source ID and annotation.</p></div>
      <details><summary>Types in this selection (${counts.size})</summary><table><thead><tr><th>Type</th><th>Nuclei</th></tr></thead><tbody>${[
        ...counts,
      ]
        .sort((a, b) => b[1] - a[1])
        .map(([i, n]) => `<tr><td>${esc(d.types[i].name)}</td><td>${n}</td></tr>`)
        .join('')}</tbody></table></details>
      <details><summary>Dataset and selection</summary><p>${esc(d.count_note)}</p><p>Every released nucleus retains its source t-SNE position, type, donor and hemisphere. No cells are placed into the 3D cortex. Source disease labels: ${esc(d.disease_labels.join(', '))}.</p></details>
      <p>${link(d.source_url, 'Allen dataset')} · ${link('https://doi.org/10.1038/s41586-019-1506-7', 'Hodge et al., 2019')}</p><button id="humanCellDownload">Download shown nuclei (CSV)</button><button id="humanLocateMtg">Show MTG anatomy</button>`;
    $('humanCellDownload').onclick = () =>
      download(
        'human-mtg-nuclei.csv',
        csv([
          [
            'source_id',
            'tsne_1',
            'tsne_2',
            'type',
            'class',
            'subclass',
            'donor',
            'age_days',
            'hemisphere',
          ],
          ...this.filteredCells.map((c) => [
            c[0],
            c[1],
            c[2],
            d.types[c[3]].name,
            d.types[c[3]].class,
            d.types[c[3]].subclass,
            d.donors[c[4]].id,
            c[5],
            c[6],
          ]),
        ]),
      );
    $('humanLocateMtg').onclick = async () => {
      await this.setMode('anatomy');
      this.api.selectRegion('middletemporal', 'left');
    };
    this.drawCells();
  }
  drawCells() {
    const canvas = $('humanCellCanvas'),
      rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || !this.filteredCells) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, rect.width, rect.height);
    const cells = this.data.cells.cells,
      xs = cells.map((c) => c[1]),
      ys = cells.map((c) => c[2]),
      minX = Math.min(...xs),
      maxX = Math.max(...xs),
      minY = Math.min(...ys),
      maxY = Math.max(...ys);
    const scale = Math.min((rect.width - 50) / (maxX - minX), (rect.height - 50) / (maxY - minY)),
      cx = rect.width / 2,
      cy = rect.height / 2;
    this.plotPoints = [];
    for (const c of this.filteredCells) {
      const x = cx + (c[1] - (minX + maxX) / 2) * scale,
        y = cy - (c[2] - (minY + maxY) / 2) * scale;
      this.plotPoints.push({ x, y, cell: c });
      ctx.fillStyle = this.typeColor(this.data.cells.types[c[3]]);
      ctx.beginPath();
      ctx.arc(x, y, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.selectedCell) {
      const p = this.plotPoints.find((p) => p.cell === this.selectedCell);
      if (p) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#aaa';
    ctx.font = '12px Arial';
    ctx.fillText('t-SNE 1', Math.max(8, rect.width - 65), rect.height - 10);
    ctx.fillText('t-SNE 2', 8, 18);
  }
  showCell(c) {
    const d = this.data.cells,
      t = d.types[c[3]];
    $('humanNucleusDetail').innerHTML =
      `<h3>${esc(t.name)}</h3><p>${esc(c[0])}</p><p>${esc(t.class)} · ${esc(t.subclass)}</p><p>Donor ${esc(d.donors[c[4]].id)} · ${c[5] === null ? 'age not provided' : `${(c[5] / 365).toFixed(1)} years (source age in days)`} · ${esc(c[6])} hemisphere</p><p>t-SNE: ${c[1]}, ${c[2]}</p>`;
  }
  buildIshControls() {
    const d = this.data.ish;
    options(
      this.field('humanIshGene', 'Gene'),
      d.genes.map((g) => [g, g]),
      'NRXN1',
    );
    options(
      this.field('humanIshCondition', 'Source donor group'),
      [
        ['all', 'Autism and control'],
        ['autism', 'Autism'],
        ['control', 'Control'],
      ],
      'all',
    );
    options(
      this.field('humanIshAge', 'Source donor age'),
      [
        ['all', 'All source ages'],
        ...[...new Set(d.experiments.map((e) => e.age_years))]
          .sort((a, b) => a - b)
          .map((a) => [String(a), `${a} years`]),
      ],
      'all',
    );
    this.field('humanIshExperiment', 'Experiment');
    options(
      this.field('humanIshView', 'Image'),
      [
        ['stain', 'Original ISH stain · source colors'],
        ['mask', 'Allen detection mask · source analysis'],
      ],
      'stain',
    );
    const slice = this.field('humanIshSection', 'Tissue section', 'input');
    slice.type = 'range';
    slice.min = '0';
    slice.step = '1';
    const out = document.createElement('output');
    out.id = 'humanIshSectionValue';
    $('humanDataControls').append(out);
    this.ishZoom = 1;
    this.zoomIsh(1);
    this.ishSelection = null;
    this.ishIndex = null;
    const change = () => {
      this.ishSelection = null;
      this.ishIndex = null;
      this.renderIsh();
    };
    for (const id of ['humanIshGene', 'humanIshCondition', 'humanIshAge']) $(id).onchange = change;
    $('humanIshExperiment').onchange = () => {
      this.ishSelection = Number($('humanIshExperiment').value);
      this.ishIndex = null;
      this.renderIsh();
    };
    $('humanIshView').onchange = () => this.renderIsh();
    slice.oninput = () => {
      this.ishIndex = Number(slice.value);
      this.renderIsh();
    };
    $('humanIshZoomIn').onclick = () => this.zoomIsh(1.25);
    $('humanIshZoomOut').onclick = () => this.zoomIsh(0.8);
    $('humanIshPixels').onclick = () => {
      const image = $('humanIshImage'),
        frame = $('humanIshImageFrame');
      const fit = fitIshImage(
        image.naturalWidth,
        image.naturalHeight,
        frame.clientWidth,
        frame.clientHeight,
      );
      if (fit) {
        this.ishZoom = 1 / fit.fitScale;
        this.layoutIshImage();
      }
    };
    const frame = $('humanIshImageFrame');
    frame.onpointerdown = (e) => {
      if (e.button !== 0 || this.ishZoom <= 1) return;
      this.ishPan = { x: e.clientX, y: e.clientY, left: frame.scrollLeft, top: frame.scrollTop };
      frame.setPointerCapture(e.pointerId);
    };
    frame.onpointermove = (e) => {
      if (!this.ishPan) return;
      frame.scrollLeft = this.ishPan.left - (e.clientX - this.ishPan.x);
      frame.scrollTop = this.ishPan.top - (e.clientY - this.ishPan.y);
    };
    frame.onpointerup = frame.onpointercancel = () => {
      this.ishPan = null;
    };
    $('humanIshReset').onclick = () => {
      this.ishZoom = 1;
      this.zoomIsh(1);
    };
  }
  layoutIshImage() {
    const image = $('humanIshImage'),
      frame = $('humanIshImageFrame');
    const fit = fitIshImage(
      image.naturalWidth,
      image.naturalHeight,
      frame.clientWidth,
      frame.clientHeight,
      this.ishZoom || 1,
    );
    if (!fit) return;
    image.style.width = `${fit.width}px`;
    image.style.height = `${fit.height}px`;
    frame.style.cursor = this.ishZoom > 1 ? 'grab' : 'default';
    $('humanIshZoomValue').textContent = `${(this.ishZoom || 1).toFixed(2)}× fit`;
  }
  zoomIsh(factor) {
    this.ishZoom = Math.max(1, Math.min(16, this.ishZoom * factor));
    this.layoutIshImage();
    if (this.ishZoom === 1) {
      $('humanIshImageFrame').scrollLeft = 0;
      $('humanIshImageFrame').scrollTop = 0;
    }
  }
  renderIsh() {
    const d = this.data.ish,
      rows = filterHumanIsh(d, {
        gene: $('humanIshGene').value,
        condition: $('humanIshCondition').value,
        age: $('humanIshAge').value,
      });
    if (!rows.some((e) => e.id === this.ishSelection))
      this.ishSelection = (rows.find((e) => e.id === 100034871) || rows[0])?.id;
    options(
      $('humanIshExperiment'),
      rows.map((e) => [String(e.id), `${e.id} · ${e.donor} · ${e.age} · ${e.condition}`]),
      String(this.ishSelection),
    );
    const e = rows.find((e) => e.id === this.ishSelection),
      section = $('humanIshSection'),
      image = $('humanIshImage');
    $('humanModeNote').textContent =
      'Real NRXN1/CNTNAP2 cortical tissue sections · donor ages 2–14. Ages select specimens, not a developmental time series.';
    $('humanIshExperiment').disabled = !e;
    section.disabled = !e;
    $('humanIshView').disabled = !e;
    if (!e) {
      image.hidden = true;
      $('humanIshImageStatus').textContent = 'No experiments match these filters.';
      $('humanIshSectionValue').textContent = '';
      $('humanDataPanel').innerHTML =
        '<h2>No matching specimens</h2><p>Choose another donor age or group.</p>';
      $('humanIshCaption').textContent = '';
      return;
    }
    if (this.ishIndex === null || this.ishIndex >= e.images.length)
      this.ishIndex = e.images.findIndex((i) => i.id === e.default_image_id);
    const im = e.images[this.ishIndex],
      view = $('humanIshView').value;
    section.max = String(e.images.length - 1);
    section.value = String(this.ishIndex);
    $('humanIshSectionValue').textContent =
      `Section ${im.section_number} · ${this.ishIndex + 1} / ${e.images.length}`;
    const url = sourceIshImageUrl(im.id, view);
    $('humanIshSourceViewer').href = e.source_url;
    image.hidden = false;
    image.alt = `${e.gene} ${view === 'stain' ? 'RNA in situ hybridization tissue stain' : 'Allen expression-detection mask'}, ${e.tissue}, ${e.donor}, ${e.age}, ${e.condition}, section ${im.section_number}`;
    const status = $('humanIshImageStatus');
    if (image.dataset.source !== url) {
      image.dataset.source = url;
      image.hidden = true;
      status.textContent = 'Loading detailed Allen source image…';
      const imageToken = (this.imageToken = (this.imageToken || 0) + 1);
      image.onload = () => {
        if (this.mode !== 'ish' || this.imageToken !== imageToken) return;
        image.hidden = false;
        status.textContent = `${image.naturalWidth.toLocaleString()} × ${image.naturalHeight.toLocaleString()} source pixels · ${view === 'stain' ? 'original stain colors' : 'Allen detection-mask colors'}`;
        this.layoutIshImage();
      };
      image.onerror = () => {
        if (this.mode !== 'ish' || this.imageToken !== imageToken) return;
        image.hidden = true;
        status.textContent =
          'Section image unavailable. Try another section or open the Allen source.';
      };
      image.src = url;
    } else if (image.complete && image.naturalWidth > 0) {
      image.hidden = false;
      status.textContent = `${image.naturalWidth.toLocaleString()} × ${image.naturalHeight.toLocaleString()} source pixels · ${view === 'stain' ? 'original stain colors' : 'Allen detection-mask colors'}`;
      this.layoutIshImage();
    } else {
      image.hidden = true;
      status.textContent = image.complete
        ? 'Section image unavailable. Try another section or open the Allen source.'
        : 'Loading detailed Allen source image…';
    }
    $('humanIshCaption').textContent =
      `${e.gene} · ${e.tissue} · ${e.age} · ${e.condition} donor · section ${im.section_number}`;
    $('humanDataPanel').innerHTML =
      `<h2>${esc(e.gene)} · ${esc(e.tissue)}</h2><p>${esc(e.age)} · ${esc(e.condition)} donor</p><p>Donor ${esc(e.donor)} · experiment ${e.id}</p><p>${e.images.length} source sections · ${rows.length} matching experiments</p>
      <h3>${view === 'stain' ? 'Original colorimetric ISH' : 'Allen detection mask'}</h3><p>${view === 'stain' ? 'Original Allen tissue stain showing RNA detected by the gene-specific probe.' : 'Blue-to-red colors indicate the algorithm’s expression-detection probability, from low to high.'}</p>
      <p class="human-small">Individual tissue sections, not a registered 3D volume. Stain and detection masks are not calibrated for quantitative autism-versus-control comparisons.</p>
      <p>${link(e.source_url, 'Open Allen experiment')} · ${link(url, 'Open detailed source image')}</p><p>${link(d.source_url, 'ISH methods')} · ${link('assets/human-ish/experiments.json', 'Download experiment metadata')}</p>`;
  }
}
