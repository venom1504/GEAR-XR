import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createConnector } from './connect.mjs';

const origin = 'https://example.org';
const resource = origin + '/mcp';
const claude = 'https://claude.ai/api/mcp/auth_callback';
const chatgpt = 'https://chatgpt.com/connector_platform_oauth_redirect';
const key = randomBytes(32).toString('hex');
const historyKey = randomBytes(32).toString('hex');
const code_verifier = randomBytes(32).toString('base64url');
const code_challenge = createHash('sha256').update(code_verifier).digest('base64url');
const state = 'return-to-client';
const redirect = 'manual';
const json = (value, headers = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(value),
});
const form = (value, headers = {}) => ({
  method: 'POST',
  headers,
  body: new URLSearchParams(value),
  redirect,
});

async function setup(t, secret = randomBytes(32).toString('hex'), relay) {
  const entries = [
    {
      id: 'a',
      title: 'Note',
      body: 'Tissue sections',
      at: 1234,
      source: 'team',
      author: 'Member',
      internal: 'exclude',
    },
  ];
  const until = Date.now() + 1200000;
  const connector = createConnector({
    origin,
    secret,
    relay,
    authenticate: (s) =>
      s === historyKey
        ? { role: 'member', until, chat: true }
        : s === key
          ? { role: 'member', until, owner: 'person' }
          : { role: 'worker' },
    read: async ({ id, query, chat }) => ({
      brief: 'Mouse atlas',
      entries: entries
        .concat(chat === true ? [{ id: 'priv', source: 'Shared chat', title: 'Restricted', body: 'Personal data' }] : [])
        .filter((e) => (!id || e.id === id) && (!query || e.body.includes(query))),
    }),
    append: async (b, author) => {
      const item = { ...b, author, id: 'b' };
      entries.push(item);
      return item;
    },
  });
  const server = createServer(async (req, res) => {
    if (!(await connector.handle(req, res))) {
      res.writeHead(404);
      res.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const get = (path, opts) => fetch('http://127.0.0.1:' + server.address().port + path, opts);
  const register = async (uri = claude, method = 'none') =>
    get(
      '/oauth/register',
      json({
        redirect_uris: [uri],
        client_name: '<script>BAD</script>',
        token_endpoint_auth_method: method,
      }),
    );
  const authorize = async (client, overrides = {}) => {
    const q = {
      client_id: client.client_id,
      redirect_uri: client.redirect_uris[0],
      state,
      response_type: 'code',
      resource,
      scope: 'journal offline_access',
      code_challenge,
      code_challenge_method: 'S256',
      ...overrides,
    };
    return get('/oauth/authorize?' + new URLSearchParams(q));
  };
  const ticket = async (client) => {
    const res = await authorize(client);
    assert.equal(res.status, 200);
    const page = await res.text();
    assert(!page.includes('BAD'));
    assert.match(page, /name="chat" value="yes">/);
    assert(!page.includes(key));
    assert.match(page, /Real name<input [^>]+name="realName" required/);
    assert.match(page, /GitHub username<input [^>]+name="github" required/);
    assert.match(res.headers.get('Set-Cookie'), /HttpOnly; SameSite=Lax; Secure/);
    assert.equal(res.headers.get('referrer-policy'), 'same-origin');
    return {
      cookie: res.headers.get('Set-Cookie').split(';')[0],
      ticket: page.match(/name="ticket" value="([^"]+)"/)[1],
    };
  };
  const approve = async (client, write = false, other = {}, browser = {}) => {
    const c = await ticket(client);
    browser.cookie = c.cookie;
    const req = form(
      {
        ticket: c.ticket,
        key,
        decision: 'allow',
        realName: 'Taylor Lee',
        github: 'taylor-lee',
        ...other,
        ...(write ? { write: 'yes' } : {}),
      },
      { origin, cookie: c.cookie },
    );
    const r = await get('/oauth/authorize', req);
    assert.equal(r.status, 303);
    const url = new URL(r.headers.get('location'));
    assert.equal(url.origin + url.pathname, client.redirect_uris[0]);
    assert.equal(url.searchParams.get('state'), state);
    assert.equal(url.searchParams.get('iss'), origin);
    assert(!url.href.includes(key));
    return {
      code: url.searchParams.get('code'),
      code_verifier,
      client_id: client.client_id,
      redirect_uri: client.redirect_uris[0],
      resource,
      grant_type: 'authorization_code',
    };
  };
  const token = async (q, headers) => get('/oauth/token', form(q, headers));
  const rpc = async (token, method, params = {}, headers = {}) =>
    get(
      '/mcp',
      json(
        { id: 1, jsonrpc: '2.0', method, params },
        { authorization: 'Bearer ' + token, ...headers },
      ),
    );
  const call = async (token, name, args) =>
    (await rpc(token, 'tools/call', { name, arguments: args })).json();
  return { get, connector, register, authorize, ticket, approve, token, rpc, call, entries, until };
}

test('The self-contained AI consent screen matches the Office theme', async (t) => {
  const { register, authorize } = await setup(t);
  const response = await authorize(await (await register()).json());
  assert.equal(response.status, 200);
  const palette = (css) => new Map(
    Array.from(css.matchAll(/--([\w-]+):\s*(#[a-f0-9]+)\b/gi), ([, name, color]) => [name, color]),
  );
  const theme = palette(readFileSync(new URL('public/style.css', import.meta.url), 'utf8'));
  const consent = palette(await response.text());
  for (const name of ['background', 'panel', 'text', 'muted', 'border', 'accent', 'bright', 'primary', 'ink', 'hover', 'error']) {
    assert.ok(theme.has(name), name);
    assert.equal(consent.get(name), theme.get(name), name);
  }
});

test('OAuth metadata, origin check, callback allowlist, consent, PKCE and audience', async (t) => {
  const { get, register, authorize, ticket, approve, token, rpc } = await setup(t);
  const unauthorized = await rpc(key, 'tools/list');
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get('www-authenticate'), /oauth-protected-resource\/mcp/);
  const metadata = await (await get('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(metadata.resource, resource);
  assert.deepEqual(metadata.authorization_servers, [origin]);
  const auth = await (await get('/.well-known/oauth-authorization-server')).json();
  assert.equal(auth.authorization_response_iss_parameter_supported, true);
  assert.deepEqual(auth.code_challenge_methods_supported, ['S256']);
  assert.equal((await get('/api/state')).status, 404);
  assert.equal((await register(claude + '?other')).status, 400);
  const client = await (await register()).json();
  assert.equal((await authorize(client, { redirect_uri: chatgpt })).status, 400);
  assert.equal((await authorize(client, { resource: origin + '/api/state' })).status, 400);
  assert.equal((await authorize(client, { code_challenge_method: 'plain' })).status, 400);
  const c = await ticket(client);
  const consent = {
    ticket: c.ticket,
    key,
    decision: 'allow',
    realName: 'Taylor Lee',
    github: 'taylor-lee',
  };
  assert.equal((await get('/oauth/authorize', form(consent, { origin }))).status, 403);
  assert.equal(
    (
      await get(
        '/oauth/authorize',
        form(consent, { origin: 'https://other.test', cookie: c.cookie }),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await get(
        '/oauth/authorize',
        form({ ...consent, key: code_verifier }, { origin, cookie: c.cookie }),
      )
    ).status,
    403,
  );
  const q = await approve(client);
  assert.equal((await token({ ...q, resource: origin })).status, 400);
  assert.equal((await token({ ...q, code_verifier: key })).status, 400);
  assert.equal((await token({ ...q, redirect_uri: chatgpt })).status, 400);
  assert.equal((await token(q)).status, 200);
  assert.equal((await token(q)).status, 400);
});

test('A read grant can search, fetch and receive the brief, without note or worker access', async (t) => {
  const { register, approve, token, rpc, call, entries, connector, until } = await setup(t);
  const client = await (await register()).json();
  const { access_token: a } = await (await token(await approve(client))).json();
  assert.equal(connector.list()[0].until, until);
  assert.equal(connector.list()[0].write, false);
  assert(!JSON.stringify(connector.list()).includes(a));
  const invoke = async (method, params, headers) => (await rpc(a, method, params, headers)).json();
  const init = await invoke('initialize', { protocolVersion: '2025-06-18' });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  const modern = '2026-07-28';
  const headers = { 'mcp-protocol-version': modern, 'mcp-method': 'server/discover' };
  const meta = { _meta: { 'io.modelcontextprotocol/protocolVersion': modern } };
  assert.equal((await invoke('server/discover', meta, headers)).result.resultType, 'complete');
  assert.equal((await invoke('tools/list', meta, headers)).error.code, -32020);
  assert.deepEqual(
    (await invoke('tools/list')).result.tools.map((x) => x.name),
    ['get_context', 'search', 'fetch'],
  );
  const context = (await call(a, 'get_context', {})).result;
  assert.deepEqual(JSON.parse(context.content[0].text), context.structuredContent);
  assert.equal(context.structuredContent.brief, 'Mouse atlas');
  assert(!context.content[0].text.includes('exclude'));
  const results = (await call(a, 'search', { query: 'Tissue' })).result.structuredContent.results;
  assert.deepEqual(results, [{ id: 'a', title: 'Note', url: origin + '/#journal/a' }]);
  assert.equal(
    (await call(a, 'fetch', { id: 'a' })).result.structuredContent.text,
    entries[0].body,
  );
  assert.equal((await call(a, 'fetch', { id: 'missing' })).result.isError, true);
  assert.equal((await call(a, 'add_note', { title: 'Test', body: 'Test' })).error.code, -32602);
  assert.equal((await call(a, 'queue', {})).error.code, -32602);
  assert.equal(entries.length, 1);
  assert.equal((await rpc(a, 'ping', {}, { origin: 'https://other.test' })).status, 403);
  assert.equal(connector.revoke(connector.list()[0].id), 1);
  assert.equal((await rpc(a, 'ping')).status, 401);
});

test('Registered clients survive restart, explicit note consent, token rotation and replay revocation', async (t) => {
  const secret = randomBytes(32).toString('hex');
  const old = await setup(t, secret);
  const client = await (await old.register(chatgpt, 'client_secret_post')).json();
  const { approve, token, call, rpc, entries, connector } = await setup(t, secret);
  const { client_id, client_secret } = client;
  const args = await approve(client, true);
  assert.equal((await token(args)).status, 401);
  const { access_token: a, refresh_token } = await (await token({ ...args, client_secret })).json();
  assert.equal((await old.rpc(a, 'ping')).status, 401);
  assert.equal(connector.list()[0].write, true);
  const note = { title: 'Example', body: 'A note' };
  assert.equal((await call(a, 'add_note', { ...note, author: 'owner' })).error.code, -32602);
  assert.equal((await call(a, 'add_note', note)).result.structuredContent.id, 'b');
  assert.match(entries[1].author, /^Taylor Lee · ChatGPT · /);
  const long = 'word '.repeat(12000);
  assert.equal(
    (await call(a, 'add_note', { ...note, body: long })).result.structuredContent.id,
    'b',
  );
  assert.equal(entries.at(-1).body.length, long.length);
  const refresh = {
    grant_type: 'refresh_token',
    client_id,
    client_secret,
    resource,
    refresh_token,
  };
  const next = await (await token(refresh)).json();
  assert.notEqual(next.refresh_token, refresh_token);
  assert.equal((await rpc(a, 'ping')).status, 401);
  assert.equal((await rpc(next.access_token, 'ping')).status, 200);
  assert.equal((await token(refresh)).status, 400);
  assert.equal((await rpc(next.access_token, 'ping')).status, 401);
  assert.equal(connector.list().length, 0);
});

test('Basic client authentication and pending consent cancellation', async (t) => {
  const { get, register, approve, token, connector } = await setup(t);
  const c = await (await register(claude, 'client_secret_basic')).json();
  const headers = {
    authorization: 'Basic ' + Buffer.from(c.client_id + ':' + c.client_secret).toString('base64'),
  };
  const auth = await approve(c);
  const r = await token(auth, headers);
  assert.equal(r.status, 200);
  const { refresh_token } = await r.json();
  const pending = await approve(c);
  assert.equal((await get('/oauth/revoke', form({ token: refresh_token }, headers))).status, 200);
  assert.equal(connector.list().length, 0);
  connector.revoke();
  assert.equal((await token(pending, headers)).status, 400);
});

test('Transcript requests require both an eligible key and explicit consent on that connection', async (t) => {
  const { get, register, ticket, approve, token, call, connector } = await setup(t);
  const client = await (await register()).json();
  const c = await ticket(client);
  const denied = await get(
    '/oauth/authorize',
    form(
      {
        ticket: c.ticket,
        key,
        decision: 'allow',
        realName: 'Taylor Lee',
        github: 'taylor-lee',
        chat: 'yes',
      },
      { origin, cookie: c.cookie },
    ),
  );
  assert.equal(denied.status, 403);
  const issue = async (fields) =>
    (await (await token(await approve(client, false, { key: historyKey, ...fields }))).json())
      .access_token;
  const base = await issue({});
  assert.equal(connector.list()[0].chat, false);
  assert.equal((await call(base, 'get_context', { chat: true })).error.code, -32602);
  assert.equal((await call(base, 'fetch', { id: 'priv' })).result.isError, true);
  assert.deepEqual(
    (await call(base, 'search', { query: 'Personal' })).result.structuredContent.results,
    [],
  );
  const privateRead = await issue({ chat: 'yes' });
  const transcript = async (token) => (await call(token, 'fetch', {id:'transcript:first'})).result.structuredContent;
  assert.deepEqual((await transcript(base)).records, []);
  assert.equal((await transcript(privateRead)).records[0].text, 'Personal data');
  assert.equal((await call(base, 'fetch', {id:'transcript:first:priv'})).result.isError, true);
  assert.equal(connector.list()[1].chat, true);
  assert.equal(connector.list()[1].write, false);
  assert.equal(
    (await call(privateRead, 'search', { query: 'Personal' })).result.structuredContent.results[0]
      .id,
    'priv',
  );
  assert.equal(
    (await call(privateRead, 'fetch', { id: 'priv' })).result.structuredContent.text,
    'Personal data',
  );
  assert.equal(
    (await call(privateRead, 'get_context', {})).result.structuredContent.entries[1].id,
    'priv',
  );
  assert.equal((await call(base, 'get_context', {})).result.structuredContent.entries.length, 1);
});

test('Only the approving browser gets one welcome after successful exchange', async (t) => {
  const { connector, register, approve, token } = await setup(t);
  const client = await (await register()).json();
  const headers = {};
  const args = await approve(client, false, {}, headers);
  const welcome = () => connector.takeConnection({ headers });
  assert.equal(welcome(), undefined);
  const { refresh_token } = await (await token(args)).json();
  assert.ok(refresh_token);
  assert.equal(
    connector.takeConnection({ headers: { cookie: '__Host-gear-consent=other' } }),
    undefined,
  );
  assert.equal(welcome(), 'Claude');
  assert.equal(welcome(), undefined);
  assert.equal(
    (
      await token({
        grant_type: 'refresh_token',
        client_id: client.client_id,
        refresh_token,
        resource,
      })
    ).status,
    200,
  );
  assert.equal(welcome(), undefined);
});

test('Live AI tools use the approving identity and require explicit write access', async (t) => {
  const room = '1'.repeat(36);
  const { register, approve, token, call, connector } = await setup(
    t,
    undefined,
    (grant, id, body) => ({ approved: grant.owner === 'person' && id === room, body }),
  );
  const client = await (await register()).json();
  for (const write of [false, true]) {
    const { access_token: a } = await (await token(await approve(client, write))).json();
    for (const [name, args] of [
      ['read_room', { room }],
      ['reply_room', { room, body: 'KNN updated' }],
    ]) {
      const result = await call(a, name, args);
      if (write) assert.equal(result.result.structuredContent.approved, true);
      else assert.equal(result.error.code, -32602);
    }
  }
  assert.ok(connector.list().every((g) => !('owner' in g)));
});

test('Consent retries keep the browser and callback, never echo keys or grant restricted scope', async (t) => {
  const { get, register, ticket } = await setup(t);
  const client = await (await register(chatgpt)).json();
  const c = await ticket(client);
  const submit = (ticket, key, chat) =>
    get(
      '/oauth/authorize',
      form(
        {
          ticket,
          key,
          decision: 'allow',
          realName: 'Taylor Lee',
          github: 'taylor-lee',
          write: 'yes',
          research: 'yes',
          chat,
        },
        { origin, cookie: c.cookie },
      ),
    );
  let current = c.ticket;
  for (const [input, reason] of [
    ['invalid!', /Paste only/],
    [code_verifier, /worker key/],
    [key, /unchecked restricted/],
  ]) {
    const response = await submit(current, input, 'yes');
    assert.equal(response.status, 403);
    const page = await response.text();
    assert.match(page, reason);
    assert.ok(!page.includes(input));
    assert.match(page, /name="research" value="yes" checked/);
    assert.match(page, /name="completed" value="yes">/);
    assert.match(page, /name="write" value="yes" checked/);
    if (input === key) assert.match(page, /name="chat" value="yes">/);
    const next = page.match(/name="ticket" value="([^"]+)"/)[1];
    assert.notEqual(current, next);
    assert.equal((await submit(current, key, 'no')).status, 403);
    current = next;
  }
  const result = await submit(current, ' ' + key + ' ', 'no');
  assert.equal(result.status, 303);
  const dest = new URL(result.headers.get('location'));
  assert.equal(dest.origin, new URL(chatgpt).origin);
  assert.equal(dest.searchParams.get('state'), state);
  assert.equal((await submit(current, key, 'no')).status, 403);
});

test('a malformed GitHub username can be corrected on the same Claude authorization', async (t) => {
  const { get, register, ticket } = await setup(t);
  const client = await (await register(claude)).json();
  const c = await ticket(client);
  const submit = (ticket, github) =>
    get(
      '/oauth/authorize',
      form(
        { ticket, key, decision: 'allow', realName: 'Taylor Lee', github },
        { origin, cookie: c.cookie },
      ),
    );
  const invalid = await submit(c.ticket, 'https://github.com/taylor');
  assert.equal(invalid.status, 403);
  const html = await invalid.text();
  assert.match(html, /Enter your GitHub username/);
  assert.ok(!html.includes(key));
  const next = html.match(/name="ticket" value="([^"]+)"/)[1];
  assert.equal((await submit(next, '@taylor')).status, 303);
});

test('stale browser registrations explain recovery without asking for a key', async (t) => {
  const { get } = await setup(t);
  const url = '/oauth/authorize?client_id=stale';
  const response = await get(url, { headers: { accept: 'text/html' } });
  const html = await response.text();
  assert.match(html, /invalid_client/);
  assert.match(html, /automatic registration/);
  assert.doesNotMatch(html, /name="key"/);
  assert.equal((await (await get(url)).json()).error, 'invalid_client');
});

test('ChatGPT summary consent is independent of general writes, scoped and retained on refresh', async (t) => {
  const { register, approve, token, call, rpc, entries, connector } = await setup(t);
  const client = await (await register(chatgpt)).json();
  const grant = await (
    await token(await approve(client, false, { progress: 'yes', completed: 'yes', credit: 'yes' }))
  ).json();
  const next = await (
    await token({
      grant_type: 'refresh_token',
      client_id: client.client_id,
      resource,
      refresh_token: grant.refresh_token,
    })
  ).json();
  const a = next.access_token;
  const enabled = (await (await rpc(a, 'tools/list')).json()).result.tools;
  assert.deepEqual(
    enabled.map((t) => t.name),
    ['get_context', 'search', 'fetch', 'journal_progress', 'journal_completed'],
  );
  assert.ok(enabled.slice(3).every((t) => t.annotations.readOnlyHint === false));
  const ctx = (await call(a, 'get_context', {})).result.structuredContent;
  assert.deepEqual(ctx.summaryTools, ['journal_progress', 'journal_completed']);
  const note = { title: 'Test', body: 'Synthetic test only' };
  for (const name of ['journal_research', 'add_note', 'reply_room'])
    assert.equal((await call(a, name, note)).error.code, -32602);
  assert.equal(
    (await call(a, 'journal_completed', { ...note, author: 'Fake' })).error.code,
    -32602,
  );
  for (const name of ctx.summaryTools) {
    assert.equal((await call(a, name, note)).result.structuredContent.id, 'b');
    assert.match(entries.at(-1).author, /Taylor Lee · ChatGPT/);
    assert.equal(entries.at(-1).body, note.body + '\n\nGitHub @taylor-lee');
  }
  assert.deepEqual(connector.list()[0].summaries, ['progress', 'completed']);
  const b = (await (await token(await approve(client, false, { research: 'yes' }))).json())
    .access_token;
  assert.equal((await call(b, 'journal_research', note)).result.structuredContent.id, 'b');
  assert.equal(entries.at(-1).body, note.body);
  assert.equal(entries.at(-1).title, '[research] Test');
  assert.equal((await call(b, 'journal_progress', note)).error.code, -32602);
});

test('Selected updates receive category-specific guidance without a pasted prompt', async (t) => {
  const { register, approve, token, rpc, call, entries } = await setup(t);
  const client = await (await register(chatgpt)).json();
  for (const on of [true, false]) {
    const { access_token: a } = await (
      await token(await approve(client, false, on ? { completed: 'yes' } : {}))
    ).json();
    const init = (await (await rpc(a, 'initialize', { protocolVersion: '2025-06-18' })).json())
      .result;
    const ctx = (await call(a, 'get_context', {})).result.structuredContent;
    const list = (await (await rpc(a, 'tools/list')).json()).result.tools;
    assert.ok(init.instructions.includes(ctx.summaryPolicy));
    assert.equal(init.instructions.includes('journal_completed'), on);
    assert.ok(!init.instructions.includes('journal_research'));
    assert.equal(list[0].description.includes('summaryPolicy'), on);
    if (on) {
      assert.match(list.at(-1).description, /without a separate save request/);
      assert.match(ctx.summaryPolicy, /opt-outs/);
    } else assert.match(ctx.summaryPolicy, /off/);
    assert.equal(
      entries.some((e) => e.title.startsWith('[completed]')),
      false,
    );
  }
});

test('reconnecting replaces only the same owner and provider after a valid exchange', async (t) => {
  const { connector, register, approve, token, rpc } = await setup(t);
  const first = await (await register(chatgpt)).json();
  const old = await (await token(await approve(first, true))).json();
  const other = await (await register()).json();
  const separate = await (await token(await approve(other))).json();
  const next = await (await register(chatgpt)).json();
  const pending = await approve(next);
  assert.equal((await token({ ...pending, code_verifier: 'x'.repeat(48) })).status, 400);
  assert.equal((await rpc(old.access_token, 'tools/list')).status, 200);
  const fresh = await (await token(await approve(next))).json();
  assert.equal((await rpc(fresh.access_token, 'tools/list')).status, 200);
  assert.equal((await rpc(separate.access_token, 'tools/list')).status, 200);
  assert.equal((await rpc(old.access_token, 'tools/list')).status, 401);
  assert.equal((await token({ grant_type: 'refresh_token', resource,
    client_id: first.client_id, refresh_token: old.refresh_token })).status, 400);
  assert.deepEqual(connector.list().map(g => [g.client, g.write]), [['Claude', false], ['ChatGPT', false]]);
});
