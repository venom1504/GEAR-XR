import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePattern } from '../dist/mouse-projection-input.js';

const panel = (root) =>
  JSON.parse(
    readFileSync(
      new URL('../dist/assets/' + root + 'mouse-cell-expression/metadata.json', import.meta.url),
    ),
  ).genes;
const genes = panel('');
const met = genes.find((g) => g.symbol === 'Met');
const gad2 = genes.find((g) => g.symbol === 'Gad2');

test('Unweighted lists resolve ordered symbols and versioned Ensembl IDs within each release', () => {
  for (const input of ['gad2, Met', 'Gad2 Met', 'symbol\nGad2\nMet', `Gad2\n${met.identifier}.2`]) {
    const parsed = parsePattern(input, genes);
    assert.deepEqual(parsed, { genes: [gad2, met], names: ['Gene list'], weights: null });
    assert.equal(parsed.genes[1], met);
  }
  const other = panel('abc1/');
  assert.equal(
    parsePattern('Met', other).genes[0],
    other.find((g) => g.symbol === 'Met'),
  );
});

test('Weighted CSV, whitespace and gEAR tables preserve signed coefficients and names', () => {
  assert.deepEqual(
    parsePattern(`gene_identifier\tgene_symbol\tPC1\n${met.identifier}\tMet\t1`, genes),
    { genes: [met], names: ['PC1'], weights: [[1]] },
  );
  const expected = {
    genes: [met, gad2],
    names: ['PC 1', 'PC2'],
    weights: [
      [1, -0.2],
      [0, 2],
    ],
  };
  assert.deepEqual(parsePattern('"gene","PC 1",PC2\r\nMet,1,-2e-1\r\nGad2,0,+2', genes), expected);
  assert.deepEqual(
    parsePattern(
      `Gene ID\tGene symbol\tPC 1\tPC2\n${met.identifier}\tMet\t1\t-.2\n${gad2.identifier}\tGad2\t0\t2`,
      genes,
    ),
    expected,
  );
  assert.deepEqual(parsePattern('Met 1 -.2\nGad2 0 2', genes), {
    ...expected,
    names: ['Pattern 1', 'Pattern 2'],
  });
  assert.deepEqual(parsePattern(`${met.identifier}\tMet\t2`, genes).weights, [[2]]);
});

test('Invalid projections fail before loading and never silently drop genes or replace weights', () => {
  for (const [text, error] of [
    ['', /at least one gene/],
    ['Gene,PC1', /below the header/],
    [',1\nMet,2', /Missing gene/],
    ['Met\nUnknown', /unavailable/],
    [`Met\n${met.identifier}`, /Duplicate/],
    [`id,symbol,PC1\n${met.identifier},Gad2,1`, /disagree/],
    ['id,symbol,PC1\nMet,Met,1', /disagree/],
    ['Met 1 2\nGad2 1', /columns/],
    ['Met,1,\nGad2,2,3', /numeric weight/],
    ['Met\t\t1', /numeric weight/],
    ['Met,NaN', /numeric weight/],
    ['Met,1e999', /numeric weight/],
    ['Met,0x33', /numeric weight/],
    ['gene,X,x\nMet,1,2', /unique/],
    ['gene,,X\nMet,1,2', /nonempty/],
    ['Met,0,1\nGad2,0,-2', /zero weights/],
    ['Met 1 2 3 4 5 6 7 8 9', /at most 8/],
  ])
    assert.throws(() => parsePattern(text, genes), error, text);
});

import { validateWeights } from '../dist/mouse-projection-input.js';
test('Projection weight limits apply to every column and gene', () => {
  const check = (method, text) => validateWeights(method, parsePattern(text, genes));
  for (const method of ['pca', 'ls', 'nmf']) {
    for (const v of [-1.01, -1, -0.67, -0.5, 0, 0.5, 0.67, 1, 1.01, 100, 0.25, 0.9]) {
      const run = () => check(method, 'Met,1,1\nGad2,0,' + v);
      if (
        [0, 0.25, 0.5, 0.67, 0.9, 1].includes(v) ||
        (method === 'pca' && [-1, -0.67, -0.5].includes(v))
      )
        run();
      else assert.throws(run, /Invalid weight for Gad2/);
    }
  }
  check('binary', 'Met');
  assert.throws(() => check('binary', 'Met,1'), /Remove/);
  assert.throws(() => check('ls', 'Met'), /Supply/);
});
