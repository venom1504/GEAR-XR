// Fixed public targets mirror ../monitor.mjs. The prototype directory is spelled this way in Git.
const repo = 'venom1504/GEAR-XR';
function target(name) {
  if (name === 'Main') return { url: 'https://neuroatlas-xr.onrender.com/', path: 'dist' };
  if (name === 'Prototype')
    return { url: 'https://prototype-xr.onrender.com/', path: 'protooype/dist' };
  throw Error('Unknown website');
}

// Some origins ignore Range. Stop reading at the limit even for a chunked response.
async function prefix(response, bytes, requireComplete = false) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  try {
    while (bytes > 0 || requireComplete) {
      const { done, value } = await reader.read();
      if (done) break;
      if (requireComplete && value.byteLength > bytes) throw Error('Response too large');
      text += decoder.decode(value.subarray(0, bytes), { stream: true });
      bytes -= value.byteLength;
    }
    return text + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function get(url, headers, fetchImpl, read) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: controller.signal,
    });
    if (response.redirected || !response.ok) {
      await response.body?.cancel();
      if (response.redirected) throw Error('Unexpected redirect');
    }
    return await read(response);
  } finally {
    clearTimeout(timer);
  }
}

export async function checkSite(name, state = {}, fetchImpl = fetch) {
  const { url } = target(name);
  const result = await get(url, { range: 'bytes=0-4095' }, fetchImpl, async (response) => {
    if ([401, 403, 408, 429].includes(response.status)) return 'unknown';
    if (!response.ok) return 'offline';
    return /<title>\s*GEAR-XR\b/i.test(await prefix(response, 4096)) ? 'online' : 'offline';
  }).catch(() => 'unknown');

  const bad = result === 'offline' ? Math.min(2, (state.bad || 0) + 1) : 0;
  const unknown = result === 'unknown' ? Math.min(2, (state.unknown || 0) + 1) : 0;
  const health = result === 'online' || bad === 2 || unknown === 2 ? result : state.health;
  // An inconclusive check during an outage must not re-arm an everyone alert.
  const outage = health === 'offline' || (health === 'unknown' && !!state.outage);
  const next = { bad, unknown, outage };
  if (health) next.health = health;
  if (health === state.health || (!state.health && health === 'online')) return { state: next };
  const label = health === 'unknown' ? 'status unknown (two inconclusive checks)' : health;
  const update = { state: next, message: name + ' · ' + label + ' · ' + url };
  if (health === 'offline' && !state.outage) update.ping = true;
  return update;
}

const sha = (value) => typeof value === 'string' && /^[a-f0-9]{40}$/i.test(value);

function plain(value, length) {
  if (typeof value !== 'string') return '';
  return value
    .split(/[\r\n]/, 1)[0]
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(
      /https?:\/\/\S+|(?:rnd_|gh[pousr]_|github_pat_|sk-)[\w-]+|(?:password|token|secret|key)\s*[=:]\s*\S+/gi,
      '[redacted]',
    )
    .replaceAll('@', '＠')
    .replace(/[<>\x60*_~|\\[\]]/g, '')
    .trim()
    .slice(0, length);
}

// The official per-directory feed avoids the shared unauthenticated API quota.
// Only consume the fixed GitHub feed shape and build every link from a validated SHA.
function xmlText(text) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return text.trim().replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-f]{1,6});/gi, (_, ref) => {
    if (ref[0] !== '#') return entities[ref] || '';
    const n = Number(ref.slice(1).replace(/^x/i, '0x'));
    return n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

async function readFeed(path, fetchImpl) {
  const url = 'https://github.com/' + repo + '/commits/main/' + path + '.atom';
  return get(
    url,
    { accept: 'application/atom+xml', 'user-agent': 'gear-xr-office' },
    fetchImpl,
    async (response) => {
      if (!response.ok || !response.headers.get('content-type')?.startsWith('application/atom+xml'))
        throw Error('GitHub history unavailable');
      const xml = await prefix(response, 256 * 1024, true);
      if (!xml.trimEnd().endsWith('</feed>')) throw Error('Invalid GitHub history');
      return xml
        .split('<entry>')
        .slice(1, 6)
        .map((block) => {
          const entry = block.split('</entry>')[0];
          const id = entry.match(
            /<id>tag:github\.com,2008:Grit::Commit\/([a-f0-9]{40})<\/id>/,
          )?.[1];
          const title = entry.match(/<title>([^<]*)<\/title>/)?.[1];
          const author = entry.match(/<author>\s*<name>([^<]*)<\/name>/)?.[1];
          if (!id || !title || !block.includes('</entry>')) throw Error('Invalid GitHub history');
          return {
            sha: id,
            commit: { message: xmlText(title), author: { name: xmlText(author || '') } },
          };
        });
    },
  );
}

export async function checkCode(name, state = {}, fetchImpl = fetch, useFeed = false) {
  const { path } = target(name);
  const url =
    'https://api.github.com/repos/' +
    repo +
    '/commits?path=' +
    encodeURIComponent(path) +
    '&sha=main&per_page=5';
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'gear-xr-office' };
  const rows = useFeed
    ? await readFeed(path, fetchImpl)
    : await get(url, headers, fetchImpl, async (response) => {
        if (!response.ok) throw Error();
        return JSON.parse(await prefix(response, 128 * 1024, true));
      }).catch(() => {
        throw Error('GitHub history unavailable');
      });
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 5 ||
    !rows.every((row) => sha(row?.sha) && typeof row.commit?.message === 'string')
  )
    throw Error('Invalid GitHub history');

  const head = rows[0].sha;
  const next = { head };
  if (!sha(state.head) || state.head === head) return { state: next };
  const end = rows.findIndex((row) => row.sha === state.head);
  // Ask for public author names only on a change, never an email address.
  // A rate-limited API cannot delay or advance the feed cursor.
  if (useFeed && rows.slice(0, end < 0 ? 1 : end).some((row) => !row.commit.author.name)) {
    try {
      const names = await get(url, headers, fetchImpl, async (response) =>
        response.ok ? JSON.parse(await prefix(response, 128 * 1024, true)) : [],
      );
      if (Array.isArray(names))
        for (const row of rows) {
          const match = names.find((r) => r?.sha === row.sha);
          if (match && !row.commit.author.name)
            row.commit.author.name = match.author?.login || match.commit?.author?.name || '';
        }
    } catch {}
  }
  // On a large push or a rewritten branch, avoid replaying an unknown amount of old history.
  const changes = rows.slice(0, end < 0 ? 1 : end).map((row) => {
    const title = plain(row.commit.message, 140) || 'Untitled commit';
    const author = plain(row.author?.login || row.commit.author?.name, 48) || 'Unknown author';
    return title + ' — ' + author + ' · https://github.com/' + repo + '/commit/' + row.sha;
  });
  if (end < 0)
    changes.push(
      'Compare revisions · https://github.com/' + repo + '/compare/' + state.head + '...' + head,
    );
  return {
    state: next,
    message: name + ' · GitHub change, deployment unconfirmed\n' + changes.join('\n'),
  };
}
