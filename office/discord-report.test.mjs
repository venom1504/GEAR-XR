import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { office } from './server.mjs';
test('Bot reports require a separate signed challenge and discard private fields', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const admin = 'test-office'.repeat(4);
  const server = office(
    {
      GEAR_ADMIN_HASH: createHash('sha256').update(admin).digest('hex'),
      GEAR_WORKER_HASH: '2'.repeat(64),
      GEAR_JOURNAL_PUBLIC_KEY: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    },
    async () => {
      throw Error();
    },
  );
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api/';
  const endpoint = url + 'discord/report';
  const state = async () => (await (await fetch(url + 'state')).json()).bots;
  assert.equal(await state(), null);
  const record = { running: true, changed: 100, secret: 'ignored' };
  let body = gzipSync(JSON.stringify({ status: record, updates: record }));
  const challenge = async () => (await (await fetch(endpoint)).json()).ticket;
  const send = (ticket, purpose) =>
    fetch(endpoint, {
      method: 'POST',
      body,
      headers: {
        'x-office-ticket': ticket,
        'x-office-signature': sign(
          null,
          Buffer.concat([Buffer.from('GEAR-XR ' + purpose + ' v1/' + ticket + '/'), body]),
          privateKey,
        ).toString('base64url'),
      },
    });
  assert.equal((await send(await challenge(), 'journal')).status, 403);
  const ticket = await challenge();
  assert.equal((await send(ticket, 'discord')).status, 200);
  assert.equal((await send(ticket, 'discord')).status, 403);
  assert.deepEqual((await state()).updates, { running: true, changed: 100 });

  const stopped = { running: false, changed: 102 };
  body = gzipSync(JSON.stringify({ status: stopped, updates: { ...record, changed: 103 } }));
  for (let i = 0; i < 2; i++) assert.equal((await send(await challenge(), 'discord')).status, 200);
  const data = await (
    await fetch(url + 'journal/export', { headers: { Authorization: 'Bearer ' + admin } })
  ).json();
  assert.deepEqual(
    data.entries.map((e) => e.title),
    ['Site status stopped'],
  );
});
