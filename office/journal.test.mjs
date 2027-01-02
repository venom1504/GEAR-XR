import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, generateKeyPairSync } from 'node:crypto';
import { synchronizer } from './sync-client.mjs';
import { journalStore } from './journal-store.mjs';
import { createJournal } from './journal.mjs';
import { encryptedStore } from './journal-store.mjs';
import { office } from './server.mjs';

const random = () => randomBytes(32).toString('hex');
const digest = (s) => createHash('sha256').update(s).digest('hex');
const chat = [
  { timestamp: '2026-12-31T01:01:00Z', speaker: 'Project owner', text: 'reservedTranscriptText' },
];

test('encrypted batches survive reopening, deduplicate and separate the private transcript from the brief', async () => {
  const blocks = [],
    backend = { load: async () => blocks, save: async (buf) => blocks.push(buf) };
  const key = random();
  const j = createJournal(encryptedStore(backend, key));
  await j.seed([{ title: 'Team brief', body: 'Project focus' }]);
  await j.archive(chat);
  await j.archive(chat);
  const campaign = '🧠'.repeat(24999);
  await j.add({ title: 'Long import', body: campaign }, 'Member', 'Reviewed import', true);
  await j.add({ title: 'Long import', body: campaign }, 'Member', 'Reviewed import', true);
  assert.equal(blocks.length, 3);
  assert(
    blocks.every(
      (buf) => !buf.includes('reservedTranscriptText') && !buf.includes('Project focus'),
    ),
  );
  const reopened = createJournal(encryptedStore(backend, key));
  const full = await reopened.read({ chat: true, all: true });
  assert.equal(full.total, 7);
  assert.equal(full.brief, 'Project focus');
  assert.equal(
    full.entries
      .filter((e) => e.source === 'Reviewed import')
      .map((e) => e.body)
      .join(''),
    campaign,
  );
  const record = full.entries.find((e) => e.restricted);
  assert.equal((await reopened.read({ id: record.id })).total, 0);
  assert.equal((await reopened.read({ query: 'reservedTranscriptText' })).total, 0);
  assert.equal((await reopened.read({ query: 'reservedTranscriptText', chat: true })).total, 1);
  await assert.rejects(() => encryptedStore(backend, random()).load());
  blocks[1][18] ^= 1;
  await assert.rejects(() => encryptedStore(backend, key).load());
});
test('failed saves never look successful and automatic records retry without replaying commits', async () => {
  const stored = [];
  let offline = true;
  const j = createJournal({
    load: async () => [],
    save: async (rows) => {
      if (offline) throw Error('write failed');
      stored.push(...rows);
    },
  });
  const commit = {
    sha: 'b'.repeat(40),
    date: new Date().toISOString(),
    author: 'Test',
    title: 'Mouse change',
    scope: 'Main',
    url: 'https://example.org/',
  };
  j.changes([commit, { ...commit, sha: 'a'.repeat(40), cached: true }]);
  await j.flush();
  await assert.rejects(() => j.add({ title: 'Note', body: 'Unsaved' }, 'A'), { status: 503 });
  assert.equal((await j.read({})).total, 0);
  offline = false;
  await j.flush();
  j.changes([commit]);
  await j.flush();
  assert.equal(stored.length, 1);
  await assert.rejects(() => j.add({ title: 'Oops', body: random() }, 'A'), { status: 400 });
});
test('office key scopes cannot be expanded through client input, notes, search, direct links or export', async (t) => {
  const admin = random(),
    worker = random(),
    archive = random();
  const pair = generateKeyPairSync('ed25519');
  const srv = office(
    {
      GEAR_ADMIN_HASH: digest(admin),
      GEAR_WORKER_HASH: digest(worker),
      GEAR_JOURNAL_PUBLIC_KEY: pair.publicKey
        .export({ format: 'der', type: 'spki' })
        .toString('base64'),
    },
    async () => {
      throw Error('offline');
    },
  );
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  async function request(path, key, data, status = 200) {
    const res = await fetch('http://127.0.0.1:' + srv.address().port + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });
    assert.equal(res.status, status, path);
    return res.json();
  }
  const member = (await request('invite', admin, { role: 'member' })).key;
  const full = (await request('invite', admin, { role: 'member', chat: true })).key;
  await request('journal/search', null, {}, 401);
  await request('journal/search', worker, {}, 403);
  await request('journal/search', archive, {}, 401);
  await request('journal/archive', member, { messages: chat }, 403);
  const local = createJournal(journalStore({}));
  await local.archive(chat);
  const origin = 'https://example.com';
  let replay;
  const fakeTLS = (url, options) => {
    if (options.method === 'POST') replay = options;
    return fetch('http://127.0.0.1:' + srv.address().port + new URL(url).pathname, options);
  };
  const opts = { local, origin, request: fakeTLS };
  await assert.rejects(() =>
    synchronizer({ ...opts, key: generateKeyPairSync('ed25519').privateKey })(),
  );
  const sync = synchronizer({ ...opts, key: pair.privateKey });
  assert.equal((await sync()).count, 1);
  assert.equal((await fakeTLS(origin + '/api/journal/sync', replay)).status, 403);
  assert.equal((await sync()).count, 0);
  const hit = (await request('journal/search', full, { q: 'reservedTranscriptText' })).entries[0];
  assert(hit.restricted);
  assert.equal((await request('journal/search', member, { id: hit.id, chat: true })).total, 0);
  assert.equal((await request('journal/export', member)).total, 0);
  assert.equal((await request('journal/export', admin)).total, 1);
  for (const path of ['state', 'network', 'search?q=reservedTranscriptText'])
    assert(!JSON.stringify(await request(path)).includes('reservedTranscriptText'));
  const deviceId = 'member-123';
  const note = {
    deviceId,
    title: 'Cell verification',
    body: 'Tested xyz',
    author: 'Admin',
    source: 'Project brief',
  };
  await request('join', member, { name: 'Test member', id: deviceId });
  await request('journal', full, note, 403);
  await request('journal/import', member, { ...note, reviewed: true }, 400);
  await request('journal/import', admin, note, 400);
  const { id } = await request('journal', member, note);
  const record = (await request('journal/search', member, { id })).entries[0];
  assert.equal(record.author, 'Test member');
  assert.equal(record.source, 'Team note');
  await request('journal/revoke', member, { id: 'x' }, 403);
  const { id: jobId } = await request('queue', admin, { preset: 'ml-smoke' });
  const w = { id: 'test-worker', compute: true, name: 'CPU', allowed: ['ml-smoke'] };
  await request('heartbeat', worker, w);
  await request('result', worker, {
    id: w.id,
    jobId,
    status: 'passed',
    summary: 'passed ' + random(),
  });
  const lifecycle = (await request('journal/search', member, { q: jobId })).entries.filter((e) =>
    e.id.startsWith('run:'),
  );
  assert.equal(lifecycle.length, 3);
  assert(lifecycle.find((x) => x.title.endsWith('passed')).body.includes('[redacted]'));
  await request('join', member, { name: 'Test member', id: deviceId });
  await request('leave', member, { id: deviceId });
  const entries = (await request('journal/export', member)).entries;
  assert.equal(entries.filter((e) => e.source === 'Connections').length, 3);
  assert.equal((await request('state', member)).journalVersion, 7);
  assert.equal((await request('state', full)).journalVersion, 8);
  assert.equal((await request('state')).journalVersion, undefined);
  assert.equal((await sync()).received, 7);
  assert.equal((await local.read({ all: true })).total, 7);
  assert.equal((await sync()).received, 0);
  await request('revoke', admin, {});
  await request('journal/export', full, undefined, 401);
});

