import { readFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const docs = [
  'ABC_CELLS.md',
  'MOUSE_EXPRESSION.md',
  'EXPRESSION-GRID.md',
  'README.md',
  'INTERNAL-NAVIGATION.md',
  'protooype/ABC_CELLS.md',
  'protooype/MOUSE_ATLAS.md',
  'protooype/MOUSE_EXPRESSION.md',
  'protooype/docs/EXPRESSION_GRID.md',
  'protooype/PERFORMANCE.md',
  'docs/ATLAS_RELEASE_2026-11-22.md',
  'office/DECISIONS.md',
  'office/WORKER.md',
  'office/DISCORD.md',
];
const topics = {
  ids: 'Cell IDs',
  ml: 'ML lab',
  atlas: 'Atlas',
  genes: 'Expression',
  grid: 'Spatial grid',
  team: 'Team ops',
  release: 'GitHub',
};
function topicFor({ source, title }) {
  if (source.includes('ATLAS_RELEASE')) return 'release';
  if (/EXPRESSION[-_]GRID/i.test(source) || /spatial grid/i.test(title)) return 'grid';
  if (/ABC_CELLS/i.test(source) || /cell (ids|counts)/i.test(title)) return 'ids';
  if (/prediction|benchmark/i.test(title)) return 'ml';
  if (/MOUSE_EXPRESSION/i.test(source) || /projection|gene expression/i.test(title)) return 'genes';
  if (/^office\/(WORKER|DISCORD)/.test(source) || title === 'Operational decisions') return 'team';
  return 'atlas';
}

export function brainIndex(catalog) {
  const items = [];
  for (const name of docs) {
    let md;
    try {
      md = readFileSync(new URL(name, root), 'utf8');
    } catch {
      continue;
    }
    let title = name;
    for (const part of md.split(/\n(?=#+ )/)) {
      const lines = part.split('\n');
      if (lines[0].startsWith('#')) title = lines.shift().replace(/^#+\s*/, '');
      for (const text of lines.join('\n').split(/\n\s*\n/)) {
        if (text.trim())
          items.push({
            title,
            source: name,
            text: text.trim().replace(/\s+/g, ' ').slice(0, 1900),
            url: 'https://github.com/venom1504/GEAR-XR/blob/gear-office/' + name,
          });
      }
    }
  }
  const sources = new Set(items.map((i) => i.source)).size;
  // Rebuild the run overlay for each request. Never cache a member's history in the index.
  function records(changes, jobs) {
    return [
      ...jobs.map((j) => ({
        topic: j.station,
        item: {
          title: j.title,
          text: j.status + ' ' + (j.summary || ''),
          source: 'Run history',
          preset: j.preset,
        },
      })),
      ...catalog.map((p) => ({
        topic: p.station,
        item: { title: p.title, text: p.description, source: 'Validation catalog', preset: p.id },
      })),
      ...changes.map((c) => ({
        topic: 'release',
        item: {
          title: c.title,
          text: c.author + ' · ' + c.scope,
          source: c.cached ? 'GitHub · saved history' : 'GitHub',
          url: c.url,
        },
      })),
      ...items.map((item) => ({ topic: topicFor(item), item })),
    ];
  }
  return {
    sources,
    network(changes = [], jobs = []) {
      const groups = new Map(
        Object.entries(topics).map(([id, title]) => [id, { id, title, items: [] }]),
      );
      for (const { topic, item } of records(changes, jobs)) groups.get(topic)?.items.push(item);
      return [...groups.values()];
    },
    search(query, changes, jobs) {
      const words = [
        ...new Set(
          query
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(
              (w) =>
                w.length > 1 &&
                !['what', 'the', 'do', 'how', 'can', 'for', 'to', 'is', 'of', 'does'].includes(w),
            ),
        ),
      ].slice(0, 10);
      const entries = records(changes, jobs).map(({ item }) => item);
      if (!words.length) return items.filter((i) => i.source === 'office/DECISIONS.md').slice(0, 6);
      const perSource = new Map();
      return entries
        .map((item) => {
          const title = item.title.toLowerCase(),
            body = (item.text + ' ' + item.source).toLowerCase();
          return {
            item,
            score: words.reduce(
              (s, w) => s + (title.includes(w) ? 5 : body.includes(w) ? 3 : 0),
              0,
            ),
          };
        })
        .filter((r) => r.score)
        .sort((a, b) => b.score - a.score)
        .filter(({ item }) => {
          const count = perSource.get(item.source) || 0;
          perSource.set(item.source, count + 1);
          return count < 4;
        })
        .slice(0, 12)
        .map((r) => r.item);
    },
  };
}
export function advice(sites, jobs, devices, changes) {
  const down = sites.find((s) => s.status === 'down');
  if (down)
    return {
      station: 'sites',
      text: down.name + ' failed its last check. Recheck the site before running live audits.',
    };
  const failed = jobs.find(
    (j) =>
      j.status === 'failed' &&
      !jobs.some((n) => n.preset === j.preset && n.createdAt > j.createdAt),
  );
  if (failed)
    return {
      station: failed.station,
      text: failed.title + ' failed. Review the worker log before retrying.',
      preset: failed.preset,
    };
  const pending = jobs.find(
    (j) => j.status === 'queued' && !devices.some((d) => d.online && d.allowed.includes(j.preset)),
  );
  if (pending)
    return {
      station: 'team',
      text: 'Connect a computer that allows ' + pending.preset + ' to start the waiting job.',
    };
  if (changes[0] && /gene|expression|weight|projection/i.test(changes[0].title))
    return {
      station: 'ids',
      preset: 'ids-projection',
      text: 'The latest commit mentions expression or projections. Check the projection tests on an updated checkout.',
    };
  return {
    station: 'ids',
    preset: 'ids-test',
    text: 'Start with an offline check of the mouse cell files and ID mappings.',
  };
}
