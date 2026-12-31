import test from 'node:test';
import assert from 'node:assert/strict';
import { detectActivity } from './signals.mjs';

const guild = '1585597294575624275';
const ids = [
  '1585597295829979238',
  '1585598684111048714',
  '1588051843085242378',
  '1588059615332143154',
];
const base = 'https://discord.com/api/v10';
const channelPath = '/guilds/' + guild + '/channels';
const activePath = '/guilds/' + guild + '/threads/active';
const archivePath = (id) => '/channels/' + id + '/threads/archived/public?limit=100';
const example = (n) => String(1800000000000000000n + BigInt(n));
const token = 'test-fixture';
function fixture() {
  const channels = ids.map((id, i) => ({
    id,
    guild_id: guild,
    type: i === 1 ? 5 : 0,
    last_message_id: i ? example(i) : null,
  }));
  const thread = { ...channels[1], id: example(8), parent_id: ids[0], type: 11 };
  const active = [thread];
  const archive = [{ ...thread, type: 10, id: example(9) }];
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    if (url === base + channelPath) return Response.json(channels);
    if (url === base + activePath) return Response.json({ threads: active });
    if (ids.some((id) => url === base + archivePath(id)))
      return Response.json({
        threads: url === base + archivePath(ids[0]) ? archive : [],
        has_more: true,
      });
    throw Error('Unexpected endpoint');
  };
  return { channels, active, archive, calls, fetchImpl };
}

test('reads only fixed metadata endpoints with bounded requests and no redirects', async () => {
  const { fetchImpl, calls } = fixture();
  const state = await detectActivity(fetchImpl, token);
  assert.match(state.active, /^[0-9a-f]{64}$/);
  assert.equal(state.archive, null);
  assert.deepEqual(
    calls.map((c) => c.url),
    [base + channelPath, base + activePath],
  );
  calls.length = 0;
  const full = await detectActivity(fetchImpl, token, true);
  assert.equal(state.active, full.active);
  assert.match(full.archive, /^[0-9a-f]{64}$/);
  assert.deepEqual(
    calls.map((c) => c.url),
    [channelPath, activePath, ...ids.map(archivePath)].map((p) => base + p),
  );
  for (const { opts } of calls) {
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers.Authorization, 'Bot ' + token);
    assert.ok(opts.signal instanceof AbortSignal);
  }
});

test('ignores reordering, duplicate or empty rows, unrelated channels and private threads', async () => {
  const { fetchImpl, channels, active, archive } = fixture();
  const read = () => detectActivity(fetchImpl, token, true);
  const before = await read();
  channels.reverse();
  channels.push({ ...channels[0], name: 'renamed' }, { ...channels[0], id: example(91) });
  for (const list of [active, archive]) {
    const thread = list[0];
    list.push(
      { ...thread, last_message_id: example(0) },
      { ...thread, id: example(7), last_message_id: null },
      { ...thread, id: example(11), type: 12 },
      { ...thread, id: example(12), parent_id: example(91) },
      { ...thread, id: example(13), guild_id: example(91) },
    );
    list.reverse();
  }
  archive.push({ ...archive.at(-1), parent_id: ids[1], id: example(14) });
  assert.deepEqual(await read(), before);
});

test('one new message affects just its own digest, preserving snowflake precision', async () => {
  const { fetchImpl, channels, active, archive } = fixture();
  const read = () => detectActivity(fetchImpl, token, true);
  const before = await read();
  channels[0].last_message_id = example(4);
  const channelChange = await read();
  assert.notEqual(channelChange.active, before.active);
  active[0].last_message_id = example(2);
  const threadChange = await read();
  assert.notEqual(threadChange.active, channelChange.active);
  assert.equal(threadChange.archive, before.archive);
  archive[0].last_message_id = example(2);
  const archiveChange = await read();
  assert.equal(archiveChange.active, threadChange.active);
  assert.notEqual(archiveChange.archive, before.archive);
});

test('access loss, bad JSON and rate limits reject without returning secrets or partial state', async () => {
  const { fetchImpl, channels } = fixture();
  for (const status of [302, 401, 403, 429, 500, 200]) {
    const bad = (url, opts) =>
      url.endsWith(archivePath(ids[3]))
        ? new Response('sensitive content', { status })
        : fetchImpl(url, opts);
    await assert.rejects(detectActivity(bad, token, true), {
      message: 'Discord metadata unavailable',
    });
  }
  await assert.rejects(
    detectActivity(async () => {
      throw Error(token);
    }, token),
    {
      message: 'Discord metadata unavailable',
    },
  );
  channels.pop();
  await assert.rejects(detectActivity(fetchImpl, token), /Missing required/);
  channels[0].last_message_id = 123;
  await assert.rejects(detectActivity(fetchImpl, token), /Invalid Discord activity/);
});

test('aborts a stalled metadata fetch', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  const pending = detectActivity(
    (url, opts) =>
      new Promise((resolve, reject) => {
        signal = opts.signal;
        signal.addEventListener('abort', () => reject(Error('timeout')));
      }),
    token,
  );
  t.mock.timers.tick(10000);
  assert.equal(signal.aborted, true);
  await assert.rejects(pending, /metadata unavailable/);
});