test('original message pages preserve order, whitespace, Unicode and history grants', async () => {
  const { page } = await import('./transcript.mjs');
  const j = createJournal({load: async()=>[], save: async()=>{}});
  const text = '  ' + 'a'.repeat(9997) + '🧠\n' + '  xyz\n'.repeat(20000) + '  ';
  await j.archive([{...chat[0], text}]);
  await j.add({title:'Recap',body:'omitted'}, 'Tester', 'AI handoff');
  await j.add({title:'Claude',body:'  verbatim\n'}, 'Tester', 'Shared chat', false, 'demo');
  const shared = await j.read({filter:'transcript',all:true});
  assert.deepEqual(shared.entries.map(e=>e.body), ['  verbatim\n']);
  const {entries} = await j.read({chat:true,all:true});
  for (const direction of ['first','latest']) {
    let anchor, output = '';
    do {
      const p = page(entries,'transcript',direction,anchor,({id})=>({id}));
      const chunk = p.records.map(r=>r.text).join('');
      output = direction === 'first' ? output + chunk : chunk + output;
      anchor = p.next?.slice(('transcript:'+direction+':').length);
    } while (anchor);
    assert.equal(output === text + '  verbatim\n', true);
  }
});
test('one damaged or oversized stored file costs its own rows and never the whole journal', async () => {
  const blocks = [],
    backend = { load: async () => blocks, save: async (buf) => blocks.push(buf) };
  const key = random();
  const store = () => encryptedStore(backend, key, { tolerant: true });
  await store().save([{ id: 'a', body: 'first' }]);
  await store().save([{ id: 'b', body: 'second' }]);
  await store().save([{ id: 'c', body: 'third' }]);
  blocks[1][30] ^= 1;
  blocks.push(Buffer.from('not a sealed journal file'));
  const reopened = store();
  const errors = console.error;
  const logged = [];
  console.error = (line) => logged.push(line);
  try {
    assert.deepEqual(
      (await reopened.load()).map((row) => row.id),
      ['a', 'c'],
    );
  } finally {
    console.error = errors;
  }
  assert.equal(reopened.skipped, 2);
  assert.equal(logged.length, 1);
  assert(!logged[0].includes('second'));
  // A real journal still opens, keeps its other notes and accepts new writes around the damage.
  const files = [],
    disk = { load: async () => files, save: async (buf) => files.push(buf) };
  const open = () => createJournal(encryptedStore(disk, key, { tolerant: true }));
  const first = open();
  for (const body of ['Kept alpha', 'Lost beta', 'Kept gamma'])
    await first.add({ title: 'Note', body }, 'Member', 'Team note', true);
  assert.equal(files.length, 3);
  files[1][30] ^= 1;
  const j = open();
  console.error = () => {};
  try {
    assert.equal((await j.read({ query: 'Kept' })).total, 2);
    assert.equal((await j.read({ query: 'beta' })).total, 0);
    await j.add({ title: 'After damage', body: 'Still writable' }, 'Member', 'Team note', true);
    assert.equal((await j.read({ query: 'writable' })).total, 1);
  } finally {
    console.error = errors;
  }
  // A wrong key or a wrong repository must fail loudly, never look like an empty journal.
  await assert.rejects(() => encryptedStore(backend, random(), { tolerant: true }).load());
  // The strict mode used for access snapshots still fails closed on any damage.
  await assert.rejects(() => encryptedStore(backend, key).load());
});
test('large batches are split into files that can always be read back', async () => {
  const blocks = [],
    backend = { load: async () => blocks, save: async (buf) => blocks.push(buf) };
  const key = random();
  // About 9 MB of incompressible text: one file of this size could be saved but never loaded.
  const rows = Array.from({ length: 18 }, (_, i) => ({
    id: 'row' + i,
    body: randomBytes(250000).toString('hex'),
  }));
  await encryptedStore(backend, key, { tolerant: true }).save(rows);
  assert(blocks.length >= 5);
  const reopened = encryptedStore(backend, key, { tolerant: true });
  assert.deepEqual(await reopened.load(), rows);
  assert.equal(reopened.skipped, 0);
  assert.deepEqual(await encryptedStore(backend, key).load(), rows);
  // A single record too large to read back is refused instead of poisoning the store.
  const before = blocks.length;
  await assert.rejects(() =>
    encryptedStore(backend, key).save([{ id: 'huge', body: 'x'.repeat(9 * 1024 * 1024) }]),
  );
  assert.equal(blocks.length, before);
  // Small writes still produce exactly one file, as the access snapshot relies on.
  await encryptedStore(backend, key).save([{ id: 'small' }]);
  assert.equal(blocks.length, before + 1);
});
