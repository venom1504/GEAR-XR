import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { entry, history, scan, api, select, inventory } from './discord-journal.mjs';
import { createJournal } from './journal.mjs';
import { encryptedStore } from './journal-store.mjs';
const id = (n) => String(1100000000000000000n + BigInt(n));
const guild = id(1),
  channel = { id: id(2), name: 'discussion', guild_id: guild, type: 0 };
const message = (n, c = channel) => ({
  id: id(n),
  channel_id: c.id,
  type: 0,
  timestamp: '2026-12-31T05:00:00Z',
  content: 'synthetic marker neurogrid ' + n,
  author: { id: id(3), username: 'example' },
});
test('Discord notes stay encrypted, searchable, attributed and outside the activity stream', async () => {
  const blobs = [];
  const storage = encryptedStore(
    { load: async () => blobs, save: async (bytes) => blobs.push(bytes) },
    randomBytes(32).toString('hex'),
  );
  const m = {
    ...message(8),
    type: 19,
    message_reference: { channel_id: channel.id, message_id: id(7) },
  };
  const j = createJournal(storage);
  await j.merge([entry(m, channel)]);
  await j.merge([entry(m, channel)]);
  assert.equal(blobs.length, 1);
  assert(!blobs[0].includes('neurogrid'));
  const copy = createJournal(storage);
  const { entries } = await copy.read({ filter: 'notes', query: 'neurogrid' });
  assert.equal(entries.length, 1);
  assert.match(entries[0].body, /Reply to https:/);
  assert.match(entries[0].author, /example/);
  assert.equal(entries[0].at, Date.parse(m.timestamp));
  assert.deepEqual(await copy.activityRows(), []);
});
test('skip bots, private threads, DMs, webhooks, system messages, attachments and secrets', () => {
  const m = message(8);
  for (const changes of [
    { author: { ...m.author, bot: true } },
    { webhook_id: id(8) },
    { type: 7 },
    { content: '', attachments: [{}] },
    { content: 'token=secret' },
    { content: 'https://discord.com/api/webhooks/123/test' },
    { content: 'gx_' + 'a'.repeat(64) },
    { guild_id: id(7) },
  ])
    assert.equal(entry({ ...m, ...changes }, channel), null);
  for (const type of [1, 3, 12, 15]) assert.equal(entry(m, { ...channel, type }), null);
});
test('channel allowlist, public active and archived threads, inaccessible channels', async () => {
  const other = { ...channel, id: id(6) },
    forum = { ...channel, id: id(7), type: 15 };
  const thread = { ...channel, id: id(8), parent_id: channel.id, type: 11 };
  const archived = { ...thread, id: id(9), parent_id: forum.id };
  const calls = [];
  const get = async (path) => {
    if (path.startsWith('/oauth2')) return { flags: 1 << 19 };
    if (path.endsWith(guild)) return { id: guild };
    if (path.endsWith('/channels')) return [channel, other, forum];
    if (path.endsWith('/active'))
      return {
        threads: [
          thread,
          { ...thread, type: 12, id: id(11) },
          { ...thread, id: id(12), parent_id: other.id },
        ],
      };
    if (path.includes('/archived/')) return { threads: [archived] };
    const cid = path.split('/')[2];
    calls.push(cid);
    if (cid === thread.id) throw Object.assign(Error(), { status: 403 });
    return [message(Number(BigInt(cid) % 100n) + 20, { id: cid })];
  };
  const res = await scan({
    guild,
    get,
    ids: [channel.id, forum.id],
    cursors: {},
    save: async (r) => r.length,
    checkpoint: async () => {},
  });
  assert.deepEqual(calls, [channel.id, thread.id, archived.id]);
  assert.deepEqual(res, { checked: 2, denied: 1, added: 2, skipped: 0 });
  assert.deepEqual(select([channel, forum], 'ALL'), [channel.id, forum.id]);
  assert.throws(() => select([channel], other.id));
  await assert.rejects(
    inventory(async () => ({ flags: 0 }), guild),
    /Message Content/,
  );
});
test('backfill resumes after a failed save without gaps or duplicates', async () => {
  const page = Array.from({ length: 100 }, (_, i) => message(200 - i));
  const get = async (path) => (path.includes('before=') ? [message(100), message(99)] : page);
  const seen = new Set();
  const save = async (rows) => {
    const size = seen.size;
    for (const r of rows) seen.add(r.id);
    return seen.size - size;
  };
  let first = true;
  await assert.rejects(
    history(get, channel, id(99), async (rows) => {
      if (!first) throw Error('offline');
      first = false;
      return save(rows);
    }),
  );
  const r = await history(get, channel, id(99), save);
  assert.equal(r.latest, id(200));
  assert.equal(r.added, 1);
  assert.equal(seen.size, 101);
  assert.equal((await history(get, channel, r.latest, save)).added, 0);
});
test('Discord REST is read-only, refuses redirects and respects rate limits', async () => {
  const waits = [];
  let calls = 0;
  const get = api(
    'a'.repeat(48),
    async (url, opts) => {
      assert.equal(url, 'https://discord.com/api/v10/test');
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.method, undefined);
      return ++calls === 1
        ? Response.json({ retry_after: 2 }, { status: 429 })
        : Response.json({ ok: true });
    },
    async (ms) => waits.push(ms),
  );
  assert.deepEqual(await get('/test'), { ok: true });
  assert.ok(waits.includes(2000));
  await assert.rejects(get('//example.org'));
});
test('only matching GEAR-XR webhooks enter their own channels and replays are idempotent', async () => {
  const journal = createJournal({load:async()=>[],save:async()=>{}});
  for (const [cid, username] of [['1588051843085242378','GEAR-XR Status'],['1588059615332143154','GEAR-XR Updates']]) {
    const c = {...channel,id:cid,guild_id:'1585597294575624275'};
    const m = {...message(4,c), webhook_id:id(3),author:{id:id(3),bot:true,username}};
    const row = entry(m,c);
    assert.ok(row);
    assert.equal(entry({...m,author:{...m.author,username:'other'}},c),null);
    assert.equal(entry({...m,content:'token=example'},c),null);
    assert.equal(entry(m,{...c,guild_id:guild}),null);
    await journal.merge([row]);
    await journal.merge([row]);
  }
  assert.equal((await journal.read({all:true})).entries.length,2);
});
