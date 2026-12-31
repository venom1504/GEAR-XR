// This scheduler needs only Discord's channel and public thread metadata.
// Keep these IDs aligned with the Office reader in ../office-bots.mjs.
const guild = '1585597294575624275';
const channels = new Set([
  '1585597295829979238',
  '1585598684111048714',
  '1588051843085242378',
  '1588059615332143154',
]);
const snowflake = (value) => typeof value === 'string' && /^[1-9]\d{14,19}$/.test(value);

function record(latest, channel) {
  const id = channel.id;
  const message = channel.last_message_id;
  if (!snowflake(id) || (message !== null && !snowflake(message)))
    throw Error('Invalid Discord activity metadata');
  // Empty threads, repeated rows and changes to names or timestamps are not new messages.
  if (message && BigInt(message) > BigInt(latest.get(id) || 0)) latest.set(id, message);
}

function publicThreads(latest, page, parent) {
  if (!Array.isArray(page?.threads)) throw Error('Missing Discord thread list');
  for (const thread of page.threads) {
    if (
      thread?.guild_id === guild &&
      (thread.type === 10 || thread.type === 11) &&
      channels.has(thread.parent_id) &&
      (!parent || thread.parent_id === parent)
    )
      record(latest, thread);
  }
}

async function digest(latest) {
  const rows = Array.from(latest, ([id, message]) => id + ':' + message).sort();
  const bytes = new TextEncoder().encode(rows.join('\n'));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

export async function detectActivity(fetchImpl, token, archived = false) {
  if (typeof token !== 'string' || !/^[\w.-]+$/.test(token)) throw Error('Invalid Discord token');
  async function get(path) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetchImpl('https://discord.com/api/v10' + path, {
        method: 'GET',
        headers: {
          Authorization: 'Bot ' + token,
          'User-Agent': 'DiscordBot (https://github.com/venom1504/GEAR-XR, 1.0)',
        },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok || response.redirected) {
        await response.body?.cancel();
        throw Error();
      }
      return await response.json();
    } catch {
      // Provider error bodies and request exceptions can contain private data.
      throw Error('Discord metadata unavailable');
    } finally {
      clearTimeout(timeout);
    }
  }

  const list = await get('/guilds/' + guild + '/channels');
  if (!Array.isArray(list)) throw Error('Missing Discord channel list');
  const active = new Map();
  const found = new Set();
  for (const channel of list) {
    if (
      channel?.guild_id === guild &&
      channels.has(channel.id) &&
      (channel.type === 0 || channel.type === 5)
    ) {
      found.add(channel.id);
      record(active, channel);
    }
  }
  // A permission loss must never replace a good baseline with a partial one.
  if (found.size !== channels.size) throw Error('Missing required Discord channels');
  publicThreads(active, await get('/guilds/' + guild + '/threads/active'));
  const archive = new Map();
  if (archived)
    for (const id of channels) {
      const page = await get('/channels/' + id + '/threads/archived/public?limit=100');
      publicThreads(archive, page, id);
    }
  return { active: await digest(active), archive: archived ? await digest(archive) : null };
}
