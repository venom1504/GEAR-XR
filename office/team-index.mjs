// Use the existing authenticated envelope, with a separate subkey for this file.
// Never add inventory entries to the chat journal or publish untracked source.
import { hkdfSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { encryptedStore } from './journal-store.mjs';

const file = new URL('team-index.bin', import.meta.url);
function store(key, backend) {
  if (!/^[0-9a-f]{64}$/.test(key)) throw Error('Missing project key');
  const subkey = hkdfSync(
    'sha256',
    Buffer.from(key, 'hex'),
    Buffer.alloc(0),
    'gear-xr/office/inventory/v1',
    32,
  );
  return encryptedStore(backend, Buffer.from(subkey).toString('hex'));
}
export async function sealIndex(key, data) {
  let blob;
  await store(key, {
    save: async (bytes) => {
      blob = bytes;
    },
  }).save([data]);
  return blob;
}
export async function openIndex(key, blob) {
  if (!key) return null;
  const [data] = await store(key, { load: async () => [blob || readFileSync(file)] }).load();
  return data;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const key = readFileSync(process.argv[2], 'utf8').trim();
  const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
  const local = read('local-project.json').map(({ path, title, area, modified, at }) => {
    if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(path) || path.includes('..') || !Number.isFinite(at))
      throw Error('Invalid local file metadata');
    return { path, title, area, modified, at };
  });
  const ml = read('ml-checks.json');
  const blob = await sealIndex(key, { local, ml });
  const verified = await openIndex(key, blob);
  if (verified.local.length !== local.length || verified.ml.checks.length !== ml.checks.length)
    throw Error('Inventory verification failed');
  writeFileSync(file, blob);
  console.log('Sealed', local.length, 'local records and', ml.checks.length, 'ML unit tests.');
}
