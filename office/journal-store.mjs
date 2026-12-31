import { privateRepo } from './journal-git.mjs';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

export function encryptedStore(backend, keyHex) {
  if (!/^[a-f0-9]{64}$/.test(keyHex || '')) throw Error('Configure a journal encryption key');
  const key = Buffer.from(keyHex, 'hex');
  const decrypt = (buf) => {
    const cipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    cipher.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(
      gunzipSync(Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]), {
        maxOutputLength: 8 * 1024 * 1024,
      }).toString('utf8'),
    );
  };
  return {
    label: backend.label,
    async load() {
      return (await backend.load()).flatMap(decrypt);
    },
    async save(entries) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      const data = gzipSync(JSON.stringify(entries));
      const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
      await backend.save(Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]));
    },
  };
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
  if (env.GEAR_JOURNAL_REPO) return encryptedStore(privateRepo(env), env.GEAR_JOURNAL_KEY);
  if (env.GEAR_JOURNAL_DIR)
    return encryptedStore(localDisk(env.GEAR_JOURNAL_DIR), env.GEAR_JOURNAL_KEY);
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
