// Run manually after reviewing and fetching origin/main. The Office has its own
// branch, and a developer's main checkout may contain unpublished experiments.
// Export only the public revision, including its offline measurement fixtures.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runNodeChecks, writeSnapshot } from './collect-checks.mjs';

const cwd = resolve(import.meta.dirname, '..');
const revision = execFileSync(
  'git',
  ['rev-parse', '--verify', 'refs/remotes/origin/main^{commit}'],
  { cwd, encoding: 'utf8' },
).trim();
if (!/^[a-f0-9]{40}$/.test(revision)) throw Error('Expected a main commit SHA.');
const dir = mkdtempSync(join(tmpdir(), 'gear-viewers-'));
try {
  // Stream the large archive directly to tar. Neither working tree is modified.
  execFileSync(
    'bash',
    [
      '-o',
      'pipefail',
      '-c',
      'git archive --format=tar "$1" -- tests dist research package.json protooype | tar -xf - -C "$2"',
      'viewer-checks',
      revision,
      dir,
    ],
    { cwd, stdio: 'inherit' },
  );
  const files = ['tests', 'protooype/tests'].flatMap((folder) => {
    const tests = readdirSync(join(dir, folder))
      .filter((f) => f.endsWith('.test.mjs'))
      .sort();
    if (!tests.length) throw Error('No test files found under ' + folder);
    return tests.map((f) => folder + '/' + f);
  });
  const checks = await runNodeChecks(dir, files);
  for (const file of files) {
    if (!checks.some((r) => r.file === file)) throw Error('No results for ' + file);
  }
  writeSnapshot(import.meta.dirname, 'viewer-checks', checks, { revision });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
