// The journal uses an independent, private repository and a dedicated deploy
// key. The checkout never materializes remote files. Only sealed blobs enter Git.
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const hostKey =
  '[ssh.github.com]:443 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\n';
const ref = 'refs/heads/main';
const identity = {
  GIT_AUTHOR_NAME: 'Office',
  GIT_AUTHOR_EMAIL: 'office@localhost',
  GIT_COMMITTER_NAME: 'Office',
  GIT_COMMITTER_EMAIL: 'office@localhost',
};

export function privateRepo(env, snapshot = false) {
  const repo = env.GEAR_JOURNAL_REPO;
  if (!/^[a-z0-9-]+\/[a-z0-9_-]+$/i.test(repo) || !env.GEAR_JOURNAL_SSH)
    throw Error('Check private journal configuration');
  const url = 'ssh://git@ssh.github.com:443/' + repo + '.git';
  let working, head;
  async function init() {
    const cwd = await mkdtemp(join(tmpdir(), 'gear-journal-'));
    await writeFile(join(cwd, 'key'), Buffer.from(env.GEAR_JOURNAL_SSH, 'base64'), { mode: 0o600 });
    process.once('exit', () => {
      try {
        unlinkSync(join(cwd, 'key'));
      } catch {}
    });
    await writeFile(join(cwd, 'known_hosts'), hostKey, { mode: 0o600 });
    const gitEnv = {
      ...identity,
      PATH: process.env.PATH,
      HOME: cwd,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
      GIT_SSH_COMMAND:
        'ssh -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=8 -o StrictHostKeyChecking=yes -o UserKnownHostsFile=./known_hosts -o GlobalKnownHostsFile=/dev/null -i ./key',
    };
    const git = (args, input) =>
      new Promise((resolve, reject) => {
        const task = execFile(
          'git',
          ['-c', 'core.hooksPath=/dev/null', ...args],
          { cwd, env: gitEnv, encoding: 'buffer', timeout: 25000, maxBuffer: 64 * 1024 * 1024 },
          (err, out) =>
            err ? reject(Error('Private journal ' + args[0] + ' failed')) : resolve(out),
        );
        task.stdin.on('error', () => {});
        task.stdin.end(input);
      });
    await git(['init', '--quiet']);
    return git;
  }
  async function fetchHead(git) {
    await git(['fetch', '--no-tags', '--depth=1', url, ref]);
    return (await git(['rev-parse', 'FETCH_HEAD'])).toString().trim();
  }
  return {
    label: 'Encrypted · private repository',
    async load() {
      working ??= init().catch((e) => {
        working = null;
        throw e;
      });
      const git = await working;
      head = await fetchHead(git);
      const ids = (await git(['ls-tree', head, ...(snapshot ? ['--', 'ace.entry'] : [])]))
        .toString()
        .split('\n')
        .map((s) => s.match(/^100644 blob ([a-f0-9]{40})\t[a-f0-9-]+\.entry$/)?.[1])
        .filter(Boolean);
      if (!ids.length) return [];
      const data = await git(['cat-file', '--batch'], ids.join('\n') + '\n');
      let offset = 0;
      return ids.map((id) => {
        const end = data.indexOf(10, offset);
        const [hash, kind, size] = data.toString('ascii', offset, end).split(' ');
        if (hash !== id || kind !== 'blob' || !/^\d+$/.test(size))
          throw Error('Invalid journal object');
        const blob = data.subarray(end + 1, end + 1 + Number(size));
        offset = end + 2 + blob.length;
        return blob;
      });
    },
    async save(bytes) {
      const git = await working;
      const file = snapshot ? 'ace.entry' : randomUUID() + '.entry';
      const blob = (await git(['hash-object', '-w', '--stdin'], bytes)).toString().trim();
      // Single journal writer. During concurrent sync retry on the newer
      // tree without force pushing, deleting history or replacing other batches.
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt) head = await fetchHead(git);
        await git(['read-tree', head]);
        await git(['update-index', '--add', '--cacheinfo', '100644', blob, file]);
        const tree = (await git(['write-tree'])).toString().trim();
        const commit = (
          await git([
            'commit-tree',
            tree,
            '-p',
            head,
            '-m',
            snapshot ? 'Office access checkpoint' : 'Journal checkpoint',
          ])
        )
          .toString()
          .trim();
        try {
          await git(['push', '--quiet', url, commit + ':' + ref]);
          head = commit;
          return;
        } catch (err) {
          // A stale access snapshot could resurrect revoked keys. Never rebase it.
          if (snapshot || attempt) throw err;
        }
      }
    },
  };
}
