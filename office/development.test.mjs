import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { office } from './server.mjs';
import { development } from './development.mjs';
import { projectGraph } from './public/network.js';
import { tracker } from './public/achievements.js';
import { sealIndex, openIndex } from './team-index.mjs';

const saved = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const fixture = {
  local: [
    'benchmark_mouse',
    'test_benchmark_mouse',
    'mouse_knn_panel',
    'mouse_gaussian_panel',
    'mouse_tree_panel',
    'test_mouse_gaussian',
    'test_mouse_tree_panel',
    'test_mouse_knn_panel',
  ].map((name) => ({
    path: 'scripts/' + name + '.py',
    area: 'ML tools',
    title: 'Example local script',
    at: 1000,
  })),
  ml: {
    ranAt: new Date().toISOString(),
    checks: [
      {
        id: 'check:local',
        name: 'Private fixture case',
        file: 'scripts/test_benchmark_mouse.py',
        runner: 'python',
        status: 'passed',
        line: 1,
        durationMs: 1,
      },
    ],
  },
};

test('Every recorded test has one map point, a real result and a source path', () => {
  const index = development(null, null, fixture);
  const rows = index.get(true).rows;
  const graph = projectGraph(rows);
  const tests = rows.filter((r) => r.topic === 'tests');
  const source = ['checks.json', 'viewer-checks.json']
    .flatMap((name) => saved(name).checks)
    .concat(fixture.ml.checks);
  assert.equal(tests.length, source.length);
  assert.equal(graph.topics.get('tests').items.length, source.length);
  for (const c of source) {
    const node = graph.nodes.get(c.id);
    assert.equal(node.item.title, c.name);
    assert.equal(node.item.status, c.status);
    assert.equal(node.item.durationMs, c.durationMs);
    assert.ok(
      node.links.some((e) => e.b.id === node.item.fileId),
      node.item.path,
    );
    assert.ok(node.links.some((e) => graph.routes.get(e.b.id)?.b === graph.core));
    if (node.item.url) assert.ok(node.item.url.endsWith('#L' + c.line));
  }
  const alerts = tracker();
  alerts([{ id: 'example' }], 'member', Date.now());
  assert.deepEqual(alerts(rows, 'member', Date.now()), []);
});

test('Published paths occur once and every executable bot connects to an actual source', () => {
  const project = saved('project-files.json');
  const inventory = development(null, null, fixture).get(true).rows;
  const paths = inventory
    .filter((r) => r.topic === 'files' && !r.id.startsWith('local:'))
    .flatMap((r) => (r.assets ? r.assets.map((a) => r.path + '/' + a) : [r.path]));
  const tree = Object.entries(project.byDir).flatMap(([dir, names]) => names.map((n) => dir + n));
  assert.deepEqual(paths.sort(), tree.concat(project.office).sort());
  assert.equal(paths.length, new Set(paths).size);
  const bots = saved('catalog.json').map((p) => ({
    id: 'preset:' + p.id,
    preset: p.id,
    topic: p.station,
    title: p.title,
  }));
  const graph = projectGraph(inventory.concat(bots));
  for (const b of bots)
    assert.ok(
      graph.nodes.get(b.id).links.some((e) => e.a.topic === 'files'),
      b.id,
    );
  for (const rows of [inventory, inventory.slice(0, 30), bots]) {
    const g = projectGraph(rows);
    assert.equal(new Set(g.links.map((x) => x.id)).size, g.links.length);
    for (const n of g.nodes.values())
      if (n.item) assert.ok(g.routes.has(n.id) || n.links.some((e) => g.routes.has(e.b.id)));
  }
});

test('Public and team search, map and compressed index agree without mixing local work into guest results', async (t) => {
  const owner = randomBytes(32).toString('hex');
  const srv = office(
    {
      GEAR_ADMIN_HASH: createHash('sha256').update(owner).digest('hex'),
      GEAR_WORKER_HASH: 'a'.repeat(64),
    },
    async () => {
      throw Error('offline');
    },
  );
  await new Promise((done) => srv.listen(0, '127.0.0.1', done));
  t.after(() => srv.close());
  const origin = 'http://127.0.0.1:' + srv.address().port + '/api/';
  for (const member of [false, true]) {
    const headers = member ? { Authorization: 'Bearer ' + owner } : {};
    const read = async (route) => {
      const res = await fetch(origin + route, { headers });
      assert.equal(res.status, 200);
      if (route === 'development') assert.equal(res.headers.get('content-encoding'), 'gzip');
      return res.json();
    };
    const rows = await read('development');
    assert.equal(
      rows.some((r) => r.id.startsWith('local:')),
      false,
    );
    assert.equal(
      rows.some((r) => r.area === 'ML tools'),
      false,
    );
    assert.ok(
      rows.every((r) => !r.url || r.url.startsWith('https://github.com/venom1504/GEAR-XR/')),
    );
    const all = await read('connections'),
      live = await read('connections?activity=only');
    assert.equal(all.length, rows.length + live.length);
    assert.equal(new Set(all.map((x) => x.id)).size, all.length);
    assert.equal(
      (await read('network')).find((g) => g.id === 'tests').items.length,
      rows.filter((x) => x.topic === 'tests').length,
    );
    assert.ok((await read('search?q=1700057H15Rik')).some((r) => r.assets));
  }
});

test('Only an authenticated team inventory can add private test cases and local project records', async () => {
  const key = randomBytes(32).toString('hex');
  const bytes = await sealIndex(key, fixture);
  assert.ok(!bytes.includes('Private fixture case'));
  const inv = development(null, null, await openIndex(key, bytes));
  assert.ok(inv.get(true).json.includes('Private fixture case'));
  assert.ok(!inv.get(false).json.includes('Private fixture case'));
  assert.ok(!inv.get(false).json.includes('local:scripts'));
  assert.equal(await openIndex('', bytes), null);
  bytes[40] ^= 1;
  await assert.rejects(openIndex(key, bytes));
});

test('Refreshing a main revision rejects incomplete trees and keeps the recorded test provenance', async () => {
  const head = { sha: 'b'.repeat(40), date: new Date().toISOString() };
  for (const truncated of [true, false]) {
    const inv = development(null, async () =>
      Response.json({
        truncated,
        tree: ['dist/app.js', 'protooype/dist/app.js', 'dist/future.js'].map((path) => ({
          path,
          type: 'blob',
        })),
      }),
    );
    const before = inv.get(false);
    await inv.refresh(head);
    assert.equal(inv.get(false).version === before.version, truncated);
    assert.equal(
      inv.get(false).rows.some((x) => x.path === 'dist/future.js'),
      !truncated,
    );
    assert.equal(
      inv.get(false).rows.find((x) => x.topic === 'tests' && x.area === 'Main viewer').url,
      before.rows.find((x) => x.topic === 'tests' && x.area === 'Main viewer').url,
    );
  }
});
