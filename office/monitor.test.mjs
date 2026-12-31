import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMonitor } from './monitor.mjs';

const mockHook = 'https://discord.com/api/webhooks/123/fake';
const landingPage = () =>
  new Response('<title>GEAR-XR — Choose your atlas</title>', { headers: { ETag: '"page-one"' } });
const commit = (digit) => ({
  sha: digit.repeat(40),
  author: { login: 'maintainer' },
  commit: {
    message: 'Improve projections\nCommit body',
    author: { date: '2026-01-01T00:00:00Z', email: 'hidden@example.com' },
  },
});

test('Health probes preserve arrays and only post state changes, with HTTP cache validators', async () => {
  const sent = [];
  const recorded = [];
  let state = 'up';
  const monitor = createMonitor({
    env: { DISCORD_SITES_WEBHOOK: mockHook },
    emit: (e) => recorded.push(e),
    fetchImpl: async (url, opts) => {
      if (opts.method === 'POST') {
        sent.push(JSON.parse(opts.body).content);
        return new Response(null, { status: 204 });
      }
      if (url.startsWith('https://api.github.com/')) return Response.json([commit('1')]);
      if (url.includes('prototype')) return landingPage();
      if (state === 'up') {
        assert.ok(opts.headers.range);
        return landingPage();
      }
      if (state === 'cached') {
        assert.equal(opts.headers['if-none-match'], '"page-one"');
        return new Response(null, { status: 304 });
      }
      if (state === 'fail') return new Response('', { status: 503 });
      if (state === 'maintenance') return new Response('<title>Service suspended</title>');
      throw Error('Network unavailable');
    },
  });
  const { sites } = monitor;
  const initial = monitor.check();
  assert.equal(initial, monitor.check());
  await initial;
  assert.equal(sites[0].status, 'up');
  assert.ok(sites[0].checkedAt);
  assert.ok(sites[0].latencyMs >= 0);
  state = 'cached';
  await monitor.check();
  assert.equal(sites[0].status, 'up');
  assert.equal(sent.length, 0);
  state = 'fail';
  await monitor.check();
  await monitor.check();
  assert.equal(sites[0].status, 'down');
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Main.*down.*503/);
  state = 'maintenance';
  await monitor.check();
  assert.equal(sites[0].detail, 'Atlas page missing');
  state = 'unavailable';
  await monitor.check();
  assert.equal(sites[0].status, 'unknown');
  assert.equal(sites[0].latencyMs, null);
  state = 'up';
  await monitor.check();
  assert.equal(sent.length, 3);
  assert.match(sent[2], /Main.*up/);
  assert.equal(recorded.filter((e) => e.station === 'sites').length, 5);
});

test('Commits have explicit scopes, one digest per update and no deploy claims or stale data loss', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const events = [],
    sent = [];
  let githubCalls = 0,
    rows = [commit('1')];
  const monitor = createMonitor({
    env: { DISCORD_RELEASE_WEBHOOK: mockHook, OFFICE_GITHUB_TOKEN: 'testing' },
    emit: (e) => events.push(e),
    fetchImpl: async (url, opts) => {
      const { hostname, searchParams } = new URL(url);
      if (hostname === 'api.github.com') {
        assert.equal(opts.headers.authorization, 'Bearer testing');
        githubCalls++;
        if (!rows) return new Response('', { status: 500 });
        switch (searchParams.get('path')) {
          case 'dist':
            return Response.json([commit('2')]);
          case 'protooype/dist':
            return Response.json([commit('2'), commit('1')]);
          case 'office':
            return Response.json([commit('3')]);
          default:
            return Response.json(rows);
        }
      }
      assert.equal(opts.headers.authorization, undefined);
      if (hostname === 'discord.com') {
        sent.push(JSON.parse(opts.body).content);
        return Response.json({});
      }
      return landingPage();
    },
  });
  const { changes } = monitor;
  await monitor.check();
  assert.equal(monitor.commitPulse, null);
  assert.equal(changes[0].scope, 'Prototype');
  assert.equal(monitor.githubAvailable, true);
  assert.equal(githubCalls, 4);
  assert.equal(sent.length, 0);
  await monitor.check();
  assert.equal(githubCalls, 4);
  rows = [commit('3'), commit('2'), commit('1')];
  now += 180001;
  await monitor.check();
  assert.deepEqual(monitor.commitPulse, { sha: '3'.repeat(40), remainingMs: 5000 });
  now += 4000;
  await monitor.check();
  assert.equal(monitor.commitPulse.remainingMs, 1000);
  now += 1000;
  assert.equal(monitor.commitPulse, null);
  assert.equal(changes[0].scope, 'Office');
  assert.equal(changes[1].scope, 'Main + Prototype');
  assert.equal(changes[1].author, 'maintainer');
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Deployment unconfirmed/);
  assert.match(sent[0], /https:\/\/github.com\/venom1504\/GEAR-XR\/commit\//);
  assert.doesNotMatch(
    JSON.stringify({ changes, sent, events }),
    /Commit body|hidden@example.com|testing/,
  );
  now += 180001;
  await monitor.check();
  assert.equal(sent.length, 1);
  rows = null;
  now += 180001;
  await monitor.check();
  assert.equal(changes.length, 3);
  assert.match(events.at(-1).text, /stale/);
  assert.equal(monitor.githubAvailable, false);
  assert.equal(monitor.commitPulse, null);
  now += 180001;
  rows = [commit('3'), commit('2'), commit('1')];
  await monitor.check();
  assert.equal(monitor.commitPulse, null);
  now += 180001;
  rows = [commit('2'), commit('1')];
  await monitor.check();
  assert.equal(monitor.commitPulse, null);
});

test('Discord is optional, limits messages, suppresses pings and keeps secrets off the dashboard', async () => {
  let calls = 0;
  const events = [];
  const monitor = createMonitor({
    env: {
      DISCORD_TEAM_WEBHOOK: 'http://discord.com/api/webhooks/1/fake',
      DISCORD_ML_WEBHOOK: mockHook,
      DISCORD_IDS_WEBHOOK: 'https://discord.com.example.com/api/webhooks/123/token',
      DISCORD_SITES_WEBHOOK: 'https://discord.com/api/webhooks/123/../fake',
    },
    emit: (e) => events.push(e),
    fetchImpl: async (url, opts) => {
      calls++;
      assert.equal(url, mockHook + '?wait=true');
      assert.equal(opts.redirect, 'error');
      const body = JSON.parse(opts.body);
      assert.equal(body.content.length, 1950);
      assert.doesNotMatch(body.content, /fake/);
      assert.deepEqual(body.allowed_mentions, { parse: [] });
      if (calls === 1) return Response.json({});
      throw Error('Do not expose ' + url);
    },
  });
  const notice = '@everyone ' + mockHook + ' ' + 'test'.repeat(1000);
  assert.deepEqual(monitor.channels, {
    sites: false,
    release: false,
    ml: true,
    ids: false,
    team: false,
  });
  assert.equal(await monitor.notify('ml', notice), true);
  assert.equal(await monitor.notify('ml', notice), false);
  assert.equal(await monitor.notify('team', notice), false);
  assert.equal(await monitor.notify('__proto__', notice), false);
  assert.equal(calls, 2);
  assert.equal(events.length, 1);
  assert.doesNotMatch(JSON.stringify({ monitor, events }), /fake/);
});
