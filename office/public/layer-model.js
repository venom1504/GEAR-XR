// Version 1. Column order is part of the feature schema. Keep empty categories
// so the same index refers to the same project area in every time window.
const layers = [
  [
    'atlas',
    'Atlas',
    {
      human: 'Human atlas',
      mouse: 'Mouse cells',
      ccf: 'Reference space',
      expression: 'Gene expression',
      neighbors: 'Neighborhoods',
      resources: 'Other resources',
    },
  ],
  [
    'engineering',
    'Engineering',
    {
      viewer: 'Main viewer',
      prototype: 'Prototype',
      office: 'Office',
      scripts: 'Data tools',
      project: 'Project files',
      git: 'Git history',
    },
  ],
  [
    'models',
    'Models',
    {
      knn: 'KNN',
      gaussian: 'Gaussian kernels',
      trees: 'Tree models',
      graph: 'Graph models',
      hybrid: 'Hybrid & hurdle',
      holdouts: 'Holdouts',
      leakage: 'Label leakage',
      benchmarks: 'Other ML checks',
    },
  ],
  [
    'validation',
    'Validation',
    {
      ids: 'Cell & gene IDs',
      viewerTests: 'Main tests',
      prototypeTests: 'Prototype tests',
      officeTests: 'Office tests',
      mlTests: 'ML tests',
      ci: 'GitHub Actions',
    },
  ],
  [
    'operations',
    'Operations',
    {
      status: 'Site status',
      updates: 'Code updates',
      discord: 'Discord Journal',
      agents: 'AI activity',
      journal: 'Shared journal',
      team: 'Team activity',
    },
  ],
];

function fileGroup({ path = '', area }) {
  const asset = path.match(/^(?:protooype\/)?(?:research|dist\/assets)(?:\/(.*))?$/);
  if (asset) {
    const name = (asset[1] || '').replace(/^abc1\//, '');
    if (/^(human-|sfari-human-)/.test(name)) return 'human';
    if (/^(abc-atlas|mouse-cells)(\/|$)/.test(name)) return 'mouse';
    if (name.startsWith('mouse-ccf')) return 'ccf';
    if (/^mouse-(cell-)?expression/.test(name)) return 'expression';
    if (name.startsWith('mouse-neighbors')) return 'neighbors';
    return 'resources';
  }
  if (/^(?:protooype\/)?scripts\//.test(path) || area === 'ML tools' || area === 'Data tools')
    return 'scripts';
  if (area === 'Main viewer') return 'viewer';
  if (area === 'Prototype') return 'prototype';
  if (area === 'Office') return 'office';
  return 'project';
}

// Use explicit Office metadata. Never infer a model from chat or commit text.
function category(row) {
  switch (row.topic) {
    case 'files':
      return fileGroup(row);
    case 'release':
      return 'git';
    case 'ml': {
      const preset = row.preset || row.related;
      if (/^ml-(smoke|knn|transfer|live-(1|2|main))$/.test(preset)) return 'knn';
      if (preset === 'ml-gaussian') return 'gaussian';
      if (preset === 'ml-trees') return 'trees';
      if (/^ml-(graph|sage|gat|seeds)$/.test(preset)) return 'graph';
      if (/^ml-(hybrid|hurdle)$/.test(preset)) return 'hybrid';
      if (/^ml-(random|block|sections)-[12]$/.test(preset)) return 'holdouts';
      if (/^ml-(labels|excluded)-[12]$/.test(preset)) return 'leakage';
      return 'benchmarks';
    }
    case 'ids':
      return 'ids';
    case 'checks':
      return 'ci';
    case 'tests':
      if (row.area === 'Office') return 'officeTests';
      if (row.area === 'Prototype') return 'prototypeTests';
      if (row.area === 'ML tools') return 'mlTests';
      return 'viewerTests';
    case 'statusBot':
      return 'status';
    case 'updatesBot':
      return 'updates';
    case 'journalBot':
      return 'discord';
    case 'codex':
      return 'agents';
    case 'team':
      if (['AI connection', 'AI handoff', 'Shared chat'].includes(row.source)) return 'agents';
      if (row.journal && row.source !== 'Connections') return 'journal';
      return 'team';
    default:
      return 'team';
  }
}

export function layerModel(rows) {
  const index = new Map();
  const model = layers.map(([id, title, names]) => {
    const layer = { id, title, rows: [], groups: [] };
    for (const [key, name] of Object.entries(names)) {
      const group = { id: key, title: name, rows: [] };
      layer.groups.push(group);
      index.set(key, { layer, group });
    }
    return layer;
  });
  for (const row of rows) {
    const { layer, group } = index.get(category(row));
    layer.rows.push(row);
    group.rows.push(row);
  }
  return model;
}

const dayMs = 86400000,
  dateLimit = Date.UTC(10000, 0);
function utcDay(row) {
  // Only accept Office Unix milliseconds between 1970 and 9999 inclusive.
  return Number.isFinite(row.at) && row.at >= 0 && row.at < dateLimit
    ? Math.floor(row.at / dayMs)
    : null;
}

// Aggregate only the records displayed in the current history window. Dates
// describe recorded snapshots, not original file creation dates. A zero triple
// means no matching records were observed, not that a test ran or succeeded.
// Only explicit success/failure statuses count as outcomes. No row data leaves
// this function except counts, day labels and static schema metadata.
export function featureTensor(rows) {
  let first = Infinity,
    last = -Infinity;
  const omitted = { undated: 0, older: 0 };
  for (const row of rows) {
    const day = utcDay(row);
    if (day === null) omitted.undated++;
    else {
      first = Math.min(first, day);
      last = Math.max(last, day);
    }
  }
  first = Math.max(first, last - 364);
  const days = [];
  for (let i = first; i <= last; i++) days.push(new Date(i * dayMs).toISOString().slice(0, 10));
  const categories = layers.flatMap(([layerId, , names]) =>
    Object.entries(names).map(([id, title]) => ({ id, title, layerId })),
  );
  const index = new Map(categories.map(({ id }, i) => [id, i]));
  const channels = ['records', 'passed', 'failed'];
  const values = days.map(() => categories.map(() => [0, 0, 0]));
  for (const row of rows) {
    const day = utcDay(row);
    if (day === null) continue;
    if (day < first) {
      omitted.older++;
      continue;
    }
    const cell = values[day - first][index.get(category(row))];
    cell[0]++;
    if (row.status === 'passed' || row.status === 'success') cell[1]++;
    if (row.status === 'failed' || row.status === 'failure') cell[2]++;
  }
  return {
    schemaVersion: 1,
    axes: ['day', 'category', 'channel'],
    shape: [days.length, categories.length, channels.length],
    days,
    categories,
    channels,
    values,
    omitted,
  };
}
