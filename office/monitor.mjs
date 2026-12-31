// Node 22, server only. Never send credentials or raw third-party responses to a client.
const repo = 'venom1504/GEAR-XR';
const commitsURL = 'https://api.github.com/repos/' + repo + '/commits?sha=main&per_page=12';
const paths = { Main: 'dist', Prototype: 'protooype/dist', Office: 'office' };
const labels = {
  sites: 'Website status',
  release: 'Changes',
  ml: 'ML validation',
  ids: 'Cell ID checks',
  team: 'Team',
};
const endpoint = /^https:\/\/discord\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+$/;
const redact = (value) =>
  value.replace(/https?:\/\/[^\s/]+\/api\/(?:v\d+\/)?webhooks\/\S+/gi, '[redacted]');
const words = (value, max) =>
  redact(String(value || ''))
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, max);

function commitRecord(row) {
  if (!/^[\da-f]{40}$/i.test(row?.sha) || !row.commit?.message) throw Error('Missing commit');
  const date = row.commit.author?.date || row.commit.committer?.date;
  if (!Number.isFinite(Date.parse(date))) throw Error('Missing date');
  return {
    title: words(row.commit.message.split('\n')[0], 180) || 'Untitled commit',
    author: words(row.author?.login || row.commit.author?.name, 64) || 'Unknown author',
    sha: row.sha,
    url: 'https://github.com/' + repo + '/commit/' + row.sha,
    date,
    scope: 'Repository',
  };
}

export function createMonitor({ emit = () => {}, env = process.env, fetchImpl = fetch } = {}) {
  const sites = [
    { name: 'Main', url: 'https://neuroatlas-xr.onrender.com/' },
    { name: 'Prototype', url: 'https://prototype-xr.onrender.com/' },
  ].map((s) => ({ ...s, status: 'unknown', latencyMs: null, checkedAt: null }));
  const changes = [];
  const hooks = new Map();
  const channels = {};
  for (const name of Object.keys(labels)) {
    const url = env['DISCORD_' + name.toUpperCase() + '_WEBHOOK']?.trim();
    if (url && endpoint.test(url)) hooks.set(name, url);
    channels[name] = hooks.has(name);
  }

  async function notify(station, text) {
    const url = hooks.get(station);
    if (!url || !text?.trim()) return false;
    try {
      // Block redirects, suppress link previews and disallow mentions even for untrusted commit titles.
      const response = await fetchImpl(url + '?wait=true', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: 'GEAR-XR · ' + labels[station],
          content: redact(text).slice(0, 1950),
          allowed_mentions: { parse: [] },
          flags: 4,
        }),
      });
      await response.body?.cancel();
      if (response.ok) return true;
    } catch {
      // A fetch exception can include its URL. Never log the original error.
    }
    emit({
      station,
      text: 'Discord delivery failed for ' + labels[station] + '. Check the webhook.',
    });
    return false;
  }

  const validators = new Map();
  async function probe(site) {
    const before = site.status;
    const initial = !site.checkedAt;
    const started = performance.now();
    let status = 'unknown',
      detail = 'Check unavailable',
      latencyMs = null;
    try {
      const etag = validators.get(site.url);
      const response = await fetchImpl(site.url, {
        redirect: 'error',
        headers: etag ? { 'if-none-match': etag } : { range: 'bytes=0-4095' },
        signal: AbortSignal.timeout(10000),
      });
      latencyMs = Math.round(performance.now() - started);
      detail = 'HTTP ' + response.status;
      if (response.status === 304 && etag) {
        status = 'up';
      } else if (response.ok) {
        const html = await response.text();
        status = /<title>\s*GEAR-XR\b/i.test(html) ? 'up' : 'down';
        if (status === 'up' && response.headers.get('etag'))
          validators.set(site.url, response.headers.get('etag'));
        else validators.delete(site.url);
        if (status === 'down') detail = 'Atlas page missing';
      } else {
        await response.body?.cancel();
        if (![403, 429].includes(response.status)) status = 'down';
      }
    } catch (error) {
      if (error?.name === 'TimeoutError') detail = 'Timed out';
    }
    Object.assign(site, { status, latencyMs, checkedAt: new Date().toISOString(), detail });
    if (initial || before !== status) {
      const text = site.name + ' · ' + status + ' · ' + detail + ' · ' + site.url;
      emit({ station: 'sites', text, initial });
      if (!initial || status !== 'up') await notify('sites', text);
    }
  }

  let nextGithub = 0;
  let contribution;
  // Only a new head observed after the initial live baseline can light GitHub.
  // The display cache never participates in this decision.
  const observedHeads = new Set();
  let unavailable = false;
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'gear-xr-office' };
  if (env.OFFICE_GITHUB_TOKEN) headers.authorization = 'Bearer ' + env.OFFICE_GITHUB_TOKEN;
  async function history(path) {
    const url = path ? commitsURL + '&path=' + encodeURIComponent(path) : commitsURL;
    const response = await fetchImpl(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if ([403, 429].includes(response.status)) {
        const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
        nextGithub = Math.max(nextGithub, reset || Date.now() + 600000);
      }
      throw Error('GitHub unavailable');
    }
    const data = await response.json();
    if (!Array.isArray(data)) throw Error('Missing history');
    return data;
  }

  async function refreshChanges() {
    if (Date.now() < nextGithub) return;
    nextGithub = Date.now() + 180000;
    let recent;
    try {
      recent = (await history()).map(commitRecord);
      if (!recent.length) throw Error('Empty history');
    } catch {
      if (!unavailable)
        emit({ station: 'release', text: 'GitHub unavailable. Recent changes may be stale.' });
      unavailable = true;
      return;
    }
    if (unavailable) emit({ station: 'release', text: 'GitHub available again.' });
    unavailable = false;
    if (recent[0].sha === changes[0]?.sha) return;
    // Lightweight path-filtered lists avoid downloading potentially huge patches.
    const matches = new Map(recent.map((row) => [row.sha, []]));
    for (const [scope, path] of Object.entries(paths)) {
      try {
        for (const row of await history(path)) matches.get(row.sha)?.push(scope);
      } catch {
        // No inference from commit titles if scope lookup fails.
        break;
      }
    }
    for (const row of recent) row.scope = matches.get(row.sha).join(' + ') || 'Repository';
    const previous = new Set(changes.map((row) => row.sha));
    const added = previous.size ? recent.filter((row) => !previous.has(row.sha)) : [];
    if (previous.size && !observedHeads.has(recent[0].sha)) {
      contribution = { sha: recent[0].sha, until: Date.now() + 5000 };
    }
    for (const row of recent) observedHeads.add(row.sha);
    while (observedHeads.size > 512) observedHeads.delete(observedHeads.values().next().value);
    changes.splice(0, changes.length, ...recent);
    if (!added.length) return; // Never replay an existing backlog on startup.
    for (const row of added.slice().reverse()) {
      emit({
        station: 'release',
        text: 'Commit · ' + row.scope + ' · ' + row.author + ' · ' + row.title,
      });
    }
    const lines = added
      .slice(0, 4)
      .map((row) => row.scope + ' · ' + row.author + ' · ' + row.title + '\n' + row.url);
    if (added.length > 4)
      lines.push('More commits at https://github.com/' + repo + '/commits/main/');
    await notify('release', 'New commits on main · Deployment unconfirmed\n' + lines.join('\n'));
  }

  let pending;
  function check() {
    pending ??= Promise.all([...sites.map(probe), refreshChanges()]).finally(() => {
      pending = null;
    });
    return pending;
  }
  return {
    sites,
    changes,
    channels,
    notify,
    check,
    get commitPulse() {
      if (unavailable || !contribution || contribution.sha !== changes[0]?.sha) return null;
      const remainingMs = contribution.until - Date.now();
      return remainingMs > 0 ? { sha: contribution.sha, remainingMs } : null;
    },
    get githubAvailable() {
      return changes.length > 0 && !unavailable;
    },
  };
}

