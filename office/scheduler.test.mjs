import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker, { tick, run } from './scheduler/worker.mjs';
import { scheduler } from './scheduler/office.mjs';
import './scheduler/signals.test.mjs';
import './scheduler/checks.test.mjs';

const key = 'a'.repeat(64);
const env = {
  SYNC_KEY: key,
  DISCORD_JOURNAL_TOKEN: 'test',
  DISCORD_SITES_WEBHOOK: 'https://discord.com/api/webhooks/1/site',
  DISCORD_RELEASE_WEBHOOK: 'https://discord.com/api/webhooks/2/code',
};
function harness() {
  const s = {
    ok: true,
    office: true,
    posts: [],
    calls: 0,
    wrong: false,
    head: 'b'.repeat(40),
    active: 'first',
  };
  const request = async (url, options = {}) => {
    const p = new URL(url);
    if (p.hostname === 'gear-xr-office.onrender.com') {
      assert.equal(options.headers.Authorization, 'Bearer ' + key);
      assert.equal(options.redirect, 'error');
      s.calls++;
      return Response.json({ archived: s.office });
    }
    if (p.hostname === 'discord.com') {
      const channel_id = s.wrong
        ? '0'
        : p.pathname.endsWith('/site')
          ? '1588051843085242378'
          : '1588059615332143154';
      if (options.method === 'POST') s.posts.push(JSON.parse(options.body));
      return Response.json({ guild_id: '1585597294575624275', channel_id, id: '1' });
    }
    if (p.hostname === 'github.com')
      return new Response(
        '<feed><entry><id>tag:github.com,2008:Grit::Commit/' +
          s.head +
          '</id><title>code change</title><author><name>Sam</name></author></entry></feed>',
        { headers: { 'Content-Type': 'application/atom+xml' } },
      );
    if (p.hostname === 'api.github.com')
      return Response.json([
        { sha: s.head, commit: { message: 'code change', author: { name: 'Sam' } } },
      ]);
    return new Response('<title>GEAR-XR</title>', { status: s.ok ? 200 : 503 });
  };
  let prev = {},
    time = Date.now();
  const cycle = async (enabled = true) =>
    (prev = await tick(env, prev, enabled, request, (time += 60000), async () => ({
      active: s.active,
      archive: 'test',
    })));
  return { s, cycle, request };
}
test('dormant preflight, activation, idle period, failed wake, retry and no replay', async () => {
  const { s, cycle } = harness();
  await cycle(false);
  assert.equal(s.calls, 0);
  await cycle();
  assert.equal(s.calls, 1);
  for (let i = 0; i < 20; i++) await cycle();
  assert.equal(s.calls, 1);
  assert.equal(s.posts.length, 0);
  s.active = 'new';
  s.office = false;
  assert.equal((await cycle()).report.journal.running, false);
  s.office = true;
  await cycle();
  await cycle();
  assert.equal(s.calls, 3);
});
test('confirmed outage, recovery, destination failure and code alerts survive new invocations', async () => {
  const { s, cycle } = harness();
  await cycle();
  s.ok = false;
  await cycle();
  assert.equal(s.posts.length, 0);
  s.wrong = true;
  assert.equal((await cycle()).report.status.running, false);
  assert.equal(s.posts.length, 0);
  s.wrong = false;
  await cycle();
  await cycle();
  assert.equal(s.posts.length, 2);
  s.ok = true;
  s.head = 'c'.repeat(40);
  await cycle();
  await cycle();
  assert.equal(s.posts.length, 6);
  assert.ok(s.posts.slice(0, 2).every((p) => p.content.startsWith('@everyone')));
  assert.ok(s.posts.slice(2).every((p) => !p.allowed_mentions.parse.length));
});
test('D1 prevents overlapping runs and does not disclose job metadata without authentication', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./scheduler/schema.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      let args = [];
      return {
        bind(...params) {
          args = params;
          return this;
        },
        first: () => stmt.get(...args),
        run: () => stmt.run(...args),
      };
    },
  };
  const cfg = { ...env, DB };
  const { request } = harness();
  let reads = 0;
  const req = async (url, opts) => {
    if (url.includes('/guilds/')) {
      reads++;
      throw Error('test');
    }
    return request(url, opts);
  };
  await Promise.all([run(cfg, req), run(cfg, req)]);
  assert.equal(reads, 1);
  const url = 'https://gear-xr-bots.example.workers.dev/status';
  assert.equal((await worker.fetch(new Request(url), cfg)).status, 404);
  const resp = await worker.fetch(
    new Request(url, { headers: { authorization: 'Bearer ' + key } }),
    cfg,
  );
  const data = await resp.json();
  assert.equal(data.enabled, false);
  assert.equal(data.report.status.running, true);
  assert.ok(!JSON.stringify(data).includes('/webhooks/'));
  db.close();
});
test('Office rejects spoofed wakeups and rejects stale bot health', async () => {
  const config = {
    GEAR_SCHEDULER: JSON.stringify({ origin: 'https://gear-xr-bots.example.workers.dev', key }),
  };
  const remote = scheduler(config, async () =>
    Response.json({
      enabled: true,
      report: {
        status: { checked: Date.now(), running: true },
        updates: { checked: 100, running: true },
      },
    }),
  );
  assert.equal(
    remote.accepts({ method: 'POST', headers: { authorization: 'Bearer nope' } }),
    false,
  );
  assert.equal(
    remote.accepts({ method: 'POST', headers: { authorization: 'Bearer ' + key } }),
    true,
  );
  const report = await remote.report();
  assert.ok(report.status.running);
  assert.equal(report.updates.running, false);
});

