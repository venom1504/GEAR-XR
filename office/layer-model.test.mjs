import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { development } from './development.mjs';
import { projectHistory } from './history.mjs';
import { layerModel, featureTensor } from './public/layer-model.js';
import { projectGraph } from './public/network.js';
import { layerIndex } from './public/cnn-layers.js';

const catalog = JSON.parse(readFileSync(new URL('catalog.json', import.meta.url)));
const groups = (rows) => layerModel(rows).flatMap((layer) => layer.groups);

test('CNN wires count cross-layer evidence once, excluding routing vertices and same-layer edges', () => {
  const rows = [
    { id: 'preset:ml-smoke', preset: 'ml-smoke', topic: 'ml', title: 'KNN' },
    {
      id: 'file:a',
      topic: 'files',
      area: 'Office',
      path: 'a',
      bots: ['ml-smoke'],
      title: 'Runner',
    },
    { id: 'test:1', topic: 'tests', area: 'Office', fileId: 'file:a', title: 'Unit' },
    { id: 'test:2', topic: 'tests', area: 'Office', fileId: 'file:a', title: 'Unit' },
    { id: 'run:x:passed', topic: 'ml', preset: 'ml-smoke', title: 'KNN run' },
  ];
  const model = layerIndex(projectGraph(rows), rows);
  assert.equal(model.bands.size, 2);
  assert.equal(model.bands.get('office/knn').count, 1);
  assert.equal(model.bands.get('office/officeTests').count, 2);
  assert.equal(model.source('preset:ml-smoke').group.id, 'knn');
  const partial = rows.slice(0, 1);
  const history = layerIndex(projectGraph(partial), partial);
  assert.equal(history.bands.size, 0);
  assert.equal(history.source('file:a'), undefined);
});

test('CNN activity follows the recorded source and never takes a linked commit as a Discord update', () => {
  const rows = [
    { id: 'commit:a', topic: 'release', scope: 'Main', title: 'Discord KNN' },
    {
      id: 'a',
      topic: 'team',
      source: 'AI connection',
      credit: 'Ada',
      agent: 'a',
      authorized: true,
      title: 'ChatGPT connected',
    },
    { id: 'b', topic: 'journalBot', source: 'Discord archive', title: 'KNN' },
  ];
  const model = layerIndex(projectGraph(rows), rows);
  assert.equal(model.source('updatesBot'), undefined);
  assert.equal(model.source('release').group.id, 'git');
  assert.equal(model.source('a').group.id, 'agents');
  assert.equal(model.source('journalBot').group.id, 'discord');
  assert.equal(model.source('preset:ml-smoke'), undefined);
});

test('CNN layers preserve every visible record exactly once and in timeline order', () => {
  const history = projectHistory(null, catalog).records({
    sites: [{ name: 'Example', checkedAt: '2026-11-01T12:00:00Z', status: 'online' }],
  });
  const rows = [...history, ...development().get(false).rows].sort((a, b) => a.at - b.at);
  const layers = layerModel(rows);
  assert.deepEqual(
    layers.map((layer) => layer.id),
    ['atlas', 'engineering', 'models', 'validation', 'operations'],
  );
  for (const level of [layers, layers.flatMap((layer) => layer.groups)]) {
    const buckets = new Map();
    for (const bucket of level) {
      let previous = -Infinity;
      for (const row of bucket.rows) {
        assert.ok(row.at >= previous);
        assert.ok(!buckets.has(row));
        buckets.set(row, bucket);
        previous = row.at;
      }
    }
    assert.equal(buckets.size, rows.length);
    for (const row of rows) assert.ok(buckets.has(row));
  }
  for (const layer of layers) {
    assert.ok(layer.rows.length > 0);
    assert.equal(
      layer.groups.reduce((n, group) => n + group.rows.length, 0),
      layer.rows.length,
    );
  }
  const byId = new Map(groups(rows).flatMap((g) => g.rows.map((r) => [r.id, g.id])));
  assert.equal(
    byId.get('folder:protooype/dist/assets/abc1/mouse-cell-expression/panel'),
    'expression',
  );
  assert.equal(byId.get('file:office/server.mjs'), 'office');
  assert.equal(byId.get('preset:ml-gat'), 'graph');
  assert.equal(byId.get('preset:ids-test'), 'ids');
  assert.equal(byId.get('site:Example'), 'status');
});

