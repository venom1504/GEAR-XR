const isBot = ({ station }) => station === 'ids' || station === 'ml';

export function brainIndex(catalog, development = []) {
  const topics = { ids: 'Cell ID bots', ml: 'ML bots', release: 'GitHub' };
  if (development.length) Object.assign(topics, {tests:'Automated tests', files:'Project files'});
  const checks = catalog.filter(isBot).map((p) => ({
    topic: p.station,
    item: {
      id: 'preset:' + p.id,
      title: p.title,
      text: p.description,
      source: 'Validation catalog',
      preset: p.id,
    },
  }));

  // Run history belongs to this request only. Never retain it in the shared index.
  function records(changes, jobs) {
    return [
      ...checks,
      ...jobs.filter(isBot).map((j) => ({
        topic: j.station,
        item: {
          id: 'run:' + j.id,
          title: j.title,
          text: [j.status, j.summary].filter(Boolean).join(' '),
          source: 'Run history',
          preset: j.preset,
          status: j.status,
        },
      })),
      ...changes.map((c) => ({
        topic: 'release',
        item: {
          id: 'commit:' + c.sha,
          title: c.title,
          text: [c.credit !== c.author && c.credit, c.author, c.scope].filter(Boolean).join(' · '),
          source: c.cached ? 'GitHub · saved history' : 'GitHub',
          url: c.url,
          sha: c.sha,
          cached: Boolean(c.cached),
        },
      })),
      ...development.map(item => ({topic:item.topic, item})),
    ];
  }
  return {
    sources: Object.keys(topics).length,
    network(changes = [], jobs = []) {
      const groups = new Map(
        Object.entries(topics).map(([id, title]) => [id, { id, title, items: [] }]),
      );
      for (const { topic, item } of records(changes, jobs)) groups.get(topic).items.push(item);
      return [...groups.values()];
    },
    search(query, changes = [], jobs = []) {
      const words = [
        ...new Set(
          query
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(Boolean),
        ),
      ].slice(0, 10);
      if (!words.length) return records(changes, []).map(({ item }) => item);
      return records(changes, jobs)
        .map(({ topic, item }) => {
          const title = item.title.toLowerCase();
          const body = [item.text, item.source, topics[topic], item.preset, item.sha, item.assets?.join(' ')]
            .join(' ')
            .toLowerCase();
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
