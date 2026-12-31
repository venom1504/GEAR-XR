const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const ensembl = /^ENSMUSG\d+(?:\.\d+)?$/i;
const heading = (s) => s?.toLowerCase().replace(/[ _-]/g, '');
const geneHeaders = new Set([
  'gene',
  'genes',
  'symbol',
  'genesymbol',
  'id',
  'geneid',
  'geneidentifier',
  'ensembl',
  'ensemblid',
  'ensemblgeneid',
]);

// Preserve empty fields in pasted tables. Whitespace-only rows have no data.
function fields(line) {
  const delimiter = line.includes('\t') ? '\t' : line.includes(',') ? ',' : null;
  const row = delimiter ? line.split(delimiter) : line.trim().split(/\s+/);
  return row.map((s) =>
    s
      .trim()
      .replace(/^"([^"]*)"$/, '$1')
      .trim(),
  );
}

/** Match the entire pattern to the current specimen before fetching any vectors. */
export function parsePattern(text, genes) {
  const rows = text
    .split(/\r\n?|\n/)
    .filter((line) => line.trim())
    .map(fields);
  if (!rows.length) throw Error('Enter at least one gene.');
  const header = geneHeaders.has(heading(rows[0][0])) ? rows.shift() : null;
  if (!rows.length) throw Error('Enter at least one gene below the header.');
  const byName = new Map();
  for (const gene of genes) {
    byName.set(gene.symbol.toLowerCase(), gene);
    if (gene.identifier) byName.set(gene.identifier.toLowerCase(), gene);
  }
  function resolve(value) {
    if (!value) throw Error('Missing gene symbol or Ensembl ID.');
    const key = ensembl.test(value) ? value.split('.')[0] : value;
    const gene = byName.get(key.toLowerCase());
    if (!gene) throw Error(`“${value}” is unavailable in this specimen’s gene panel.`);
    return gene;
  }

  // gEAR tables supply both an identifier and a symbol. Check both so a
  // mismatched row can never contribute expression for the wrong gene.
  const paired = header
    ? ['symbol', 'genesymbol'].includes(heading(header[1]))
    : ensembl.test(rows[0][0]) &&
      rows[0].length > 1 &&
      byName.has(rows[0][1].toLowerCase()) &&
      !ensembl.test(rows[0][1]);
  const offset = paired ? 2 : 1;
  const list =
    !header &&
    !paired &&
    rows.every((row) => row.every((s) => byName.has(s.toLowerCase()) || ensembl.test(s)));
  const width = list ? 1 : (header || rows[0]).length;
  const count = width - offset;
  if (count > 8) throw Error('Use at most 8 weight columns.');
  const names = !count
    ? ['Gene list']
    : header
      ? header.slice(offset)
      : Array.from({ length: count }, (_, i) => `Pattern ${i + 1}`);
  if (names.includes('') || new Set(names.map((s) => s.toLowerCase())).size !== names.length)
    throw Error('Give each weight column a unique nonempty name.');

  const matched = new Set();
  const weights = count ? [] : null;
  for (const row of list ? rows.flat().map((s) => [s]) : rows) {
    const gene = resolve(row[0]);
    if (row.length !== width) throw Error(`Expected ${width} columns in the ${gene.symbol} row.`);
    if (
      paired &&
      (row[0].split('.')[0].toLowerCase() !== gene.identifier?.toLowerCase() ||
        row[1].toLowerCase() !== gene.symbol.toLowerCase())
    )
      throw Error(`Gene ID and symbol disagree for ${row[0]} and ${row[1]}.`);
    if (matched.has(gene)) throw Error(`Duplicate gene: ${gene.symbol}.`);
    matched.add(gene);
    if (weights)
      weights.push(
        row.slice(offset).map((s, i) => {
          if (!number.test(s) || !Number.isFinite(Number(s)))
            throw Error(`Enter a numeric weight for ${gene.symbol} in ${names[i]}.`);
          return Number(s);
        }),
      );
  }
  if (weights) {
    for (let i = 0; i < count; i++)
      if (weights.every((row) => row[i] === 0))
        throw Error(`${names[i]} contains only zero weights.`);
  }
  return { genes: [...matched], names, weights };
}

const minimum = { pca: -1, ls: 0, nmf: 0 };
export function weightGuide(method) {
  if (method === 'binary') return 'Use a gene list without weights.';
  return 'Enter a weight from ' + minimum[method] + ' to 1, including decimals like 0.67.';
}
export function validWeight(method, value) {
  const weight = Number(value);
  return number.test(value) && weight >= minimum[method] && weight <= 1;
}
export function validateWeights(method, { genes, names, weights }) {
  if (method === 'binary') {
    if (weights) throw Error('Remove the weights for Binary Gene Count.');
    return;
  }
  if (!weights) {
    if (method !== 'pca') throw Error('Supply weights for NMF. ' + weightGuide(method));
    return;
  }
  weights.forEach((row, i) =>
    row.forEach((value, j) => {
      if (!validWeight(method, value))
        throw Error(
          'Invalid weight for ' + genes[i].symbol + ' in ' + names[j] + '. ' + weightGuide(method),
        );
    }),
  );
}
