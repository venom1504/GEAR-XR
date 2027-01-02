import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { brainIndex } from './brain.mjs';
import { office } from './server.mjs';
import { makeQueue } from './state.mjs';
const hash = (t) => createHash('sha256').update(t).digest('hex');
async function startOffice(t) {
  const [owner, worker] = [0, 1].map(() => randomBytes(32).toString('hex'));
  const srv = office({ GEAR_ADMIN_HASH: hash(owner), GEAR_WORKER_HASH: hash(worker) }, async () => {
    throw Error('offline');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  return { origin: 'http://127.0.0.1:' + srv.address().port, owner, worker };
}

test('home loads the project network using only same-origin modules', async (t) => {
  const { origin } = await startOffice(t);
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self';/);
  const html = await page.text();
  assert.match(html, /id="network"/);
  assert.match(html, /src="\/app\.js"/);
  assert.doesNotMatch(html, /importmap|scene\.js|three\.module\.js/);
  for (const path of ['/app.js', '/network.js', '/network-views.js', '/network-geometry.js']) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/javascript/);
    assert.doesNotMatch(await response.text(), /scene\.js|three\.module\.js/);
  }
});

test('Office offers six map layouts and serves only their assets', async (t) => {
  const { origin } = await startOffice(t);
  const html = await (await fetch(origin)).text();
  const menu = html.match(/<select id="mapView"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.deepEqual(
    [...menu.matchAll(/<option value="(\d+)">([^<]+)<\/option>/g)].map(([, id, name]) => [id, name]),
    [['3', 'Network'], ['4', 'Edge labels'], ['5', 'Organic network'], ['1', 'Clusters'], ['2', 'Grid'], ['0', 'Brain']],
  );
  assert.doesNotMatch(html, /Life Tree|CNN Layers|cnn-layers/i);
  for (const file of ['cnn-layers.css', 'cnn-layers.js', 'cnn-volume.js',
    'layer-model.js', 'life-tree.js', 'life-tree-sky.jpg']) {
    const response = await fetch(origin + '/' + file);
    assert.ok([401, 404].includes(response.status), file);
  }
});

test('Office entrance serves the local model, credits, scripts and typeface with safe types', async (t) => {
  const { origin } = await startOffice(t);
  const html = await (await fetch(origin)).text();
  assert.match(html, /id="startOffice"/);
  assert.match(html, /id="officeTitle">\s*<span class="homeWelcome">Welcome to<\/span>\s*GEAR<span>-XR<\/span>/);
  assert.match(html, /Let’s go/);
  assert.match(html, /id="officeHome" aria-label="Back to home"/);
  assert.doesNotMatch(html, /Start now|Open workspace|Team workspace/);
  assert.match(html, /id="skipIntro"/);
  assert.match(html, /id="introSound"/);
  const [home, guide] = html.split('<dialog id="officeGuide"');
  assert.doesNotMatch(home, /Ritvik Srivastava|introCaption/);
  for (const section of ['how', 'about']) {
    assert.match(home, new RegExp('id="' + section + 'Office"[^>]*aria-controls="officeGuide"'));
    assert.match(guide, new RegExp('id="' + section + 'Tab"[^>]*aria-controls="' + section + 'Panel"'));
  }
  assert.match(guide, /id="aboutPanel"[\s\S]*Second Brain created by <strong>Ritvik Srivastava<\/strong>/);
  assert.match(guide, /id="howPanel"[\s\S]*View connections[\s\S]*Connect AI/);
  assert.ok([401, 404].includes((await fetch(origin + '/intro-voice.mp3')).status));
  for (const [file, type] of [
    ['brain.mesh?v=1', 'application/octet-stream'],
    ['entrance.css', 'text/css'],
    ['entrance.js', 'text/javascript'],
    ['intro-sound.js', 'text/javascript'],
    ['formation.js', 'text/javascript'],
    ['radiance.js', 'text/javascript'],
    ['cortical-surface.js', 'text/javascript'],
    ['manrope.woff2', 'font/woff2'],
    ['manrope-license.txt', 'text/plain'],
    ['model-credits.txt', 'text/plain'],
  ]) {
    const res = await fetch(origin + '/' + file);
    assert.equal(res.status, 200, file);
    assert.equal(res.headers.get('content-type').split(';')[0], type);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((await res.arrayBuffer()).byteLength > 0);
  }
});

test('a cold start without GitHub keeps saved commits separate from live alerts', async (t) => {
  const { origin, owner } = await startOffice(t);
  const state = await (
    await fetch(origin + '/api/state', { headers: { Authorization: 'Bearer ' + owner } })
  ).json();
  assert.ok(state.changes.length);
  assert.ok(state.changes.every((c) => c.cached && c.url.endsWith('/commit/' + c.sha)));
  assert.equal(
    state.events.some((e) => e.text.startsWith('Commit · ')),
    false,
  );
  const groups = await (await fetch(origin + '/api/network')).json();
  assert.ok(
    groups.find((g) => g.id === 'release').items.some((i) => i.source === 'GitHub · saved history'),
  );
});

test('guest, member, worker and admin access remain separate', async (t) => {
  const { origin, owner, worker } = await startOffice(t);
  async function req(path, key, body, expected = 200) {
    const r = await fetch(origin + '/api/' + path, {
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
      },
      body: JSON.stringify(body),
      method: body ? 'POST' : 'GET',
    });
    assert.equal(r.status, expected, path);
    return r.json();
  }
  const { key } = await req('invite', owner, { role: 'member' });
  await req('join', key, { id: 'member-123', name: 'Test person' });
  const post = { preset: 'ml-smoke' };
  await req('queue', null, post, 401);
  await req('queue', worker, post, 403);
  await req('queue', key, post, 403);
  await req('queue', owner, { preset: 'nonexistent' }, 400);
  const job = await req('queue', owner, post);
  await req('queue', owner, post, 409);
  const d = { id: 'device-123', name: 'Test device', allowed: ['ml-smoke'] };
  assert.equal((await req('heartbeat', worker, d)).job, null);
  d.compute = true;
  assert.equal((await req('heartbeat', worker, d)).job.id, job.id);
  const out = { id: d.id, jobId: job.id, status: 'passed', summary: 'privateRunMarker' };
  await req('result', key, out, 403);
  await req('result', worker, { ...out, id: 'not-mine' }, 403);
  await req('result', worker, out);
  const state = await req('state', key);
  assert.equal(state.jobs[0].status, 'passed');
  assert.ok(!JSON.stringify(state).includes(hash(worker)));
  assert.ok((await req('search?q=ABCA', key)).some((r) => r.source === 'Validation catalog'));
  const teamGraph = await req('network', key);
  const history = teamGraph.flatMap((group) =>
    group.items.filter((item) => item.source === 'Run history'),
  );
  assert.equal(history.length, 1);
  assert.equal(history[0].text, 'passed privateRunMarker');
  assert.ok(teamGraph.find((group) => group.id === 'ml').items.includes(history[0]));
  assert.equal((await req('search?q=privateRunMarker', owner))[0].source, 'Run history');
  for (const visitor of [undefined, worker]) {
    const network = await req('network', visitor);
    assert.deepEqual(
      network.map((g) => g.id),
      ['ids', 'ml', 'release', 'tests', 'files'],
    );
    assert.ok(network.every((group) => group.items.length > 0));
    assert.doesNotMatch(
      JSON.stringify(network),
      /privateRunMarker|Run history|device-123|Test person/,
    );
    assert.deepEqual(await req('search?q=privateRunMarker', visitor), []);
    const visible = network.flatMap((g) => g.items);
    assert.ok(
      visible.every((item) =>
        ['Validation catalog', 'GitHub · saved history'].includes(item.source) ||
        (['files', 'tests'].includes(item.topic) &&
         item.url?.startsWith('https://github.com/venom1504/GEAR-XR/') &&
         !item.id.startsWith('local:')),
      ),
    );
    assert.deepEqual(await req('search', visitor), visible);
    assert.deepEqual(await req('search?q=ABCA', visitor), await req('search?q=ABCA', key));
  }
  const guest = await req('state');
  assert.deepEqual(guest.devices, []);
  assert.deepEqual(guest.jobs, []);
  await req('revoke', owner, {});
  await req('state', key, undefined, 401);
  await req('network', key, undefined, 401);
  await req('search?q=privateRunMarker', key, undefined, 401);
});
test('one assignment per eligible worker, cancellation and timeout', () => {
  let now = 1000;
  const q = makeQueue(
    ['a', 'b', 'c'].map((id) => ({ id, title: id, station: 'ml' })),
    () => {},
    () => {},
    () => now,
  );
  const w = { id: 'worker-a', name: 'A', allowed: ['b', 'c'], compute: true };
  const a = q.queue('a'),
    b = q.queue('b'),
    c = q.queue('c');
  assert.equal(q.presence(w, 'local', 'worker').job.id, b.id);
  assert.equal(q.presence({ ...w, id: 'worker-b' }, 'remote', 'worker').job.id, c.id);
  q.cancel(b.id);
  assert.ok(q.presence({ ...w, jobId: b.id }, 'local', 'worker').cancel);
  q.result({ id: w.id, jobId: b.id, status: 'cancelled' }, 'local');
  now += 92000;
  q.expire();
  assert.equal(c.status, 'failed');
  assert.equal(q.view().devices.length, 0);
  now += 1800000;
  q.expire();
  assert.equal(a.status, 'cancelled');
});

