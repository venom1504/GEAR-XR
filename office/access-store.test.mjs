import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { office } from './server.mjs';
import { accessStore } from './access-store.mjs';
const random = () => randomBytes(32).toString('hex');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const origin = 'https://example.org',
  resource = origin + '/mcp',
  redirect_uri = 'https://chatgpt.com/connector_platform_oauth_redirect';

function fixture() {
  const owner = random();
  const env = {
    GEAR_ADMIN_HASH: hash(owner),
    GEAR_WORKER_HASH: random(),
    GEAR_OFFICE_URL: origin,
    GEAR_ACCESS_KEY: random(),
    GEAR_OWNER_NAME: 'Owner',
  };
  const backend = {
    async load() {
      return this.blob ? [this.blob] : [];
    },
    async save(bytes) {
      if (this.fail) throw Error('offline');
      this.blob = bytes;
    },
  };
  return { env, backend, owner };
}
test('named key and scoped AI grant survive multiple restarts, refresh and targeted revocation', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { owner, env, backend } = fixture();
  let server, base;
  async function restart() {
    if (server) await new Promise((done) => server.close(done));
    server = office(
      env,
      async () => {
        throw Error('offline');
      },
      backend,
    );
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }
  await restart();
  t.after(() => server.close());
  async function req(path, data, key, expected = 200, cookie) {
    const form = data instanceof URLSearchParams;
    const res = await fetch(base + path, {
      method: data ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        origin,
        'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
        ...(key ? { authorization: 'Bearer ' + key } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: form ? data : JSON.stringify(data),
    });
    assert.equal(res.status, expected, path.split('?')[0]);
    return res;
  }
  const api = async (path, key, body, status) =>
    (await req('/api/' + path, body, key, status)).json();
  const [member, other] = await Promise.all(
    ['Taylor', 'Second'].map((name) => api('invite', owner, { name, role: 'member' })),
  );
  const register = await req(
    '/oauth/register',
    { redirect_uris: [redirect_uri], token_endpoint_auth_method: 'none' },
    null,
    201,
  );
  const { client_id } = await register.json();
  const code_verifier = random();
  const page = await req(
    '/oauth/authorize?' +
      new URLSearchParams({
        client_id,
        redirect_uri,
        state: 'test',
        response_type: 'code',
        scope: 'journal offline_access',
        resource,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
      }),
  );
  const ticket = (await page.text()).match(/name="ticket" value="([^"]+)"/)[1];
  const approved = await req(
    '/oauth/authorize',
    new URLSearchParams({
      ticket,
      decision: 'allow',
      realName: 'Taylor Lee',
      github: '@Taylor-Lee',
      key: member.key,
    }),
    null,
    303,
    page.headers.get('set-cookie').split(';')[0],
  );
  const code = new URL(approved.headers.get('location')).searchParams.get('code');
  const token = async (params, status) =>
    (
      await req(
        '/oauth/token',
        new URLSearchParams({ client_id, resource, ...params }),
        null,
        status,
      )
    ).json();
  const tokens = await token({
    code,
    code_verifier,
    redirect_uri,
    grant_type: 'authorization_code',
  });
  const refresh = (refresh_token, status) =>
    token({ grant_type: 'refresh_token', refresh_token }, status);
  for (const val of [
    member.key,
    owner,
    hash(member.key),
    'Taylor',
    tokens.refresh_token,
    tokens.access_token,
  ])
    assert.ok(!backend.blob.includes(val));
  now += 3 * 86400000;
  await restart();
  const state = await api('state', member.key);
  assert.equal(state.durable, true);
  assert.equal(state.agents[0].person, 'Taylor Lee');
  const saved = (await api('state', owner)).invites.find((i) => i.name === 'Taylor Lee');
  assert.equal(saved.github, 'taylor-lee');
  assert.equal(state.invites, undefined);
  const { connections } = await api('journal/search', owner, {});
  assert.equal(connections[0].chat, false);
  assert.equal(connections[0].write, false);
  const ping = (key, status) => req('/mcp', { id: 1, jsonrpc: '2.0', method: 'ping' }, key, status);
  await ping(tokens.access_token, 401);
  const rotated = await refresh(tokens.refresh_token);
  await restart();
  await ping(rotated.access_token, 200);
  await api('revoke', owner, { id: member.id });
  await restart();
  await api('state', member.key, undefined, 401);
  await api('state', other.key);
  await ping(rotated.access_token, 401);
  await refresh(rotated.refresh_token, 400);
  assert.deepEqual((await api('state', owner)).agents, []);
  await api('revoke', owner, {});
  await restart();
  await api('state', other.key, undefined, 401);
  assert.deepEqual((await api('state', owner)).invites, []);
});

test('failed checkpoint cannot issue a new key or accept corrupted records', async () => {
  const { env, backend } = fixture();
  const store = accessStore(env, backend);
  const id = random();
  const add = () =>
    store.change(() => store.access.set(id, { role: 'member', name: 'Example', invited: true }));
  backend.fail = true;
  await assert.rejects(add, { status: 503 });
  assert.ok(!store.access.has(id));
  backend.fail = false;
  await add();
  backend.blob[backend.blob.length - 1] ^= 1;
  const cold = accessStore(env, backend);
  await assert.rejects(cold.ready(), { status: 503 });
  assert.ok(!cold.access.has(id));
});

test('owner profile survives restart and stays bound to the original owner key', async () => {
  const { env, backend } = fixture();
  const store = accessStore(env, backend);
  const profile = { name: 'Alex Park', github: 'alex-park', alias: 'Owner', profileSet: true };
  await store.change(() => Object.assign(store.access.get(env.GEAR_ADMIN_HASH), profile));
  assert.ok(!backend.blob.includes(profile.github));
  const restored = accessStore(env, backend);
  await restored.ready();
  assert.deepEqual(restored.access.get(env.GEAR_ADMIN_HASH), { ...profile, role: 'admin' });
  const replacement = random();
  const rotated = accessStore({ ...env, GEAR_ADMIN_HASH: replacement }, backend);
  await rotated.ready();
  assert.equal(rotated.access.get(replacement).github, undefined);
});

test('restore collapses legacy duplicates by owner and provider, keeping newest consent', async () => {
  const { env, backend } = fixture();
  const store = accessStore(env, backend);
  await store.change(() => {
    for (const [id, client, createdAt] of [['new', 'ChatGPT', 3], ['old', 'ChatGPT', 1], ['other', 'Claude', 2]])
      store.grants.set(id, { id, client, createdAt, owner: env.GEAR_ADMIN_HASH, used: new Set() });
  });
  const restored = accessStore(env, backend);
  await restored.ready();
  assert.deepEqual([...restored.grants.keys()], ['new', 'other']);
});
