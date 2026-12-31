import { fetchVector } from './mouse-expression-data.js';
import { createProjection } from './mouse-projection.js?v=weight-1';
import {
  decodeExpression,
  expressionPalette,
  expressionBin,
  expressionSummary,
} from './mouse-cell-expression-utils.js?v=projection-1';

const el = (tag, text) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
};
const scoreText = (score) => Number(score.toPrecision(5)).toString();

export function createCellExpression({ cellMetadata, onChange, root = 'assets/', signal }) {
  const BASE = root + 'mouse-cell-expression/';
  const panel = el('section');
  panel.id = 'mouseCellGenePanel';
  panel.className = 'cell-gene-panel';
  panel.hidden = true;
  const heading = el('h3', 'ABC gene expression'),
    specimen = el('p', cellMetadata.dataset + ' · adult mouse · measured RNA');
  const searchLabel = el('label', 'Search the measured gene panel'),
    search = el('input');
  search.id = 'mouseCellGeneSearch';
  search.type = 'search';
  search.placeholder = 'e.g. Met, Pvalb, Aqp4';
  searchLabel.htmlFor = search.id;
  const label = el('label', 'Gene to color'),
    select = el('select');
  select.id = 'mouseCellGene';
  label.htmlFor = select.id;
  const available = el('p');
  available.id = 'mouseCellGeneAvailability';
  const status = el('p', '');
  status.id = 'mouseCellGeneStatus';
  status.setAttribute('role', 'status');
  const legend = el('div');
  legend.id = 'mouseCellGeneScale';
  const bar = el('div');
  bar.className = 'cell-gene-gradient';
  const endpoints = el('p');
  endpoints.className = 'cell-gene-endpoints';
  const low = el('span', '0'),
    high = el('span');
  const zero = el('span', '0');
  zero.hidden = true;
  endpoints.append(low, zero, high);
  legend.append(bar, endpoints);
  const scaleNote = el(
    'p',
    'Allen log2-normalized RNA · scale fixed per gene. The upper 1% saturates in color; click a cell for its numeric value.',
  );
  const summary = el('p');
  summary.id = 'mouseCellGeneSummary';
  const source = el('a', 'Measured matrix and processing ↗');
  source.href =
    cellMetadata.dataset === 'Zhuang-ABCA-1'
      ? cellMetadata.source_url
      : 'assets/mouse-cells/methods.html#expression';
  source.target = '_blank';
  source.rel = 'noreferrer';
  const details = el('details');
  details.append(
    el('summary', 'Dataset & measurement details'),
    el(
      'p',
      'These are RNA measurements in one adult wild-type mouse—not protein levels, autism-specific measurements, or data from children. Zero does not prove biological absence.',
    ),
    source,
  );
  const modeLabel = el('label', 'Cell colors'),
    mode = el('select');
  modeLabel.htmlFor = mode.id = 'cellColorSource';
  mode.append(
    new Option('Measured RNA', 'measured'),
    new Option('Gene pattern projection', 'projection'),
    new Option('Neighbor estimate · experimental', 'estimate'),
  );
  const explanation = el(
    'p',
    'Mean RNA of 3–8 other cells within 50 µm in the same section and region. Gray dots lack support. Estimates can blur cell-type differences. Grids and summaries always use measurements.',
  );
  explanation.hidden = true;
  let estimates = null;
  const projecting = () => mode.value === 'projection';
  const projection = createProjection({
    base: BASE,
    onChange() {
      if (!enabled || !projecting()) return;
      updateLegend();
      onChange();
    },
  });
  panel.append(
    heading,
    specimen,
    modeLabel,
    mode,
    label,
    select,
    projection.panel,
    explanation,
    legend,
    scaleNote,
    status,
    searchLabel,
    search,
    available,
    summary,
    details,
  );
  let metadata,
    gene,
    values = null,
    enabled = false,
    sequence = 0,
    pendingInit;
  const cache = new Map();
  const palette = expressionPalette(),
    signedPalette = expressionPalette(true);
  const toCss = (c) => 'rgb(' + c.join(',') + ')';
  const css = palette.map(toCss),
    signedCss = signedPalette.map(toCss);
  function updateLegend() {
    const result = projection.current;
    const signed = result?.minimum < 0;
    const colors = signed ? signedCss : css;
    bar.style.background =
      'linear-gradient(to right,' + [0, 64, 128, 192, 255].map((i) => colors[i]).join(',') + ')';
    zero.hidden = !signed;
    legend.hidden = projecting() && !result;
    if (projecting()) {
      scaleNote.textContent = 'The expression grid uses measured ' + gene.symbol + ' RNA only.';
      if (!result) {
        scaleNote.textContent = 'Cells stay gray until scoring finishes. ' + scaleNote.textContent;
        return;
      }
      low.textContent = scoreText(result.minimum);
      high.textContent = scoreText(result.maximum);
      bar.hidden = endpoints.hidden = !result.maximum;
      scaleNote.textContent =
        result.name +
        ' · ' +
        (result.binary
          ? 'genes detected per cell. Scale ends at the observed maximum.'
          : result.maximum
            ? 'derived score per cell.'
            : 'all scores are zero.') +
        ' ' +
        scaleNote.textContent;
      return;
    }
    bar.hidden = endpoints.hidden = false;
    low.textContent = '0';
    high.textContent = gene.color_max.toFixed(3) + '+';
    scaleNote.textContent =
      'Allen log2-normalized RNA · color limit fixed at the measured 99th percentile. Click a cell for its value.';
  }
  function updateSource() {
    const active = projecting();
    for (const item of [label, select, searchLabel, search, available, status])
      item.hidden = active;
    explanation.hidden = mode.value !== 'estimate';
    specimen.textContent =
      cellMetadata.dataset +
      ' · ' +
      (active
        ? 'gene pattern scores'
        : explanation.hidden
          ? 'measured RNA'
          : 'experimental neighbor estimates');
    if (active) projection.show(metadata);
    else projection.hide();
    updateLegend();
  }
  async function init() {
    if (pendingInit) return pendingInit;
    pendingInit = (async () => {
      const response = await fetch(BASE + 'metadata.json', { signal });
      if (!response.ok) throw Error('Expression metadata HTTP ' + response.status);
      metadata = await response.json();
      if (
        metadata.cell_point_sha256 !== cellMetadata.point_sha256 ||
        metadata.included_cells !== cellMetadata.rendered_cells
      )
        throw Error('Expression values belong to a different cell release.');
      gene = metadata.genes.find((g) => g.symbol === 'Met') || metadata.genes[0];
      renderOptions();
    })().catch((e) => {
      pendingInit = null;
      throw e;
    });
    return pendingInit;
  }
  function renderOptions() {
    if (!metadata) return;
    const q = search.value.trim().toLowerCase(),
      matches = metadata.genes.filter((g) => g.symbol.toLowerCase().includes(q));
    select.replaceChildren();
    if (!matches.some((g) => g.symbol === gene.symbol)) {
      const current = el('option', `${gene.symbol} · currently selected`);
      current.value = gene.symbol;
      select.append(current);
    }
    for (const g of matches) {
      const o = el('option', g.symbol);
      o.value = g.symbol;
      select.append(o);
    }
    select.value = gene.symbol;
    select.disabled = !matches.length;
    const panelMatches = metadata.panel.filter((g) => g.gene_symbol.toLowerCase().includes(q));
    available.textContent = matches.length
      ? `${matches.length} of ${metadata.genes.length} demo genes match · ${metadata.matrix_genes} genes measured in the source panel. Met is the only overlap with our 20 human candidates.${q ? ' Search filters the list; select a gene to change the display.' : ''}`
      : panelMatches.length
        ? `Measured in the source panel, but not packaged in this 20-gene demo: ${panelMatches
            .slice(0, 6)
            .map((g) => g.gene_symbol)
            .join(', ')}. The displayed gene remains ${gene.symbol}.`
        : `No matching gene in this mouse's measured panel. Unavailable is not zero; no values are inferred. The displayed gene remains ${gene.symbol}.`;
  }
  async function loadEstimate(next) {
    const base = root + 'mouse-neighbors/';
    const response = await fetch(base + 'metadata.json', { signal });
    if (!response.ok) throw Error('Estimate metadata unavailable');
    const m = await response.json(),
      record = m.genes[next.symbol];
    if (m.cell_sha256 !== cellMetadata.point_sha256 || record?.source !== next.sha256)
      throw Error('Different source release');
    const vector = new Float32Array(await fetchVector(base + next.file, record.sha256, signal));
    if (vector.length !== metadata.included_cells) throw Error('Estimate length mismatch');
    return vector;
  }
  mode.onchange = () => {
    if (projecting()) {
      // Preserve the selected measurement for the independent expression grid.
      estimates = null;
      updateSource();
      onChange();
    } else loadGene(gene);
  };
  async function loadGene(next) {
    estimates = null;
    const token = ++sequence;
    gene = next;
    values = null;
    renderOptions();
    updateSource();
    status.textContent = `Loading ${gene.symbol} measured RNA…`;
    onChange();
    try {
      let result = cache.get(next.symbol);
      if (!result) {
        const raw = await fetchVector(BASE + next.file, next.sha256, signal);
        result = decodeExpression(raw, metadata.included_cells);
        if (token !== sequence) return;
        cache.set(next.symbol, result);
        if (cache.size > 3) cache.delete(cache.keys().next().value);
      }
      if (token !== sequence) return;
      values = result;
      if (mode.value === 'estimate') {
        try {
          const predicted = await loadEstimate(next);
          if (token !== sequence) return;
          estimates = predicted;
          status.textContent =
            next.symbol + ' · estimated from neighboring cells. Original RNA is shown on click.';
        } catch (error) {
          if (token !== sequence) return;
          status.textContent = 'Estimates unavailable. ' + error.message;
        }
      } else
        status.textContent = `${next.symbol} · measured RNA for ${result.length.toLocaleString()} / ${metadata.included_cells.toLocaleString()} displayed-source cells · exact cell-ID join`;
    } catch (e) {
      if (token !== sequence) return;
      status.textContent = `${next.symbol} expression unavailable: ${e.message}. Gray dots mean data unavailable, not zero.`;
    }
    onChange();
  }
  select.onchange = () => {
    const next = metadata.genes.find((g) => g.symbol === select.value);
    if (next) loadGene(next);
  };
  search.oninput = renderOptions;
  return {
    panel,
    get palette() {
      return this.minimum < 0 ? signedPalette : palette;
    },
    get css() {
      return this.minimum < 0 ? signedCss : css;
    },
    get genes() {
      return metadata?.genes || [];
    },
    selectGene(symbol) {
      const next = metadata?.genes.find((g) => g.symbol === symbol);
      if (next) return loadGene(next);
    },
    get enabled() {
      return enabled;
    },
    get values() {
      return values;
    },
    get gene() {
      return gene;
    },
    async setEnabled(next) {
      enabled = next;
      panel.hidden = !next;
      if (!next) {
        sequence++;
        projection.hide();
        return;
      }
      try {
        await init();
        if (enabled) await loadGene(gene);
      } catch (e) {
        status.textContent = 'Expression unavailable: ' + e.message;
        onChange();
      }
    },
    get projecting() {
      return projecting();
    },
    get projection() {
      return projection.current;
    },
    get minimum() {
      return projection.current?.minimum ?? 0;
    },
    get maximum() {
      return projecting() ? projection.current?.maximum : gene?.color_max;
    },
    get displayValues() {
      if (projecting()) return projection.current?.values;
      return this.estimating ? estimates : values;
    },
    get estimating() {
      return mode.value === 'estimate';
    },
    bin(index) {
      const source = this.displayValues;
      return source ? expressionBin(source[index], this.maximum, this.minimum) : -1;
    },
    color(index) {
      const bin = this.bin(index);
      return bin < 0 ? '#7e8991' : this.css[bin];
    },
    describe(index) {
      if (projecting()) {
        const r = projection.current;
        if (!r) return 'No pattern scores yet. Run a projection to score this cell.';
        return (
          r.algorithm +
          ' · ' +
          r.name +
          ' · ' +
          scoreText(r.values[index]) +
          (r.binary ? ' of ' + r.geneCount + ' genes detected' : ' (derived score)') +
          (r.example ? ' · Illustrative example' : '')
        );
      }
      return values
        ? `${gene.symbol}: ${values[index].toFixed(6)} · ${metadata.units} (source log2p; not nTPM)` +
            (this.estimating
              ? ' · Neighbor estimate: ' +
                (Number.isFinite(estimates?.[index]) ? estimates[index].toFixed(6) : 'unavailable')
              : '')
        : 'Measured RNA unavailable/loading; not a zero value.';
    },
    summarize(indices) {
      if (projecting()) {
        const r = projection.current;
        const s = expressionSummary(r?.values, indices);
        summary.textContent = !r
          ? ''
          : !s.count
            ? 'No cells match the current filters.'
            : s.count.toLocaleString() +
              ' filtered cells · mean ' +
              (r.binary ? 'detected genes ' : 'score ') +
              scoreText(s.mean);
        return;
      }
      const s = expressionSummary(values, indices);
      summary.textContent = !values
        ? 'No measured values currently loaded in this scope.'
        : !s.count
          ? 'No cells match the current region, section and cell-type filters. Broaden a filter to show measured RNA.'
          : `${s.count.toLocaleString()} cells in current filters · ${s.nonzero.toLocaleString()} with values > 0 · mean ${s.mean.toFixed(4)} log2-normalized RNA. Average is of source log values.`;
    },
  };
}