test('map and search include only bots, their runs and GitHub commits, with stable record IDs', () => {
  const brain = brainIndex([
    { id: 'ids-test', title: 'Test', station: 'ids', description: 'Source check' },
    { id: 'ml-test', title: 'ML check', station: 'ml', description: 'Synthetic data' },
    { id: 'other', title: 'Hidden document', station: 'team', description: 'Other record' },
  ]);
  const changes = [
    {
      sha: 'a'.repeat(40),
      title: 'Gene update',
      author: 'Sam',
      scope: 'Main',
      url: 'https://github.com/venom1504/GEAR-XR/commit/' + 'a'.repeat(40),
    },
  ];
  const jobs = [
    { id: 'one', station: 'ids', title: 'Test', preset: 'ids-test', status: 'running' },
  ];
  const groups = brain.network(changes, jobs);
  assert.deepEqual(
    groups.map((g) => g.title),
    ['Cell ID bots', 'ML bots', 'GitHub'],
  );
  const flat = groups.flatMap((g) => g.items);
  assert.deepEqual(
    flat.map((i) => i.id),
    ['preset:ids-test', 'run:one', 'preset:ml-test', 'commit:' + changes[0].sha],
  );
  assert.equal(flat[1].status, 'running');
  assert.equal(flat[3].text, 'Sam · Main');
  assert.equal(flat[3].cached, false);
  assert.deepEqual(brain.search('', changes, jobs), [flat[0], flat[2], flat[3]]);
  assert.deepEqual(brain.search('document', changes, jobs), []);
  assert.deepEqual(brain.search('running', changes, jobs), [flat[1]]);
  assert.deepEqual(brain.search('running', changes), []);
  const refreshed = brain
    .network([{ ...changes[0], cached: true }], [{ ...jobs[0], status: 'passed' }])
    .flatMap((g) => g.items);
  assert.deepEqual(
    refreshed.map((i) => i.id),
    flat.map((i) => i.id),
  );
  assert.equal(refreshed[1].status, 'passed');
  assert.equal(refreshed[3].cached, true);
});

