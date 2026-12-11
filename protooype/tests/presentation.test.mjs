import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
test('page controls have unique IDs and public navigation assets resolve', () => {
  const html = read('../dist/index.html');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  for (const id of ['proteinConfidenceControl', 'geneSelect', 'mouseSlicePosition'])
    assert.ok(ids.includes(id), id);
  assert.equal(ids.length, new Set(ids).size);
  for (const page of ['about.html', 'favicon.svg', 'site-ui.css', 'site-ui.js'])
    assert.ok(existsSync(new URL('../dist/' + page, import.meta.url)), page);
});
test('the structural starting example retains substantially more confidence-filtered source residues', () => {
  const nrxn = JSON.parse(read('../dist/assets/NRXN1.json')).chains.flat();
  const tbr = JSON.parse(read('../dist/assets/TBR1.json')).chains.flat();
  assert.equal(nrxn.length, 1477);
  assert.ok(nrxn.filter((p) => p[3] >= 50).length / nrxn.length > 0.8);
  assert.ok(tbr.filter((p) => p[3] < 50).length / tbr.length > 0.6);
});
