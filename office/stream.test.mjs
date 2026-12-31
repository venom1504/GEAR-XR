import { strict as assert } from 'node:assert';
import { createHash, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import test from 'node:test';
import { office } from './server.mjs';

async function start(t) {
  const owner = randomBytes(32).toString('hex');
  const worker = randomBytes(32).toString('hex');
  const digest = (key) => createHash('sha256').update(key).digest('hex');
  const server = office(
    { GEAR_ADMIN_HASH: digest(owner), GEAR_WORKER_HASH: digest(worker) },
    async () => {
      throw Error('offline');
    },
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  function request(path, key, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.authorization = 'Bearer ' + key;
    return fetch(base + path, {
      headers,
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  async function post(path, key, body) {
    const response = await request(path, key, body);
    assert.equal(response.status, 200, path);
    return response.json();
  }
  async function watch(key) {
    const response = await request('running', key);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/x-ndjson');
    const lines = createInterface({ input: Readable.fromWeb(response.body) })[
      Symbol.asyncIterator
    ]();
    return async (expected) => {
      const { done, value } = await lines.next();
      if (expected === null) return assert.equal(done, true);
      assert.equal(done, false);
      assert.deepEqual(JSON.parse(value), { running: expected });
    };
  }
  const { key: member } = await post('invite', owner, { role: 'member' });
  return { owner, worker, member, post, request, watch };
}

const device = {
  id: 'test-device',
  name: 'Private worker name',
  compute: true,
  allowed: ['ml-smoke'],
};

test(
  'only members and owners can watch bot starts and stops, including short runs',
  { timeout: 10000 },
  async (t) => {
    const { owner, worker, member, request, post, watch } = await start(t);
    assert.equal((await request('running')).status, 401);
    assert.equal((await request('running', worker)).status, 403);
    assert.equal((await request('running', 'x'.repeat(64))).status, 401);
    const next = await watch(member);
    await next([]);
    const { id } = await post('queue', owner, { preset: 'ml-smoke' });
    // Enqueuing and connecting a browser produce no activity.
    await post('join', member, { id: 'browser-100', name: 'Private browser name' });
    await post('heartbeat', worker, device);
    const snapshot = [{ id, station: 'ml', preset: 'ml-smoke' }];
    await next(snapshot);
    const ownerNext = await watch(owner);
    await ownerNext(snapshot);
    await post('result', worker, {
      id: device.id,
      jobId: id,
      status: 'passed',
      summary: 'Private summary',
    });
    await next([]);
    await ownerNext([]);
    const { id: second } = await post('queue', owner, { preset: 'ml-smoke' });
    await post('heartbeat', worker, device);
    await post('cancel', owner, { id: second });
    await post('result', worker, { id: device.id, jobId: second, status: 'cancelled' });
    await post('revoke', owner, {});
    await next([{ id: second, station: 'ml', preset: 'ml-smoke' }]);
    await next([]);
    await next(null);
    assert.equal((await request('running', member)).status, 401);
    await ownerNext([{ id: second, station: 'ml', preset: 'ml-smoke' }]);
    await ownerNext([]);
  },
);

test(
  'a subscription still works after a day and closes on revocation',
  { timeout: 10000 },
  async (t) => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const { owner, worker, member, watch, post } = await start(t);
    const next = await watch(member);
    await next([]);
    now += 86400001;
    const { id } = await post('queue', owner, { preset: 'ml-smoke' });
    await post('heartbeat', worker, device);
    await next([{ id, station: 'ml', preset: 'ml-smoke' }]);
    await post('revoke', owner, {});
    await next(null);
  },
);

test('one invite cannot exhaust the subscription pool', { timeout: 10000 }, async (t) => {
  const { owner, member, watch, post, request } = await start(t);
  const watchers = [];
  for (let i = 0; i < 8; i++) {
    const next = await watch(member);
    await next([]);
    watchers.push(next);
  }
  assert.equal((await request('running', member)).status, 429);
  const ownerNext = await watch(owner);
  await ownerNext([]);
  await post('revoke', owner, {});
  for (const next of watchers) await next(null);
});
