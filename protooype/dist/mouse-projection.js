import { parsePattern } from './mouse-projection-input.js';

const basis = 'Gene\tSet_A\tSet_B\nSlc17a7\t1\t0\nSlc17a6\t1\t0.2\nGad2\t0\t1\nSlc32a1\t0.2\t1';
const methods = {
  pca: {
    label: 'Principal Component Analysis (PCA)',
    description:
      'Apply existing PCA loadings to each cell. Weights may be signed. Without weights, the score is a sum of expression.',
    example: 'Gene\tContrast\nSlc17a7\t0.5\nSlc17a6\t0.5\nGad2\t-0.5\nSlc32a1\t-0.5',
  },
  ls: {
    label: 'Least-squares optimization for NMF',
    description:
      'Fit all patterns together by least squares. Gene weights must be nonnegative. Cell scores can be negative.',
    example: basis,
  },
  nmf: {
    label: 'Fixed gene weights in NMF re-run',
    description:
      'Keep gene weights fixed and refit each cell. Both weights and scores must be nonnegative.',
    example: basis,
  },
  binary: {
    label: 'Binary Gene Count',
    description:
      'Count the genes with measured RNA above zero in each cell. Use an unweighted list.',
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
  description.id = 'mouseProjectionDescription';
  algorithm.setAttribute('aria-describedby', description.id);
  const input = element('textarea');
  input.rows = 5;
  input.spellcheck = false;
  input.wrap = 'off';
  input.maxLength = 65536;
  const example = element('button', 'Use example');
  const file = element('input');
  file.type = 'file';
  file.accept = '.csv,.tsv,.txt';
  file.hidden = true;
  const open = element('button', 'Load file');
  const actions = element('div');
  actions.className = 'projection-actions';
  actions.append(open, file, example);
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
    label('Gene pattern', input, 'mouseProjectionInput'),
    input,
    actions,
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
    isExample = true;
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
  function describeInput() {
    const method = methods[algorithm.value];
    description.textContent = method.description;
    hint.textContent = isExample
      ? 'Illustrative example. Replace with your own ' +
        (algorithm.value === 'binary' ? 'gene list.' : 'weights for analysis.')
      : 'Using your input. Edits clear the previous scores.';
  }
  function useExample() {
    reset();
    isExample = true;
    input.value = methods[algorithm.value].example;
    describeInput();
  }
  algorithm.onchange = () => {
    if (isExample) useExample();
    else {
      reset();
      describeInput();
    }
  };
  example.onclick = useExample;
  input.oninput = () => {
    isExample = false;
    reset();
    describeInput();
  };
  open.onclick = () => file.click();
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    file.value = '';
    reset();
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
  run.onclick = () => {
    if (worker) return reset('Projection canceled.');
    reset();
    const token = revision;
    try {
      const { genes, names, weights } = parsePattern(input.value, metadata.genes);
      const method = algorithm.value;
      if (method === 'binary' && weights) throw Error('Remove the weights for Binary Gene Count.');
      if (
        (method === 'ls' || method === 'nmf') &&
        (!weights || weights.some((row) => row.some((w) => w < 0)))
      )
        throw Error(
          'Supply nonnegative gene weights for NMF. Choose “Use example” to see the format.',
        );
      worker = new Worker(new URL('./mouse-projection-worker.js', import.meta.url), {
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
          example: isExample,
        }));
        for (const result of results) pattern.append(new Option(result.name));
        pattern.hidden = patternLabel.hidden = results.length === 1;
        status.textContent =
          genes.length +
          (genes.length === 1 ? ' gene' : ' genes') +
          ' · ' +
          metadata.included_cells.toLocaleString() +
          ' cells scored';
        onChange();
      };
      worker.postMessage({
        base,
        count: metadata.included_cells,
        algorithm: method,
        genes,
        weights,
      });
    } catch (error) {
      fail(error.message);
    }
  };
  useExample();
  return {
    panel,
    get current() {
      return results?.[pattern.selectedIndex];
    },
    show(meta) {
      metadata = meta;
      inputHelp.textContent = 'Input format and ' + meta.genes.length + ' available genes';
      available.textContent = meta.genes.map((g) => g.symbol).join(', ');
      panel.hidden = false;
    },
    hide() {
      panel.hidden = true;
      reset();
    },
  };
}
