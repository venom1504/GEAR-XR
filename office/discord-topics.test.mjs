import test from 'node:test';
import assert from 'node:assert/strict';
import { matchTopics, discussion } from './discord-topics.mjs';
import { createJournal } from './journal.mjs';
import { journalStore } from './journal-store.mjs';
import { projectHistory } from './history.mjs';
import { projectGraph } from './public/network.js';
import { tracker, notificationTargets } from './public/achievements.js';
const now = Date.now();
const note = {
  id: 'note:sample',
  source: 'Discord',
  title: 'Discord · #general',
  author: 'Tester (1)',
  at: now - 66000,
  body: 'private example ABCA-2 coords and GraphSAGE',
};
test('topic matches respect specimen, aliases and unsupported text', () => {
  assert.deepEqual(matchTopics('ABCA-1 coords'), []);
  assert.deepEqual(matchTopics('Zhuang-ABCA-2 CCFv3'), ['preset:ids-coordinates']);
  assert.deepEqual(matchTopics('ABCA 1 spatial holdout. ABCA2 grid'), [
    'preset:ml-block-1',
    'preset:ids-grid-2',
  ]);
  assert.deepEqual(matchTopics('k-nearest neighbors and IDW'), ['preset:ml-knn']);
  assert.deepEqual(matchTopics('random forests and XGBoost'), ['preset:ml-trees']);
  assert.deepEqual(matchTopics('hey, let’s meet https://example.org/knn'), []);
  assert.equal(discussion({ ...note, restricted: true }), undefined);
  assert.equal(discussion({ ...note, author: 'GEAR-XR Status (1)' }), undefined);
});
test('a saved team discussion lights matching routes once without exporting the chat or starting jobs', async () => {
  const j = createJournal(journalStore({}));
  const timeline = projectHistory();
  const track = tracker();
  track(timeline.records(), 'member', now);
  await j.merge([note]);
  assert.equal((await j.activityRows()).length, 0);
  const entries = await j.activityRows(true);
  assert.equal(entries.length, 1);
  assert.doesNotMatch(JSON.stringify(entries), /private example|Tester/);
  const rows = timeline.records({ entries, receipts: { journal: { count: 1, changed: now } } });
  const alerts = track(rows, 'member', now);
  assert.equal(alerts.length, 1);
  const graph = projectGraph(rows);
  const targets = notificationTargets(graph, alerts[0].records);
  for (const id of ['journalBot', 'preset:ids-coordinates', 'preset:ml-sage']) {
    assert.ok(targets.has(id), id);
    assert.equal(graph.routes.get(id).b.id, 'brain');
  }
  assert.ok(!targets.has('preset:ml-gat'));
  assert.deepEqual(track(rows, 'member', now + 4000), []);
  assert.ok(!timeline.records().some((r) => r.source === 'Discord discussion'));
});
