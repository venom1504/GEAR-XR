// Build a fallback from Git, never by scanning a developer's working directory.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';

const git = (...args) =>
  execFileSync('git', args, {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  }).trimEnd();
const main = git('rev-parse', '--verify', (process.argv[2] || 'origin/main') + '^{commit}');
const paths = git('ls-tree', '--name-only', '-r', '-z', main).split('\0').filter(Boolean);
const office = git('ls-files', '-z', '--', 'office').split('\0').filter(Boolean);
if (!paths.includes('dist/app.js') || !office.includes('office/server.mjs'))
  throw Error('Expected GEAR viewer and Office sources.');
const byDir = {};
for (const path of paths) {
  if (path.startsWith('office/')) continue;
  const slash = path.lastIndexOf('/') + 1;
  (byDir[path.slice(0, slash)] ??= []).push(path.slice(slash));
}
const data = { main, at: Number(git('show', '-s', '--format=%ct', main)) * 1000, office, byDir };
writeFileSync(new URL('project-files.json', import.meta.url), JSON.stringify(data, null, 2) + '\n');
console.log('Indexed', paths.length, 'main paths and', office.length, 'Office paths.');
