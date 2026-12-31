import { createGenePicker } from './mouse-gene-picker.js?v=guide-2';
import { parsePattern, validateWeights, weightGuide } from './mouse-projection-input.js?v=guide-2';

const basis = 'Gene\tSet_A\tSet_B\nSlc17a7\t1\t0\nSlc17a6\t1\t0.5\nGad2\t0\t1\nSlc32a1\t0.5\t1';
const methods = {
  pca: {
    label: 'Principal Component Analysis (PCA)',
    description:
      'Scores each cell using the gene weights you provide. Use it to contrast two gene groups by giving them opposite signs. It does not learn new components.',
    example: 'Gene\tContrast\nSlc17a7\t0.5\nSlc17a6\t0.5\nGad2\t-0.5\nSlc32a1\t-0.5',
  },
  ls: {
    label: 'Least-squares optimization for NMF',
    description:
      'Fits several gene patterns together and allows negative scores. Use it to compare overlapping patterns when signed scores are useful.',
    example: basis,
  },
  nmf: {
    label: 'Fixed gene weights in NMF re-run',
    description:
      'Keeps your gene patterns fixed and estimates how much each contributes to a cell. Use it when contributions must be zero or positive.',
    example: basis,
  },
  binary: {
    label: 'Binary Gene Count',
    description:
      'Counts selected genes with RNA above zero in each cell. Use it when you care about how many genes are detected, regardless of expression level.',
    example: 'Slc17a7\nSlc17a6\nGad2\nSlc32a1',
  },
};

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (tag === 'button') node.type = 'button';
  return node;
}
function label(text, control, id) {
  const node = element('label', text);
  node.htmlFor = control.id = id;
  return node;
}

