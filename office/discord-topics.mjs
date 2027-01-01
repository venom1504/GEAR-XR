// Match the Office catalog locally. Only fixed catalog labels leave this module.
import { readFileSync } from 'node:fs';
const names = new Map(
  JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url))).map((p) => [
    'preset:' + p.id,
    p.title,
  ]),
);
names.set('statusBot', 'Site status');
names.set('updatesBot', 'Code updates');
names.set('release', 'GitHub');
const rules = [
  [/\b(?:graph ?sage|sample and aggregate)\b/, 'ml-sage'],
  [/\b(?:gat|graph attention(?: networks?)?)\b/, 'ml-gat'],
  [/\bgraph diffusion\b/, 'ml-graph'],
  [/\b(?:xg ?boost|random forests?|tree models?|boosted trees?)\b/, 'ml-trees'],
  [/\bgaussian (?:kernel|regression|smoothing|weighting)/, 'ml-gaussian'],
  [/\b(?:two stage|hurdle) (?:prediction |regression )?model/, 'ml-hurdle'],
  [/\b(?:multiple|five|5|random) (?:random )?seeds?\b/, 'ml-seeds'],
  [/\bhybrid (?:transfer|prediction|model)/, 'ml-hybrid'],
  [
    /\b(?:pca|nmf|principal component analysis|nonnegative matrix factorization|gene projection|binary gene count)\b/,
    'ids-projection',
  ],
  [/\b(?:cell ids?|cell identifiers?|cell integrity|gene integrity)\b/, 'ids-test'],
  [/\bml self test\b/, 'ml-test'],
  [/\bpanel self test\b/, 'ml-panel-test'],
  [
    /\b(?:site status|website status|uptime|outage|(?:website|site|prototype) (?:is )?(?:down|offline|online))\b/,
    'statusBot',
  ],
  [/\b(?:code updates?|release notes?|deployments?|redeploy)\b/, 'updatesBot'],
  [/\b(?:github|git commits?|pull requests?)\b/, 'release'],
];
const datasets = [
  [/\b(?:expression grid|gene grid|grid)\b/, 'ids-grid'],
  [/\b(?:source audit|source files?|audit)\b/, 'ids-local'],
  [/\brandom (?:hold ?out|split)\b/, 'ml-random'],
  [/\bspatial(?:ly)? (?:block|hold ?out|validation)/, 'ml-block'],
  [/\b(?:whole|entire) (?:tissue )?sections?\b|\bsection hold ?out/, 'ml-sections'],
  [/\b(?:label|cell type) leakage\b/, 'ml-labels'],
  [/\btarget exclu/, 'ml-excluded'],
  [/\blive knn\b|\bknn baseline\b/, 'ml-live'],
];
export function matchTopics(body) {
  const hits = new Set();
  const add = (id) => {
    if (names.has('preset:' + id)) hits.add('preset:' + id);
    else if (names.has(id)) hits.add(id);
  };
  const text = body
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9.!?;\n]+/g, ' ')
    .replace(/\babc(?:a)? *(one|two|[12])\b/g, (_, n) => 'abca' + ({ one: 1, two: 2 }[n] || n));
  for (const s of text.split(/[.!?;\n]+/)) {
    const specimens = [1, 2].filter((i) => s.includes('abca' + i));
    for (const [pattern, id] of rules) if (pattern.test(s)) add(id);
    if (specimens.includes(2)) {
      if (/\b(?:coords?|coordinates?|ccf(?:v3)?|registration)\b/.test(s)) add('ids-coordinates');
      if (/\b(?:click|picking|search)\b/.test(s)) add('ids-picking');
    }
    if (specimens.includes(1) && /\bbrowser\b/.test(s)) add('ids-live-1');
    for (const [pattern, id] of datasets)
      if (pattern.test(s)) for (const i of specimens.length ? specimens : [1, 2]) add(id + '-' + i);
    if (/\b(?:full id|cell id) checks?\b/.test(s)) {
      if (/\bmain\b/.test(s)) add('ids-live-main');
      if (/\bprototype\b/.test(s)) add('ids-live-prototype');
    }
    const knn =
      /\b(?:knn|k nearest neighbou?rs?|nearest neighbou?rs?|idw|inverse distance weighting)\b/.test(
        s,
      );
    if (/\bcross (?:specimen|sample|animal)\b/.test(s)) add('ml-transfer');
    else if (knn && /\bmain\b/.test(s) && /\blive\b/.test(s)) add('ml-live-main');
    else if (knn && !/\blive knn\b|\bknn baseline\b/.test(s))
      add(/\b(?:smoke|quick)\b/.test(s) ? 'ml-smoke' : 'ml-knn');
  }
  return [...hits];
}
const cache = new WeakMap();
export function discussion(row) {
  if (
    row.restricted ||
    row.source !== 'Discord' ||
    !row.id.startsWith('note:') ||
    /^GEAR-XR (Status|Updates) \(/.test(row.author)
  )
    return;
  if (cache.has(row)) return cache.get(row);
  const targets = matchTopics(row.body.split('\n\nhttps://discord.com/channels/')[0]);
  const labels = targets.map((id) => names.get(id));
  const result = targets.length
    ? {
        id: 'discussion:' + row.id,
        source: 'Discord discussion',
        topic: 'journalBot',
        status: 'discussed',
        at: row.at,
        targets,
        title: 'Discussed · ' + labels.join(', '),
        text: 'Matched discussion topics. No bot was run.',
      }
    : null;
  cache.set(row, result);
  return result;
}
