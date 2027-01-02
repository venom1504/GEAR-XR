import {scheduler} from './scheduler/office.mjs';
import {configuration,officeBots} from './office-bots.mjs';
import { browserSession, extensionOrigin } from './browser-session.mjs';
import { accessStore } from './access-store.mjs';
import { displayName, creditIndex } from './credits.mjs';
import { projectHistory } from './history.mjs';
import { development } from './development.mjs';
import { openIndex } from './team-index.mjs';
import { createRooms } from './rooms.mjs';
import { createSync } from './sync.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createMonitor, codeMirror } from './monitor.mjs';
import { makeQueue } from './state.mjs';
import { brainIndex, advice } from './brain.mjs';

import { createJournal } from './journal.mjs';
import { journalStore } from './journal-store.mjs';
import { createConnector } from './connect.mjs';

const files = new Map(
  [
    'index.html',
    'style.css',
    'entrance.css',
    'entrance.js',
    'intro-sound.js',
    'formation.js',
    'radiance.js',
    'cortical-surface.js',
    'manrope.woff2',
    'manrope-license.txt',
    'brain.mesh',
    'model-credits.txt',
    'app.js',
    'network.js',
    'cortex.js',
    'cnn-layers.js',
    'cnn-volume.js',
    'cnn-layers.css',
    'layer-model.js',
    'life-tree.js',
    'life-tree-sky.jpg',
    'achievements.js',
    'journal.js',
  ].map((f) => ['/' + f, 'public/' + f]),
);
files.set('/', 'public/index.html');
const staticTypes = {
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  jpg: 'image/jpeg',
  html: 'text/html; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  mesh: 'application/octet-stream',
  woff2: 'font/woff2',
};
// Support byte-range probes from mobile audio players.
const takeover = readFileSync(new URL('public/takeover.mp3', import.meta.url));
function sendVoice(req, res) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  const start = range ? Number(range[1]) : 0;
  const end = Math.min(takeover.length - 1, range?.[2] ? Number(range[2]) : Infinity);
  if (start > end) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + takeover.length });
    return res.end();
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'audio/mpeg',
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
    ...(range && { 'Content-Range': 'bytes ' + start + '-' + end + '/' + takeover.length }),
  });
  res.end(req.method === 'HEAD' ? undefined : takeover.subarray(start, end + 1));
}
const catalog = JSON.parse(readFileSync(new URL('catalog.json', import.meta.url), 'utf8'));
// Saved public main commits are display-only. Keep the monitor's baseline
// empty until the first successful fetch so it cannot alert on a backlog.
const historySnapshot = JSON.parse(
  readFileSync(new URL('main-history.json', import.meta.url), 'utf8'),
);

const hash = (s) => createHash('sha256').update(s).digest('hex');

// A short run can start and finish between state polls. Send only the current
// running set. Never replay completed jobs or accumulate a queue for a slow tab.
function runningFeed() {
  const clients = new Set();
  const line = (running) => JSON.stringify({ running }) + '\n';
  return {
    subscribe(res, credential, running, send, allowed) {
      if (clients.size >= 80 || [...clients].filter((c) => c.credential === credential).length >= 8)
        return send(429, { error: 'Activity stream limit reached.' });
      let expiry;
      const client = {
        credential,
        close() {
          if (!clients.delete(client)) return;
          clearTimeout(expiry);
          if (!res.destroyed) res.end();
        },
        write(data) {
          if (!allowed() || res.destroyed || !res.write(data)) client.close();
        },
      };
      res.writeHead(200, {
        'Content-Type': 'application/x-ndjson',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      });
      clients.add(client);
      res.once('close', client.close);
      res.once('error', client.close);
      if (credential.until)
        expiry = setTimeout(client.close, credential.until - Date.now()).unref();
      client.write(line(running));
    },
    publish(running) {
      const data = line(running);
      for (const client of clients) client.write(data);
    },
    revokeInvites(removed) {
      for (const client of clients) if (removed.has(client.credential.id)) client.close();
    },
  };
}

