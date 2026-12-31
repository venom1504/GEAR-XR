import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { office } from './server.mjs';
import { projectGraph, recordLabel, contributionLines } from './public/network.js';
import { creditIndex, readProfile, profileConflict } from './credits.mjs';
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
  for (const [name, github, realName] of [
    ['Ritvik', '@Venom1504', 'Ritvik Srivastava'],
    ['Ronav', 'ronavkataria2405-ops', 'Ronav Kataria'],
  ]) {
    const { key } = await api('invite', owner, { role: 'member', name });
    await api('join', key, { id: 'member-test-' + name, name });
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
      new URLSearchParams({ ticket, key, realName, github, decision: 'allow', write: 'yes' }),
      null,
      page.headers.get('set-cookie').split(';')[0],
    );
    const code = new URL(approval.headers.get('location')).searchParams.get('code');
    assert.ok((await api('state', owner)).invites.some((i) => i.name === name && !i.github));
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
    assert.equal(
      (await api('state', key)).devices.find((d) => d.id === 'member-test-' + name).name,
      realName,
    );
    const joined = await api('join', key, { id: 'member-test-' + name, name: 'Unrelated' });
    assert.equal(joined.name, realName);
  }
  const rows = await api('connections', keys[0]);
  assert.ok(!JSON.stringify(rows).includes('private note body'));
  const network = projectGraph(rows);
  const agents = rows.filter((r) => r.authorized);
  assert.equal(new Set(agents.map((r) => r.agent)).size, 2);
  assert.deepEqual([...network.people.keys()].sort(), ['Ritvik Srivastava', 'Ronav Kataria']);
  for (const person of network.people.values()) {
    const lines = contributionLines(person);
    assert.ok(person.commits > 0);
    assert.equal(lines.size, person.commits + person.pushes);
    for (const id of lines.keys()) {
      const node = network.nodes.get(id);
      assert.equal(node.item.credit, person.title);
      assert.ok(node.links.some((edge) => edge.b === person));
    }
  }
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

test('profile matching accepts independent real names and handles and rejects conflicting claims', () => {
  const profile = readProfile({ realName: '  Renée  O’Connor ', github: ' @R-Oc ' });
  assert.deepEqual(profile, { name: 'Renée O’Connor', github: 'r-oc' });
  const access = new Map([
    ['a', { ...profile, profileSet: true }],
    ['b', { name: 'Lee' }],
  ]);
  assert.equal(profileConflict(profile, 'a', access), undefined);
  assert.ok(profileConflict({ ...profile, github: 'other' }, 'a', access));
  assert.ok(profileConflict({ ...profile, name: 'Other' }, 'b', access));
  assert.ok(profileConflict({ ...profile, github: 'other' }, 'b', access));
  for (const github of ['', 'https://github.com/x', 'a--b', '-user', 'user-', 'a'.repeat(40)])
    assert.ok(readProfile({ realName: 'Lee', github }).error);
  for (const realName of ['', '<script>', 'User · ChatGPT', 'User\nAgent abc'])
    assert.ok(readProfile({ realName, github: 'lee' }).error);
  const credit = creditIndex([profile]);
  assert.equal(credit({ author: 'Renée O’Connor', login: 'unrelated' }).linkedCredit, false);
  assert.equal(credit({ author: 'Renée O’Connor' }).credit, profile.name);
  assert.equal(credit({ author: 'Renée' }).linkedCredit, false);
  assert.equal(credit({ author: 'Git Name', login: 'R-OC' }).credit, profile.name);
});

test('hover highlights only the selected contributor’s matching commits and pushes', () => {
  const rows = [
    {
      id: 'agent',
      topic: 'team',
      source: 'AI connection',
      agent: 'A',
      title: 'Claude connected',
      credit: 'Lee',
    },
    {
      id: 'commit:1',
      topic: 'release',
      source: 'GitHub · main',
      credit: 'Lee',
      linkedCredit: true,
      title: 'Feature',
    },
    {
      id: 'push:1',
      topic: 'release',
      source: 'GitHub push',
      credit: 'Lee',
      linkedCredit: true,
      title: 'Push',
    },
    {
      id: 'commit:2',
      topic: 'release',
      source: 'GitHub · main',
      credit: 'Other',
      linkedCredit: true,
      title: 'Fix',
    },
  ];
  const graph = projectGraph(rows);
  const person = graph.people.get('Lee');
  assert.deepEqual([...contributionLines(person).keys()].sort(), ['commit:1', 'push:1']);
  assert.ok(graph.routes.has(person.id));
  assert.equal(graph.people.size, 1);
  assert.equal(contributionLines(undefined).size, 0);
});
