// Discord read-only client. Never persist or display the token.
import { setTimeout as sleep } from 'node:timers/promises';
import { check } from './journal.mjs';
import { createHash } from 'node:crypto';

const snowflake = (s) => typeof s === 'string' && /^[1-9]\d{14,19}$/.test(s);
const textTypes = [0, 5],
  forumTypes = [15, 16];
const publicThread = (c) => [10, 11].includes(c.type);
export function api(token, request = fetch, delay = sleep) {
  if (!/^[\w.-]{30,200}$/.test(token)) throw Error('Invalid bot token format');
  let next = 0;
  return async (path) => {
    if (!path.startsWith('/') || path.startsWith('//')) throw Error('Invalid route');
    for (let attempt = 0; attempt < 5; attempt++) {
      await delay(Math.max(0, next - Date.now()));
      const res = await request('https://discord.com/api/v10' + path, {
        redirect: 'error',
        headers: {
          Authorization: 'Bot ' + token,
          'User-Agent': 'DiscordBot (https://github.com/venom1504/GEAR-XR, 1.0)',
        },
        signal: AbortSignal.timeout(30000),
      });
      next = Date.now() + 250;
      if (res.status === 429) {
        const seconds = Number((await res.json()).retry_after);
        await delay(Math.ceil((Number.isFinite(seconds) ? Math.max(1, seconds) : 10) * 1000));
        continue;
      }
      if (!res.ok) throw Object.assign(Error('Discord HTTP ' + res.status), { status: res.status });
      if (res.headers.get('x-ratelimit-remaining') === '0')
        next += Math.ceil(Number(res.headers.get('x-ratelimit-reset-after') || 1) * 1000);
      return res.json();
    }
    throw Error('Rate limit');
  };
}
export async function inventory(get, guild) {
  if (!snowflake(guild)) throw Error('Invalid server ID');
  const app = await get('/oauth2/applications/@me');
  if (!(app.flags & ((1 << 18) | (1 << 19))))
    throw Error('Enable Message Content Intent in Discord');
  const server = await get('/guilds/' + guild);
  if (server.id !== guild) throw Error('Unexpected server');
  const channels = (await get('/guilds/' + guild + '/channels')).filter(
    (c) =>
      snowflake(c.id) && c.guild_id === guild && [...textTypes, ...forumTypes].includes(c.type),
  );
  return { server, channels };
}
export function select(channels, selection) {
  const ids = selection === 'ALL' ? channels.map((c) => c.id) : selection.split(/[,\s]+/);
  if (!ids.length || ids.some((id) => !channels.some((c) => c.id === id)))
    throw Error('Choose listed channels only');
  return [...new Set(ids)];
}
const clean = (s) =>
  String(s || '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim();
const monitors = new Map([
  ['1588051843085242378', ['status','GEAR-XR Status']],
  ['1588059615332143154', ['updates','GEAR-XR Updates']],
]);
export function monitor(c) {
  return c.guild_id === '1585597294575624275' && monitors.get(c.id);
}
export function entry(m, c) {
  const channel = monitor(c);
  const automated = m.author?.bot || m.webhook_id;
  const accepted = channel && m.author?.bot && snowflake(m.webhook_id) &&
    m.author.id === m.webhook_id && m.author.username === channel[1];
  if (
    !snowflake(c.guild_id) ||
    !snowflake(c.id) ||
    !snowflake(m.id) ||
    m.channel_id !== c.id ||
    (m.guild_id && m.guild_id !== c.guild_id) ||
    (!textTypes.includes(c.type) && !publicThread(c)) ||
    ![0, 19].includes(m.type) ||
    (automated && !accepted) ||
    m.author?.system ||
    !snowflake(m.author?.id) ||

    typeof m.content !== 'string' ||
    !m.content.trim()
  )
    return null;
  const at = Date.parse(m.timestamp);
  if (!Number.isFinite(at)) return null;
  const link = 'https://discord.com/channels/' + c.guild_id + '/' + c.id + '/';
  const ref = m.message_reference;
  const reply =
    ref?.channel_id === c.id && snowflake(ref.message_id)
      ? '\nReply to ' + link + ref.message_id
      : '';
  const title = 'Discord · #' + clean(c.name).slice(0, 95);
  const author = clean(m.author.username).slice(0, 45) + ' (' + m.author.id + ')';
  const body = m.content.trim() + '\n\n' + link + m.id + reply;
  // Drop entire messages with likely secrets, including credentials inside quoted replies.
  if (
    /(?:\b[\w-]{22,30}\.[\w-]{6}\.[\w-]{25,}|\bmfa\.[\w-]{20,}|\b(?:token|secret|pin|passcode)\s*[:=]\s*\S+|\b(?:gx_|rnd_|sk-|ghp_)[\w-]{12,}|https?:\/\/[^\s]+\/webhooks\/|\b[\w-]{43}\b)/i.test(
      [title, author, body].join('\n'),
    )
  )
    return null;
  try {
    return {
      id:
        'note:' +
        createHash('sha256')
          .update('discord/' + c.guild_id + '/' + c.id + '/' + m.id)
          .digest('hex') +
        ':0',
      source: 'Discord',
      at,
      title: check(title, 120),
      body: check(body, 12000),
      author: check(author, 100),
    };
  } catch {
    return null;
  }
}
export async function history(get, c, cursor, save) {
  // Walk backwards from newest. Only advance after the entire gap is committed.
  let before = '',
    latest = BigInt(cursor || 0),
    added = 0,
    skipped = 0;
  for (;;) {
    const page = await get(
      '/channels/' + c.id + '/messages?limit=100' + (before ? '&before=' + before : ''),
    );
    if (!Array.isArray(page) || page.some((m) => !snowflake(m.id) || m.channel_id !== c.id))
      throw Error('Unexpected history');
    if (!page.length) break;
    const rows = [];
    let oldest = BigInt(page[0].id);
    for (const m of page) {
      const n = BigInt(m.id);
      if (n < oldest) oldest = n;
      if (n <= BigInt(cursor || 0)) continue;
      if (n > latest) latest = n;
      const row = entry(m, c);
      if (row) rows.push(row);
      else skipped++;
    }
    if (before && oldest >= BigInt(before)) throw Error('Repeated page');
    if (rows.length) added += await save(rows);
    if (page.length < 100 || oldest <= BigInt(cursor || 0)) break;
    before = String(oldest);
  }
  return { latest: String(latest), added, skipped };
}
export async function scan({ get, guild, ids, cursors, save, checkpoint, archived = true }) {
  const { channels } = await inventory(get, guild);
  const selected = channels.filter((c) => ids.includes(c.id));
  const parents = new Set(selected.map((c) => c.id));
  const targets = new Map(selected.filter((c) => textTypes.includes(c.type)).map((c) => [c.id, c]));
  const result = { added: 0, skipped: 0, denied: ids.length - selected.length, checked: 0 };
  function threads(list) {
    for (const c of list)
      if (c.guild_id === guild && snowflake(c.id) && publicThread(c) && parents.has(c.parent_id))
        targets.set(c.id, c);
  }
  async function permitted(fn) {
    try {
      await fn();
    } catch (e) {
      if (![403, 404].includes(e.status)) throw e;
      result.denied++;
    }
  }
  await permitted(async () => threads((await get('/guilds/' + guild + '/threads/active')).threads));
  if (archived)
    for (const c of selected)
      await permitted(async () => {
        let before = '';
        for (;;) {
          const page = await get(
            '/channels/' +
              c.id +
              '/threads/archived/public?limit=100' +
              (before ? '&before=' + encodeURIComponent(before) : ''),
          );
          threads(page.threads);
          if (!page.has_more) break;
          const stamp = page.threads.at(-1)?.thread_metadata?.archive_timestamp;
          if (!stamp || stamp === before) throw Error('Invalid thread page');
          before = stamp;
        }
      });
  for (const c of targets.values())
    await permitted(async () => {
      // Older readers checkpointed webhooks as skipped. Rescan just these channels once.
      const key = monitor(c) ? 'monitors-v1:' + c.id : c.id;
      const r = await history(get, c, cursors[key], save);
      result.checked++;
      result.added += r.added;
      result.skipped += r.skipped;
      if (cursors[key] !== r.latest) {
        await checkpoint({ ...cursors, [key]: r.latest });
        cursors[key] = r.latest;
      }
    });
  return result;
}
