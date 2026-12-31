import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { office } from './server.mjs';
import { makeQueue } from './state.mjs';
const hash = (t) => createHash('sha256').update(t).digest('hex');
test('guest, member, worker and admin access remain separate', async (t) => {
  const [owner, worker] = [0, 1].map(() => randomBytes(32).toString('hex'));
  const srv = office({ GEAR_ADMIN_HASH: hash(owner), GEAR_WORKER_HASH: hash(worker) }, async () => {
    throw Error('offline');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  async function req(path, key, body, expected = 200) {
    const r = await fetch('http://127.0.0.1:' + srv.address().port + '/api/' + path, {
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
      },
      body: JSON.stringify(body),
      method: body ? 'POST' : 'GET',
    });
    assert.equal(r.status, expected, path);
    return r.json();
  }
  const { key } = await req('invite', owner, { role: 'member' });
  await req('join', key, { id: 'member-123', name: 'Test person' });
  const post = { preset: 'ml-smoke' };
  await req('queue', null, post, 401);
  await req('queue', worker, post, 403);
  await req('queue', key, post, 403);
  await req('queue', owner, { preset: 'nonexistent' }, 400);
  const job = await req('queue', owner, post);
  await req('queue', owner, post, 409);
  const d = { id: 'device-123', name: 'Test device', allowed: ['ml-smoke'] };
  assert.equal((await req('heartbeat', worker, d)).job, null);
  d.compute = true;
  assert.equal((await req('heartbeat', worker, d)).job.id, job.id);
  const out = { id: d.id, jobId: job.id, status: 'passed', summary: 'ok' };
  await req('result', key, out, 403);
  await req('result', worker, { ...out, id: 'not-mine' }, 403);
  await req('result', worker, out);
  const state = await req('state', key);
  assert.equal(state.jobs[0].status, 'passed');
  assert.ok(!JSON.stringify(state).includes(hash(worker)));
  assert.ok((await req('search?q=ABCA', key)).some((r) => r.source.includes('md')));
  const guest = await req('state');
  assert.deepEqual(guest.devices, []);
  assert.deepEqual(guest.jobs, []);
  await req('revoke', owner, {});
  await req('state', key, undefined, 401);
});
test('one assignment per eligible worker, cancellation and timeout', () => {
  let now = 1000;
  const q = makeQueue(
    ['a', 'b', 'c'].map((id) => ({ id, title: id, station: 'ml' })),
    () => {},
    () => {},
    () => now,
  );
  const w = { id: 'worker-a', name: 'A', allowed: ['b', 'c'], compute: true };
  const a = q.queue('a'),
    b = q.queue('b'),
    c = q.queue('c');
  assert.equal(q.presence(w, 'local', 'worker').job.id, b.id);
  assert.equal(q.presence({ ...w, id: 'worker-b' }, 'remote', 'worker').job.id, c.id);
  q.cancel(b.id);
  assert.ok(q.presence({ ...w, jobId: b.id }, 'local', 'worker').cancel);
  q.result({ id: w.id, jobId: b.id, status: 'cancelled' }, 'local');
  now += 92000;
  q.expire();
  assert.equal(c.status, 'failed');
  assert.equal(q.view().devices.length, 0);
  now += 1800000;
  q.expire();
  assert.equal(a.status, 'cancelled');
});
