import { checkSite, checkCode } from './checks.mjs';
import { detectActivity } from './signals.mjs';

const targets = ['Main', 'Prototype'];
const feeds = {
  status: ['DISCORD_SITES_WEBHOOK', '1588051843085242378', 'GEAR-XR Status'],
  updates: ['DISCORD_RELEASE_WEBHOOK', '1588059615332143154', 'GEAR-XR Updates'],
};
const office = 'https://gear-xr-office.onrender.com/api/discord/catchup';
const auth = (key) => ({ Authorization: 'Bearer ' + key });

async function deliver(kind, env, request, message, ping) {
  const [variable, channel, username] = feeds[kind];
  const hook = env[variable];
  if (!/^https:\/\/discord\.com\/api\/(?:v10\/)?webhooks\/\d+\/[\w-]+$/.test(hook))
    throw Error('Missing destination');
  const options = {
    headers: { 'User-Agent': 'DiscordBot (https://github.com/venom1504/GEAR-XR, 1.0)' },
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
  };
  const info = await request(hook, options);
  if (!info.ok) throw Error('Invalid webhook');
  const dest = await info.json();
  if (dest.guild_id !== '1585597294575624275' || dest.channel_id !== channel)
    throw Error('Wrong destination');
  if (!message) return;
  const alert = kind === 'status' && ping === true;
  const response = await request(hook + '?wait=true', {
    ...options,
    method: 'POST',
    headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      content: (alert ? '@everyone\n' : '') + message.slice(0, 1900),
      flags: 4,
      allowed_mentions: { parse: alert ? ['everyone'] : [] },
    }),
  });
  if (!response.ok) throw Error('Discord rejected delivery');
  const ack = await response.json();
  if (!ack.id || ack.channel_id !== channel) throw Error('Missing receipt');
}

export async function tick(
  env,
  previous,
  enabled,
  request = fetch,
  now = Date.now(),
  activity = detectActivity,
) {
  const state = structuredClone(previous);
  const report = (state.report ??= {});
  async function monitor(kind, check, interval) {
    const group = (state[kind] ??= {});
    const old = report[kind];
    if (old?.running && now - old.checked < interval) return;
    // Verify channel ownership during setup and periodically, even without changes.
    let ok = true;
    if (!group.verified || now - group.verified >= 3600000) {
      try {
        await deliver(kind, env, request);
        group.verified = now;
      } catch {
        ok = false;
      }
    }
    if (ok) {
      const checks = await Promise.allSettled(
        targets.map(async (name) => {
          const result = await check(name, group[name] ?? {}, request);
          if (result.message && enabled)
            await deliver(kind, env, request, result.message, result.ping);
          // While disabled we only validate. Each alert gets its live baseline at cutover.
          if (enabled) group[name] = result.state;
        }),
      );
      ok = checks.every((r) => r.status === 'fulfilled');
    }
    report[kind] = { checked: now, running: ok };
  }
  async function journal() {
    const j = (state.discord ??= {});
    try {
      const archive = !j.archivedAt || now - j.archivedAt >= 3600000;
      const signals = await activity(request, env.DISCORD_JOURNAL_TOKEN, archive);
      if (enabled && (signals.active !== j.active || (archive && signals.archive !== j.archive))) {
        const reply = await request(office, {
          method: 'POST',
          headers: auth(env.SYNC_KEY),
          redirect: 'error',
          signal: AbortSignal.timeout(95000),
        });
        if (!reply.ok || (await reply.json()).archived !== true)
          throw Error('Archive not acknowledged');
        j.active = signals.active;
        if (archive) j.archive = signals.archive;
        j.savedAt = now;
      }
      if (archive && enabled) j.archivedAt = now;
      report.journal = { checked: now, running: true };
    } catch {
      report.journal = { checked: now, running: false };
    }
  }
  if (enabled && !state.live) {
    state.live = true;
    delete report.updates;
  }
  await Promise.all([
    monitor('status', checkSite, 0),
    monitor('updates', (name, prior, request) => checkCode(name, prior, request, true), 0),
    journal(),
  ]);
  state.at = now;
  return state;
}

export async function run(env, request = fetch, now = Date.now()) {
  if (!env.SYNC_KEY || !env.DISCORD_JOURNAL_TOKEN) return;
  const lease = now + 150000;
  const row = await env.DB.prepare(
    'UPDATE scheduler SET lease_until=? WHERE id=1 AND lease_until<=? RETURNING enabled,payload',
  )
    .bind(lease, now)
    .first();
  if (!row) return;
  const next = await tick(env, JSON.parse(row.payload), !!row.enabled, request, now);
  await env.DB.prepare('UPDATE scheduler SET payload=?, lease_until=0 WHERE id=1 AND lease_until=?')
    .bind(JSON.stringify(next), lease)
    .run();
}

export default {
  async scheduled(_event, env) {
    await run(env);
  },
  async fetch(req, env) {
    if (
      !(
        (req.method === 'GET' && new URL(req.url).pathname === '/status') ||
        (req.method === 'POST' && new URL(req.url).pathname === '/preflight')
      ) ||
      !env.SYNC_KEY ||
      req.headers.get('Authorization') !== 'Bearer ' + env.SYNC_KEY
    )
      return new Response(null, { status: 404 });
    const row = await env.DB.prepare('SELECT enabled,payload FROM scheduler WHERE id=1').first();
    if (req.method === 'POST') {
      // Read-only diagnostics while the Render instance still owns the feeds.
      if (row.enabled) return new Response(null, { status: 409 });
      const codes = {};
      const observe = async (url, options) => {
        if (options?.method && options.method !== 'GET') throw Error('Preflight only permits GET');
        const service =
          url === env.DISCORD_SITES_WEBHOOK
            ? 'statusHook'
            : url === env.DISCORD_RELEASE_WEBHOOK
              ? 'codeHook'
              : url.startsWith('https://discord.com/')
                ? 'channelMetadata'
                : url.startsWith('https://github.com/') || url.startsWith('https://api.github.com/')
                  ? 'github'
                  : 'sites';
        const bucket = (codes[service] ??= []);
        try {
          const response = await fetch(url, options);
          bucket.push(response.status);
          return response;
        } catch {
          bucket.push(0);
          throw Error('Request failed');
        }
      };
      const sample = await tick(env, {}, false, observe);
      return Response.json(
        { codes, report: sample.report },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    const state = JSON.parse(row.payload);
    return Response.json(
      {
        enabled: !!row.enabled,
        at: state.at,
        report: state.report,
        lastSync: state.discord?.savedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  },
};
