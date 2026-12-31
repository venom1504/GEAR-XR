import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { office } from './server.mjs';
import { projectGraph, recordLabel } from './public/network.js';
import { creditIndex } from './credits.mjs';
import { projectHistory } from './history.mjs';

const hash = (s) => createHash('sha256').update(s).digest('hex');
const origin = 'https://example.org',
  resource = origin + '/mcp',
  redirect_uri = 'https://chatgpt.com/connector_platform_oauth_redirect';

test('individual keys associate two ChatGPT connections, GitHub and AI notes, without leaking them to visitors', async (t) => {
  const owner = randomBytes(32).toString('hex');
  const server = office(
    { GEAR_OFFICE_URL: origin, GEAR_ADMIN_HASH: hash(owner), GEAR_WORKER_HASH: hash('worker') },
    async () => {
      throw Error('offline');
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const get = async (path, data, key, cookie) => {
    const form = data instanceof URLSearchParams;
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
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
    assert.ok([200, 201, 303].includes(response.status), path + ' ' + response.status);
    return response;
  };
  const api = async (path, key, data) => (await get('/api/' + path, data, key)).json();
  const { client_id } = await (
    await get('/oauth/register', {
      redirect_uris: [redirect_uri],
      token_endpoint_auth_method: 'none',
    })
  ).json();
  const keys = [];
  for (const [name, github] of [
    ['Ritvik', 'venom1504'],
    ['Ronav', 'ronavkataria2405-ops'],
  ]) {
    const { key } = await api('invite', owner, { role: 'member', name, github });
    keys.push(key);
    const code_verifier = randomBytes(32).toString('base64url');
    const page = await get(
      '/oauth/authorize?' +
        new URLSearchParams({
          client_id,
          redirect_uri,
          response_type: 'code',
          state: 'state',
          resource,
          scope: 'journal',
          code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
        }),
    );
    const ticket = (await page.text()).match(/name="ticket" value="([^"]+)"/)[1];
    const approval = await get(
      '/oauth/authorize',
      new URLSearchParams({ ticket, key, decision: 'allow', write: 'yes' }),
      null,
      page.headers.get('set-cookie').split(';')[0],
    );
    const code = new URL(approval.headers.get('location')).searchParams.get('code');
    const token = await (
      await get(
        '/oauth/token',
        new URLSearchParams({
          client_id,
          code,
          code_verifier,
          redirect_uri,
          resource,
          grant_type: 'authorization_code',
        }),
      )
    ).json();
    const reply = await (
      await get(
        '/mcp',
        {
          id: 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: {
            name: 'add_note',
            arguments: { title: 'Project note', body: 'private note body' },
          },
        },
        token.access_token,
      )
    ).json();
    assert.ok(reply.result?.structuredContent?.id);
    const joined = await api('join', key, { id: 'member-test-' + name, name: 'Unrelated' });
    assert.equal(joined.name, name);
  }
  const rows = await api('connections', keys[0]);
  assert.ok(!JSON.stringify(rows).includes('private note body'));
  const network = projectGraph(rows);
  const agents = rows.filter((r) => r.authorized);
  assert.equal(new Set(agents.map((r) => r.agent)).size, 2);
  assert.equal(network.people.size, 2);
  for (const g of agents) {
    const person = network.people.get(g.credit);
    assert.ok(person.items.some((r) => r.id === g.id));
    assert.ok(person.items.some((r) => r.id.startsWith('commit:')));
    const notes = person.items.filter((r) => r.source === 'AI handoff');
    assert.equal(notes.length, 1);
    assert.equal(notes[0].agent, g.agent);
    assert.ok(network.nodes.get(notes[0].id).links.some((e) => e.b.id === g.id));
  }
  const visitor = await api('connections');
  assert.ok(!visitor.some((r) => r.agent || r.journal));
  assert.equal(projectGraph(visitor).people.size, 0);
  const { connections } = await api('journal/search', owner, {});
  await api('journal/revoke', owner, { id: connections[0].id });
  assert.equal((await api('connections', keys[1])).filter((r) => r.authorized).length, 1);
});

test('late GitHub aliases replace credits on the same records and preserve ambiguous authors', () => {
  const history = projectHistory();
  const rows = history.records();
  const row = rows.find((r) => r.source === 'GitHub push');
  const mapped = history
    .records({ profiles: [{ github: row.author.toUpperCase(), name: 'Display' }] })
    .find((r) => r.id === row.id);
  assert.equal(mapped.author, row.author);
  assert.equal(mapped.credit, 'Display');
  assert.match(recordLabel(mapped), /^Pushed by Display/);
  const initial = rows.find((r) => r.author === 'NeuroAtlas Team');
  assert.equal(initial.linkedCredit, false);
  assert.equal(rows.filter((r) => r.id.startsWith('commit:') && r.credit === 'Ronav').length, 3);
  const entries = [
    {
      source: 'AI connection',
      id: 'run:office:legacy',
      title: 'ChatGPT connected',
      body: 'AI connector authorized.',
      at: 4,
    },
  ];
  const legacy = history.records({ entries });
  assert.equal(projectGraph(legacy).people.size, 0);
  assert.equal(legacy.find((r) => r.id === entries[0].id).authorized, false);
});

test('GitHub noreply metadata cannot replace a recorded team author', () => {
  const row = creditIndex([])({ author: 'NeuroAtlas Team', login: 'noreply' });
  assert.equal(row.credit, 'NeuroAtlas Team');
  assert.equal(recordLabel(row), 'Authored by NeuroAtlas Team');
  assert.equal(row.linkedCredit, false);
});