test('CNN model definitions, runs and related reports agree without reading chat text', () => {
  const rows = [
    { topic: 'ml', preset: 'ml-random-2' },
    { topic: 'ml', related: 'ml-random-2' },
    { topic: 'team', source: 'Shared chat', title: 'ml-random-2', text: 'KNN' },
    { topic: 'tests', area: 'ML tools' },
    { topic: 'future' },
  ];
  const lists = Object.fromEntries(groups(rows).map((g) => [g.id, g.rows]));
  assert.deepEqual(lists.holdouts, rows.slice(0, 2));
  assert.deepEqual(lists.agents, [rows[2]]);
  assert.deepEqual(lists.mlTests, [rows[3]]);
  assert.deepEqual(lists.team, [rows[4]]);
  assert.deepEqual(
    groups([]).flatMap((g) => g.rows),
    [],
  );
});

test('CNN features use stable category order, UTC gaps and explicit results only', () => {
  const at = Date.UTC(2026, 10, 30, 23, 59);
  const later = Date.UTC(2026, 11, 2);
  const rows = [
    { topic: 'checks', status: 'success', at },
    { topic: 'checks', status: 'failure', at },
    { topic: 'checks', status: 'cancelled', at },
    { topic: 'ml', preset: 'ml-knn', status: 'passed', at: later },
    { topic: 'ml', preset: 'ml-knn', status: 'failed', at: later },
    { topic: 'ml', preset: 'ml-knn', at: later },
  ];
  const tensor = featureTensor(rows);
  assert.deepEqual(tensor, featureTensor([...rows].reverse()));
  assert.equal(tensor.schemaVersion, 1);
  assert.deepEqual(tensor.axes, ['day', 'category', 'channel']);
  assert.deepEqual(tensor.shape, [3, 32, 3]);
  assert.deepEqual(tensor.channels, ['records', 'passed', 'failed']);
  assert.deepEqual(tensor.days, ['2026-11-30', '2026-12-01', '2026-12-02']);
  const ids = tensor.categories.map((c) => c.id);
  assert.deepEqual(
    ids,
    groups([]).map((g) => g.id),
  );
  assert.equal(new Set(ids).size, 32);
  assert.deepEqual(tensor.values[0][ids.indexOf('ci')], [3, 1, 1]);
  assert.deepEqual(tensor.values[2][ids.indexOf('knn')], [3, 1, 1]);
  assert.ok(tensor.values[1].flat().every((n) => n === 0));
  assert.equal(
    tensor.values.flat().reduce((n, cell) => n + cell[0], 0),
    rows.length,
  );
});

test('CNN features bound the date range and exclude record content and identities', () => {
  const marker = 'private-fixture';
  const at = Date.UTC(2027, 0, 1),
    day = 86400000;
  const rows = [
    { topic: 'team', id: marker, author: marker, credit: marker, title: marker, text: marker, at },
    { topic: 'release', paths: [marker], at: at - 364 * day },
    { topic: 'codex', at: at - 365 * day },
    ...[NaN, Infinity, -1, null, undefined, 1e18].map((at) => ({ topic: 'files', at })),
  ];
  const tensor = featureTensor(rows);
  assert.deepEqual(tensor.shape, [365, 32, 3]);
  assert.deepEqual(tensor.omitted, { undated: 6, older: 1 });
  assert.equal(
    tensor.values.flat().reduce((n, cell) => n + cell[0], 0),
    2,
  );
  assert.ok(!JSON.stringify(tensor).includes(marker));
  assert.deepEqual(featureTensor([]).shape, [0, 32, 3]);
  assert.deepEqual(featureTensor([{ topic: 'ml' }]).values, []);
});
