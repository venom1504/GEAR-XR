import assert from 'node:assert/strict';
import test from 'node:test';
import { createJournal } from './journal.mjs';
import { projectHistory } from './history.mjs';
import { projectGraph } from './public/network.js';
import { achievements, firingSources, tracker, notificationTargets, startPulses } from './public/achievements.js';

const now = Date.now();
const chat = { person: 'Ritvik', client: 'ChatGPT', tag: 'ChatOne_73', createdAt: now - 8000 };
const claude = { ...chat, client: 'Claude', tag: 'Claude-01' };
const other = { ...chat, person: 'Ronav', tag: 'ChatTwo' };
const agents = [chat, claude, other];
const grantId = ({ tag }) => 'run:office:ai:' + tag;
const author = ({ person, client, tag }) => [person, client, tag].join(' · ');

function fixture() {
  const timeline = projectHistory();
  const journal = createJournal({ load: async () => [], save: async () => {} });
  const tick = tracker();
  const snapshot = async (grants = agents) =>
    timeline.records({ entries: await journal.activityRows(), agents: grants });
  tick(timeline.records({ agents }), 'member', now);
  const save = (g, id, title = 'hidden title', source = 'Shared chat') =>
    journal.add({ title, body: 'private message mentioning Claude, GitHub and ABCA-2' },
      author(g), source, false, id);
  return { journal, timeline, tick, snapshot, save };
}

for (const [g, source] of [[chat, 'Shared chat'], [claude, 'AI handoff'], [other, 'Shared chat']]) {
  test(g.person + ' → ' + g.client + ' → brain lights only the saving AI for ' + source, async () => {
    const { save, tick, snapshot } = fixture();
    const { id } = await save(g, 'unique-turn', 'hidden title', source);
    const rows = await snapshot();
    const graph = projectGraph(rows);
    const notices = tick(rows, 'member', now);
    assert.equal(notices.length, 1);
    const [notice] = notices;
    assert.equal(notice.detail, g.person + ' → ' + g.client + ' → Second Brain');
    assert.equal(notice.row.id, id);
    assert.deepEqual(firingSources(graph, notice.records), new Set([grantId(g)]));
    const person = graph.people.get(g.person);
    const provider = graph.nodes.get(grantId(g));
    assert.ok(graph.links.some(e => e.relay && e.a === person && e.b === provider));
    assert.equal(graph.routes.get(provider.id).b, graph.core);
    assert.deepEqual(notificationTargets(graph, notice.records), new Set([id, person.id, provider.id]));
    assert.ok(graph.nodes.get(id).links.some(e => e.b === provider));
    assert.doesNotMatch(JSON.stringify(rows), /private message|hidden title/);
    await save(g, 'unique-turn', 'hidden title', source);
    assert.deepEqual(tick(await snapshot(), 'member', now), []);
  });
}

test('no pulse on failed save, stale or mismatched owner, provider, registration, or missing grant', async () => {
  const { save, tick, snapshot } = fixture();
  await save({ ...chat, tag: 'revoked' }, 'revoked');
  await save({ ...chat, tag: claude.tag }, 'wrong-provider');
  await save({ ...chat, tag: other.tag }, 'wrong-owner');
  const rows = await snapshot();
  assert.deepEqual(tick(rows, 'member', now), []);
  assert.equal(firingSources(projectGraph(rows), rows.filter(r => r.source === 'Shared chat')).size, 0);
  const failed = createJournal({ load: async () => [], save: async () => { throw Error('offline'); } });
  await assert.rejects(failed.add({ title: 'hello', body: 'world' }, author(chat), 'AI handoff'));
  assert.deepEqual(await failed.activityRows(), []);
});

test('reconnect preserves old history without relighting the old or new AI', async () => {
  const { save, tick, snapshot, journal, timeline } = fixture();
  await journal.event('AI connection', 'ChatGPT connected', 'Owner Ritvik\nAgent ' + chat.tag, 'ai:' + chat.tag);
  await journal.flush();
  const note = await save(chat, 'prior-turn');
  const [notice] = tick(await snapshot(), 'member', now);
  const replacement = { ...chat, tag: 'new' };
  const rows = await snapshot([replacement]);
  const graph = projectGraph(rows);
  assert.ok(graph.nodes.get(note.id).links.some(e => e.b.id === grantId(chat)));
  assert.equal(graph.routes.has(grantId(chat)), false);
  assert.equal(firingSources(graph, notice.records).size, 0);
  assert.ok(!tick(rows, 'member', now).some(n => n.label === 'Message saved'));
  assert.ok(!timeline.records().some(r => r.agent || r.id === note.id));
});

