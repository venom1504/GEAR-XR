import { randomUUID } from 'node:crypto';
import { check } from './journal.mjs';

// A room lasts only while its owner keeps the sharing panel open.
export function createRooms(now = Date.now) {
  const rooms = new Map();
  function expire() {
    for (const [id, r] of rooms) if (r.until <= now()) rooms.delete(id);
  }
  function leave(owner, device) {
    for (const [id, r] of rooms) if (r.owner === owner && r.device === device) rooms.delete(id);
  }
  function handle(b, owner, author, until = Infinity) {
    expire();
    const device = b.deviceId;
    const mine = [...rooms.values()].find((r) => r.owner === owner && r.device === device);
    const ttl = Math.min(until, now() + 20000);
    if (b.action === 'open') {
      if (mine || rooms.size >= 40) throw Error('Room limit');
      const id = randomUUID();
      rooms.set(id, {
        id,
        device,
        owner,
        author,
        title: check(b.title, 100),
        messages: [],
        until: ttl,
      });
      return { id };
    }
    if (b.action === 'stop') {
      leave(owner, device);
      return {};
    }
    if (b.action === 'poll') {
      if (mine) mine.until = ttl;
      const list = [...rooms.values()].map(({ id, title, author }) => ({ id, title, author }));
      const selected = rooms.get(b.room);
      return { list, mine: mine?.id, messages: selected?.messages || [] };
    }
    const room = rooms.get(b.room);
    if (!room || b.action !== 'send') throw Error('Unavailable');
    append(room, author, b.body);
    return {};
  }
  function append(room, author, body) {
    if (room.messages.length >= 60) throw Error('Room full');
    room.messages.push({ author, body: check(body, 3000), at: now() });
  }
  function relay(grant, id, body) {
    expire();
    const room = rooms.get(id);
    if (!room || room.owner !== grant.owner || !grant.write) throw Error('Unavailable');
    if (body !== undefined) {
      append(room, grant.client + ' · AI', body);
      return { sent: true };
    }
    return { title: room.title, messages: room.messages.slice(-10) };
  }
  return {
    handle,
    relay,
    expire,
    leave,
    removeOwner(owner) {
      for (const [id, r] of rooms) if (r.owner === owner) rooms.delete(id);
    },
    clear: () => rooms.clear(),
  };
}
