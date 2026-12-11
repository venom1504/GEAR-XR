import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  finiteMean,
  probesForGene,
  summarizeHumanRna,
  rnaColor,
  RNA_COLORS,
  filterHumanCells,
  filterHumanIsh,
  csv,
  sourceIshImageUrl,
  fitIshImage,
} from '../dist/human-data-utils.js';
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const rna = read('../dist/assets/human-allen/expression.json');
const cells = read('../dist/assets/human-cells/cells.json');
const ish = read('../dist/assets/human-ish/experiments.json');
test('human RNA uses all 20 existing genes and preserves original probe and sample identity', () => {
  const genes = read('../dist/assets/proteins.json')
    .map((p) => p.gene)
    .sort();
  assert.deepEqual(rna.genes, genes);
  assert.equal(rna.probes.length, 62);
  assert.equal(rna.samples.length, 3702);
  assert.equal(rna.donors.length, 6);
  const a = read('../research/human-allen/expression-response.json').msg,
    b = read('../research/human-allen/kmt5b-expression.json').msg;
  assert.deepEqual(rna.samples, a.samples);
  assert.deepEqual(a.samples, b.samples);
  for (const p of [...a.probes, ...b.probes]) {
    const out = rna.probes.find((x) => x.id === p.id);
    assert.ok(out);
    assert.equal(out['gene-symbol'], p['gene-symbol']);
    assert.deepEqual(
      out.expression_level,
      p.expression_level.map((v) => (['', 'null', 'NaN'].includes(v) ? null : Number(v))),
    );
    if (out.display_gene === 'KMT5B') {
      assert.equal(out['gene-symbol'], 'SUV420H1');
      assert.equal(out['entrez-id'], 51111);
    }
  }
});
test('regional RNA weights donor means equally, keeps zero and excludes missing values', () => {
  const s = (id, value) => ({ donor: { id }, structure: { id: 1 }, sample: { well: value } });
  const data = {
    samples: [s(1, 0), s(1, 1), s(1, 2), s(2, 3), s(2, 4)],
    probes: [{ id: 5, expression_level: [0, 2, 4, 10, null] }],
    mapping: { p: { source_structure_ids: [1] }, q: { source_structure_ids: [] } },
  };
  const all = summarizeHumanRna(data, 5);
  assert.equal(all.regions.p.value, 6);
  assert.equal(all.regions.p.sampleCount, 4);
  assert.equal(all.regions.p.donorCount, 2);
  assert.equal(all.regions.q.value, null);
  assert.equal(summarizeHumanRna(data, 5, '1').regions.p.value, 2);
  assert.equal(finiteMean([null, 0, NaN]), 0);
  assert.equal(finiteMean([null]), null);
  assert.throws(() => summarizeHumanRna(data, 999));
});
test('human crosswalk never borrows other hemisphere or interpolates unmapped parcels', () => {
  assert.equal(Object.values(rna.mapping).filter((x) => x.source_structure_ids.length).length, 40);
  const structures = new Map(rna.samples.map((s) => [s.structure.id, s.structure.name]));
  for (const m of Object.values(rna.mapping))
    for (const id of m.source_structure_ids)
      assert.ok(structures.get(id).includes(', ' + m.hemisphere));
  const result = summarizeHumanRna(rna, probesForGene(rna, 'TBR1')[0].id);
  for (const [id, m] of Object.entries(rna.mapping))
    if (!m.source_structure_ids.length) assert.equal(result.regions[id].value, null);
  for (const d of rna.donors)
    for (const r of Object.values(summarizeHumanRna(rna, result.probe.id, String(d.id)).regions))
      assert.ok(r.donorCount <= 1);
});
test('continuous legend and surface colors share exact endpoints, with explicit missing color', () => {
  assert.equal(rnaColor(null, 1, 2), '#737373');
  assert.equal(rnaColor(1, 1, 2), RNA_COLORS[0]);
  assert.equal(rnaColor(2, 1, 2), RNA_COLORS.at(-1));
  assert.equal(rnaColor(0, 1, 2), RNA_COLORS[0]);
  assert.match(rnaColor(1, 1, 1), /^#[0-9a-f]{6}$/);
});
test('cell-type package keeps all actual nuclei, source annotations and t-SNE rather than anatomy', () => {
  assert.equal(cells.record_count, 15603);
  assert.equal(cells.cells.length, cells.record_count);
  assert.equal(cells.types.length, 75);
  assert.equal(cells.donors.length, 8);
  assert.equal(new Set(cells.cells.map((c) => c[0])).size, cells.cells.length);
  assert.equal(
    cells.types.reduce((s, t) => s + t.count, 0),
    cells.cells.length,
  );
  assert.equal(
    cells.donors.reduce((s, d) => s + d.count, 0),
    cells.cells.length,
  );
  assert.deepEqual(
    ['GABAergic', 'Glutamatergic', 'Non-neuronal'].map(
      (k) => cells.types.filter((t) => t.class === k).length,
    ),
    [45, 24, 6],
  );
  for (const c of cells.cells) {
    assert.ok(Number.isFinite(c[1]) && Number.isFinite(c[2]));
    assert.ok(cells.types[c[3]]);
    assert.ok(cells.donors[c[4]]);
    assert.ok(c[5] === null || Number.isInteger(c[5]));
    assert.ok(['L', 'R'].includes(c[6]));
  }
  assert.ok(cells.cells.some((c) => c[5] === null));
  assert.match(cells.embedding, /t-SNE/);
  assert.deepEqual(cells.disease_labels, ['control']);
  const manifest = read('../research/human-cells/manifest.json');
  assert.equal(manifest.included_records, cells.record_count);
  assert.equal(
    createHash('sha256')
      .update(readFileSync(new URL('../dist/assets/human-cells/cells.json', import.meta.url)))
      .digest('hex'),
    manifest.output_sha256,
  );
});
test('cell class and donor filters retain exact source records', () => {
  const subset = filterHumanCells(cells, { donor: cells.donors[0].id, className: 'GABAergic' });
  assert.ok(subset.length);
  assert.ok(
    subset.every(
      (c) =>
        cells.donors[c[4]].id === cells.donors[0].id && cells.types[c[3]].class === 'GABAergic',
    ),
  );
  assert.equal(filterHumanCells(cells).length, cells.record_count);
  assert.equal(filterHumanCells(cells, { donor: 'missing' }).length, 0);
});
test('childhood ISH catalog contains only real source experiments and sections', () => {
  const source = read('../research/human-ish/autism-series.json').msg;
  const catalog = read('../research/human-ish/autism-catalog.json');
  assert.ok(catalog.success);
  const wanted = catalog.msg.filter((e) => e.genes.some((g) => rna.genes.includes(g.acronym)));
  assert.deepEqual([...new Set(wanted.flatMap((e) => e.genes.map((g) => g.acronym)))].sort(), [
    'CNTNAP2',
    'NRXN1',
  ]);
  assert.deepEqual(
    wanted.map((e) => e.id).sort((a, b) => a - b),
    ish.experiments.map((e) => e.id).sort((a, b) => a - b),
  );
  assert.equal(ish.experiments.length, 35);
  assert.equal(
    ish.experiments.reduce((n, e) => n + e.images.length, 0),
    321,
  );
  assert.equal(Math.min(...ish.experiments.map((e) => e.age_years)), 2);
  assert.equal(Math.max(...ish.experiments.map((e) => e.age_years)), 14);
  for (const e of ish.experiments) {
    const raw = source.find((s) => s.id === e.id);
    assert.ok(raw);
    assert.ok(raw.genes.some((g) => g.acronym === e.gene));
    assert.ok(raw.products.some((p) => p.id === 26));
    assert.equal(e.donor, raw.specimen.donor.name);
    assert.equal(e.age, raw.specimen.donor.age.name);
    assert.deepEqual(
      e.images.map((i) => [i.id, i.section_number]),
      raw.section_images
        .filter((i) => !i.failed)
        .sort((a, b) => a.section_number - b.section_number || a.id - b.id)
        .map((i) => [i.id, i.section_number]),
    );
  }
  const rows = filterHumanIsh(ish, { gene: 'CNTNAP2', condition: 'autism', age: '2' });
  assert.ok(rows.length);
  assert.ok(
    rows.every((e) => e.gene === 'CNTNAP2' && e.condition === 'autism' && e.age_years === 2),
  );
  assert.equal(filterHumanIsh(ish, { gene: 'NRXN1', age: '3' }).length, 0);
});
test('cached ISH images match source URL and recorded hash', () => {
  const manifest = read('../research/human-ish/manifest.json');
  assert.equal(manifest.cached_files.length, 70);
  for (const f of manifest.cached_files) {
    const raw = readFileSync(new URL('../dist/assets/human-ish/' + f.file, import.meta.url));
    assert.equal(raw[0], 255);
    assert.equal(raw[1], 216);
    assert.equal(raw.length, f.bytes);
    assert.equal(createHash('sha256').update(raw).digest('hex'), f.sha256);
    assert.ok(f.url.startsWith('https://api.brain-map.org/api/v2/image_download/'));
  }
});
test('CSV exports preserve source identifiers, quotes and missing ages', () => {
  assert.equal(
    csv([
      ['id', 'age'],
      ['a"b', null],
    ]),
    '"id","age"\n"a""b",""\n',
  );
});

test('tissue viewer preserves exact source identity and original stain view at higher detail', () => {
  const stain = new URL(sourceIshImageUrl(100738689, 'stain'));
  assert.equal(stain.origin, 'https://api.brain-map.org');
  assert.equal(stain.pathname, '/api/v2/image_download/100738689');
  assert.deepEqual(
    [...stain.searchParams],
    [
      ['downsample', '3'],
      ['quality', '100'],
    ],
  );
  assert.equal(stain.searchParams.has('view'), false);
  const mask = new URL(sourceIshImageUrl(100738689, 'mask'));
  assert.equal(mask.searchParams.get('view'), 'expression');
  assert.throws(() => sourceIshImageUrl('invalid'));
  assert.throws(() => sourceIshImageUrl(100738689, 'grayscale'));
});
test('fit and 1:1 tissue zoom keep the whole section and correct aspect ratio', () => {
  for (const [w, h] of [
    [3000, 2000],
    [2000, 5000],
  ]) {
    const fit = fitIshImage(w, h, 600, 300);
    assert.ok(fit.width <= 600 && fit.height <= 300);
    assert.ok(Math.abs(fit.width / fit.height - w / h) < 1e-10);
    const zoom = fitIshImage(w, h, 600, 300, 2);
    assert.equal(zoom.width, fit.width * 2);
    assert.equal(zoom.height, fit.height * 2);
    const pixels = fitIshImage(w, h, 600, 300, 1 / fit.fitScale);
    assert.ok(Math.abs(pixels.width - w) < 1e-8 && Math.abs(pixels.height - h) < 1e-8);
  }
  assert.equal(fitIshImage(0, 0, 600, 300), null);
});
