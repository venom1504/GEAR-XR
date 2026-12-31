// Run from office/. Dry run by default. Never upload the source files.
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync, statSync, globSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { check } from './journal.mjs';
const reports = [];
const read = (f) => readFileSync(f, 'utf8');
const modified = (f) => Math.round(statSync(f).mtimeMs);
function record(source, at, title, body) {
  reports.push({ source, at, title: check(title, 180), body: check(body, 2000) });
}
const methods = {
  'tree-panel': 'Random Forest and XGBoost',
  'knn-panel': 'KNN panel',
  gaussian: 'Gaussian kernel regression',
  'cross-specimen': 'Cross-specimen validation',
  'cross-specimen-hybrid': 'Hybrid model',
  'cross-specimen-hybrid-graph': 'Graph diffusion',
  'cross-specimen-hybrid-graph-graphsage': 'GraphSAGE',
  'cross-specimen-hybrid-graph-graphsage-gat': 'Graph attention (GAT)',
  'cross-specimen-seeds': 'Multiple seeds',
  'cross-specimen-seeds-hurdle': 'Two-stage prediction',
};
for (const path of globSync('../../../mouse-benchmarks/**/run.json')) {
  const match = path.match(/\/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})\d{3}Z-([\w-]+)\//);
  if (!match) continue;
  const [_, y, m, d, h, min, s, ms, kind] = match;
  const at = Date.UTC(+y, m - 1, +d, +h, +min, +s, +ms);
  const data = JSON.parse(read(path)),
    scores = path.replace(/run.json$/, 'scores.csv');
  if (!existsSync(scores)) continue;
  const dataset = /^Zhuang-ABCA-[12]$/.test(data.dataset)
    ? data.dataset
    : kind.startsWith('cross-specimen')
      ? 'ABCA-1 and ABCA-2'
      : null;
  if (!dataset) continue;
  const lines = read(scores).trim().split(/\r?\n/);
  const columns = lines.shift().split(',');
  const geneCol = columns.indexOf('gene'),
    methodCol = columns.indexOf('method');
  const symbols = new Set(),
    tested = new Set();
  for (const line of lines) {
    const fields = line.split(',');
    if (geneCol >= 0 && fields[geneCol]) symbols.add(fields[geneCol]);
    if (methodCol >= 0 && /^[a-z0-9_]{1,48}$/.test(fields[methodCol]))
      tested.add(fields[methodCol]);
  }
  const genes = symbols.size;
  const variant = kind.split('-')[0];
  const known = {
    sections: 'Section holdout',
    label: 'Label leakage audit',
    full: 'Target-excluded classification',
    blocked: 'Blocked KNN',
  };
  const method =
    methods[kind] ||
    known[variant] ||
    ([...tested].some((n) => n.startsWith('adaptive_'))
      ? 'Adaptive KNN'
      : [...tested].some((n) => n.includes('class_'))
        ? 'Cell-type KNN'
        : 'Spatial KNN');
  const checks = {
    'tree-panel': 'trees',
    'knn-panel': 'knn',
    gaussian: 'gaussian',
    'cross-specimen': 'transfer',
    'cross-specimen-hybrid': 'hybrid',
    'cross-specimen-hybrid-graph': 'graph',
    'cross-specimen-hybrid-graph-graphsage': 'sage',
    'cross-specimen-hybrid-graph-graphsage-gat': 'gat',
    'cross-specimen-seeds': 'seeds',
    'cross-specimen-seeds-hurdle': 'hurdle',
  };
  const mode =
    { sections: 'sections', label: 'labels', full: 'excluded', blocked: 'block' }[variant] ||
    (data.live ? 'live' : 'random');
  const related =
    'ml-' + (checks[kind] || (variant === 'main' ? 'live-main' : mode + '-' + dataset.at(-1)));
  const info = [
    lines.length + ' score rows',
    ...['cells', 'held_out', 'seed', 'k', 'radius_um']
      .filter((k) => typeof data[k] === 'number')
      .map((k) => k + ' ' + data[k]),
  ];
  record(
    'Local ML report',
    at,
    dataset + ' · ' + method + (genes ? ' · ' + genes + ' genes' : ''),
    'Local benchmark at ' +
      new Date(at).toISOString() +
      ' · run.json and scores.csv\n' +
      info.join(' · ') +
      '\nMethods · ' +
      [...tested].join(', ').slice(0, 900) +
      '\nRelated check ' +
      related,
  );
}
for (const [label, log] of [
  ['Main', 'main'],
  ['Prototype', 'preview'],
]) {
  const file = '../../../abc-check/' + log + '.log';
  if (!existsSync(file)) continue;
  for (const [, result, name] of read(file).matchAll(/^([✔✖]) (.{1,153}?) \([\d.]+ms\)$/gm)) {
    if (/https?:|\/Users|@|[a-z0-9_]{32}/i.test(name)) continue;
    record(
      'Local viewer test',
      modified(file),
      label + ' · ' + (result === '✔' ? 'Passed' : 'Failed') + ' · ' + name,
      'Local Node test suite · ' + log + '.log · timestamp from the saved log.',
    );
  }
}
for (const file of globSync('../../discord-status/updates-*.json')) {
  const snapshot = JSON.parse(read(file));
  for (const name of ['Main', 'Prototype']) {
    const sha = snapshot[name]?.live;
    if (/^[a-f0-9]{40}$/.test(sha))
      record(
        'Code updates',
        modified(file),
        name + ' · bot snapshot ' + sha.slice(0, 8),
        'Recorded commit ' +
          sha +
          '\nSaved monitor state. Timestamp from the snapshot. Discord delivery unconfirmed.',
      );
  }
}
const archive = process.argv.find((s) => s.startsWith('--deployments='))?.slice(14);
if (archive)
  for (const { service, status, date, sha } of JSON.parse(read(archive))) {
    if (
      !['neuroatlas-xr', 'gear-xr', 'prototype-xr', 'gear-xr-office'].includes(service) ||
      !['live', 'deactivated', 'build_failed', 'update_failed', 'canceled'].includes(status) ||
      !/^[a-f0-9]{40}$/.test(sha) ||
      !Number.isFinite(Date.parse(date))
    )
      continue;
    record(
      'Render deployment',
      Date.parse(date),
      service + ' · deployment ' + sha.slice(0, 8),
      'Recorded commit ' + sha + '\nRender deployment finished. Status at export · ' + status + '.',
    );
  }
