import { timingSafeEqual } from 'node:crypto';

export function scheduler(env, request = fetch) {
  if (!env.GEAR_SCHEDULER) return null;
  const { origin, key } = JSON.parse(env.GEAR_SCHEDULER);
  if (
    !/^https:\/\/gear-xr-bots\.[a-z0-9-]+\.workers\.dev$/.test(origin) ||
    !/^[a-f0-9]{64}$/.test(key)
  )
    throw Error('Incorrect scheduler configuration');
  const authorization = 'Bearer ' + key;
  return {
    accepts(req) {
      const received = Buffer.from(req.headers.authorization || '');
      return (
        req.method === 'POST' &&
        received.length === authorization.length &&
        timingSafeEqual(received, Buffer.from(authorization))
      );
    },
    async report() {
      const response = await request(origin + '/status', {
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
        headers: { Authorization: authorization },
      });
      if (!response.ok) throw Error('No scheduler report');
      const { enabled, report } = await response.json();
      if (enabled !== true && enabled !== false) throw Error('Invalid schedule');
      if (!enabled) return null;
      const result = {};
      const now = Date.now();
      for (const [name, limit] of Object.entries({
        status: 180000,
        updates: 480000,
        journal: 180000,
      })) {
        const item = report?.[name];
        const checked = Number.isSafeInteger(item?.checked) ? item.checked : 0;
        result[name] = {
          checked,
          running: item?.running === true && checked <= now + 60000 && now - checked < limit,
        };
      }
      return result;
    },
  };
}
