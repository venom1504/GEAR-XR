// Only the Mac has a signing key. A one-use server nonce binds each transfer to
// this process, even after a restart. Never accept a key from a request.
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
const nonce = () => randomBytes(24).toString('base64url');
export function createSync(publicKey, journal, purpose = 'journal') {
  if (!publicKey) return null;
  const key = createPublicKey({
    key: Buffer.from(publicKey, 'base64'),
    format: 'der',
    type: 'spki',
  });
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Invalid sync verification key');
  const instance = nonce(),
    pending = new Map();
  return async function (req, send) {
    if (req.method === 'GET') {
      const ticket = nonce();
      while (pending.size >= 128) pending.delete(pending.keys().next().value);
      pending.set(ticket, Date.now() + 60000);
      return send(200, { ticket, instance });
    }
    const ticket = req.headers['x-office-ticket'];
    const expiry = pending.get(ticket);
    if (req.method !== 'POST' || !expiry || expiry <= Date.now())
      return send(403, { error: 'Request a fresh sync challenge.' });
    pending.delete(ticket);
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 6 * 1024 * 1024)
        return send(413, { error: 'Split the sync into smaller batches.' });
      chunks.push(chunk);
    }
    const payload = Buffer.concat(chunks);
    const signature = Buffer.from(req.headers['x-office-signature'] || '', 'base64url');
    if (
      !verify(
        null,
        Buffer.concat([Buffer.from('GEAR-XR ' + purpose + ' v1/' + ticket + '/'), payload]),
        key,
        signature,
      )
    )
      return send(403, { error: 'Invalid signature.' });
    const rows = JSON.parse(
      gunzipSync(payload, { maxOutputLength: 16 * 1024 * 1024 }).toString('utf8'),
    );
    return send(200, await journal.merge(rows));
  };
}
