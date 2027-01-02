import { isMessage, chronological } from './transcript.mjs';
import { notes } from './credits.mjs';
import { createHash, randomUUID } from 'node:crypto';

const fingerprint = (s) => createHash('sha256').update(s).digest('hex');
const error = (status, message) => Object.assign(Error(message), { status });
const busy = () => error(503, 'Journal storage is unavailable. Try again in a moment.');
// Never archive access keys, credential URLs or common secrets, including in bot summaries.
const secret =
  /(?:\b[\da-f]{64}\b|\b(?:gx_|gh[pousr]_|github_pat_|sk-|rnd_|xox[baprs]-)[\w-]{15,}|bearer\s+[\w.\-]{16,}|(?:password|api[_-]?key|client_secret|access_token)\s*[:=]\s*\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----|https?:\/\/[^/\s]+\/api\/(?:v\d+\/)?webhooks\/\S+|\b\w+:\/\/[^/:\s]+:[^/@\s]+@)/gi;
const sanitize = (s) =>
  String(s || '')
    .replace(secret, '[redacted]')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
const scrub = s => sanitize(s).trim();
export const check = (s, max) => {
  if (typeof s !== 'string' || !s.trim() || s.length > max)
    throw error(400, 'Provide a title and text within the character limits.');
  if (s.match(secret)) throw error(400, 'This looks like a credential. Remove it before sharing.');
  return scrub(s);
};
function splitText(text) {
  const parts = [];
  while (text.length > 10000) {
    let at = text.lastIndexOf('\n', 9999) + 1;
    if (at < 5000) at = 10000;
    if (/[\uD800-\uDBFF]/.test(text[at - 1])) at--;
    parts.push(text.slice(0, at));
    text = text.slice(at);
  }
  parts.push(text);
  return parts;
}
const bounds = (n, min, max, def) => Math.max(min, Math.min(max, Math.floor(Number(n) || def)));