export function office(env = process.env, fetchImpl = fetch, backend) {
  env = configuration(env);
  const timeline = projectHistory(fetchImpl, catalog, env.RENDER_GIT_COMMIT);
  let inventory = development(env.RENDER_GIT_COMMIT, fetchImpl);
  const indexReady = env.GEAR_JOURNAL_KEY && openIndex(env.GEAR_JOURNAL_KEY)
    .then(index => { inventory = development(env.RENDER_GIT_COMMIT,fetchImpl,index); })
    .catch(()=>console.error('Could not open the team file inventory. Public index retained.'));
  const rooms = createRooms();
  const journal = createJournal(journalStore(env));
  const reports = createSync(env.GEAR_JOURNAL_PUBLIC_KEY, { merge: journal.reports }, 'reports');
  const sync = createSync(env.GEAR_JOURNAL_PUBLIC_KEY, journal);
  const schedule=scheduler(env,fetchImpl);
  const hosted = env.GEAR_BOT_CONFIG && officeBots(env,journal,fetchImpl);
  let bots = null, receipts = {};
  const relay = !hosted && createSync(
    env.GEAR_JOURNAL_PUBLIC_KEY,
    {
      merge(data) {
        const record = { at: Date.now() };
        const saves = {};
        for (const name of ['status', 'updates', 'journal']) {
          if (name === 'journal' && !data.journal) continue;
          const r = data.receipts?.[name];
          if (r && Number.isSafeInteger(r.count) && r.count > 0 &&
            Number.isSafeInteger(r.changed) && r.changed > 0 && r.changed <= record.at + 60000)
            saves[name] = {count:r.count, changed:r.changed};
          const info = data[name];
          if (
            typeof info.running !== 'boolean' ||
            !Number.isSafeInteger(info.changed) ||
            info.changed < 0 ||
            info.changed > record.at + 60000
          )
            throw Error('Invalid bot report');
          record[name] = { running: info.running, changed: info.changed };
        }
        if (bots)
          for (const key of ['status', 'updates']) {
            const current = record[key];
            const label = key === 'status' ? 'Site status' : 'Code updates';
            if (current.running !== bots[key].running)
              journal.event(
                'Discord',
                label + (current.running ? ' started' : ' stopped'),
                'Process status reported by the Office companion.',
              );
          }
        if (data.receipts) receipts = saves;
        bots = record;
        return { ok: true };
      },
    },
    'discord',
  );
  const events = [];
  const emit = (e) => {
    events.unshift({ ...e, at: Date.now() });
    events.splice(60);
    if (e.station === 'team') journal.event('Connections', e.text, 'Office presence changed.');
    if (e.station === 'sites' && e.initial === false)
      journal.event('Website status', e.text.split(' · ').slice(0, 2).join(' · '), e.text);
  };
  const monitor = createMonitor({ emit, env, fetchImpl });
  const mirror = codeMirror(journal, fetchImpl);
  const feed = runningFeed();
  const queue = makeQueue(catalog, emit, monitor.notify, Date.now, feed.publish, journal.activity);
  const storage = accessStore(env, backend);
  const { access } = storage;
  const uploads = new Map();
  function rememberIdentity(c) {
    if (c?.name && c.github && !c.recorded) {
      journal.event(
        'GitHub identity',
        c.name,
        'GitHub @' + c.github + (c.alias && c.alias !== c.name ? '\nAlias ' + c.alias : ''),
        'credit:' + hash(c.name + '@' + c.github).slice(0, 20),
      );
      c.recorded = true;
    }
  }
  const profiles = () =>
    [...access.values()].filter((c) => c.name && c.role !== 'worker' && !(c.until <= Date.now()));
  const origin = env.GEAR_OFFICE_URL ||
    (env.RENDER ? 'https://gear-xr-office.onrender.com' : 'http://127.0.0.1:8787');
  const browser = browserSession(origin, storage);
  function uploadCode(owner, author, until, send, ai) {
    for (const [key, item] of uploads) if (!uploadValid(item)) uploads.delete(key);
    if (uploads.size >= 256) return send(429, { error: 'Upload session limit reached.' });
    const code = 'gx_' + randomBytes(32).toString('hex');
    uploads.set(hash(code), {
      owner, author, aiId: ai?.id, expectedProvider: ai?.client,
      until: Math.min(until || Infinity, Date.now() + 86400000),
    });
    return send(200, { code });
  }
  function uploadValid(item) {
    const credential = access.get(item?.owner);
    if (!credential || credential.until <= Date.now() || item.until <= Date.now()) return false;
    if (!item.aiId) return true;
    const grant = storage.grants.get(item.aiId);
    return grant?.owner === item.owner && grant.client === item.expectedProvider &&
      grant.write && grant.until > Date.now();
  }
  const connector = createConnector({
    origin,
    secret: storage.secret,
    storage,
    authenticate(key) {
      const cred = access.get(hash(key));
      if (!cred) return null;
      if (cred.role === 'worker' || cred.until <= Date.now())
        return { role: cred.role, until: cred.until };
      return { ...cred, owner: hash(key), chat: cred.role === 'admin' || cred.chat === true };
    },
    connected: (client, person, tag, owner) => {
      queue.renameOwner(owner, person);
      rememberIdentity(access.get(owner));
      journal.event(
        'AI connection',
        client + ' connected',
        person ? 'Owner ' + person + '\nAgent ' + tag : 'AI connector authorized.',
        'ai:' + tag,
      );
    },
    relay: rooms.relay,
    read: journal.read,
    append: (note, author) => journal.add(note, author, 'AI handoff'),
  });
  let last = 0, lastHosted = 0;
  const check = () => {
    if (Date.now() - last > 15000 || (hosted && Date.now()-lastHosted >= 55000)) {
      last = Date.now();
      monitor
        .check()
        .then(() => {
          if (hosted && Date.now()-lastHosted >= 55000) {
            lastHosted = Date.now();
            void hosted(monitor.sites).then(result=>{
              bots=result.bots; receipts=result.receipts;
            }).catch(()=>console.error('Discord cycle unavailable'));
          }
          void timeline.refresh(monitor.changes);
          if (monitor.githubAvailable) {
            void inventory.refresh(monitor.changes[0]);
            journal.changes(monitor.changes);
            void mirror(monitor.changes);
          } else void journal.flush();
        })
        .catch(() => emit({ station: 'sites', text: 'Refresh failed' }));
    }
  };
  const timer = setInterval(() => {
    rooms.expire();
    queue.expire();
    check();
  }, hosted ? 60000 : 90000);
  timer.unref();
  const server = createServer(async (req, res) => {
    const send = (code, data) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    try {
      const url = new URL(req.url, 'http://office'),
        path = url.pathname;
      if (path === '/chat-journal.zip' && req.method === 'GET') {
        const data = readFileSync(new URL('public/chat-journal.zip', import.meta.url));
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="GEAR-XR-chat-journal.zip"',
        });
        return res.end(data);
      }
      if (path === '/takeover.mp3' && ['GET', 'HEAD'].includes(req.method))
        return sendVoice(req, res);
      if (req.method === 'GET' && files.has(path)) {
        const f = files.get(path);
        const data = readFileSync(new URL(f, import.meta.url));
        const ext = f.split('.').pop();
        res.writeHead(200, {
          'Content-Type': staticTypes[ext],
          'Cache-Control': ext === 'mesh' || ext === 'woff2' ? 'public, max-age=604800' : 'no-cache',
        });
        res.end(data);
        return;
      }
      await storage.ready();
      if (path === '/healthz') return send(200, { ok: true });
      if (schedule && hosted && path === '/api/discord/catchup') {
        if (!schedule.accepts(req)) return send(403,{error:'Access denied'});
        try {
          receipts=await hosted.catchUp();
          if (bots) for (const name of ['status','updates','journal']) {
            bots[name].changed=receipts[name]?.changed || 0;
          }
          return send(200,{archived:true});
        } catch {
          return send(503,{archived:false});
        }
      }
      if (await connector.handle(req, res)) return;
      if (relay && path === '/api/discord/report') return await relay(req, send);
      if (reports && path === '/api/reports') return await reports(req, send);
      if (sync && path === '/api/journal/sync') return await sync(req, send);
      if (path === '/api/ai-upload-code') {
        if (req.method !== 'POST' || req.headers.origin !== extensionOrigin ||
            req.headers['x-gear-extension'] !== '1' ||
            !req.headers['content-type']?.startsWith('application/json'))
          return send(403, { error: 'Use the latest GEAR-XR chat extension.' });
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 256) return send(413, { error: 'Too large' });
        }
        const { provider } = JSON.parse(raw);
        const g = browser.resolve(req, res, true);
        if (!g || !['ChatGPT', 'Claude'].includes(provider) || g.client !== provider)
          return send(401, { error: 'Reconnect this AI in this browser or use a fresh upload code.' });
        if (!g.write) return send(403, { error: 'Reconnect with shared notes enabled.' });
        return uploadCode(g.owner, g.author, g.until, send, g);
      }
      if (path === '/api/chat-journal') {
        const code = req.headers.authorization?.match(/^Bearer (gx_[0-9a-f]{64})$/)?.[1];
        const grant = code && uploads.get(hash(code));
        if (!grant || !uploadValid(grant))
          return send(401, { error: 'Expired upload code' });
        if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json'))
          return send(400, { error: 'JSON required' });
        let raw = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 110000) return send(413, { error: 'Message too long' });
        }
        const body = JSON.parse(raw);
        if (uploads.get(hash(code)) !== grant || !uploadValid(grant))
          return send(401, { error: 'Expired upload code' });
        if (!/^[0-9a-f-]{36}$/.test(body.nonce))
          return send(400, { error: 'Invalid chat session' });
        if (!grant.nonce && ['Claude', 'ChatGPT'].includes(body.provider)) {
          if (grant.expectedProvider && grant.expectedProvider !== body.provider)
            return send(403, { error: 'Upload code belongs to another AI.' });
          if (!grant.aiId) {
            const ai = [...storage.grants.values()].find(g => g.owner === grant.owner &&
              g.client === body.provider && g.write && g.until > Date.now());
            if (ai) Object.assign(grant, { aiId: ai.id, expectedProvider: ai.client, author: ai.author });
          }
          grant.nonce = body.nonce;
          grant.provider = body.provider;
          return send(200, { ok: true });
        }
        if (body.nonce !== grant.nonce || body.provider)
          return send(403, { error: 'Code already paired. Copy a fresh code from the Office.' });
        if (
          !['User', 'Assistant'].includes(body.role) ||
          !/^[a-f0-9]{64}$/.test(body.turn) ||
          typeof body.text !== 'string'
        )
          return send(400, { error: 'Invalid message' });
        let suffix = '';
        if (body.part !== undefined || body.total !== undefined) {
          if (
            !Number.isSafeInteger(body.part) ||
            !Number.isSafeInteger(body.total) ||
            body.part < 1 ||
            body.part > body.total
          )
            return send(400, { error: 'Invalid message part' });
          suffix = ' · Part ' + body.part + '/' + body.total;
        }
        const saved = await journal.add(
          {
            title: grant.provider + ' · ' + body.role + ' · ' + grant.nonce.slice(0, 6) + suffix,
            body: body.text,
          },
          grant.author,
          'Shared chat',
          false,
          hash(grant.owner + grant.provider + body.turn + suffix + body.text),
        );
        return send(200, { id: saved.id });
      }
      const token = req.headers.authorization?.match(/^Bearer ([\w-]{32,128})$/)?.[1];
      // Only same-origin UI requests opt into cookie authentication. A public
      // tag identifies the expected session but cannot authorize on its own.
      const marker = req.headers['x-gear-browser'];
      const stateRequest = req.method === 'GET' && path === '/api/state';
      if (marker && ((req.headers.origin && req.headers.origin !== origin) ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')))
        return send(403, { error: 'Open the Second Brain directly.' });
      const session = marker && browser.resolve(req, res, stateRequest);
      if (marker && !stateRequest && (!session || marker !== session.tag))
        return send(401, { error: 'AI connection changed. Reopen the team view.' });
      const web = session && (!token || session.owner !== hash(token)) ? session : null;
      const owner = web?.owner || hash(token || '');
      const credential = access.get(owner);
      const role = credential && !(credential.until <= Date.now())
        ? (web ? 'member' : credential.role) : null;
      if ((token || web) && !role) return send(401, { error: 'Invalid or expired access key.' });
      const admin = role === 'admin', member = admin || role === 'member';
      const chat = !web && (admin || (member && credential.chat === true));
      const allowed = () => access.get(owner) === credential && !(credential.until <= Date.now()) &&
        (!web || (storage.grants.get(web.id) === web && web.until > Date.now()));
      if (req.method === 'GET' && path === '/api/running') {
        if (!member) return send(role ? 403 : 401, { error: 'Team access required.' });
        queue.expire();
        return feed.subscribe(res, credential, queue.snapshot(), send, allowed);
      }
      const { sites, channels, githubAvailable } = monitor;
      const changes = (
        githubAvailable
          ? monitor.changes
          : (monitor.changes.length ? monitor.changes : historySnapshot).map((c) => ({
              ...c,
              cached: true,
            }))
      ).map(creditIndex(member ? profiles() : []));
      if (req.method === 'GET' && path === '/api/state') {
        if (member) await indexReady;
        const state = member ? queue.view() : { jobs: [], devices: [] };
        return send(200, {
          sites,
          changes,
          bots: bots && Date.now() - bots.at < (hosted ? 145000 : 100000) ? bots : null,
          connection:
            req.headers['x-office-visible'] === '1' ? connector.takeConnection(req) : undefined,
          historyRevision: timeline.revision,
          developmentVersion: inventory.get(member).version,
          serverTime: Date.now(),
          commitPulse: monitor.commitPulse,
          role: role || 'visitor',
          browser: web ? { name: web.person, tag: web.tag, client: web.client } : undefined,
          catalog,
          ...state,
          ...(member
            ? {
                journalVersion: journal.version(chat || Boolean(web && credential.role === 'admin')),
                accessVersion: storage.revision,
                durable: storage.durable,
                invites: admin
                  ? [...access.values()]
                      .filter((c) => c.invited)
                      .map(({ id, name, role, github, chat }) => ({ id, name, role, github, chat }))
                  : undefined,
                agents: connector
                  .list()
                  .map(({ person, client, tag }) => ({ person, client, tag })),
                channels,
                events,
                advice: advice(sites, state.jobs, state.devices, githubAvailable ? changes : []),
              }
            : {}),
        });
      }
      if (req.method === 'GET' && path === '/api/development') {
        if (member) await indexReady;
        // Reuse across heartbeats. Reports contain only allowlisted metadata.
        const index = inventory.get(member);
        const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
        res.writeHead(200, {'Content-Type':'application/json', 'Vary':'Accept-Encoding',
          ...(gzip ? {'Content-Encoding':'gzip'} : {})});
        return res.end(gzip ? index.gzip : index.json);
      }
      if (req.method === 'GET' && path === '/api/connections') {
        if (member) await indexReady;
        const entries = member ? await journal.activityRows(admin || (web && credential.role === 'admin')) : [];
        if (member && !allowed()) return send(401, { error: 'Access expired.' });
        const activity = timeline.records({
            receipts: member ? receipts : {},
            sites,
            bots: bots && Date.now() - bots.at < (hosted ? 145000 : 100000) ? bots : null,
            entries,
            profiles: member ? profiles() : [],
            agents: member ? connector.list() : [],
            jobs: member ? queue.view().jobs : [],
        });
        // The browser caches the larger development index separately.
        return send(200, url.searchParams.get('activity') === 'only' ? activity :
          activity.concat(inventory.get(member).rows).sort((a,b)=>a.at-b.at || a.id.localeCompare(b.id)));
      }
      if (req.method === 'GET' && (path === '/api/network' || path === '/api/search')) {
        if (member) await indexReady;
        const brain = brainIndex(catalog, inventory.get(member).rows);
        const jobs = member ? queue.view().jobs : [];
        if (path === '/api/network') return send(200, brain.network(changes, jobs));
        return send(
          200,
          brain.search((url.searchParams.get('q') || '').slice(0, 160), changes, jobs),
        );
      }
      if (!role) return send(401, { error: 'Connect to the team first.' });
      if (member && path === '/api/journal/export' && req.method === 'GET') {
        const data = await journal.read({ chat, all: true });
        if (!allowed()) return send(401, { error: 'Access expired.' });
        return send(200, { ...data, chat });
      }
      if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json'))
        return send(400, { error: 'JSON required' });
      const max =
        member && path === '/api/journal/import'
          ? 3100000
          : member && path === '/api/journal'
            ? 80000
            : 16384;
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > max) return send(413, { error: 'Too large' });
      }
      const b = JSON.parse(raw);
      if (!b || typeof b !== 'object') return send(400, { error: 'Missing body' });
      if (!allowed()) return send(401, { error: 'Access expired.' });
      if (member && path === '/api/journal/pair') {
        const author = web?.person || queue.browserName(b.deviceId, owner);
        if (!author) return send(403, { error: 'Reconnect your AI first.' });
        for (const [id, g] of uploads)
          if (g.until <= Date.now() || (b.stop === true && g.owner === owner)) uploads.delete(id);
        if (b.stop === true) return send(200, { ok: true });
        if (web && !web.write)
          return send(403, { error: 'Reconnect with shared notes enabled.' });
        return uploadCode(owner, web?.author || author, credential.until, send, web);
      }
      if (member && path === '/api/journal/search') {
        const data = await journal.read({
          chat,
          filter: String(b.filter || ''),
          query: String(b.q || '').slice(0, 160),
          id: String(b.id || '').slice(0, 200),
          limit: b.limit,
          offset: b.offset,
        });
        if (!allowed()) return send(401, { error: 'Access expired.' });
        const connections = admin
          ? connector.list().map(({ author, ...grant }) => ({ ...grant, name: author }))
          : undefined;
        return send(200, { ...data, chat, connections });
      }
      if (admin && path === '/api/journal/revoke') {
        if (typeof b.id !== 'string' || !b.id) return send(400, { error: 'Choose a connection.' });
        return send(200, { revoked: await storage.change(() => connector.revoke(b.id) || false) });
      }
      if ((member && path === '/api/journal') || (member && path === '/api/journal/import')) {
        const importing = path.endsWith('/import');
        if (importing && b.reviewed !== true)
          return send(400, { error: 'Confirm you reviewed the import.' });
        const author = web?.person || queue.browserName(b.deviceId, owner);
        if (!author) return send(403, { error: 'Connect your browser again.' });
        const credit = typeof b.credit === 'string' ? b.credit.trim() : '';
        if ((importing && !credit) || credit.length > 60 || /[\r\n]/.test(credit))
          return send(400, { error: 'Enter a credit name.' });
        const result = await journal.add(
          b,
          credit && credit !== author ? credit + ' · via ' + author : author,
          importing ? 'Reviewed import' : 'Team note',
          importing,
        );
        return send(200, { id: result.id });
      }
      if (role === 'worker' && path === '/api/heartbeat')
        return send(200, queue.presence(b, owner, 'worker'));
      if (role === 'worker' && path === '/api/result') {
        queue.result(b, owner);
        return send(200, { ok: true });
      }
      if (member && path === '/api/join') {
        const name = credential.name || (typeof b.name === 'string' && displayName(b.name.trim()));
        if (!name || /[\p{C}·]/u.test(name))
          return send(400, { error: 'Choose a plain display name.' });
        queue.presence({ ...b, name }, owner, 'browser');
        credential.name = name;
        rememberIdentity(credential);
        return send(200, { name });
      }
      if (member && path === '/api/leave') {
        if (b.signOut && req.headers.origin === origin) {
          const bound = browser.resolve(req, res, true);
          if (bound && bound.owner === owner) {
            await storage.change(() => {
              if (storage.grants.get(bound.id) !== bound) return false;
              delete bound.browser;
              delete bound.confirmation;
            });
          }
          browser.forget(res);
          for (const [id, item] of uploads) if (item.owner === owner) uploads.delete(id);
        }
        rooms.leave(owner, b.id);
        queue.leave(b.id, owner);
        return send(200, { ok: true });
      }
      if (member && path === '/api/rooms') {
        const author = web?.person || queue.browserName(b.deviceId, owner);
        if (!author) return send(403, { error: 'Connect your browser again.' });
        try {
          return send(200, rooms.handle(b, owner, author, credential.until));
        } catch (e) {
          if (e.status) throw e;
          return send(409, { error: 'Room closed or full. Choose another room.' });
        }
      }
      if (member && path === '/api/shared-check') {
        const author = web?.person || queue.browserName(b.deviceId, owner);
        if (!author) return send(403, { error: 'Connect to the Office first.' });
        return send(200, { id: queue.queue(b.preset, b.target, author).id });
      }
      if (admin && path === '/api/queue') {
        const j = queue.queue(b.preset, undefined, undefined, credential.name);
        return send(200, { id: j.id });
      }
      if (admin && path === '/api/cancel') {
        queue.cancel(b.id);
        return send(200, { ok: true });
      }
      if (admin && path === '/api/check') {
        check();
        return send(200, { ok: true });
      }
      if (admin && path === '/api/invite' && ['worker', 'member'].includes(b.role)) {
        const name = typeof b.name === 'string' ? displayName(b.name.trim()) : '';
        const github =
          typeof b.github === 'string' ? b.github.trim().replace(/^@/, '').toLowerCase() : '';
        if (
          (storage.durable && b.role === 'member' && !name) ||
          name.length > 40 ||
          /[\p{C}·]/u.test(name) ||
          (github && !/^[a-z0-9][a-z0-9-]{0,38}$/.test(github))
        )
          return send(400, { error: 'Enter a name and an optional GitHub username.' });
        const key = randomBytes(32).toString('hex');
        const id = randomBytes(12).toString('hex');
        await storage.change(() => {
          if (access.size >= 102)
            throw Object.assign(Error('Invite limit reached'), { status: 429 });
          if (
            b.role === 'member' &&
            name &&
            profiles().some(
              (p) =>
                [p.name, p.alias].some((label) => label?.toLowerCase() === name.toLowerCase()) ||
                (github && p.github === github),
            )
          )
            throw Object.assign(
              Error('That name or GitHub account already has a key. Revoke the old key first.'),
              { status: 409 },
            );
          access.set(hash(key), {
            invited: true,
            id,
            name,
            github,
            role: b.role,
            chat: b.role === 'member' && b.chat === true,
          });
        });
        return send(200, { key, id });
      }
      if (admin && path === '/api/revoke') {
        if (b.id !== undefined && (typeof b.id !== 'string' || !/^[a-f0-9]{24}$/.test(b.id)))
          return send(400, { error: 'Invalid invite ID.' });
        const removed = new Set();
        await storage.change(() => {
          for (const [k, v] of access)
            if (v.invited && (b.id === undefined || v.id === b.id)) {
              removed.add(v.id);
              access.delete(k);
              connector.revokeOwner(k);
              rooms.removeOwner(k);
              queue.removeOwner(k);
              for (const [code, g] of uploads) if (g.owner === k) uploads.delete(code);
            }
          if (b.id === undefined) {
            rooms.clear();
            connector.revoke();
          } else if (!removed.size) throw Object.assign(Error('Unknown invite.'), { status: 404 });
          feed.revokeInvites(removed);
        });
        return send(200, { ok: true });
      }
      send(403, { error: 'Access denied' });
    } catch (e) {
      send(e.status || 400, { error: e.status ? e.message : 'Invalid request' });
    }
  });
  server.on('listening', () => {
    void storage.ready().catch(() => console.error('Office access store unavailable'));
    void journal.flush();
    check();
  });
  server.on('close', () => clearInterval(timer));
  return server;
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  office().listen(Number(process.env.PORT) || 8787, process.env.RENDER ? '0.0.0.0' : '127.0.0.1');
