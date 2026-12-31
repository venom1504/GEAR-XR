// Coordinates are layout choices. Every vertex and edge must be backed by a record.
export const groups = {
  release: ['GitHub', -0.62, -0.67, '#ff6748'],
  checks: ['Research viewer checks', 0.6, 0.67, '#fd965c'],
  ml: ['Benchmark reports', 0.62, -0.67, '#ff4337'],
  ids: ['Viewer test logs', -0.6, 0.67, '#ffb36b'],
  statusBot: ['Site status', -0.75, 0, '#ff8042'],
  updatesBot: ['Code updates', 0.75, 0, '#ff5232'],
  team: ['Office', 0, -0.88, '#ffad77'],
  people: ['Contributors', 0, 0.88, '#ffcf87'],
};
export function projectGraph(rows) {
  const nodes = new Map(),
    topics = new Map(),
    links = [],
    files = new Map(),
    runs = new Map(),
    previousEvents = new Map();
  function topic(id) {
    if (!topics.has(id)) {
      const [title, x, y, color] = groups[id];
      const group = { id, title, x, y, color, items: [], hub: true };
      topics.set(id, group);
      nodes.set(id, group);
    }
    return topics.get(id);
  }
  for (const item of rows) nodes.set(item.id, { id: item.id, item, topic: item.topic, links: [] });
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
    const name = item.author || item.participant;
    if (name) {
      const people = topic('people'),
        id = 'person:' + name;
      if (!nodes.has(id))
        nodes.set(id, { id, title: name, topic: 'people', items: [], person: true });
      const person = nodes.get(id);
      people.items.push(item);
      people.names ??= new Set();
      people.names.add(name);
      person.items.push(item);
      connect(
        person,
        name +
          (item.participant
            ? ' · Office presence'
            : item.source === 'GitHub push'
              ? ' · pushed the branch'
              : item.topic === 'release'
                ? ' · Git commit author'
                : ' · requested this check'),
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
  return { nodes, topics, links };
}
export function hitTest(nodes, links, x, y, radius = 5) {
  let best,
    limit = radius * radius;
  for (const n of nodes) {
    if (n.hub) continue;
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
