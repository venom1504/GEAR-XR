import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { office } from './server.mjs';
import { projectHistory } from './history.mjs';
import { projectGraph, hitTest } from './public/network.js';

test('published history links exact evidence, including push vs authorship and checks vs definitions', () => {
  const rows = projectHistory().records();
  assert.equal(rows.length, new Set(rows.map((r) => r.id)).size);
  const graph = projectGraph(rows);
  const commit = rows.find((r) => r.id.startsWith('commit:'));
  assert.ok(rows.filter((r) => r.id.startsWith('commit:')).length >= 148);
  assert.ok(rows.every((r, i) => !i || r.at >= rows[i - 1].at));
  for (const row of rows) {
    const node = graph.nodes.get(row.id);
    if (row.id.startsWith('preset:')) {
      assert.ok(node.links.every((e) => !e.b.hub));
    } else assert.ok(node.links.some((e) => e.b.id === row.topic));
    if (row.parent)
      assert.ok(
        node.links.some((e) => e.b.id === row.parent),
        row.title,
      );
  }
  assert.equal(graph.people.size, 0);
  assert.ok(rows.some((r) => r.source === 'GitHub push'));
  assert.ok(rows.some((r) => r.id.startsWith('preset:') && !r.status));
  assert.equal(graph.links.length, new Set(graph.links.map((e) => e.id)).size);
  assert.ok(projectGraph([commit]).links.every((e) => e.trunk || e.item === commit));
});
test('new commits arrive once and workflows link to their exact revision during partial outages', async () => {
  const sha = 'd'.repeat(40);
  const status = 'queued';
  const timeline = projectHistory(async (path) => {
    if (path.includes('actions/runs'))
      return Response.json({
        workflow_runs: [{ id: 1, head_sha: sha, status, created_at: '2026-12-31T00:00:00Z' }],
      });
    throw Error('Unavailable');
  });
  const added = {
    sha,
    date: '2026-12-31T00:00:00Z',
    title: 'Example',
    author: 'Tester',
    scope: 'Main',
  };
  await timeline.refresh([added, added]);
  const rows = timeline.records();
  assert.equal(rows.filter((r) => r.id === 'commit:' + sha).length, 1);
  assert.equal(rows.find((r) => r.id === 'ci:1').parent, 'commit:' + sha);
  const q = projectGraph(rows);
  assert.ok(q.topics.get('updatesBot').items.some((i) => i.title === 'Example'));
});
test('hit testing follows the visible line segments and prefers the nearest node', () => {
  const edge = { points: [0, 0, 5, 5, 10, 0], left: 0, top: 0, right: 10, bottom: 5 },
    node = { xp: 5, yp: 5 };
  assert.equal(hitTest([], [edge], 4, 4, 1), edge);
  assert.equal(hitTest([node], [edge], 5, 5, 1), node);
  assert.equal(hitTest([], [edge], 5, 0, 1), undefined);
});
test('team reports are signed, idempotent, hidden from visitors and never include restricted chat', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519'),
    token = 'a'.repeat(40);
  const server = office(
    {
      GEAR_ADMIN_HASH: createHash('sha256').update(token).digest('hex'),
      GEAR_WORKER_HASH: '2'.repeat(64),
      GEAR_JOURNAL_PUBLIC_KEY: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    },
    async () => {
      throw Error('offline');
    },
  );
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const send = async (purpose, rows, path = 'reports') => {
    const { ticket } = await (await fetch(base + path)).json();
    const body = gzipSync(JSON.stringify(rows));
    const signature = sign(
      null,
      Buffer.concat([Buffer.from('GEAR-XR ' + purpose + ' v1/' + ticket + '/'), body]),
      privateKey,
    );
    return fetch(base + path, {
      method: 'POST',
      body,
      headers: { 'x-office-ticket': ticket, 'x-office-signature': signature.toString('base64url') },
    });
  };
  const batch = [
    { at: Date.now(), title: 'Example run', source: 'Local ML report', body: '20 genes' },
  ];
  assert.equal((await send('journal', batch)).status, 403);
  assert.equal((await send('reports', [{ ...batch[0], source: 'Chat' }])).status, 400);
  for (const added of [1, 0])
    assert.equal((await (await send('reports', batch)).json()).added, added);
  assert.equal(
    (
      await send(
        'journal',
        [{ ...batch[0], id: 'run:secret', author: 'test', restricted: true }],
        'journal/sync',
      )
    ).status,
    200,
  );
  const read = async (headers) => (await fetch(base + 'connections', { headers })).json();
  const entries = await read({ Authorization: 'Bearer ' + token });
  assert.equal(entries.filter((e) => e.title === 'Example run').length, 1);
  assert.ok(!entries.some((e) => e.id === 'run:secret'));
  assert.ok(!(await read({})).some((e) => e.journal));
});

