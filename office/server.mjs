import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createMonitor } from './monitor.mjs';
import { makeQueue } from './state.mjs';
import { brainIndex, advice } from './brain.mjs';

const files = new Map(
  ['index.html', 'style.css', 'app.js', 'network.js'].map((f) => ['/' + f, 'public/' + f]),
);
files.set('/', 'public/index.html');
const catalog = JSON.parse(readFileSync(new URL('catalog.json', import.meta.url), 'utf8'));
const brain = brainIndex(catalog);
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
    subscribe(res, credential, running, send) {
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
          if (credential.until <= Date.now() || res.destroyed || !res.write(data)) client.close();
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
    revokeInvites() {
      for (const client of clients) if (client.credential.until) client.close();
    },
  };
}

export function office(env = process.env, fetchImpl = fetch) {
  const events = [];
  const emit = (e) => {
    events.unshift({ ...e, at: Date.now() });
    events.splice(60);
  };
  const monitor = createMonitor({ emit, env, fetchImpl });
  const feed = runningFeed();
  const queue = makeQueue(catalog, emit, monitor.notify, Date.now, feed.publish);
  const access = new Map();
  for (const role of ['admin', 'worker']) {
    const key = env['GEAR_' + role.toUpperCase() + '_HASH'];
    if (!/^[0-9a-f]{64}$/.test(key) || access.has(key))
      throw Error('Configure unique office access hashes');
    access.set(key, { role });
  }
  let last = 0;
  const check = () => {
    if (Date.now() - last > 15000) {
      last = Date.now();
      monitor.check().catch(() => emit({ station: 'sites', text: 'Refresh failed' }));
    }
  };
  const timer = setInterval(() => {
    queue.expire();
    check();
  }, 90000);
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
      if (req.method === 'GET' && files.has(path)) {
        const f = files.get(path);
        const data = readFileSync(new URL(f, import.meta.url));
        res.writeHead(200, {
          'Content-Type':
            (f.endsWith('css') ? 'text/css' : f.endsWith('js') ? 'text/javascript' : 'text/html') +
            '; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
        return;
      }
      if (path === '/healthz') return send(200, { ok: true });
      const token = req.headers.authorization?.match(/^Bearer ([\w-]{32,128})$/)?.[1];
      const owner = hash(token || '');
      const credential = access.get(owner);
      const role =
        credential && (!credential.until || credential.until > Date.now()) ? credential.role : null;
      if (token && !role) return send(401, { error: 'Invalid or expired access key.' });
      const admin = role === 'admin',
        member = admin || role === 'member';
      if (req.method === 'GET' && path === '/api/running') {
        if (!member) return send(role ? 403 : 401, { error: 'Team access required.' });
        queue.expire();
        return feed.subscribe(res, credential, queue.snapshot(), send);
      }
      const { sites, channels, githubAvailable } = monitor;
      const changes = githubAvailable
        ? monitor.changes
        : (monitor.changes.length ? monitor.changes : historySnapshot).map((c) => ({
            ...c,
            cached: true,
          }));
      if (req.method === 'GET' && path === '/api/state') {
        const state = member ? queue.view() : { jobs: [], devices: [] };
        return send(200, {
          sites,
          changes,
          commitPulse: monitor.commitPulse,
          role: role || 'visitor',
          catalog,
          ...state,
          ...(member
            ? {
                channels,
                events,
                advice: advice(sites, state.jobs, state.devices, githubAvailable ? changes : []),
              }
            : {}),
        });
      }
      if (req.method === 'GET' && (path === '/api/network' || path === '/api/search')) {
        const jobs = member ? queue.view().jobs : [];
        if (path === '/api/network') return send(200, brain.network(changes, jobs));
        return send(
          200,
          brain.search((url.searchParams.get('q') || '').slice(0, 160), changes, jobs),
        );
      }
      if (!role) return send(401, { error: 'Connect to the team first.' });
      if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json'))
        return send(400, { error: 'JSON required' });
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 16384) return send(413, { error: 'Too large' });
      }
      const b = JSON.parse(raw);
      if (!b || typeof b !== 'object') return send(400, { error: 'Missing body' });
      if (role === 'worker' && path === '/api/heartbeat')
        return send(200, queue.presence(b, owner, 'worker'));
      if (role === 'worker' && path === '/api/result') {
        queue.result(b, owner);
        return send(200, { ok: true });
      }
      if (member && path === '/api/join') return send(200, queue.presence(b, owner, 'browser'));
      if (member && path === '/api/leave') {
        queue.leave(b.id, owner);
        return send(200, { ok: true });
      }
      if (admin && path === '/api/queue') {
        const j = queue.queue(b.preset);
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
        for (const [k, v] of access) if (v.until < Date.now()) access.delete(k);
        if (access.size > 100) return send(429, { error: 'Invite limit reached' });
        const key = randomBytes(32).toString('hex');
        access.set(hash(key), { role: b.role, until: Date.now() + 86400000 });
        return send(200, { key });
      }
      if (admin && path === '/api/revoke') {
        for (const [k, v] of access) if (v.until) access.delete(k);
        feed.revokeInvites();
        return send(200, { ok: true });
      }
      send(403, { error: 'Access denied' });
    } catch (e) {
      send(e.status || 400, { error: e.status ? e.message : 'Invalid request' });
    }
  });
  server.on('listening', check);
  server.on('close', () => clearInterval(timer));
  return server;
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  office().listen(Number(process.env.PORT) || 8787, process.env.RENDER ? '0.0.0.0' : '127.0.0.1');
