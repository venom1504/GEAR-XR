import { weightGuide, validWeight } from './mouse-projection-input.js?v=guide-2';
// A searchable view of the specimen's source catalog. Values are fetched only
// for the chosen genes, after the user requests a projection.
export function createGenePicker(change) {
  const panel = document.createElement('div');
  panel.id = 'projectionPicker';
  panel.innerHTML = `
    <label for="projectionSearch">Search by gene name, symbol or Ensembl ID</label>
    <input id="projectionSearch" type="search" placeholder="e.g. Htr7 or serotonin" />
    <div class="projection-actions">
      <button type="button" id="projectionAll">Select all</button>
      <button type="button" id="projectionClear">Clear selection</button>
    </div>
    <p role="status" id="projectionCount"></p>
    <div id="projectionKey" role="note"></div>
    <div id="projectionList" role="group" aria-label="Measured genes"></div>
    <p id="projectionWeights"></p>`;
  const [search, all, clear, count, list, note] = [
    'Search',
    'All',
    'Clear',
    'Count',
    'List',
    'Weights',
  ].map((id) => panel.querySelector('#projection' + id));
  const key = panel.querySelector('#projectionKey');
  const selection = new Map();
  let genes = [],
    matches = [],
    algorithm;
  function summary() {
    count.textContent =
      selection.size.toLocaleString('en-US') +
      ' selected · ' +
      matches.length.toLocaleString('en-US') +
      ' matches';
    if (algorithm !== 'binary') {
      const invalid = [...selection].find(([, v]) => !validWeight(algorithm, v));
      if (invalid)
        count.textContent += ' · Invalid weight for ' + invalid[0] + '. ' + weightGuide(algorithm);
    }
    all.disabled = !matches.length;
    all.textContent = search.value.trim() ? 'Select matches' : 'Select all';
    clear.disabled = !selection.size;
    note.hidden =
      selection.size <= 100 ||
      (selection.size === genes.length &&
        (algorithm === 'binary' || [...selection.values()].every((v) => Number(v) === 1)));
    note.textContent = 'Large selections may download hundreds of MB.';
  }
  function render() {
    const q = search.value.toLowerCase().trim();
    matches = genes.filter((g) => g.key.includes(q));
    const fragment = document.createDocumentFragment();
    for (const g of matches) {
      const row = document.createElement('div');
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = g.symbol;
      check.checked = selection.has(g.symbol);
      const text = document.createElement('span');
      const symbol = document.createElement('strong');
      symbol.textContent = g.symbol;
      text.append(symbol, document.createTextNode(' · ' + (g.name || g.identifier)));
      label.title = g.identifier;
      label.append(check, text);
      row.append(label);
      const weight = document.createElement('input');
      weight.type = 'number';
      weight.step = '0.5';
      weight.min = algorithm === 'pca' ? '-1' : '0';
      weight.max = '1';
      weight.setAttribute('aria-describedby', key.id);

      weight.setAttribute('aria-label', g.symbol + ' weight');
      weight.value = selection.get(g.symbol) ?? '1';
      weight.hidden = !check.checked;
      if (algorithm !== 'binary') row.append(weight);
      check.onchange = () => {
        if (check.checked) selection.set(g.symbol, weight.value);
        else selection.delete(g.symbol);
        weight.hidden = !check.checked;
        summary();
        change();
      };
      weight.oninput = () => {
        selection.set(g.symbol, weight.value);
        summary();
        change();
      };
      fragment.append(row);
    }
    list.replaceChildren(fragment);
    if (!matches.length) list.textContent = 'No matching genes. Try a different name or ID.';
    summary();
  }
  all.onclick = () => {
    for (const { symbol } of matches) if (!selection.has(symbol)) selection.set(symbol, '1');
    render();
    change();
  };
  clear.onclick = () => {
    selection.clear();
    render();
    change();
  };
  search.oninput = () => {
    render();
    list.scrollTop = 0;
  };
  return {
    panel,
    show(meta, method) {
      if (!genes.length)
        genes = meta.panel
          .map(({ gene_symbol: symbol, gene_identifier: identifier, name }) => ({
            symbol,
            identifier,
            name,
            key: [symbol, identifier, name].join(' ').toLowerCase(),
          }))
          .sort((a, b) => a.symbol.localeCompare(b.symbol));
      algorithm = method;
      key.innerHTML =
        method === 'binary'
          ? '<strong>Binary count</strong> Each selected gene adds 1 if its measured RNA is above zero, otherwise 0. Weights are ignored.'
          : method === 'pca'
            ? '<strong>Gene weight · PCA</strong> 1 adds the full value, 0.5 adds half and 0 skips the gene. Negative weights subtract the same amounts.'
            : '<strong>Gene weight · NMF</strong> 1 sets the full level, 0.5 sets half and 0 sets no contribution to this pattern.';
      if (method !== 'binary') key.append(document.createElement('br'), weightGuide(method));

      render();
    },
    text() {
      if (!selection.size) throw Error('Select at least one gene.');
      const rows = [];
      for (const [symbol, weight] of selection) {
        if (algorithm !== 'binary' && !weight) throw Error('Enter a weight for ' + symbol + '.');
        rows.push(algorithm === 'binary' ? symbol : symbol + '\t' + weight);
      }
      return rows.join('\n');
    },
  };
}
