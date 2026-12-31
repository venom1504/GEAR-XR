import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSite, checkCode } from './checks.mjs';

const page = '<title>GEAR-XR — Choose your atlas</title>';
const up = () => new Response(page);
const status = (code) => () => new Response('Not the atlas', { status: code });
const down = status(503);
const commit = (id, title = 'Feature ' + id) => ({
  sha: id.repeat(40),
  commit: { message: title, author: { name: 'Ritvik' } },
});
const history =
  (...rows) =>
  () =>
    Response.json(rows);

test('Both checks only GET the intended public targets', async () => {
  for (const [name, host, path] of [
    ['Main', 'neuroatlas-xr', 'dist'],
    ['Prototype', 'prototype-xr', 'protooype/dist'],
  ]) {
    const calls = [];
    const mock = (url, opts) => {
      calls.push({ url: new URL(url), ...opts });
      return calls.length === 1 ? up() : history(commit('1'))();
    };
    const site = await checkSite(name, {}, mock);
    assert.equal(site.state.health, 'online');
    assert.equal(site.message, undefined);
    const code = await checkCode(name, {}, mock);
    assert.deepEqual(code, { state: { head: '1'.repeat(40) } });
    assert.equal(calls.length, 2);
    const [a, b] = calls;
    assert.equal(a.url.href, 'https://' + host + '.onrender.com/');
    assert.equal(a.headers.range, 'bytes=0-4095');
    assert.equal(
      b.url.origin + b.url.pathname,
      'https://api.github.com/repos/venom1504/GEAR-XR/commits',
    );
    assert.deepEqual(Object.fromEntries(b.url.searchParams), { path, sha: 'main', per_page: '5' });
    for (const req of calls) {
      assert.equal(req.method, 'GET');
      assert.equal(req.redirect, 'error');
      assert.equal(new Headers(req.headers).has('authorization'), false);
      assert(req.signal instanceof AbortSignal);
    }
    await assert.rejects(checkSite('Office', {}, mock), /Unknown website/);
    await assert.rejects(checkCode('__proto__', {}, mock), /Unknown website/);
    assert.equal(calls.length, 2);
  }
});

test('Two consecutive failures trigger one ping, re-armed only by a verified recovery', async () => {
  let state = {};
  const observe = async (response) => {
    const result = await checkSite('Main', Object.freeze(state), response);
    state = JSON.parse(JSON.stringify(result.state));
    return result;
  };
  assert.equal((await observe(down)).message, undefined);
  assert.equal((await observe(status(403))).message, undefined);
  assert.equal((await observe(down)).message, undefined);
  const alert = await observe(status(404));
  assert.equal(alert.ping, true);
  assert.match(alert.message, /Main · offline/);
  assert(!alert.message.includes('@everyone'));
  assert.equal((await observe(down)).message, undefined);
  assert.equal((await observe(status(429))).message, undefined);
  const unknown = await observe(() => {
    throw Error('private network data');
  });
  assert.match(unknown.message, /unknown/);
  assert(!unknown.ping && !unknown.message.includes('private'));
  assert.equal((await observe(status(408))).message, undefined);
  assert.equal((await observe(down)).message, undefined);
  const again = await observe(down);
  assert.match(again.message, /offline/);
  assert(!again.ping);
  const recovery = await observe(up);
  assert.match(recovery.message, /online/);
  assert(!recovery.ping);
  assert.equal((await observe(up)).message, undefined);
  assert.equal((await observe(down)).message, undefined);
  assert((await observe(down)).ping);
});

test('Missing atlas and oversized response with title outside the probe count as confirmed failures', async () => {
  let canceled = false;
  const oversized = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(' '.repeat(4096) + page));
        },
        cancel() {
          canceled = true;
        },
      }),
    );
  const first = await checkSite('Prototype', {}, oversized);
  assert.equal(canceled, true);
  assert.equal(first.state.bad, 1);
  assert.equal(first.message, undefined);
  const second = await checkSite('Prototype', first.state, status(200));
  assert.equal(second.ping, true);
  assert.match(second.message, /Prototype · offline/);
});

test('Two inconclusive checks at startup report uncertainty without pinging', async () => {
  const one = await checkSite('Main', {}, status(401));
  const two = await checkSite('Main', one.state, status(429));
  assert.equal(one.message, undefined);
  assert.equal(two.state.health, 'unknown');
  assert.match(two.message, /unknown/);
  assert(!two.ping);
  assert.match((await checkSite('Main', two.state, up)).message, /online/);
});

