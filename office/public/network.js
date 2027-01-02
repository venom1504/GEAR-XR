import { atlas } from './cortical-surface.js';

const discord = '#97b7c7', team = '#e6f5ff';
export const contributionColors = { commit: atlas.sky, push: '#8fb9d9' };

// Coordinates are layout choices. Every vertex and edge must be backed by a record.
export const groups = {
  release: ['GitHub', -0.62, -0.67, '#96aebc'],
  checks: ['Research viewer checks', 0.6, 0.67, atlas.sky],
  tests: ['Automated tests', 0.74, -0.36, '#c4d3da'],
  files: ['Project files', -0.75, -0.36, atlas.cortex],
  ml: ['Benchmark reports', 0.62, -0.67, '#a2c5d4'],
  ids: ['Viewer test logs', -0.6, 0.67, '#bbd7de'],
  journalBot: ['Discord Journal', -0.36, 0.84, discord],
  statusBot: ['Site status', -0.75, 0, discord],
  updatesBot: ['Code updates', 0.75, 0, discord],
  codex: ['Codex', -0.32, 0.52, team],
  team: ['Office', 0, -0.88, team],
  people: ['People', 0, 0.88, team],
};
export function projectGraph(rows) {
  const nodes = new Map(),
    topics = new Map(),
    links = [],
    files = new Map(),
    runs = new Map(),
    previousEvents = new Map(),
    people = new Map();
  const core = { id: 'brain', title: 'Second Brain', core: true };
  nodes.set(core.id, core);
  // Author labels can predate a join. Only a team event creates a person.
  const agents = new Map(), codexOwners = new Set();
  for (const row of rows) {
    const ai = row.source === 'AI connection' && row.agent;
    if (ai) agents.set(row.agent, row.id);
    const browser =
      row.source === 'Connections' && row.title === row.participant + ' connected · browser';
    const name = row.source === 'Codex save' ? row.credit : ai ? row.credit : browser ? row.credit || row.participant : undefined;
    if (!name || people.has(name)) continue;
    const person = {
      id: 'person:' + name,
      title: name,
      topic: 'people',
      items: [],
      person: true,
      commits: 0,
      pushes: 0,
    };
    people.set(name, person);
    nodes.set(person.id, person);
  }
  function topic(id) {
    if (!topics.has(id)) {
      const [title, x, y, color] = groups[id];
      const group = { id, title, x, y, color, items: [], hub: true };
      topics.set(id, group);
      nodes.set(id, group);
    }
    return topics.get(id);
  }
  const touched = new Map();
  for (const item of rows) {
    nodes.set(item.id, { id: item.id, item, topic: item.topic, links: [] });
    if (item.id.startsWith('commit:')) {
      for (const path of item.paths || []) {
        if (item.branch === (path.startsWith('office/') ? 'gear-office' : 'main'))
          touched.set(path,item.id);
      }
    }
  }
  for (const item of rows) {
    const a = nodes.get(item.id);
    function connect(b, reason) {
      if (!b || b === a) return;
      if (b.hub) b.items.push(item);
      const edge = { a, b, item, reason, id: JSON.stringify([a.id, b.id]) };
      a.links.push(edge);
      links.push(edge);
    }
    // Check definitions are their own named vertices. Runs link directly to
    // the relevant definition. Unmatched archived reports retain their source.
    const definition = nodes.get('preset:' + (item.preset || item.related));
    if (!definition || !['ml', 'ids'].includes(item.topic))
      connect(topic(item.topic), groups[item.topic][0] + ' · ' + item.source);
    if (item.fileId) connect(nodes.get(item.fileId),
      (item.topic === 'tests' ? 'Defined in ' : 'Published file · ') + item.path);
    if (item.id.startsWith('file:')) {
      const change = nodes.get(touched.get(item.path));
      if (change) connect(change, 'Changed this file · ' + change.item.title);
    }
    if (item.topic === 'files' && item.bots)
      for (const id of item.bots) {
        const bot = nodes.get('preset:' + id);
        if (bot) connect(bot, 'Used by ' + bot.item.title);
      }
    if (item.source === 'Discord archive' && item.topic !== 'journalBot')
      connect(topic('journalBot'), 'Saved to the Second Brain');
    if (item.parent) {
      const parent = nodes.get(item.parent);
      if (parent)
        connect(
          parent,
          (item.topic === 'checks'
            ? 'Checked '
            : item.preset
              ? 'Included in '
              : 'Recorded revision ') +
            item.parent.slice(7, 15) +
            ' · ' +
            parent.item.title,
        );
    }
    if (item.preset && !item.id.startsWith('preset:'))
      connect(
        nodes.get('preset:' + item.preset),
        'Check · ' + (definition?.item.title || item.preset),
      );
    if (item.id.startsWith('run:') && item.preset) {
      const key = item.id.slice(0, item.id.lastIndexOf(':'));
      connect(runs.get(key), 'Previous stage of this run · ' + runs.get(key)?.item.status);
      runs.set(key, a);
    }
    if (item.related)
      connect(
        nodes.get('preset:' + item.related),
        'Related check · ' + nodes.get('preset:' + item.related)?.item.title,
      );
    const service = item.title.split(' · ')[0];
    if (['Website status', 'Latest Office probe', 'Render deployment'].includes(item.source)) {
      const key = item.topic + ':' + service;
      const last = previousEvents.get(key);
      if (last) connect(last, 'Previous record for ' + service + ' · ' + last.item.title);
      previousEvents.set(key, a);
    }
    if (item.provider && item.agent) {
      const agent = nodes.get(agents.get(item.agent));
      if (agent?.item.credit === item.credit && agent.item.title === item.provider + ' connected')
        connect(agent, item.provider + ' · ' + item.credit);
    }
    const name =
      item.source === 'Connections'
        ? / connected · (worker|compute enabled)$/.test(item.title)
          ? undefined
          : item.credit || item.participant
        : item.topic === 'release' && !item.linkedCredit
          ? undefined
          : item.credit;
    const person = people.get(name);
    if (person) {
      person.items.push(item);
      if (item.source === 'AI connection' && item.authorized) {
        // This is the real person-to-provider arm. Its continuation goes
        // directly to the brain, independently of the person's Git activity.
        a.owner = person;
        links.push({a:person, b:a, item, relay:true, id:JSON.stringify([person.id,a.id]),
          reason:name + ' → ' + item.title.replace(/ connected$/, '') + ' → Second Brain'});
        continue;
      }
      if (item.source === 'Codex save') {
        if (!codexOwners.has(person.id)) {
          codexOwners.add(person.id);
          const b = topic('codex');
          links.push({a:person, b, item, relay:true, id:JSON.stringify([person.id,b.id]),
            reason:name + ' → Codex → Second Brain'});
        }
        continue;
      }
      if (item.id.startsWith('commit:')) person.commits++;
      if (item.id.startsWith('push:')) person.pushes++;
      connect(
        person,
        item.attribution ? item.attribution + ' ' + name : name + ' · Office presence',
      );
    }
    if (item.id.startsWith('commit:')) {
      if (/Main|Prototype/.test(item.scope))
        connect(topic('updatesBot'), item.scope + ' · files changed in GitHub');
      const prior = new Set();
      for (const path of item.paths || []) {
        const previous = files.get(path);
        if (previous && !prior.has(previous) && prior.size < 2) {
          connect(
            previous,
            'Also changed ' + path + ' · ' + previous.id.slice(7, 15) + ' ' + previous.item.title,
          );
          prior.add(previous);
        }
        files.set(path, a);
      }
    }
  }
  for (const e of links) if (e.b.item) e.b.links.push(e);
  for (const node of nodes.values()) if (node.items) node.items.reverse();
  // The shared segments represent paths to the index, never new events.
  // Each item either has a source, is a definition, or points to a definition.
  const routes = new Map();
  for (const a of nodes.values()) {
    if (!a.person && !a.hub && !a.owner && !a.id.startsWith('preset:')) continue;
    const route = {
      a,
      b: core,
      trunk: true,
      id: JSON.stringify([a.id, core.id]),
      reason: (a.title || a.item.title) + ' → Second Brain',
    };
    routes.set(a.id, route);
    links.push(route);
  }
  return { nodes, topics, links, core, people, routes };
}
// Keep the original contribution edges. Hover only changes their emphasis.
export function contributionLines(
  person,
  { commit = contributionColors.commit, push = contributionColors.push } = {},
) {
  const lines = new Map();
  if (!person?.person) return lines;
  for (const item of person.items) {
    if (item.id.startsWith('commit:')) lines.set(item.id, commit);
    if (item.id.startsWith('push:')) lines.set(item.id, push);
  }
  return lines;
}
export function hitTest(nodes, links, x, y, radius = 5, pickHubs = false) {
  let best,
    limit = radius * radius;
  for (const n of nodes) {
    if ((n.hub && !pickHubs) || n.core) continue;
    const d = (n.xp - x) ** 2 + (n.yp - y) ** 2;
    if (d < limit) {
      limit = d;
      best = n;
    }
  }
  if (best) return best;
  for (const edge of links) {
    const p = edge.points;
    if (
      !p ||
      x < edge.left - radius ||
      x > edge.right + radius ||
      y < edge.top - radius ||
      y > edge.bottom + radius
    )
      continue;
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2],
        dy = p[i + 1] - p[i - 1],
        u = x - p[i - 2],
        v = y - p[i - 1];
      const t = Math.max(0, Math.min(1, (u * dx + v * dy) / (dx * dx + dy * dy || 1)));
      const d = (u - dx * t) ** 2 + (v - dy * t) ** 2;
      if (d < limit) {
        limit = d;
        best = edge;
      }
    }
  }
  return best;
}

export function recordLabel(row) {
  const who = row.credit || row.author;
  if (!who) return '';
  const original = [row.author, row.login === 'noreply' ? undefined : row.login]
    .filter((v, i, a) => v && v !== who && a.indexOf(v) === i)
    .join(' · ');
  return [row.attribution, who].filter(Boolean).join(' ') + (original ? ' · ' + original : '');
}