test('Welcome audio plays as a full MP3 and supports mobile range requests', async (t) => {
  const { origin } = await startOffice(t);
  const url = origin + '/takeover.mp3';
  const all = await fetch(url);
  assert.equal(all.headers.get('content-type'), 'audio/mpeg');
  const data = Buffer.from(await all.arrayBuffer());
  assert.ok(data.length > 10000);
  const probe = await fetch(url, { headers: { Range: 'bytes=0-1' } });
  assert.equal(probe.status, 206);
  assert.equal(probe.headers.get('content-range'), 'bytes 0-1/' + data.length);
  assert.deepEqual(Buffer.from(await probe.arrayBuffer()), data.subarray(0, 2));
  assert.equal(
    (await fetch(url, { headers: { Range: 'bytes=' + data.length + '-' } })).status,
    416,
  );
});

test('Journal upload grants are write only, scoped to one pairing, deduplicated and revocable', async (t) => {
  const { origin, owner } = await startOffice(t);
  async function send(path, key, body, status = 200) {
    const res = await fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, status, path);
    return res.json();
  }
  const { key } = await send('invite', owner, { role: 'member' });
  const deviceId = 'browser-example';
  await send('join', key, { id: deviceId, name: 'Example' });
  const { code } = await send('journal/pair', key, { deviceId });
  const nonce = '1'.repeat(36);
  const save = (b, status) => send('chat-journal', code, { nonce, ...b }, status);
  await send('journal/search', code, {}, 401);
  await save({ provider: 'Claude' });
  await save({ provider: 'ChatGPT' }, 403);
  const entry = { turn: 'a'.repeat(64), role: 'Assistant', text: 'GEAR progress' };
  await save({ ...entry, nonce: '3'.repeat(36) }, 403);
  await save({ ...entry, text: code }, 400);
  const a = await save(entry);
  assert.deepEqual(await save(entry), a);
  const { entries } = await send('journal/search', key, { q: 'GEAR progress' });
  const saved = entries.filter((e) => e.id === a.id);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].author, 'Example');
  assert.equal(saved[0].body, entry.text);
  await save({ ...entry, part: 3, total: 2 }, 400);
  const chunk = { ...entry, part: 1, total: 2 };
  const first = await save(chunk);
  assert.deepEqual(first, await save(chunk));
  assert.notEqual(first.id, (await save({ ...chunk, part: 2 })).id);
  await send('journal/pair', key, { deviceId, stop: true });
  await save(entry, 401);
});

test('Background browser tabs share presence while worker timeouts stay strict', () => {
  let time = 0;
  const events = [];
  const queue = makeQueue(
    [],
    (e) => events.push(e.text),
    () => {},
    () => time,
  );
  const join = (id) => queue.presence({ id, name: 'Taylor' }, 'owner', 'browser');
  join('browser1');
  join('browser2');
  assert.equal(queue.view().devices.length, 1);
  assert.equal(queue.browserName('browser1', 'owner'), 'Taylor');
  queue.presence({ id: 'worker001', name: 'Test worker' }, 'owner', 'worker');
  time = 65000;
  join('browser2');
  queue.leave('browser1', 'owner');
  assert.deepEqual(events, [
    'Taylor connected · browser',
    'Test worker connected · worker',
    'Test worker disconnected',
  ]);
  time += 150001;
  assert.equal(queue.view().devices.length, 0);
  assert.equal(events.at(-1), 'Taylor disconnected');
});
