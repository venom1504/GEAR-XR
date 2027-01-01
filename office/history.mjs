import { creditIndex, notes, noteRecord } from './credits.mjs';
import { readFileSync } from 'node:fs';
const baseline = JSON.parse(readFileSync(new URL('project-history.json', import.meta.url), 'utf8'));
const catalog = baseline.catalog;
const catalogCommit = 'commit:' + baseline.catalog_sha;
const repo = 'https://github.com/venom1504/GEAR-XR';
const endpoint = 'https://api.github.com/repos/venom1504/GEAR-XR/';
const shaPattern = /^[a-f0-9]{40}$/;
const clean = (s) =>
  String(s ?? '')
    .replace(/\s*\[skip render\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
function commit(c) {
  const sha = c.sha;
  const files = c.files?.length
    ? '\n' +
      c.count +
      ' changed paths · ' +
      c.files.join(', ') +
      (c.count > c.files.length ? ' …' : '')
    : '';
  return {
    id: 'commit:' + sha,
    topic: 'release',
    at: +new Date(c.date),
    author: clean(c.author),
    login: clean(c.login) || undefined,
    source: 'GitHub · ' + c.branch,
    title: clean(c.title) || 'Untitled commit',
    text: [c.scope, sha.slice(0, 8)].filter(Boolean).join(' · ') + files,
    url: repo + '/commit/' + sha,
    scope: c.scope,
    branch: c.branch,
    paths: c.files || [],
  };
}
function push(row) {
  if (!shaPattern.test(row.sha) || !/^refs\/heads\//.test(row.ref) || !row.actor) return;
  const branch = clean(row.ref.slice(11));
  return {
    id: 'push:' + row.id,
    topic: 'release',
    at: Date.parse(row.at),
    author: clean(row.actor),
    source: 'GitHub push',
    title: 'Pushed ' + row.sha.slice(0, 8) + ' to ' + branch,
    text: 'Branch head recorded in the public event log.',
    parent: 'commit:' + row.sha,
    paths: [],
    url: repo + '/commit/' + row.sha,
  };
}
function workflow(run) {
  const status = run.conclusion || run.status;
  return {
    id: 'ci:' + run.id,
    topic: 'checks',
    title: clean(run.name) + ' #' + run.run_number + ' · ' + status,
    source: 'GitHub Actions',
    at: Date.parse(run.created_at),
    status,
    text: clean(run.head_branch) + ' · ' + run.head_sha.slice(0, 8),
    parent: 'commit:' + run.head_sha,
    url: repo + '/actions/runs/' + run.id,
  };
}

const categories = {
  'Render deployment': 'updatesBot',
  'ML bot': 'ml',
  'Cell ID bot': 'ids',
  'Website status': 'statusBot',
  Connections: 'team',
  'Local ML report': 'ml',
  'Local viewer test': 'ids',
  'Code updates': 'updatesBot',
  'AI connection': 'team',
  'Project brief': 'team',
  'Project history': 'team',
};
function fromJournal(r) {
  if (r.restricted) return;
  if (r.source === 'Codex save' && /^run:codex:[a-f0-9]{64}$/.test(r.id))
    return { id:r.id, at:r.at, topic:'codex', source:r.source, credit:r.author,
      title:'Codex message saved', text:'Restricted history · message contents hidden', status:'saved' };
  if (notes.has(r.source)) {
    const note = noteRecord(r);
    if (!note || !['Shared chat', 'AI handoff'].includes(r.source)) return note;
    // The Office stamps the author on save. Never derive routing from message
    // text, model-generated titles, a GitHub alias or a coincidental name.
    const match = r.author.match(/^(.+) · (ChatGPT|Claude) · ([\w-]+)$/);
    if (!match) return { ...note, title: r.source };
    const [, owner, provider, agent] = match;
    // Each segment of a long extension upload has its own journal ID. Only
    // the last completed segment represents a new message on the map.
    const part = r.source === 'Shared chat' && r.title.match(/ · Part (\d+)\/(\d+)(?: · \d+\/\d+)?$/);
    if (part && part[1] !== part[2]) return;
    return {
      ...note, agent, provider, credit: owner, author: owner,
      title: provider + (r.source === 'Shared chat' ? ' message saved' : ' note saved'),
      status: 'saved',
    };
  }
  const ai = r.source === 'AI connection' && r.body.match(/^Owner (.+)\nAgent ([\w-]+)$/);
  const topic =
    r.source === 'Discord'
      ? r.title.startsWith('Site status')
        ? 'statusBot'
        : 'updatesBot'
      : categories[r.source];
  if (!topic || !/^(run|project):/.test(r.id)) return;
  const preset = ['ML bot', 'Cell ID bot'].includes(r.source)
    ? r.body.match(/^Preset ([\w-]+)\n/)?.[1]
    : undefined;
  const requested = preset ? r.body.match(/\nRequested by ([^\n]+)/)?.[1] : undefined;
  const participant =
    r.source === 'Connections'
      ? r.title.match(/^(.+) (?:connected|disconnected)\b/)?.[1]
      : undefined;
  const revision =
    ['Code updates', 'Render deployment'].includes(r.source) &&
    r.body.match(/^Recorded commit ([a-f0-9]{40})\b/)?.[1];
  const status = r.body.match(/\nStatus ([^\n]+)/)?.[1];
  return {
    id: r.id,
    topic,
    at: r.at,
    title: r.title,
    text: r.body.slice(0, 1500),
    source: r.source,
    journal: true,
    participant,
    related:
      r.source === 'Local ML report' ? r.body.match(/\nRelated check ([\w-]+)/)?.[1] : undefined,
    parent: revision ? 'commit:' + revision : undefined,
    preset,
    status,
    author: requested || ai?.[1] || undefined,
    credit: requested || ai?.[1] || undefined,
    agent: ai?.[2] || undefined,
    attribution: requested ? 'Requested by' : ai ? 'Connected by' : undefined,
    worker: preset ? r.author : undefined,
  };
}
export function projectHistory(fetchImpl, currentCatalog = catalog, deployedSha) {
  const events = new Map();
  let revision = 0,
    next = 0;
  function save(item) {
    if (!item || !Number.isFinite(item.at)) return;
    const old = events.get(item.id);
    if (old?.login && !item.login) item.login = old.login;
    if (old && item.login && !old.login) {
      // Preserve the archived author and paths while adding the linked login.
      old.login = item.login;
      revision++;
    }
    if (
      old &&
      (old.topic === 'release'
        ? old.paths.length || !item.paths.length
        : old.status === item.status)
    )
      return;
    events.set(item.id, item);
    revision++;
  }
  baseline.pushes.forEach((r) => save(push(r)));
  baseline.commits.forEach((c) => save(commit(c)));
  baseline.runs.forEach((r) => save(workflow(r)));
  const added = events.get(catalogCommit);
  for (const p of catalog)
    if (added)
      save({
        id: 'preset:' + p.id,
        preset: p.id,
        topic: p.station,
        at: added.at,
        parent: added.id,
        title: p.title,
        text: p.description,
        source: 'Check added · definition only',
        url: repo + '/blob/' + added.id.slice(7) + '/office/catalog.json',
      });
  // Keep the original definition date for archived checks. For a check first
  // seen in a later build, report observation time instead of inventing an origin.
  for (const p of currentCatalog) {
    const id = 'preset:' + p.id;
    if (events.has(id)) continue;
    const sha = shaPattern.test(deployedSha) ? deployedSha : undefined;
    save({
      id,
      topic: p.station,
      preset: p.id,
      title: p.title,
      text: p.description,
      at: Date.now(),
      parent: sha ? 'commit:' + sha : undefined,
      source: 'Office catalog · observed in this build',
      url: repo + '/blob/' + (sha || 'gear-office') + '/office/catalog.json',
    });
  }
  async function get(path) {
    const response = await fetchImpl(endpoint + path, {
      headers: { 'user-agent': 'gear-xr-office' },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('History unavailable');
    }
    return response.json();
  }
  async function refresh(changes) {
    for (const row of changes || [])
      if (shaPattern.test(row.sha)) save(commit({ ...row, branch: 'main' }));
    if (Date.now() < next) return;
    next = Date.now() + 900000;
    // Page back to a known commit/run after downtime. Skip bad feeds independently.
    await Promise.allSettled(
      ['main', 'gear-office', 'New.readme', 'actions', 'events'].map(async (branch) => {
        if (branch === 'events') {
          const feed = await get('events?per_page=100');
          for (const e of feed)
            if (e.type === 'PushEvent' && e.public)
              save(
                push({
                  id: e.id,
                  actor: e.actor.login,
                  at: e.created_at,
                  ref: e.payload.ref,
                  sha: e.payload.head,
                }),
              );
          return;
        }
        const ci = branch === 'actions';
        for (let page = 1; page <= 8; page++) {
          const data = await get(
            (ci ? 'actions/runs?' : 'commits?sha=' + branch + '&') + 'per_page=100&page=' + page,
          );
          const rows = ci ? data.workflow_runs : data;
          if (!Array.isArray(rows)) return;
          let known = false;
          for (const row of rows) {
            if (ci) {
              if (!Number.isSafeInteger(row.id) || !shaPattern.test(row.head_sha)) continue;
              known ||= baseline.runs.some((r) => r.id === row.id);
              save(workflow(row));
            } else if (shaPattern.test(row.sha) && row.commit?.author) {
              known ||= baseline.commits.some((c) => c.sha === row.sha && c.branch === branch);
              const change = {
                sha: row.sha,
                branch,
                title: row.commit.message.split('\n')[0],
                date: row.commit.committer?.date || row.commit.author.date,
                author: row.commit.author.name || row.author?.login,
                login: row.author?.login,
              };
              save(commit(change));
              if (
                !known &&
                page === 1 &&
                rows.indexOf(row) < 4 &&
                !events.get('commit:' + row.sha)?.paths.length
              ) {
                const info = await get('commits/' + row.sha).catch(() => null);
                if (info?.sha === row.sha && Array.isArray(info.files)) {
                  const files = info.files
                    .map((f) => f.filename)
                    .filter((f) => typeof f === 'string');
                  const scope = ['Main', 'Prototype', 'Office']
                    .filter((_, i) =>
                      files.some((f) => f.startsWith(['dist/', 'protooype/', 'office/'][i])),
                    )
                    .join(' + ');
                  save(commit({ ...change, scope, files: files.slice(0, 6), count: files.length }));
                }
              }
            }
          }
          if (rows.length < 100 || known) return;
        }
      }),
    );
  }
  function records({ receipts = {}, sites = [], bots, entries = [], jobs = [], profiles = [], agents = [] } = {}) {
    const map = new Map(events);
    for (const r of entries) {
      const item = fromJournal(r);
      if (item) map.set(item.id, item);
      if (!r.restricted && /^git:[a-f0-9]{40}$/.test(r.id)) {
        const sha = r.id.slice(4);
        if (!map.has('commit:' + sha))
          map.set(
            'commit:' + sha,
            commit({ sha, branch: 'main', title: r.title, author: r.author, date: r.at }),
          );
      }
    }
    for (const j of jobs) {
      const id = 'run:' + j.id + ':' + j.status;
      if (!map.has(id))
        map.set(id, {
          id,
          topic: j.station,
          title: j.title + ' · ' + j.status,
          source: 'Office check',
          status: j.status,
          text: j.summary || j.preset,
          at: j.updatedAt,
          author: j.requestedBy,
          credit: j.requestedBy,
          attribution: 'Requested by',
          worker: j.worker,
          preset: j.preset,
        });
    }
    for (const s of sites)
      if (s.checkedAt) {
        const id = 'site:' + s.name;
        map.set(id, {
          id,
          topic: 'statusBot',
          source: 'Latest Office probe',
          title: s.name + ' · ' + s.status,
          text: s.detail,
          status: s.status,
          at: Date.parse(s.checkedAt),
          url: s.url,
        });
      }
    const labels = {status:'Site status', updates:'Code updates', journal:'Discord Journal'};
    for (const [key,label] of Object.entries(labels)) {
      const r = receipts[key];
      // Visitors already see the last save timestamp in /api/state. Never expose counts or content.
      const savedAt = r?.changed || (bots?.host === 'Cloudflare' && bots[key]?.changed);
      if (!savedAt) continue;
      const id = 'receipt:' + key + ':' + (r?.count ?? 'activity') + ':' + savedAt;
      map.set(id,{id,topic:key+'Bot',title:label + ' · journal updated',
        source:'Discord archive',status:'saved',at:savedAt,
        text:r ? 'Saved in the encrypted journal. Total saved since tracking began: ' + r.count : 'Saved in the encrypted journal.'});
    }
    if (bots)
      for (const key of Object.keys(labels)) {
        if (!bots[key]) continue;
        const id = 'process:' + key;
        map.set(id, {
          id,
          topic: key + 'Bot',
          source: bots.host === 'Render' ? 'Render bot check' : 'Latest companion report',
          title:
            labels[key] +
            (bots[key].running ? ' · running' : ' · stopped'),
          at: bots.at,
          status: bots[key].running ? 'running' : 'stopped',
          text: 'Discord monitor process state. Delivery is unconfirmed.',
        });
      }
    const historical = [];
    for (const r of entries) {
      if (r.restricted || r.source !== 'GitHub identity') continue;
      const identity = r.body?.match(/^GitHub @([a-z0-9-]+)(?:\nAlias (.+))?$/);
      if (identity)
        historical.push({ name: r.title, github: identity[1], alias: identity[2], at: r.at });
    }
    const latest = new Map();
    for (const profile of historical.sort((a, b) => a.at - b.at).concat(profiles))
      if (profile.github) latest.set(profile.github.toLowerCase(), profile);
    const credit = creditIndex(latest.values());
    const active = new Map(agents.map((g) => [g.tag, g]));
    // A restored grant can precede journal sync. Give it the same record ID.
    for (const g of agents) {
      const id = 'run:office:ai:' + g.tag;
      if (!map.has(id))
        map.set(id, {
          id,
          at: g.createdAt,
          topic: 'team',
          source: 'AI connection',
          title: g.client + ' connected',
          text: 'Authorized AI connection',
          author: g.person,
          credit: g.person,
          attribution: 'Connected by',
          agent: g.tag,
        });
    }
    return [...map.values()]
      .map((row) => {
        if (row.topic === 'release') return credit(row);
        if (
          row.source === 'Connections' &&
          row.participant &&
          !row.title.match(/ connected · (worker|compute enabled)$/)
        )
          return { ...row, credit: credit.member(row.participant) };
        if (row.provider) {
          const grant = active.get(row.agent);
          if (grant && grant.person === row.credit && grant.client === row.provider)
            row = { ...row, connectionId: 'run:office:ai:' + row.agent };
        }
        if (row.credit) row = { ...row, credit: credit.member(row.credit) };
        if (row.source === 'AI connection')
          return {
            ...row,
            authorized: active.has(row.agent),
            text:
              (active.has(row.agent)
                ? 'Authorized connection'
                : 'Historical connection · no current authorization') +
              (row.agent ? ' · ' + row.agent.slice(0, 4) : ' · owner unknown'),
          };
        return row;
      })
      .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  }
  return {
    refresh,
    records,
    get revision() {
      return revision;
    },
  };
}