test('GitHub baselines are silent and new titles and authors use trusted commit links', async () => {
  const c1 = commit('1');
  const c2 = commit('2', 'Improve KNN\nPrivate body');
  const c3 = { ...commit('3'), author: { login: 'ronav' }, html_url: 'https://untrusted.example' };
  const old = await checkCode('Main', {}, history(c1));
  assert.equal(old.message, undefined);
  const update = await checkCode('Main', Object.freeze(old.state), history(c3, c2, c1));
  assert.match(update.message, /deployment unconfirmed/);
  assert.match(update.message, /Improve KNN — Ritvik/);
  assert.match(update.message, /Feature 3 — ronav/);
  assert(update.message.includes('https://github.com/venom1504/GEAR-XR/commit/' + c3.sha));
  assert(!/Private body|untrusted|Feature 1/.test(update.message));
  assert(!update.ping);
  assert.equal(update.state.head, c3.sha);
  assert.equal((await checkCode('Main', update.state, history(c3, c2, c1))).message, undefined);
});

test('Untrusted captions cannot add mentions, markup, API keys or arbitrary URLs', async () => {
  const next = commit(
    '2',
    '@everyone <@123> **Alert** https://bad.invalid/sensitive ghp_FAKE123 \u202e',
  );
  next.commit.author.name = '||@here|| rnd_fake123';
  const update = await checkCode('Main', { head: '1'.repeat(40) }, history(next, commit('1')));
  assert(!/[@<>*|\u202e]|bad.invalid|FAKE123|fake123/i.test(update.message));
  assert.match(update.message, /Alert/);
  assert(!update.ping);
});

test('A gap in history links to the comparison without replaying older commits', async () => {
  const rows = ['6', '5', '4', '3', '2'].map((id) => commit(id));
  const { message } = await checkCode('Main', { head: '1'.repeat(40) }, history(...rows));
  assert.match(message, /Feature 6/);
  assert(!message.includes('Feature 5'));
  assert(message.includes('/compare/' + '1'.repeat(40) + '...' + '6'.repeat(40)));
});

test('Unavailable, malformed, truncated or overlarge GitHub history fails without moving the cursor', async () => {
  const state = Object.freeze({ head: 'a'.repeat(40) });
  for (const mock of [
    status(429),
    status(500),
    history(),
    history({ sha: 'bad' }),
    history(commit('b'), { sha: 'c'.repeat(40) }),
    () => new Response('{'),
    history(commit('b', 'x'.repeat(131072))),
    () => {
      throw Error('private request info');
    },
  ]) {
    await assert.rejects(
      checkCode('Main', state, mock),
      /^Error: (Invalid GitHub history|GitHub history unavailable)$/,
    );
    assert.equal(state.head, 'a'.repeat(40));
  }
});

test('directory feeds preserve the cursor, decode titles and never forward email or markup', async () => {
  const prev = 'a'.repeat(40),
    next = 'b'.repeat(40);
  const item = (id, title, name) =>
    '<entry><id>tag:github.com,2008:Grit::Commit/' +
    id +
    '</id><title>\n' +
    title +
    '\n</title><author><name>' +
    name +
    '</name><email>private@example.org</email></author><content>body</content></entry>';
  const xml =
    '<feed>' +
    item(next, 'New &amp; improved &#64;everyone', '') +
    item(prev, 'Earlier', 'Author') +
    '</feed>';
  const paths = [];
  const serve = (text) =>
    new Response(text, { headers: { 'content-type': 'application/atom+xml; charset=utf-8' } });
  const mock = async (url, options) => {
    paths.push(url);
    assert.equal(options.redirect, 'error');
    assert.equal(options.method, 'GET');
    return url.endsWith('.atom') ? serve(xml) : new Response('unavailable', { status: 403 });
  };
  const result = await checkCode('Prototype', { head: prev }, mock, true);
  assert.equal(result.state.head, next);
  assert.equal(paths[0], 'https://github.com/venom1504/GEAR-XR/commits/main/protooype/dist.atom');
  assert.match(result.message, /New & improved ＠everyone/);
  assert.doesNotMatch(result.message, /Earlier|@|private|body/);
  assert.equal((await checkCode('Prototype', result.state, mock, true)).message, undefined);
  assert.equal(paths.length, 3);
  for (const malformed of [xml.slice(0, -1), xml.replace(next, 'bad'), '<feed></feed>']) {
    await assert.rejects(checkCode('Main', { head: prev }, async () => serve(malformed), true));
  }
});
test('an optional lookup can attribute a commit only to a matching revision', async () => {
  const c = commit('c');
  const mock = async (url) =>
    url.endsWith('.atom')
      ? new Response(
          '<feed><entry><id>tag:github.com,2008:Grit::Commit/' +
            c.sha +
            '</id><title>Update</title></entry></feed>',
          { headers: { 'content-type': 'application/atom+xml' } },
        )
      : Response.json([{ ...commit('a'), author: { login: 'someone-else' } }, c]);
  const result = await checkCode('Main', { head: 'f'.repeat(40) }, mock, true);
  assert.match(result.message, /Update — Ritvik/);
  assert.doesNotMatch(result.message, /someone-else/);
});
