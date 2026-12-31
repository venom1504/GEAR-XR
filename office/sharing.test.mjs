import test from 'node:test';
import assert from 'node:assert/strict';
import { createRooms } from './rooms.mjs';
import { makeQueue } from './state.mjs';
import { codeMirror } from './monitor.mjs';
import { createJournal } from './journal.mjs';
import { journalStore } from './journal-store.mjs';

test('room access follows the owner, write permission and availability', () => {
  let time = 1;
  const rooms = createRooms(() => time);
  const host = (action, extra = {}) =>
    rooms.handle({ deviceId: 'host', action, ...extra }, 'a', 'Alice');
  const { id: room } = host('open', { title: 'KNN' });
  const ask = () =>
    rooms.handle({ room, deviceId: 'member', action: 'send', body: 'What changed?' }, 'b', 'Bob');
  ask();
  const g = { owner: 'a', write: true, client: 'Claude' };
  assert.throws(() => rooms.relay({ ...g, owner: 'b' }, room));
  assert.throws(() => rooms.relay({ ...g, write: false }, room));
  assert.equal(rooms.relay(g, room).messages[0].author, 'Bob');
  rooms.relay(g, room, 'Shared reply');
  assert.equal(host('poll', { room }).messages[1].body, 'Shared reply');
  time += 20001;
  assert.throws(ask);
  assert.throws(() => rooms.relay(g, room));
  assert.equal(host('poll', { room }).messages.length, 0);
  const next = host('open', { title: 'new' });
  host('stop');
  assert.throws(() => rooms.relay(g, next.id));
});
test('member jobs require a live opt-in worker and cannot migrate or wait offline', () => {
  let time = 1;
  const q = makeQueue(
    [{ id: 'a' }, { id: 'b' }],
    () => {},
    () => {},
    () => time,
  );
  const worker = { id: 'laptop-01', name: 'Laptop', compute: true, allowed: ['a'] };
  const beat = (data) => q.presence(data, 'user', 'worker');
  beat(worker);
  const request = () => q.queue('a', worker.id, 'Tester');
  assert.throws(request);
  worker.team = true;
  beat(worker);
  assert.throws(() => q.queue('b', worker.id, 'Tester'));
  const job = request();
  assert.equal(beat({ ...worker, id: 'laptop-02' }).job, null);
  time += 46000;
  assert.equal(beat(worker).job, null);
  assert.equal(job.status, 'cancelled');
  assert.equal(beat({ ...worker, team: false }).job, null);
  assert.throws(request);
  beat(worker);
  const next = request();
  assert.equal(beat(worker).job.id, next.id);
  assert.equal(beat({ ...worker, jobId: next.id, team: false }).cancel, true);
});
test('code archive stores bounded redacted main patches once with contributor', async () => {
  const journal = createJournal(journalStore({}));
  const sha = 'a'.repeat(40),
    url = 'https://github.com/venom1504/GEAR-XR/commit/' + sha;
  let calls = 0,
    time = 1;
  const mirror = codeMirror(
    journal,
    async (address) => {
      calls++;
      assert.equal(address, url + '.diff');
      return new Response(
        'diff --git a/app.py b/app.py\n+api_key=example\n+KNN\n' + 'x'.repeat(50000),
      );
    },
    () => time,
  );
  const rows = [{ sha, title: 'Add KNN', date: new Date().toISOString(), author: 'Team', url }];
  await mirror(rows);
  await journal.flush();
  time += 100000;
  await mirror(rows);
  assert.equal(calls, 1);
  const { entries } = await journal.read({ filter: 'code' });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].author, 'Team');
  assert.match(entries[0].body, /Partial diff/);
  assert.match(entries[0].body, /KNN/);
  assert.doesNotMatch(entries[0].body, /example/);
});
