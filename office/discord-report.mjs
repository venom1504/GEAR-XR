// Local companion for the two existing monitors. Only process flags, save counts and timestamps leave the Mac.
import { execFileSync } from 'node:child_process';
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolve } from 'node:path';
const base = resolve(process.argv[2]);
const key = createPrivateKey(readFileSync(base + '/private/sync.pem'));
const url = 'https://gear-xr-office.onrender.com/api/discord/report';
function snapshot() {
  return JSON.parse(
    execFileSync(
      'python3',
      [
        '-B',
        '-c',
        `
from pathlib import Path
import json,fcntl
def busy(path):
    if not path.exists(): return False
    with path.open('rb') as f:
        try: fcntl.flock(f,fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError: return True
    return False
s=Path('.status')
ack=s.exists() and s.read_text().strip() in ('confirmed','confirmed-uptime-only','delivery-retry')
files=list(Path('.').glob('updates-[0-9]*.json'))
private=Path('../private')
activity=private/'discord-activity.json'
receipts=json.loads(activity.read_text()) if activity.exists() else {}
print(json.dumps(dict(journal=dict(running=busy(private/'.discord-reader.lock') and activity.exists(),changed=receipts.get('journal',{}).get('changed',0)),receipts=receipts,status=dict(running=busy(s) and ack,changed=int(s.stat().st_mtime*1000) if ack else 0),
updates=dict(running=busy(Path('.updates-lock')) and bool(files),changed=max([int(p.stat().st_mtime*1000) for p in files] or [0])))))
`,
      ],
      { cwd: base + '/discord-status', encoding: 'utf8' },
    ),
  );
}
async function report() {
  const opts = { redirect: 'error', signal: AbortSignal.timeout(60000) };
  const { ticket } = await (await fetch(url, opts)).json();
  if (!/^[a-zA-Z0-9_-]{32}$/.test(ticket)) throw Error();
  const body = gzipSync(JSON.stringify(snapshot()));
  const sig = sign(
    null,
    Buffer.concat([Buffer.from('GEAR-XR discord v1/' + ticket + '/'), body]),
    key,
  );
  const result = await fetch(url, {
    ...opts,
    method: 'POST',
    headers: { 'x-office-ticket': ticket, 'x-office-signature': sig.toString('base64url') },
    body,
  });
  if (!result.ok || !(await result.json()).ok) throw Error();
}
let previous = '';
do {
  let state;
  try {
    await report();
    state = 'Bot status synced';
  } catch {
    state = 'Office unavailable';
  }
  if (state !== previous) console.log(state);
  previous = state;
  if (!process.argv.includes('--watch')) break;
  await sleep(30000);
} while (true);
