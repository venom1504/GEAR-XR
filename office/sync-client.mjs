// Mac side only. Never upload signing, repository, or encryption credentials.
import { createPrivateKey, sign } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { createJournal } from './journal.mjs';
import { journalStore } from './journal-store.mjs';

export function synchronizer({ origin, key, local, request = fetch }) {
  if (new URL(origin).origin !== origin || !origin.startsWith('https://'))
    throw Error('Use a trusted HTTPS origin');
  const url = origin + '/api/journal/sync';
  let instance;
  const sent = new Set();
  async function post(batch, challenge) {
    const data = gzipSync(JSON.stringify(batch));
    const sig = sign(
      null,
      Buffer.concat([Buffer.from('GEAR-XR journal v1/' + challenge.ticket + '/'), data]),
      key,
    );
    const reply = await request(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(40000),
      headers: {
        'content-type': 'application/octet-stream',
        'x-office-ticket': challenge.ticket,
        'x-office-signature': sig.toString('base64url'),
      },
      body: data,
    });
    if (!reply.ok) throw Error('Office rejected this sync');
    const { pending, total } = await reply.json();
    if (!Number.isSafeInteger(total) || !Array.isArray(pending)) throw Error('Unexpected response');
    for (const e of batch) sent.add(e.id);
    if (pending.length) {
      await local.merge(pending);
      for (const e of pending) sent.delete(e.id);
    }
    return { total, received: pending.length };
  }
  return async () => {
    let count = 0,
      received = 0;
    for (let attempt = 0; attempt < 64; attempt++) {
      const res = await request(url, { redirect: 'error', signal: AbortSignal.timeout(90000) });
      if (!res.ok) throw Error('Office offline');
      const challenge = await res.json();
      if (!/^[a-zA-Z0-9_-]{32}$/.test(challenge.ticket) || !challenge.instance)
        throw Error('No challenge received');
      if (challenge.instance !== instance) sent.clear();
      instance = challenge.instance;
      const { entries } = await local.read({ chat: true, all: true });
      const batch = [];
      let bytes = 0;
      for (const row of entries) {
        if (sent.has(row.id)) continue;
        bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
        if (bytes > 3500000) break;
        batch.push(row);
      }
      const reply = await post(batch, challenge);
      count += batch.length;
      received += reply.received;
      if (!reply.received && entries.length === sent.size)
        return { count, received, total: reply.total };
    }
    throw Error('Sync did not finish');
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  const localFile = (name) => readFileSync(folder + '/' + name);
  const settings = JSON.parse(localFile('sync.json'));
  const local = createJournal(
    journalStore({
      GEAR_JOURNAL_REPO: settings.repo,
      GEAR_JOURNAL_KEY: localFile('journal.key').toString().trim(),
      GEAR_JOURNAL_SSH: localFile('journal_deploy').toString('base64'),
    }),
  );
  const sync = synchronizer({
    origin: settings.origin,
    local,
    key: createPrivateKey(localFile('sync.pem')),
  });
  const watching = process.argv.includes('--watch');
  let last,
    tries = 0;
  do {
    try {
      if (settings.transcript) {
        const saved = JSON.parse(localFile('chat.json'));
        for (let i = 0; i < saved.length; i += 500) await local.archive(saved.slice(i, i + 500));
      }
      const info = await sync();
      if (info.count || info.received || last !== info.total || tries)
        console.log(
          new Date().toLocaleString(),
          info.total,
          'records in the Office ·',
          info.received,
          'received for backup',
        );
      last = info.total;
      tries = 0;
    } catch {
      tries++;
      console.error('Journal sync unavailable.' + (watching ? ' Retrying automatically.' : ''));
      if (!watching) process.exitCode = 1;
    }
    if (watching) await sleep(Math.min(300000, 60000 * 2 ** Math.min(tries, 3)));
  } while (watching);
}
