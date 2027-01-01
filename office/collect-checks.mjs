// Capture structured results only. Console output, stack traces, assertion bodies
// and skip reasons belong in the local test runner, never on the public map.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { run } from 'node:test';
import { pathToFileURL } from 'node:url';
import { check } from './journal.mjs';

function result(runner, { file, line, name, status, durationMs }, parents = []) {
  if (
    !/^(?:[\w-]+\/)*(?:[\w.-]+\.test\.mjs|test[\w-]*\.py)$/.test(file) ||
    !Number.isSafeInteger(line) ||
    line < 1 ||
    check(name, 400) !== name ||
    /[\r\n\\]|(?:^|[\s(:="'@])\/\S/.test(name) ||
    !['passed', 'failed', 'skipped', 'todo'].includes(status) ||
    !Number.isFinite(durationMs) ||
    durationMs < 0
  )
    throw Error('Invalid or unsafe test metadata. No snapshot written.');
  const key = JSON.stringify([file, ...parents, name]);
  const id = 'check:' + createHash('sha256').update(key).digest('hex').slice(0, 20);
  return { id, file, line, name, runner, status, durationMs: +durationMs.toFixed(3) };
}

function verify(rows, total, success) {
  if (
    !total ||
    rows.length !== total ||
    new Set(rows.map((r) => r.id)).size !== total ||
    success !== rows.every((r) => r.status !== 'failed')
  )
    throw Error('Missing, duplicate or inconsistent test results. No snapshot written.');
  return rows;
}

export async function runNodeChecks(cwd, files) {
  if (!files.length) throw Error('No Node tests found.');
  // Node 22 has no run({ cwd }). Run one suite at a time, restoring the caller's directory.
  const previous = process.cwd();
  process.chdir(cwd);
  try {
    const rows = [],
      parents = [];
    let summary;
    // Root files can also import checks (e.g. scheduler/). Use the event's
    // actual source location and run each entry point only once.
    for await (const { type, data } of run({ files, timeout: 120_000 })) {
      if (type === 'test:summary' && !data.file) summary = data;
      if (type === 'test:start') parents[data.nesting] = data.name;
      if (!['test:pass', 'test:fail'].includes(type) || data.details.type === 'suite') continue;
      const file = relative(process.cwd(), data.file).split(sep).join('/');
      if (
        data.name === file ||
        data.details.error?.exitCode != null ||
        data.details.error?.signal ||
        data.details.error?.failureType === 'cancelledByParent'
      )
        throw Error('A Node test file did not complete. No snapshot written.');
      const status = data.skip
        ? 'skipped'
        : data.todo
          ? 'todo'
          : type === 'test:pass'
            ? 'passed'
            : 'failed';
      rows.push(
        result(
          'node',
          {
            file,
            line: data.line,
            name: data.name,
            status,
            durationMs: data.details.duration_ms,
          },
          parents.slice(0, data.nesting),
        ),
      );
    }
    return verify(rows, summary?.counts.tests, summary?.success);
  } finally {
    process.chdir(previous);
  }
}

function runPythonChecks(cwd, ml = false) {
  const python = ml ? resolve(cwd, '../output/abc-storage/env/bin/python') : 'python3';
  const args = ['-B', resolve(import.meta.dirname, 'collect_checks.py')];
  if (ml) args.push('--ml');
  const env = ml
    ? {
        ...process.env,
        PYTHONPATH: resolve(cwd, '../output/abc-storage/tree-deps'),
        OMP_NUM_THREADS: '1',
        OPENBLAS_NUM_THREADS: '1',
        VECLIB_MAXIMUM_THREADS: '1',
      }
    : process.env;
  const proc = spawnSync(python, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 120_000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (proc.status !== 0) throw Error('Python discovery or execution failed. No snapshot written.');
  const { rows, total, success } = JSON.parse(proc.stdout);
  const checks = verify(
    rows.map((row) => result('python', row)),
    total,
    success,
  );
  if (
    ml &&
    (!checks.every((r) => r.file.startsWith('scripts/')) ||
      !checks.some((r) => r.file === 'scripts/test_benchmark_mouse.py') ||
      !checks.some((r) => r.file.startsWith('scripts/test_mouse')))
  )
    throw Error('Incomplete mouse ML suite. No snapshot written.');
  return checks;
}

async function record(cwd, args) {
  const ml = args[0] === '--ml' && args.length === 2;
  if (args.length && !ml)
    throw Error('Usage: node collect-checks.mjs [--ml /path/to/GEAR-XR-repository]');
  const checks = ml
    ? runPythonChecks(resolve(args[1]), true)
    : [
        ...(await runNodeChecks(
          cwd,
          readdirSync(cwd)
            .filter((f) => f.endsWith('.test.mjs'))
            .sort(),
        )),
        ...runPythonChecks(cwd),
      ];
  writeSnapshot(cwd, ml ? 'ml-checks' : 'checks', checks);
}

export function writeSnapshot(cwd, name, checks, { revision } = {}) {
  if (
    !['checks', 'viewer-checks', 'ml-checks'].includes(name) ||
    (revision !== undefined && !/^[a-f0-9]{40}$/.test(revision))
  )
    throw Error('Unexpected snapshot metadata.');
  const snapshot = { ranAt: new Date().toISOString(), revision, checks };
  const temp = resolve(cwd, '.' + name + '-' + process.pid + '.tmp');
  try {
    writeFileSync(temp, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' });
    renameSync(temp, resolve(cwd, name + '.json'));
  } finally {
    rmSync(temp, { force: true });
  }
  const count = (status) => checks.filter((r) => r.status === status).length;
  console.log(
    'Recorded %d checks (%d passed, %d failed, %d skipped, %d todo).',
    checks.length,
    count('passed'),
    count('failed'),
    count('skipped'),
    count('todo'),
  );
  if (count('failed')) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await record(import.meta.dirname, process.argv.slice(2));