test('long uploads light once on completion and a burst groups only the same grant', async () => {
  const { save, tick, snapshot } = fixture();
  await save(chat, 'part1', 'ChatGPT · User · abcd · Part 1/2');
  assert.deepEqual(tick(await snapshot(), 'member', now), []);
  await save(chat, 'part2', 'ChatGPT · User · abcd · Part 2/2');
  await save(chat, 'reply');
  await save(other, 'otherreply');
  const notices = tick(await snapshot(), 'member', now);
  assert.equal(notices.length, 2);
  assert.equal(notices.find(n => n.row.credit === 'Ritvik').records.length, 2);
  assert.equal(notices.find(n => n.row.credit === 'Ronav').records.length, 1);
  const initial = tracker();
  assert.deepEqual(initial(await snapshot(), 'admin', now), []);
  assert.deepEqual(initial(await snapshot(), 'member', now), []);
});

function popupFixture(t) {
  const clicks = [], batches = [], elements = {};
  const host = {
    childElementCount: 0,
    replaceChildren() { this.childElementCount = 0; },
    setAttribute() {},
    append() { this.childElementCount++; },
    querySelector(s) { return elements[s] ??= {}; },
    addEventListener() {},
  };
  const doc = new EventTarget();
  doc.hidden = false;
  doc.createElement = () => host;
  doc.body = { append() {} };
  doc.querySelector = () => null;
  globalThis.document = doc;
  t.after(() => { delete globalThis.document; });
  const popup = achievements((id) => clicks.push(id), rows => batches.push(rows));
  t.after(() => popup.clear());
  return { popup, doc, host, clicks, batches, elements };
}

test('returning to a hidden Office shows the saved route once and clicking selects the actual entry', async (t) => {
  const { save, tick, snapshot } = fixture();
  const { id } = await save(chat, 'hidden-turn');
  const notices = tick(await snapshot(), 'member', now);
  const { popup, doc, clicks, batches, elements } = popupFixture(t);
  doc.hidden = true;
  popup.add(notices);
  assert.equal(batches.length, 0);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(batches.flat().map(r => r.id), [id]);
  assert.equal(elements['span span'].textContent, 'Ritvik → ChatGPT → Second Brain');
  elements['.inspectUnlock'].onclick();
  assert.deepEqual(clicks, [id]);
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(batches.length, 1);
});

test('a held popup never serializes simultaneous or later signals, even on a shared route', async t => {
  const { save, tick, snapshot } = fixture();
  const { popup, host, batches, elements, clicks } = popupFixture(t);
  const first = await save(chat, 'first');
  const second = await save(chat, 'second');
  const third = await save(other, 'third');
  const rows = await snapshot();
  const notices = tick(rows, 'member', now);
  popup.add(notices);
  assert.equal(host.childElementCount, 1);
  assert.equal(batches.length, 1);
  const pulses = new Map();
  const sources = startPulses(projectGraph(rows), batches[0], pulses, 5100);
  assert.deepEqual(sources, new Set([grantId(chat), grantId(other)]));
  assert.deepEqual(new Set(pulses.keys()), new Set([first.id, second.id, third.id, ...sources]));
  host.onmouseenter();
  const fourth = await save(claude, 'fourth');
  const nextRows = await snapshot();
  popup.add(tick(nextRows, 'member', now));
  assert.equal(batches.length, 2);
  assert.deepEqual(batches[1].map(row => row.id), [fourth.id]);
  startPulses(projectGraph(nextRows), batches[1], pulses, 6200);
  assert.equal(pulses.get(grantId(claude)), 6200);
  assert.equal(pulses.get(grantId(chat)), 5100);
  elements['.dismissUnlock'].onclick();
  elements['.inspectUnlock'].onclick();
  assert.deepEqual(clicks, [notices[1].row.id]);
  elements['.dismissUnlock'].onclick();
  assert.equal(batches.length, 2, 'advancing the queue does not replay signals');
});

test('hidden saves fire together on return without replaying already lit notifications', async t => {
  const { popup, doc, batches } = popupFixture(t);
  const notice = topic => ({ row: { id: topic, topic, source: 'Discord archive' } });
  popup.add([notice('journalBot'), notice('statusBot')]);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  popup.add([notice('journalBot'), notice('updatesBot')]);
  assert.equal(batches.length, 1);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(batches.map(batch => batch.map(row => row.id)),
    [['journalBot', 'statusBot'], ['journalBot', 'updatesBot']]);
});

test('the AI welcome defers the whole burst and clearing access cancels outstanding signals', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { popup, doc, batches, host } = popupFixture(t);
  let welcome = true;
  doc.querySelector = () => welcome;
  const row = id => ({ row: { id, title: id } });
  popup.add([row('a')]);
  popup.add([row('b')]);
  t.mock.timers.tick(400);
  assert.equal(batches.length, 0);
  welcome = false;
  t.mock.timers.tick(400);
  assert.deepEqual(batches[0].map(r => r.id), ['a', 'b']);
  assert.equal(host.childElementCount, 1);
  t.mock.timers.tick(5200);
  assert.equal(batches.length, 1);
  welcome = true;
  popup.add([row('c')]);
  popup.clear();
  welcome = false;
  t.mock.timers.tick(6000);
  assert.equal(host.childElementCount, 0);
  assert.equal(batches.length, 1);
});