export function createProjection({ base, onChange }) {
  const panel = element('div');
  panel.id = 'mouseProjection';
  panel.hidden = true;
  const algorithm = element('select');
  for (const [key, method] of Object.entries(methods)) {
    algorithm.append(new Option(method.label, key));
  }
  const description = element('p');
  description.setAttribute('aria-live', 'polite');
  description.id = 'mouseProjectionDescription';
  algorithm.setAttribute('aria-describedby', description.id);
  const input = element('textarea');
  input.rows = 5;
  input.spellcheck = false;
  input.wrap = 'off';
  input.maxLength = 65536;
  const example = element('button', 'Example data');
  const browse = element('button', '1,122 genes');
  const custom = element('button', 'Load file');
  const picker = createGenePicker(() => reset());
  const sources = [example, browse, custom];
  const inputLabel = label('Gene pattern', input, 'mouseProjectionInput');
  const file = element('input');
  file.type = 'file';
  file.accept = '.csv,.tsv,.txt';
  file.hidden = true;
  const open = element('button', 'Choose CSV, TSV or TXT file');
  const actions = element('div');
  actions.className = 'projection-actions';
  actions.id = 'projectionSources';
  actions.setAttribute('role', 'group');
  actions.setAttribute('aria-label', 'Pattern source');
  actions.append(...sources);
  const hint = element('p');
  const info = element('details');
  const available = element('p');
  const inputHelp = element('summary');
  info.append(
    inputHelp,
    element(
      'p',
      'Paste or load a CSV, TSV or text file. Use one symbol or Ensembl ID per row, followed by up to 8 weight columns. Name the columns with a Gene header. A paired gene ID and symbol are also accepted.',
    ),
    available,
    element(
      'p',
      'The browser loads each requested gene’s Allen log2-normalized RNA file and computes scores locally.',
    ),
  );
  const run = element('button', 'Run projection');
  run.id = 'mouseProjectionRun';
  const progress = element('progress');
  progress.max = 1;
  progress.hidden = true;
  const status = element('p');
  status.id = 'mouseProjectionStatus';
  status.setAttribute('role', 'status');
  progress.setAttribute('aria-labelledby', status.id);
  const pattern = element('select');
  const patternLabel = label('Select pattern', pattern, 'mouseProjectionPattern');
  pattern.hidden = patternLabel.hidden = true;
  panel.append(
    label('Select algorithm', algorithm, 'mouseProjectionAlgorithm'),
    algorithm,
    description,
    actions,
    picker.panel,
    open,
    file,
    inputLabel,
    input,
    hint,
    info,
    run,
    progress,
    status,
    patternLabel,
    pattern,
  );

  let metadata,
    worker,
    results,
    revision = 0,
    source = example,
    customText = '',
    fullGenes;
  function stop() {
    worker?.terminate();
    worker = null;
    progress.hidden = true;
    run.textContent = 'Run projection';
  }
  function reset(message = '') {
    revision++;
    stop();
    status.textContent = message;
    status.classList.remove('projection-error');
    pattern.hidden = patternLabel.hidden = true;
    pattern.replaceChildren();
    if (results) {
      results = null;
      onChange();
    }
  }
  function fail(message) {
    reset(message);
    status.classList.add('projection-error');
  }
  function switchSource(next) {
    reset();
    source = next;
    for (const button of sources) button.setAttribute('aria-pressed', String(button === source));
    const method = methods[algorithm.value];
    description.textContent = method.description;
    picker.panel.hidden = source !== browse;
    if (source === browse) picker.show(metadata, algorithm.value);
    open.hidden = source !== custom;
    input.hidden = inputLabel.hidden = source === browse;
    input.readOnly = source === example;
    input.value = source === example ? method.example : customText;
    input.placeholder = 'Paste your gene list or weights here';
    inputLabel.textContent = source === example ? 'Example pattern' : 'Your gene pattern';
    hint.hidden = source === browse;
    hint.textContent =
      source === example
        ? 'Illustrative data. Choose another algorithm to see its example.'
        : 'Paste a pattern or choose a file. Your input stays here when you switch views.';
    if (source === custom) hint.textContent = weightGuide(algorithm.value);
    info.hidden = source !== custom;
  }
  for (const button of sources) button.onclick = () => switchSource(button);
  algorithm.onchange = () => switchSource(source);
  input.oninput = () => {
    customText = input.value;
    reset();
  };
  async function catalog() {
    if (fullGenes) return fullGenes.genes;
    const response = await fetch(base + 'panel/index.json');
    if (!response.ok) throw Error('Full gene catalog unavailable. Please retry.');
    const m = await response.json();
    const expected = new Map(metadata.panel.map((g) => [g.gene_symbol, g.gene_identifier]));
    if (
      m.dataset !== metadata.dataset ||
      m.included_cells !== metadata.included_cells ||
      m.cell_point_sha256 !== metadata.cell_point_sha256 ||
      m.genes.length !== expected.size ||
      new Set(m.genes.map((g) => g.symbol)).size !== expected.size ||
      m.genes.some((g) => !expected.has(g.symbol) || expected.get(g.symbol) !== g.identifier)
    )
      throw Error('Gene catalog does not match this specimen.');
    fullGenes = m;
    return fullGenes.genes;
  }
  open.onclick = () => file.click();
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    file.value = '';
    reset();
    if (source !== custom) switchSource(custom);
    if (selected.size > input.maxLength) return fail('Choose a text file up to 64 KB.');
    const token = revision;
    try {
      const text = await selected.text();
      if (token !== revision) return;
      input.value = text;
      input.oninput();
    } catch {
      if (token === revision) fail('Unable to read that file. Try pasting the table instead.');
    }
  };
  pattern.onchange = onChange;
  run.onclick = async () => {
    if (!progress.hidden) return reset('Projection canceled.');
    reset();
    const token = revision;
    try {
      const text = source === browse ? picker.text() : input.value;
      let availableGenes = metadata.genes;
      if (source !== example) {
        run.textContent = 'Cancel projection';
        progress.hidden = false;
        progress.value = 0;
        status.textContent = 'Checking gene catalog…';
        availableGenes = await catalog();
        if (token !== revision) return;
      }
      const { genes, names, weights } = parsePattern(text, availableGenes);
      const method = algorithm.value;
      validateWeights(method, { genes, names, weights });
      worker = new Worker(new URL('./mouse-projection-worker.js?v=panel-1', import.meta.url), {
        type: 'module',
      });
      progress.hidden = false;
      progress.value = 0;
      status.textContent = 'Loading measured genes…';
      run.textContent = 'Cancel projection';
      worker.onerror = (event) => {
        if (token === revision) fail(event.message || 'Could not start the projection worker.');
      };
      worker.onmessage = ({ data }) => {
        if (token !== revision) return;
        if (data.error) return fail(data.error);
        if (data.message) {
          status.textContent = data.message;
          progress.value = data.progress;
          return;
        }
        stop();
        results = data.results.map((result, i) => ({
          ...result,
          name: method === 'binary' ? 'Detected genes' : names[i],
          algorithm: methods[method].label,
          binary: method === 'binary',
          geneCount: genes.length,
          example: source === example,
        }));
        for (const result of results) pattern.append(new Option(result.name));
        pattern.hidden = patternLabel.hidden = results.length === 1;
        status.textContent =
          genes.length.toLocaleString('en-US') +
          (genes.length === 1 ? ' gene' : ' genes') +
          ' · ' +
          metadata.included_cells.toLocaleString() +
          ' cells scored';
        onChange();
      };
      const full =
        genes.length === metadata.panel.length &&
        (!weights || weights.every((row) => row.length === 1 && row[0] === 1));
      const key = method === 'binary' ? 'binary' : method === 'pca' ? 'sum' : 'mean';
      worker.postMessage({
        aggregate: full ? fullGenes?.aggregates?.[key] : null,
        base,
        count: metadata.included_cells,
        algorithm: method,
        genes,
        weights,
      });
    } catch (error) {
      if (token === revision) fail(error.message);
    }
  };
  switchSource(example);
  return {
    panel,
    get current() {
      return results?.[pattern.selectedIndex];
    },
    show(meta) {
      metadata = meta;
      browse.textContent = meta.panel.length.toLocaleString('en-US') + ' genes';
      inputHelp.textContent = 'Input format';
      available.textContent =
        'Files can use any of the ' +
        meta.panel.length.toLocaleString('en-US') +
        ' measured genes.';
      panel.hidden = false;
    },
    hide() {
      panel.hidden = true;
      reset();
    },
  };
}
