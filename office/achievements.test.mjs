import test from 'node:test';
import assert from 'node:assert/strict';
import { tracker, firingSources } from './public/achievements.js';
import { projectHistory } from './history.mjs';
import { projectGraph } from './public/network.js';
const now = Date.now();
const probe = { id: 'site:Main', title: 'Main · up', at: now, status: 'up' };
const change = { id: 'commit:abc', title: 'Viewer change', source: 'GitHub', at: now };

test('new records announce once, never on initial snapshot, replay, access change or old sync', () => {
  const update = tracker();
  const sync = (rows, role = 'visitor') => update(rows, role, now);
  assert.deepEqual(sync([probe]), []);
  const events = sync([probe, change]);
  assert.equal(events.length, 1);
  assert.equal(events[0].row, change);
  assert.deepEqual(sync([probe]), []);
  assert.deepEqual(sync([probe, change]), []);
  assert.deepEqual(sync([probe, change, { ...change, id: 'old', at: 0 }]), []);
  assert.deepEqual(sync([probe, { ...change, id: 'member' }], 'member'), []);
  assert.deepEqual(sync([]), []);
  assert.deepEqual(sync([probe, change]), []);
});
test('new teammate and worker notifications use actual Office presence records and skip departures', () => {
  const t = projectHistory();
  const update = tracker();
  update(t.records(), 'member', now);
  const entries = [
    'Sam connected · browser',
    'Test machine connected · compute enabled',
    'Pat disconnected',
    'AI connected',
  ].map((title, i) => ({
    at: now,
    id: 'run:' + i,
    title,
    source: i === 3 ? 'AI connection' : 'Connections',
    body: 'Office presence changed.',
  }));
  const data = t.records({ entries });
  const messages = update(data, 'member', now);
  assert.deepEqual(
    messages.map((e) => e.detail),
    ['Sam', 'Test machine', 'AI connected'],
  );
  assert.deepEqual(update(data, 'member', now), []);
});
test('Discord monitor starts announce once even with a matching team event and heartbeat', () => {
  const update = tracker(),
    process = {
      id: 'process:updates',
      title: 'Code updates · running',
      status: 'running',
      at: now,
    };
  update([probe], 'member', now);
  const started = {
    id: 'run:office:a',
    title: 'Code updates started',
    source: 'Discord',
    topic: 'updatesBot',
    at: now,
  };
  const data = [probe, started, process];
  const alerts = update(data, 'member', now);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].detail, 'Code updates');
  assert.deepEqual(update([probe, started, { ...process, at: now + 1 }], 'member', now + 1), []);
});
test('all individual bot definitions have their own links and a single addition gets its own achievement', () => {
  const rows = projectHistory().records();
  const defs = rows.filter((r) => r.id.startsWith('preset:'));
  assert.equal(defs.length, 37);
  const graph = projectGraph(rows);
  assert.ok(!graph.topics.has('ml') && !graph.topics.has('ids'));
  for (const r of defs) assert.ok(graph.nodes.get(r.id).links.some((e) => e.b.id === r.parent));
  const update = tracker();
  update(rows, 'member', now);
  const extra = { ...defs[0], id: 'preset:new', preset: 'new', title: 'New test', at: now };
  assert.equal(update([...rows, extra], 'member', now)[0].detail, 'New test');
});

test('Reconnecting people never replay first-arrival achievements', () => {
  const tick = tracker();
  const join = (id, name) => ({
    id,
    title: name + ' connected · browser',
    source: 'Connections',
    at: now,
  });
  tick([join('1', 'Sam')], 'member', now);
  assert.deepEqual(tick([join('2', 'Sam')], 'member', now), []);
  assert.deepEqual(
    tick([join('3', 'Pat'), join('4', 'Pat')], 'member', now).map((x) => x.detail),
    ['Pat'],
  );
});
test('notification selects only the new record and its linked person, bot and source',async()=>{
 const {notificationTargets}=await import('./public/achievements.js');
 const join={id:'join',topic:'team',title:'Sam connected · browser',participant:'Sam',source:'Connections'};
 const bot={id:'preset:knn',title:'KNN',topic:'ml',preset:'knn'};
 const run={id:'run:now:running',title:'Check',topic:'ml',preset:'knn'};
 const graph=projectGraph([join,bot,run]);
 assert.deepEqual(notificationTargets(graph,[join,run]),new Set(['join','person:Sam','team','run:now:running','preset:knn']));
});

