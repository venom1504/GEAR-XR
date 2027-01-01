import { createHmac } from 'node:crypto';
import { privateRepo } from './journal-git.mjs';
import { encryptedStore } from './journal-store.mjs';

// One Office instance owns the branch. Only the latest encrypted snapshot
// is loaded. A stale writer cannot replace a newer revocation.
export function accessStore(env, backend) {
  const { GEAR_ACCESS_REPO: repo, GEAR_ACCESS_SSH: ssh, GEAR_ACCESS_KEY: key } = env;
  if (!backend && (repo || ssh || key)) {
    if (
      !repo ||
      !ssh ||
      !key ||
      repo.toLowerCase() === env.GEAR_JOURNAL_REPO?.toLowerCase() ||
      key === env.GEAR_JOURNAL_KEY ||
      ssh === env.GEAR_JOURNAL_SSH
    )
      throw Error('Incomplete or shared access store');
    backend = privateRepo({ GEAR_JOURNAL_REPO: repo, GEAR_JOURNAL_SSH: ssh }, true);
  }
  const store = backend && encryptedStore(backend, key);
  const access = new Map(),
    grants = new Map(),
    configured = new Map();
  for (const role of ['admin', 'worker']) {
    const hash = env['GEAR_' + role.toUpperCase() + '_HASH'];
    if (!/^[0-9a-f]{64}$/.test(hash) || configured.has(hash))
      throw Error('Configure unique office access hashes');
    configured.set(hash, {
      role,
      ...(role === 'admin'
        ? {
            name:
              env.GEAR_OWNER_NAME ||
              (env.GEAR_OFFICE_URL?.replace(/\/$/, '') === 'https://gear-xr-office.onrender.com'
                ? 'Ritvik'
                : undefined),
          }
        : {}),
    });
  }
  function restore(data) {
    access.clear();
    grants.clear();
    for (const [k, v] of configured) access.set(k, { ...v });
    if (!data) return;
    if (data.version !== 1) throw Error('Unknown access version');
    const saved = data.ownerProfile;
    if (saved && saved.owner === env.GEAR_ADMIN_HASH) {
      const { name, github, alias } = saved;
      Object.assign(access.get(saved.owner), { name, github, alias, profileSet: true });
    }
    for (const [k, v] of data.invites) {
      if (
        !v.invited ||
        !['worker', 'member'].includes(v.role) ||
        !/^[0-9a-f]{64}$/.test(k) ||
        configured.has(k)
      )
        throw Error('Invalid invitation');
      access.set(k, v);
    }
    // Old snapshots can contain multiple registrations for the same provider.
    // Keep the latest authorization, even if an earlier one was refreshed later.
    const latest = new Map();
    for (const g of data.grants) {
      const user = access.get(g.owner);
      if (!user || user.role === 'worker' || (g.chat && user.role !== 'admin' && !user.chat))
        continue;
      const slot = JSON.stringify([g.owner, g.client]);
      const prior = latest.get(slot);
      if (prior && prior.createdAt > g.createdAt) continue;
      if (prior) grants.delete(prior.id);
      latest.set(slot, g);
      grants.set(g.id, { ...g, used: new Set(g.used) });
    }
  }
  restore();
  let tail = Promise.resolve(),
    loaded = !store,
    revision = 0,
    retryAt = 0;
  const unavailable = () =>
    Object.assign(Error('Access storage unavailable. Retry in a moment.'), { status: 503 });
  function sequence(fn) {
    const work = tail.then(fn);
    tail = work.catch(() => {});
    return work;
  }
  async function load() {
    if (loaded) return;
    if (Date.now() < retryAt) throw unavailable();
    try {
      const rows = await store.load();
      if (rows.length > 1) throw Error('Unexpected snapshots');
      restore(rows[0]);
      loaded = true;
      revision++;
    } catch {
      retryAt = Date.now() + 5000;
      throw unavailable();
    }
  }
  function snapshot() {
    const owner = env.GEAR_ADMIN_HASH;
    const { name, github, alias, profileSet } = access.get(owner);
    return {
      ownerProfile: profileSet ? { owner, name, github, alias } : undefined,
      version: 1,
      invites: [...access].filter(([, c]) => c.invited),
      grants: [...grants.values()].map(({ confirmation, ...g }) => ({ ...g, used: [...g.used] })),
    };
  }
  // Callers mutate synchronously under this lock. Do not release a freshly
  // issued credential until the remote has acknowledged the new state.
  function change(fn) {
    return sequence(async () => {
      await load();
      const result = fn();
      if (result === false) return false;
      try {
        if (store) {
          const state = snapshot();
          if (Buffer.byteLength(JSON.stringify(state)) > 7 * 1024 * 1024)
            throw Error('Access store full');
          await store.save([state]);
        }
      } catch {
        loaded = false;
        restore();
        throw unavailable();
      }
      revision++;
      return result;
    });
  }
  return {
    access,
    grants,
    change,
    ready: () => sequence(load),
    durable: !!store,
    get revision() {
      return revision;
    },
    secret:
      env.GEAR_CONNECTOR_SECRET ||
      (store
        ? createHmac('sha256', Buffer.from(key, 'hex'))
            .update('office-registration-v1')
            .digest('hex')
        : undefined),
  };
}
