import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const project = load('project-files.json');
const office = load('checks.json');
const viewers = load('viewer-checks.json');
const catalog = load('catalog.json');
const repo = 'https://github.com/venom1504/GEAR-XR';
const sha = /^[0-9a-f]{40}$/;
const pathUrl = (path) => path.split('/').map(encodeURIComponent).join('/');
const filename = (path) => path.split('/').at(-1);
// Executable dependencies from worker.py. Only link to inspected scripts,
// never infer a relationship from an overlapping word in a title or a chat.
const botFiles = {
  'office/knn_smoke.py': ['ml-smoke'],
  'scripts/test_benchmark_mouse.py': ['ml-test'],
  'scripts/mouse_knn_panel.py': ['ml-knn'],
  'scripts/mouse_tree_panel.py': ['ml-trees'],
  'scripts/mouse_gaussian_panel.py': ['ml-gaussian'],
  'scripts/benchmark_mouse.py': catalog
    .filter(
      (p) =>
        p.station === 'ml' &&
        !['ml-smoke', 'ml-test', 'ml-panel-test', 'ml-knn', 'ml-trees', 'ml-gaussian'].includes(
          p.id,
        ),
    )
    .map((p) => p.id),
  'protooype/scripts/audit_abc1.py': ['ids-local-1'],
  'scripts/audit_mouse_cell_coordinates.py': ['ids-coordinates'],
  'scripts/audit_cell_ids.py': [
    'ids-local-2',
    'ids-picking',
    'ids-live-main',
    'ids-live-prototype',
  ],
  'scripts/check_cell_ids.cjs': ['ids-picking'],
  'scripts/check_live_cells.cjs': ['ids-live-main', 'ids-live-prototype'],
  'protooype/scripts/check-abc1.cjs': ['ids-live-1'],
  'protooype/scripts/check-grid-stream.cjs': ['ids-grid-1', 'ids-grid-2'],
};
for (const part of ['gaussian', 'tree_panel', 'knn_panel'])
  botFiles['scripts/test_mouse_' + part + '.py'] = ['ml-panel-test'];
for (const file of [
  'tests/mouse-cells',
  'tests/mouse-cell-expression',
  'protooype/tests/abc1',
  'protooype/tests/abc2-stream',
])
  botFiles[file + '.test.mjs'] = ['ids-test'];
for (const part of ['input', 'math', 'panel'])
  botFiles['protooype/tests/mouse-projection-' + part + '.test.mjs'] = ['ids-projection'];
const area = (path) =>
  path.startsWith('office/')
    ? 'Office'
    : path.startsWith('protooype/')
      ? 'Prototype'
      : path.startsWith('dist/') || path.startsWith('tests/')
        ? 'Main viewer'
        : path.startsWith('research/')
          ? 'Research'
          : path.startsWith('scripts/')
            ? 'Data tools'
            : 'Project';

function titleFor(path) {
  const base = filename(path);
  const name = base
    .replace(/\.[^.]+$/, '')
    .replace(/[._-]+/g, ' ')
    .replace(/\b(abc|ccf|abc[12]|rna|ids?|ml|knn|3d|ui|ai|api|xr|nmf|mcp)\b/gi, (x) =>
      x.toUpperCase(),
    );
  return name.charAt(0).toUpperCase() + name.slice(1) || base;
}

