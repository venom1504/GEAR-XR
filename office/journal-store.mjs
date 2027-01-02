import { privateRepo } from './journal-git.mjs';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

// A sealed file is refused on load once its JSON passes this size, so never write one that large.
const MAX_FILE = 8 * 1024 * 1024;
// Large batches are split well below the limit. One oversized import must not block every restart.
const SPLIT_AT = 2 * 1024 * 1024;

function batches(entries) {
  const groups = [];
  let group = [],
    size = 2;
  for (const entry of entries) {
    const bytes = Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (bytes + 2 > MAX_FILE) throw Error('Journal entry is too large to store');
    if (group.length && size + bytes > SPLIT_AT) {
      groups.push(group);
      group = [];
      size = 2;
    }
    group.push(entry);
    size += bytes;
  }
  if (group.length || !groups.length) groups.push(group);
  return groups;
}

// `tolerant` is for the append-only journal, where one damaged file should cost its own rows
// and nothing else. Access snapshots and the team index stay strict and fail closed.
export function encryptedStore(backend, keyHex, { tolerant = false } = {}) {
  if (!/^[a-f0-9]{64}$/.test(keyHex || '')) throw Error('Configure a journal encryption key');
  const key = Buffer.from(keyHex, 'hex');
  const decrypt = (buf) => {
    const cipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    cipher.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(
      gunzipSync(Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]), {
        maxOutputLength: MAX_FILE,
      }).toString('utf8'),
    );
  };
  const store = {
    label: backend.label,
    skipped: 0,
    async load() {
      const files = await backend.load();
      if (!tolerant) return files.flatMap(decrypt);
      const rows = [];
      let unreadable = 0;
      for (const file of files) {
        try {
          const batch = decrypt(file);
          if (!Array.isArray(batch)) throw Error('Unexpected journal file');
          for (const row of batch) rows.push(row);
        } catch {
          unreadable++;
        }
      }
      // Nothing readable means a wrong key or a wrong repository. Never present that as empty.
      if (unreadable && unreadable === files.length) throw Error('Journal storage is unreadable');
      store.skipped = unreadable;
      if (unreadable) console.error('Journal: skipped ' + unreadable + ' unreadable stored file(s)');
      return rows;
    },
    async save(entries) {
      for (const group of batches(entries)) {
        const nonce = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', key, nonce);
        const data = gzipSync(JSON.stringify(group));
        const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
        await backend.save(Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]));
      }
    },
  };
  return store;
}
function localDisk(dir) {
  return {
    label: 'Encrypted journal · local disk',
    async load() {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const names = (await readdir(dir)).filter((f) => /^[a-f0-9-]+\.entry$/.test(f));
      const rows = [];
      for (const f of names) rows.push(await readFile(join(dir, f)));
      return rows;
    },
    async save(bytes) {
      const dest = join(dir, randomUUID() + '.entry');
      await writeFile(dest + '.tmp', bytes, { mode: 0o600, flag: 'wx', flush: true });
      await rename(dest + '.tmp', dest);
    },
  };
}
export function journalStore(env) {
  const journal = { tolerant: true };
  if (env.GEAR_JOURNAL_REPO)
    return encryptedStore(privateRepo(env), env.GEAR_JOURNAL_KEY, journal);
  if (env.GEAR_JOURNAL_DIR)
    return encryptedStore(localDisk(env.GEAR_JOURNAL_DIR), env.GEAR_JOURNAL_KEY, journal);
  const records = [];
  return {
    mirror: !!env.GEAR_JOURNAL_PUBLIC_KEY,
    label: 'Temporary preview · resets on restart',
    async load() {
      return records;
    },
    async save(batch) {
      records.push(...batch);
    },
  };
}