test('a delayed Discord save lights the journal for visitors without leaking totals or replaying',()=>{
  const timeline=projectHistory(), update=tracker();
  const sample=(changed)=>timeline.records({bots:{host:'Cloudflare',at:now,journal:{running:true,changed}}});
  update(sample(now-900000),'visitor',now);
  const rows=sample(now-70000);
  const notices=update(rows,'visitor',now);
  assert.equal(notices.length,1);
  assert.equal(notices[0].row.topic,'journalBot');
  assert.equal(notices[0].label,'Second Brain updated');
  assert.doesNotMatch(notices[0].row.text,/Total/);
  assert.deepEqual(update(rows,'visitor',now),[]);
  assert.deepEqual(update(sample(now-80000),'visitor',now),[]);
});

test('only the actual source fires, never a related bot, parent commit or other archive route', async () => {
  const { firingSources } = await import('./public/achievements.js');
  const run = {id:'run:example:running', topic:'ml', preset:'ml-sage', status:'running', title:'GraphSAGE'};
  const save = {id:'receipt:journal:1', topic:'journalBot', source:'Discord archive', title:'GraphSAGE and ABCA-2 coords'};
  const status = {...save,id:'receipt:status:1',topic:'statusBot'};
  const graph = projectGraph([...projectHistory().records(),run,save,status]);
  for (const [row,source] of [[run,'preset:ml-sage'],[save,'journalBot'],[status,'statusBot']]) {
    assert.deepEqual([...firingSources(graph,[row])],[source]);
    assert.equal(graph.routes.get(source).b.id,'brain');
  }
  assert.equal(firingSources(graph,[{...run,status:'queued'}]).size,0);
  assert.equal(firingSources(graph,[{...save,source:'Discord discussion'}]).size,0);
});

test('fast ML check gets one independent completion even alongside other changes', () => {
  const tick = tracker();
  tick([probe], 'member', now);
  const rows = ['queued','running','passed'].map(status => ({
    id:'run:quick:' + status, preset:'ml-smoke', source:'ML bot', topic:'ml',
    title:'ML self-test', at:now - 60000, status,
  }));
  const data = [probe, ...rows, change];
  const notices = tick(data, 'member', now);
  assert.deepEqual(notices.map(n => n.label), ['Check passed', 'New neural connection']);
  assert.equal(notices[0].row, rows[2]);
  assert.deepEqual(tick(data, 'member', now), []);
});

test('restricted Codex save has one owner-only signal per message without text or transcript IDs', async () => {
  const {createJournal} = await import('./journal.mjs');
  const db=createJournal({load:async()=>[],save:async()=>{}});
  const parts=[0,1].map(i=>({id:'chat:'+'a'.repeat(64)+':'+i,at:now,
    title:'private title',author:'Assistant',body:'private body',source:'Codex · Ritvik'}));
  await db.merge(parts);
  assert.deepEqual(await db.activityRows(),[]);
  const receipts=await db.activityRows(true);
  assert.equal(receipts.length,1);
  assert.doesNotMatch(JSON.stringify(receipts),/private|chat:/);
  const timeline=projectHistory(), tick=tracker();
  tick(timeline.records(),'admin',now);
  const rows=timeline.records({entries:receipts});
  const alerts=tick(rows,'admin',now);
  assert.equal(alerts.length,1);
  const graph=projectGraph(rows);
  assert.deepEqual([...firingSources(graph,[alerts[0].row])],['codex']);
  assert.ok(graph.links.some(e=>e.relay && e.a.id==='person:Ritvik' && e.b.id==='codex'));
  assert.equal(graph.routes.get('codex').b.id,'brain');
  await db.merge(parts);
  assert.deepEqual(tick(timeline.records({entries:await db.activityRows(true)}),'admin',now),[]);
});