test('a history of bot runs connects related evidence without treating a local result as an Office job', () => {
  const timeline = projectHistory();
  const at = Date.now();
  const row = (id, title, body, source, offset = 0) => ({
    id: 'run:' + id,
    title,
    body,
    source,
    at: at + offset,
  });
  const rows = timeline.records({
    entries: [
      row('office:0', 'Example connected · browser', 'Office presence changed.', 'Connections', -1),
      row('archive:1', 'Tree benchmark', 'Summary\nRelated check ml-trees', 'Local ML report'),
      row('a:queued', 'Test', 'Preset ml-trees\nRequested by Example\nStatus queued', 'ML bot'),
      row(
        'a:running',
        'Test',
        'Preset ml-trees\nRequested by Example\nStatus running',
        'ML bot',
        1,
      ),
      row('office:2', 'Main · down', 'A', 'Website status'),
      row('office:3', 'Main · up', 'B', 'Website status', 1),
    ],
  });
  const { nodes } = projectGraph(rows);
  assert.equal(nodes.get('run:archive:1').item.preset, undefined);
  assert.ok(nodes.get('run:archive:1').links.some((e) => e.b.id === 'preset:ml-trees'));
  assert.equal(nodes.get('person:Example').items.length, 3);
  assert.ok(nodes.get('run:a:running').links.some((e) => e.b.id === 'run:a:queued'));
  assert.ok(nodes.get('run:office:3').links.some((e) => e.b.id === 'run:office:2'));
});

test('people require a browser join and persist as one branch after disconnect and rejoin', () => {
  const entries = [
    'Sam connected · worker',
    'Taylor connected · browser',
    'Taylor disconnected',
    'Taylor connected · browser',
  ].map((title, i) => ({
    title,
    source: 'Connections',
    id: 'run:office:' + i,
    body: 'Office presence changed.',
    at: 100 + i,
  }));
  const timeline = projectHistory();
  const rows = timeline.records({ entries });
  const before = projectGraph(rows.filter((r) => r.at < 101));
  assert.equal(before.people.size, 0);
  const graph = projectGraph(rows);
  assert.deepEqual([...graph.people.keys()], ['Taylor']);
  assert.equal(graph.people.get('Taylor').items.length, 3);
  assert.equal(graph.routes.get('person:Taylor').b, graph.core);
  assert.equal(projectGraph(rows.filter((r) => r.at <= 102)).people.size, 1);
  assert.equal(projectGraph(timeline.records()).people.size, 0);
});
test('all records, including partial timelines, have a direct or shared path into the brain', () => {
  const rows = projectHistory().records();
  for (const end of [0, 1, 54, rows.length]) {
    const graph = projectGraph(rows.slice(0, end));
    const reached = new Set([graph.core]);
    for (let i = 0; i < 3; i++) for (const e of graph.links) if (reached.has(e.b)) reached.add(e.a);
    assert.equal(reached.size, graph.nodes.size);
  }
});