import { officeBots } from './office-bots.mjs';
import { createJournal } from './journal.mjs';
import { journalStore } from './journal-store.mjs';

test('cold wake persists Discord messages once and Office never posts when the Worker owns alerts', async () => {
  const guild = '1585597294575624275',
    ids = [
      '1585597295829979238',
      '1585598684111048714',
      '1588051843085242378',
      '1588059615332143154',
    ];
  const origin = 'https://gear-xr-bots.example.workers.dev';
  const config = {
    GEAR_SCHEDULER: JSON.stringify({ origin, key }),
    GEAR_BOT_CONFIG: JSON.stringify({ ...env, DISCORD_JOURNAL_TOKEN: 'x'.repeat(40) }),
  };
  let denied = true,
    unavailable = false,
    sent = 0;
  const request = async (url, opts) => {
    if (opts.method === 'POST' || url.includes('/webhooks/')) sent++;
    if (url === origin + '/status') {
      if (unavailable) throw Error('offline');
      const fresh = { checked: Date.now(), running: true };
      return Response.json({
        enabled: true,
        report: { journal: fresh, status: fresh, updates: fresh },
      });
    }
    const p = new URL(url).pathname;
    if (p.endsWith('/@me')) return Response.json({ flags: 1 << 18 });
    if (p.endsWith(guild)) return Response.json({ id: guild });
    if (p.endsWith('/channels'))
      return Response.json(ids.map((id) => ({ id, guild_id: guild, name: 'example', type: 0 })));
    if (p.includes('/threads/')) return Response.json({ threads: [] });
    if (p.endsWith('/messages')) {
      if (denied && p.includes(ids[1])) return new Response(null, { status: 403 });
      return Response.json(
        p.includes(ids[0])
          ? [
              {
                id: '123456789012345678',
                channel_id: ids[0],
                author: { username: 'user', id: ids[1] },
                timestamp: new Date().toISOString(),
                content: 'test',
                type: 0,
              },
            ]
          : [],
      );
    }
    throw Error('unexpected request');
  };
  const journal = createJournal(journalStore({}));
  const start = () => officeBots(config, journal, request, async () => {});
  let cycle = start();
  await assert.rejects(cycle.catchUp(), /Incomplete/);
  denied = false;
  cycle = start();
  const [one, two, result] = await Promise.all([cycle.catchUp(), cycle.catchUp(), cycle([])]);
  assert.equal(one.journal.count, 1);
  assert.equal(two.journal.count, 1);
  assert.equal(result.bots.host, 'Cloudflare');
  assert.equal(result.bots.journal.running, true);
  unavailable = true;
  assert.equal((await cycle([])).bots.status.running, false);
  assert.equal((await journal.read({ all: true })).entries.length, 1);
  assert.equal(sent, 0);
});