export function createJournal(storage) {
  const records = new Map();
  const unsynced = new Set();
  let lastSync = 0;
  const pending = new Map();
  let initialized = false,
    lastFailure = false,
    chain = Promise.resolve();
  function locked(task) {
    const result = chain.then(task);
    chain = result.catch(() => {});
    return result;
  }
  async function load() {
    if (initialized) return;
    try {
      for (const record of await storage.load()) remember(record);
      initialized = true;
    } catch {
      throw busy();
    }
  }
  async function commit(batch) {
    await load();
    const fresh = batch.filter((e) => !records.has(e.id));
    if (fresh.length) {
      try {
        await storage.save(fresh);
        lastFailure = false;
      } catch {
        lastFailure = true;
        throw busy();
      }
      for (const e of fresh) {
        remember(e);
        if (storage.mirror) unsynced.add(e.id);
      }
    }
    return fresh;
  }
  // Automatic events can arrive in bursts. Keep them pending until the backing
  // store acknowledges them. Manual writes never report success on a failed save.
  let flushing = false;
  function event(source, title, body, eventId) {
    enqueue({
      id: 'run:office:' + (eventId || randomUUID()),
      at: Date.now(),
      source,
      author: 'Office',
      title: scrub(title),
      body: scrub(body),
    });
    void flush();
  }
  // Only expose changes visible to this reader.
  let shared = 0;
  function remember(row) {
    if (!records.has(row.id) && !row.restricted) shared++;
    records.set(row.id, row);
  }
  function version(chat) {
    return chat ? records.size : shared;
  }
  function enqueue(e) {
    if (!records.has(e.id)) pending.set(e.id, e);
  }
  async function flush() {
    if (flushing) return chain;
    flushing = true;
    try {
      await locked(async () => {
        await load();
        while (pending.size) {
          const batch = [...pending.values()].slice(0, 250);
          await commit(batch);
          for (const e of batch) pending.delete(e.id);
        }
      });
    } catch {
      lastFailure = true;
    } finally {
      flushing = false;
    }
  }
  function activity({
    id,
    station,
    title,
    preset,
    status,
    updatedAt,
    worker,
    summary,
    requestedBy,
  }) {
    if (!['ids', 'ml'].includes(station)) return;
    const who = scrub(worker).slice(0, 60) || 'Office queue';
    enqueue({
      id: 'run:' + id + ':' + status,
      at: updatedAt,
      source: station === 'ids' ? 'Cell ID bot' : 'ML bot',
      author: who,
      title: scrub(title) + ' · ' + status,
      body: [
        'Preset ' + preset,
        'Run ' + id,
        requestedBy && 'Requested by ' + scrub(requestedBy),
        'Status ' + status,
        scrub(summary),
      ]
        .filter(Boolean)
        .join('\n'),
    });
    void flush();
  }
  function hasCode(sha) {
    return records.has('git:code:' + sha) || pending.has('git:code:' + sha);
  }
  function code(row, patch, truncated) {
    const files = Array.from(patch.matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm), (m) => m[2]).slice(
      0,
      20,
    );
    enqueue({
      id: 'git:code:' + row.sha,
      at: Date.parse(row.date),
      source: 'Code · main',
      author: scrub(row.author),
      title: 'Code · ' + scrub(row.title),
      body: [
        row.url,
        'Full source · https://github.com/venom1504/GEAR-XR/tree/' + row.sha,
        'Files · ' + scrub(files.join(', ')),
        truncated
          ? 'Partial diff · open the commit for the full change.'
          : 'GitHub diff · binary content omitted.',
        scrub(patch),
      ].join('\n'),
    });
    void flush();
  }
  function changes(rows) {
    for (const row of rows) {
      if (row.cached || !/^[a-f0-9]{40}$/i.test(row.sha)) continue;
      enqueue({
        id: 'git:' + row.sha,
        at: Date.parse(row.date),
        source: 'GitHub · main',
        author: scrub(row.author),
        title: scrub(row.title),
        body: 'Commit on main · ' + scrub(row.scope) + '\n' + row.url + '\nDeployment unconfirmed.',
      });
    }
    void flush();
  }
  async function add({ title, body }, author, source = 'Team note', importing = false, chatId) {
    title = check(title, 120);
    const original = body;
    body = check(body, chatId ? 48000 : importing || source === 'AI handoff' ? 500000 : 12000);
    const at = Date.now();
    if (chatId || importing) body = original.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
    const prefix = importing
      ? 'import:' + fingerprint(title + '\n' + body)
      : 'note:' + (chatId || randomUUID());
    const parts = importing || chatId || source === 'AI handoff' ? splitText(body) : [body];
    const rows = parts.map((str, i) => ({
      id: prefix + ':' + i,
      at,
      author: scrub(author).slice(0, 100),
      source,
      title: title + (parts.length > 1 ? ' · ' + (i + 1) + '/' + parts.length : ''),
      body: str,
    }));
    await locked(() => commit(rows));
    return records.get(rows[0].id);
  }
  async function seed(items) {
    if (!Array.isArray(items) || !items.length || items.length > 100)
      throw error(400, 'Provide 1–100 reviewed entries.');
    const at = Date.now();
    const batch = items.map(({ title, body }, i) => {
      title = check(title, 120);
      body = check(body, 12000);
      return {
        id: 'project:' + fingerprint(title + '\n' + body),
        title,
        body,
        author: 'GEAR-XR',
        at: at - i,
        source: i === 0 ? 'Project brief' : 'Project history',
      };
    });
    const fresh = await locked(() => commit([...new Map(batch.map((e) => [e.id, e])).values()]));
    return { added: fresh.length };
  }
  // Restricted archive messages never enter the shared search index or brief.
  // Only the dedicated local archiver can add these, never a member or an AI.
  async function archive(messages) {
    if (!Array.isArray(messages) || !messages.length || messages.length > 3000)
      throw error(400, 'Invalid chat batch.');
    const rows = [];
    for (const message of messages) {
      const { timestamp, speaker, text } = message || {};
      const at = Date.parse(timestamp);
      if (
        !Number.isFinite(at) ||
        at < 0 ||
        typeof speaker !== 'string' ||
        !speaker.trim() ||
        speaker.length > 60 ||
        typeof text !== 'string' ||
        text.length > 500000 ||
        !text.trim()
      )
        throw error(400, 'Invalid message.');
      const cleaned = sanitize(text);
      const parts = splitText(cleaned);
      const prefix = 'chat:' + fingerprint(JSON.stringify([timestamp, speaker, cleaned]));
      const preview = cleaned
        .replace(/^# Files [\s\S]*?## My request:/, '')
        .replace(/\s+/g, ' ')
        .trim();
      for (const [i, body] of parts.entries()) {
        rows.push({
          id: prefix + ':' + i,
          at,
          author: speaker,
          source: 'Restricted chat',
          restricted: true,
          title:
            (preview.slice(0, 88) || 'Message') +
            (preview.length > 88 ? '…' : '') +
            (parts.length > 1 ? ' · ' + (i + 1) + '/' + parts.length : ''),
          body,
        });
      }
    }
    const fresh = await locked(() => commit([...new Map(rows.map((e) => [e.id, e])).values()]));
    return { added: fresh.length };
  }
  // The Mac sends only entries already committed to encrypted storage.
  // Returning a row in a future sync acknowledges the backup, even on retries.
  async function merge(rows) {
    if (!Array.isArray(rows) || rows.length > 25000) throw error(400, 'Invalid sync.');
    const clean = rows.map((row) => {
      const { id, title, body, author, source, at } = row || {};
      if (
        typeof id !== 'string' ||
        !/^(git|note|run|project|import|chat):/.test(id) ||
        !Number.isFinite(at) ||
        ![title, body, author, source].every((s) => typeof s === 'string') ||
        body.length > 500000
      )
        throw error(400, 'Invalid journal entry.');
      return {
        id,
        title,
        body,
        author,
        source,
        at,
        ...(id.startsWith('chat:') || row.restricted ? { restricted: true } : {}),
      };
    });
    await locked(() => commit(clean));
    for (const e of clean) unsynced.delete(e.id);
    lastSync = Date.now();
    return {
      pending: [...unsynced].slice(0, 200).map((id) => records.get(id)),
      total: records.size,
    };
  }
  async function read({
    filter = '',
    chat = false,
    query = '',
    id = '',
    limit = 20,
    offset = 0,
    all = false,
  } = {}) {
    if (!initialized) await locked(load);
    const rows = [...records.values()]
      .filter((x) => !x.restricted || chat === true)
      .sort((a, b) => b.at - a.at);
    const brief =
      rows.find((e) => e.source === 'Project brief')?.body ||
      'GEAR-XR · Mouse brain atlas. No project briefing has been shared yet.';
    const keywords = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].slice(0, 16);
    let selected = rows;
    if (!id && filter === 'transcript') selected = rows.filter(isMessage).sort(chronological);
    if (!id && filter === 'chat')
      selected = rows.filter((e) => e.restricted && e.author !== 'Update');
    if (!id && filter === 'project') selected = rows.filter((e) => e.id.startsWith('project:'));
    if (!id && filter === 'code') selected = rows.filter((e) => e.id.startsWith('git:'));
    if (!id && filter === 'notes') selected = rows.filter((e) => /^(import|note):/.test(e.id));
    if (!id && filter === 'activity') selected = rows.filter((e) => /^(run|git):/.test(e.id));
    if (id) selected = rows.filter((e) => e.id === id);
    else if (keywords.length) {
      const rank = (e) => {
        const title = e.title.toLowerCase(),
          body = (e.author + ' ' + e.source + ' ' + e.body).toLowerCase();
        return keywords.reduce((s, k) => s + (title.includes(k) ? 5 : body.includes(k) ? 1 : 0), 0);
      };
      selected = selected
        .map((e) => [rank(e), e])
        .filter(([score]) => score)
        .sort(([a], [b]) => filter === 'transcript' ? 0 : b - a)
        .map(([, e]) => e);
    }
    const start = bounds(offset, 0, selected.length, 0);
    return {
      brief,
      storage: storage.mirror
        ? (lastSync
            ? 'Synced ' + new Date(lastSync).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
            : 'Waiting for Mac sync') +
          (unsynced.size ? ' · ' + unsynced.size + ' awaiting backup' : '')
        : storage.label + (lastFailure ? ' · Save failed, retrying activity' : ''),
      total: selected.length,
      entries: all ? selected : selected.slice(start, start + bounds(limit, 1, 50, 20)),
    };
  }
  async function activityRows(owner = false) {
    if (!initialized) await locked(load);
    // Only the signed Mac thread sync issues these receipts. Never pass
    // transcript fields or the original chat ID into the map.
    const signals = [];
    if (owner === true) {
      for (const r of records.values()) {
        if (r.restricted && r.source === 'Codex · Ritvik' && /^chat:[a-f0-9]{64}:0$/.test(r.id))
          signals.push({id:'run:codex:' + fingerprint(r.id), at:r.at, source:'Codex save', author:'Ritvik'});
      }
    }
    return signals.concat([...records.values()].filter(
      (r) =>
        !r.restricted && (notes.has(r.source) || /^(run:|project:|git:[a-f0-9]{40}$)/.test(r.id)),
    ));
  }
  // Signed local test summaries enter the same encrypted backup as Office jobs.
  async function reports(batch) {
    if (!Array.isArray(batch) || batch.length > 500) throw error(400, 'Invalid run list');
    const rows = batch.map(({ source, title, body, at }) => {
      if (
        !['Local ML report', 'Local viewer test', 'Code updates', 'Render deployment'].includes(
          source,
        ) ||
        !Number.isSafeInteger(at) ||
        at < 0 ||
        at > Date.now() + 60000
      )
        throw error(400, 'Invalid report');
      const row = {
        at,
        source,
        title: check(title, 180),
        body: check(body, 2000),
        author: 'Local archive',
      };
      return { ...row, id: 'run:archive:' + fingerprint(JSON.stringify(row)) };
    });
    const saved = await locked(() => commit([...new Map(rows.map((r) => [r.id, r])).values()]));
    return {
      added: saved.length,
      stored: rows.length,
      awaitingBackup: rows.filter((row) => unsynced.has(row.id)).length,
    };
  }
  return {
    reports,
    activityRows,
    code,
    hasCode,
    version,
    event,
    read,
    add,
    archive,
    seed,
    activity,
    changes,
    flush,
    merge,
  };
}