// Keep the patch preview bounded even for atlas data rebuilds. The immutable
// commit remains the full source of record, including omitted binary assets.
export function codeMirror(journal, fetchImpl, now = Date.now) {
  const retry = new Map();
  let next = 0;
  return async (rows) => {
    if (now() < next) return;
    const row = rows.find(
      (r) =>
        !(retry.get(r.sha) > now()) &&
        !r.cached &&
        /^[a-f0-9]{40}$/i.test(r.sha) &&
        !journal.hasCode(r.sha),
    );
    if (!row) return;
    next = now() + 90000;
    for (const [sha, after] of retry) if (after <= now()) retry.delete(sha);
    retry.set(row.sha, now() + 1800000);
    try {
      const response = await fetchImpl(
        'https://github.com/' + repo + '/commit/' + row.sha + '.diff',
        {
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        },
      );
      if (
        !response.ok ||
        !response.body ||
        !response.headers.get('content-type')?.startsWith('text/plain')
      )
        return;
      const decoder = new TextDecoder();
      let patch = '',
        truncated = false;
      for await (const chunk of response.body) {
        patch += decoder.decode(chunk, { stream: true });
        if (patch.length > 48000) {
          truncated = true;
          break;
        }
      }
      patch += decoder.decode();
      if (!patch.startsWith('diff --git ')) return;
      journal.code(row, patch.slice(0, 48000), truncated);
    } catch {
      /* Retry on a later check without blocking the status feed. */
    }
  };
}
