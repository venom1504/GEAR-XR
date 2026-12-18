import { appendRNA } from './mouse-additional.js';
import {
  decodeExpression,
  expressionPalette,
  expressionBin,
  expressionSummary,
} from './mouse-cell-expression-utils.js';
const BASE = 'assets/mouse-cell-expression/';
const el = (tag, text) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
};
export function createCellExpression({ cellMetadata, onChange }) {
  const panel = el('section');
  panel.id = 'mouseCellGenePanel';
  panel.className = 'cell-gene-panel';
  panel.hidden = true;
  const heading = el('h3', 'ABC gene expression'),
    specimen = el('p', 'Zhuang-ABCA-2 · adult mouse · measured RNA');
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
  endpoints.append(low, high);
  legend.append(bar, endpoints);
  const scaleNote = el(
    'p',
    'Allen log2-normalized RNA · scale fixed per gene. The upper 1% saturates in color; click a cell for its numeric value.',
  );
  const summary = el('p');
  summary.id = 'mouseCellGeneSummary';
  const source = el('a', 'Measured matrix and processing ↗');
  source.href = 'assets/mouse-cells/methods.html#expression';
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
    new Option('Neighbor estimate · experimental', 'estimate'),
  );
  const explanation = el(
    'p',
    'Mean RNA of 3–8 other cells within 50 µm in the same section and region. Gray dots lack support. Estimates can blur cell-type differences. Grids and summaries always use measurements.',
  );
  explanation.hidden = true;
  let estimates = null;
  panel.append(
    heading,
    specimen,
    label,
    select,
    modeLabel,
    mode,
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
    css = palette.map((c) => `rgb(${c.join(',')})`);
  bar.style.background = `linear-gradient(to right,${[0, 64, 128, 192, 255].map((i) => css[i]).join(',')})`;
  async function init() {
    if (pendingInit) return pendingInit;
    pendingInit = (async () => {
      const response = await fetch(BASE + 'metadata.json');
      if (!response.ok) throw Error('Expression metadata HTTP ' + response.status);
      metadata = await response.json();
      if (
        metadata.cell_point_sha256 !== cellMetadata.point_sha256 ||
        metadata.sources.matrix.sha256 !== cellMetadata.additional.matrix ||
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
  async function fetchVector(url, sha256) {
    const response = await fetch(url);
    if (!response.ok) throw Error('Expression HTTP ' + response.status);
    const compressed = await response.arrayBuffer();
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', compressed)),
      (x) => x.toString(16).padStart(2, '0'),
    ).join('');
    if (hash !== sha256) throw Error('Expression checksum mismatch.');
    const raw = await new Response(
      new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
    return raw;
  }
  async function loadEstimate(next) {
    const base = 'assets/mouse-neighbors/';
    const response = await fetch(base + 'metadata.json');
    if (!response.ok) throw Error('Estimate metadata unavailable');
    const m = await response.json(),
      record = m.genes[next.symbol];
    if (m.cell_sha256 !== cellMetadata.point_sha256 || record?.source !== next.sha256)
      throw Error('Different source release');
    const vector = new Float32Array(await fetchVector(base + next.file, record.sha256));
    if (vector.length !== metadata.included_cells) throw Error('Estimate length mismatch');
    return vector;
  }
  mode.onchange = () => loadGene(gene);
  async function loadGene(next) {
    estimates = null;
    explanation.hidden = mode.value !== 'estimate';
    specimen.textContent =
      'Zhuang-ABCA-2 · ' +
      (explanation.hidden ? 'measured RNA' : 'experimental neighbor estimates');
    scaleNote.textContent =
      'Allen log2-normalized RNA · color limit fixed at the measured 99th percentile. Click a cell for its value.';
    const token = ++sequence;
    gene = next;
    values = null;
    renderOptions();
    high.textContent = `${gene.color_max.toFixed(3)}+`;
    status.textContent = `Loading ${gene.symbol} measured RNA…`;
    onChange();
    try {
      let result = cache.get(next.symbol);
      if (!result) {
        const raw = await fetchVector(BASE + next.file, next.sha256);
        result = await appendRNA(
          decodeExpression(raw, metadata.included_cells),
          cellMetadata.additional,
          next.symbol,
        );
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
            next.symbol +
            ' · estimated from neighboring cells. Original RNA is shown on click. Unassigned cells have no estimate.';
        } catch (error) {
          if (token !== sequence) return;
          status.textContent = 'Estimates unavailable. ' + error.message;
        }
      } else
        status.textContent = `${next.symbol} · measured RNA for ${result.length.toLocaleString()} / ${cellMetadata.joined_registered_cells.toLocaleString()} displayed-source cells · exact cell-ID join`;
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
    palette,
    css,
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
    get estimating() {
      return mode.value === 'estimate';
    },
    bin(index) {
      const source = this.estimating ? estimates : values;
      return source ? expressionBin(source[index], gene.color_max) : -1;
    },
    color(index) {
      const bin = this.bin(index);
      return bin < 0 ? '#7e8991' : css[bin];
    },
    describe(index) {
      return values
        ? `${gene.symbol}: ${values[index].toFixed(6)} · ${metadata.units} (source log2p; not nTPM)` +
            (this.estimating
              ? ' · Neighbor estimate: ' +
                (Number.isFinite(estimates?.[index]) ? estimates[index].toFixed(6) : 'unavailable')
              : '')
        : 'Measured RNA unavailable/loading; not a zero value.';
    },
    summarize(indices) {
      const s = expressionSummary(values, indices);
      summary.textContent = !values
        ? 'No measured values currently loaded in this scope.'
        : !s.count
          ? 'No cells match the current region, section and cell-type filters. Broaden a filter to show measured RNA.'
          : `${s.count.toLocaleString()} cells in current filters · ${s.nonzero.toLocaleString()} with values > 0 · mean ${s.mean.toFixed(4)} log2-normalized RNA. Average is of source log values.`;
    },
  };
}