console.table(
  Object.entries(Object.groupBy(reports, (r) => r.source)).map(([source, list]) => ({
    source,
    count: list.length,
  })),
);
if (process.argv.includes('--send') && reports.length) {
  const key = createPrivateKey(readFileSync('../../private/sync.pem'));
  const url = 'https://gear-xr-office.onrender.com/api/reports';
  for (let i = 0; i < reports.length; i += 500) {
    const opts = { redirect: 'error', signal: AbortSignal.timeout(60000) };
    const { ticket } = await (await fetch(url, opts)).json();
    if (!/^[a-zA-Z0-9_-]{32}$/.test(ticket)) throw Error('Invalid challenge');
    const body = gzipSync(JSON.stringify(reports.slice(i, i + 500)));
    const sig = sign(
      null,
      Buffer.concat([Buffer.from('GEAR-XR reports v1/' + ticket + '/'), body]),
      key,
    );
    const result = await fetch(url, {
      ...opts,
      method: 'POST',
      headers: { 'x-office-ticket': ticket, 'x-office-signature': sig.toString('base64url') },
      body,
    });
    if (!result.ok) throw Error('Import failed ' + result.status);
    const { added, stored, awaitingBackup } = await result.json();
    console.log({ added, stored, awaitingBackup });
  }
}