// Only metadata from recorded test runs. Never attach runner output or activity events.
function testRows(report, suite, revision) {
  return report.checks.map((c) => {
    const path = (suite === 'Office' ? 'office/' : '') + c.file;
    const category = suite || area(path);
    const runner = c.runner === 'node' ? 'Node.js' : 'Python';
    return {
      id: c.id,
      topic: 'tests',
      area: category,
      title: c.name,
      status: c.status,
      at: Date.parse(report.ranAt),
      path,
      line: c.line,
      runner,
      durationMs: c.durationMs,
      source: category + ' · ' + runner + ' test',
      fileId: (revision ? 'file:' : 'local:') + path,
      text: [
        c.status,
        c.durationMs + ' ms',
        path + '#' + c.line,
        revision ? 'Recorded test run' : 'Local unit test',
      ].join(' · '),
      url: revision ? repo + '/blob/' + revision + '/' + pathUrl(path) + '#L' + c.line : undefined,
    };
  });
}
function sourceRows(paths, at, revision) {
  const rows = [],
    folders = new Map();
  for (const path of paths) {
    const dir = path.slice(0, path.lastIndexOf('/'));
    if (path.includes('dist/assets/')) {
      if (!folders.has(dir)) folders.set(dir, []);
      folders.get(dir).push(filename(path));
      continue;
    }
    rows.push({
      id: 'file:' + path,
      topic: 'files',
      area: area(path),
      title: titleFor(path),
      path,
      at,
      bots: botFiles[path],
      source: area(path) + ' · GitHub',
      text: path + '\nRepository snapshot · ' + revision.slice(0, 8),
      url: repo + '/blob/' + revision + '/' + pathUrl(path),
    });
  }
  for (const [path, assets] of folders) {
    const where = area(path);
    const section = path.includes('/abc1/') ? 'ABCA-1 · ' : '';
    const label =
      path.split('/assets/')[1]?.replaceAll('/', ' / ').replaceAll('-', ' ') || 'Viewer assets';
    rows.push({
      id: 'folder:' + path,
      topic: 'files',
      area: where,
      at,
      path,
      assets,
      title: section + label,
      source: where + ' · Data files',
      text:
        path + '\n' + assets.length.toLocaleString('en-US') + ' files · ' + revision.slice(0, 8),
      url: repo + '/tree/' + revision + '/' + pathUrl(path),
    });
  }
  return rows;
}

function bundle(rows) {
  rows.sort((a, b) => Number(a.topic === 'files') - Number(b.topic === 'files'));
  if (
    new Set(rows.map((r) => r.id)).size !== rows.length ||
    rows.some((r) => !Number.isFinite(r.at))
  )
    throw Error('Incomplete or duplicate development records');
  const json = JSON.stringify(rows);
  return {
    rows,
    json,
    gzip: gzipSync(json),
    version: createHash('sha256').update(json).digest('hex').slice(0, 16),
  };
}
export function development(deployedSha, fetchImpl, privateIndex) {
  const builtAt = Date.parse(office.ranAt);
  const { local = [], ml = { checks: [] } } = privateIndex || {};
  const revision = sha.test(deployedSha) ? deployedSha : 'gear-office';
  const fixed = [
    ...sourceRows(project.office, builtAt, revision),
    ...testRows(office, 'Office', revision),
    ...testRows(viewers, '', viewers.revision),
  ];
  const team = [
    ...testRows(ml, 'ML tools', null),
    ...local.map(({ path, area, title, modified, at }) => ({
      id: 'local:' + path,
      topic: 'files',
      area,
      title,
      at,
      path,
      bots: modified ? undefined : botFiles[path],
      source: area + (modified ? ' · Local edit' : ' · Local only'),
      fileId: modified ? 'file:' + path : undefined,
      text: path + '\nLocal inventory · ' + (modified ? 'Modified copy' : 'Unpublished file'),
    })),
  ];
  function build(paths, at, ref) {
    const shared = [...fixed, ...sourceRows(paths, at, ref)];
    return { ref, visitor: bundle(shared), member: bundle([...shared, ...team]) };
  }
  let current = build(
    Object.entries(project.byDir).flatMap(([dir, names]) => names.map((n) => dir + n)),
    project.at,
    project.main,
  );
  let pending = false,
    retry = 0;
  return {
    get: (member) => (member ? current.member : current.visitor),
    // Check a new main tip once. A failed or incomplete tree never clears the last good map.
    async refresh(head) {
      if (
        !head ||
        head.cached ||
        !sha.test(head.sha) ||
        head.sha === current.ref ||
        !Number.isFinite(Date.parse(head.date)) ||
        pending ||
        Date.now() < retry
      )
        return;
      pending = true;
      try {
        const res = await fetchImpl(
          'https://api.github.com/repos/venom1504/GEAR-XR/git/trees/' + head.sha + '?recursive=1',
          {
            redirect: 'error',
            headers: { 'user-agent': 'gear-xr-office' },
            signal: AbortSignal.timeout(12000),
          },
        );
        if (!res.ok) {
          await res.body?.cancel();
          throw Error();
        }
        const data = await res.json();
        if (data.truncated !== false || !Array.isArray(data.tree)) throw Error();
        const paths = data.tree
          .filter(
            (x) => x.type === 'blob' && typeof x.path === 'string' && !x.path.startsWith('office/'),
          )
          .map((x) => x.path);
        if (!paths.includes('dist/app.js') || !paths.includes('protooype/dist/app.js'))
          throw Error();
        current = build(paths, Date.parse(head.date), head.sha);
      } catch {
        retry = Date.now() + 900000;
      } finally {
        pending = false;
      }
    },
  };
}
