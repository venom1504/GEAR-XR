import { recordLabel } from './network.js';
// One announcement per observed change, even if an event touches several edges.
// The first snapshot for each access level is a baseline, never a replay queue.
export function tracker() {
  let previous, scope;
  const archiveTimes = new Map();
  const seen = new Set(),
    teammates = new Set();
  return function update(rows, audience, now) {
    const before = scope === audience ? previous : null;
    if (!before || !rows.length) {
      seen.clear();
      teammates.clear();
      archiveTimes.clear();
    }
    scope = audience;
    previous = rows.length ? new Map(rows.map((r) => [r.id, r.status])) : null;
    const notices = [],
      changes = [],
      starts = new Set();
    const jobs = new Map(), saves = new Map();
    for (const row of rows) {
      const { id, status, title, source, at } = row;
      // A published inventory is evidence, not a stream of new jobs.
      if (row.topic === 'files' || row.topic === 'tests') continue;
      const first = !seen.has(id);
      seen.add(id);
      if (source === 'Shared chat' || source === 'AI handoff') {
        // A reconnect or delayed backup must never make old chat history fire.
        if (before && first && row.connectionId && Number.isFinite(at) &&
            now - at <= 300000 && at <= now + 60000) {
          let notice = saves.get(row.connectionId);
          if (!notice) {
            notice = { row, records: [], label: source === 'Shared chat' ? 'Message saved' : 'Note saved',
              detail: row.credit + ' → ' + row.provider + ' → Second Brain' };
            saves.set(row.connectionId, notice);
            notices.push(notice);
          }
          notice.records.push(row);
          notice.row = row;
          if (notice.records.length > 1)
            notice.label = notice.records.length + ' entries saved';
        }
        continue;
      }
      if (source === 'Codex save') {
        if (before && first && Number.isFinite(at) && now - at <= 300000 && at <= now + 60000)
          notices.push({row,label:'Message saved',detail:row.credit + ' → Codex → Second Brain'});
        continue;
      }
      const person = source === 'Connections' && title.match(/^(.+) connected · browser$/);
      if (person) {
        const name = (row.credit || person[1]).trim().toLowerCase();
        if (teammates.has(name)) continue;
        teammates.add(name);
      }
      if (source === 'Discord archive') {
        const last = archiveTimes.get(row.topic) || 0;
        if (Number.isFinite(at) && at > last && at <= now + 60000) {
          archiveTimes.set(row.topic, at);
          if (before && now - at <= 300000)
            notices.push({row,label:'Second Brain updated',detail:title});
        }
        continue;
      }
      if (!before || !Number.isFinite(at) || at > now + 60000) continue;
      const changed = before.has(id) && before.get(id) !== status;
      if (!first && !changed) continue;
      if (id.startsWith('run:') && row.preset) {
        // A quick check can queue, start and finish between polls.
        if (now - at <= 300000 && ['running', 'passed', 'failed'].includes(status)) {
          const key = id.replace(/:(running|passed|failed)$/, '');
          if (!jobs.has(key) || status !== 'running') jobs.set(key, row);
        }
        continue;
      }
      if (id.startsWith('process:')) {
        if (status === 'running') starts.add(id.slice(8));
        continue;
      }
      // Probes update in place. A heartbeat is not a new connection.
      if (id.startsWith('site:') && !changed) continue;
      const github = /^(commit|push|ci):/.test(id);
      if (!changed && now - at > (github ? 960000 : 45000)) continue;
      if (source === 'Connections') {
        const join = title.match(/^(.+) connected · (browser|worker|compute enabled)$/);
        if (join)
          notices.push({
            row,
            label: join[2] === 'browser' ? 'New teammate connected' : 'Worker connected',
            detail: join[1],
          });
      } else if (source === 'AI connection') {
        notices.push({ row, label: 'AI connected', detail: title });
      } else if (source === 'Discord' && title.endsWith(' started')) {
        starts.add(row.topic === 'statusBot' ? 'status' : 'updates');
      } else if (id.startsWith('preset:')) {
        notices.push({ row, label: 'New bot added', detail: title });
      } else if (first || id.startsWith('site:') || id.startsWith('ci:')) {
        changes.push(row);
      }
    }
    for (const row of jobs.values())
      notices.push({ row, label: row.status === 'running' ? 'Bot activated' : 'Check ' + row.status, detail: row.title });
    for (const key of starts) {
      const name = {status:'Site status',updates:'Code updates',journal:'Discord Journal'}[key];
      const row =
        rows.findLast(
          (r) => r.source === 'Discord' && r.title === name + ' started' && now - r.at <= 45000,
        ) || rows.find((r) => r.id === 'process:' + key);
      if (row) notices.push({ row, label: 'Bot connected', detail: name });
    }
    // The team may also see the journal entry for the same probe transition.
    const batch = changes.filter(
      (r) =>
        !r.id.startsWith('site:') ||
        !changes.some((x) => x.source === 'Website status' && x.title === r.title),
    );
    if (batch.length) {
      const row = batch.at(-1);
      notices.push({
        row,
        records: batch,
        label:
          batch.length === 1 ? 'New neural connection' : batch.length + ' new neural connections',
        detail: row.title,
      });
    }
    return notices;
  };
}

export function achievements(open, activate) {
  const host = document.createElement('div');
  host.className = 'achievements';
  host.setAttribute('role', 'status');
  host.setAttribute('aria-live', 'polite');
  document.body.append(host);
  // Map activity and popup reading time have separate clocks. Only waiting
  // needs to fire. Pending notices have already reached the map.
  const waiting = [], pending = [];
  let timer, wakeTimer;
  function reset() {
    clearTimeout(timer);
    clearTimeout(wakeTimer);
    waiting.length = pending.length = 0;
    host.replaceChildren();
  }
  // Retain only the newest unseen save per bot while the user is in Discord.
  const deferred = new Map();
  function remember(notices, fired = false) {
    const until = Date.now() + 300000;
    for (const notice of notices) {
      const { row } = notice;
      let key;
      if (row.connectionId) key = row.connectionId;
      else if (row.source === 'Codex save') key = row.id;
      else if (notice.replay) key = 'local-replay';
      else if (row.preset && ['passed', 'failed'].includes(row.status)) key = 'preset:' + row.preset;
      else if (row.source === 'Discord archive') key = row.topic;
      if (key) deferred.set(key, { notice, until, fired });
    }
  }
  function flush() {
    clearTimeout(wakeTimer);
    if (document.hidden || (!waiting.length && !pending.length)) return;
    if (document.querySelector('.brainWelcome')) {
      wakeTimer = setTimeout(flush, 300);
      return;
    }
    // One draw for the entire snapshot, even while a popup is held open.
    const records = [];
    for (const notice of waiting) {
      if (notice.replay) notice.replay();
      else records.push(...(notice.records || [notice.row]));
    }
    if (records.length) activate(records);
    pending.push(...waiting);
    waiting.length = 0;
    if (pending.length && !host.childElementCount) next();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      remember(pending, true);
      remember(waiting);
      reset();
    } else {
      for (const { notice, until, fired } of deferred.values())
        if (until > Date.now()) (fired ? pending : waiting).push(notice);
      deferred.clear();
      flush();
    }
  });
  function next() {
    clearTimeout(timer);
    host.replaceChildren();
    if (!pending.length) return;
    if (document.hidden || document.querySelector('.brainWelcome')) return flush();
    const { row, label, detail, records, replay } = pending.shift();
    const box = document.createElement('div');
    box.className = 'unlock';
    box.innerHTML =
      '<button class="inspectUnlock"><svg aria-hidden="true" viewBox="0 0 48 48"><path d="M24 2 43 13v22L24 46 5 35V13Z"/><path d="M12 30 23 16 35 28 12 30 26 36 35 28"/><g><circle cx="12" cy="30" r="3"/><circle cx="23" cy="16" r="4"/><circle cx="35" cy="28" r="3"/><circle cx="26" cy="36" r="2"/></g></svg><span><strong></strong><span></span><small></small></span></button><button class="dismissUnlock" aria-label="Dismiss achievement">×</button>';
    box.querySelector('strong').textContent = label;
    box.querySelector('span span').textContent = detail;
    box.querySelector('small').textContent = replay ? 'Local visualization only' : [recordLabel(row) || row.worker, row.source]
      .filter(Boolean)
      .join('  ·  ');
    box.querySelector('.inspectUnlock').onclick = () => {
      open(row.id, records || [row]);
      next();
    };
    box.querySelector('.dismissUnlock').onclick = next;
    host.append(box);
    const resume = () => {
      clearTimeout(timer);
      timer = setTimeout(next, 5100);
    };
    box.onmouseenter = () => clearTimeout(timer);
    box.addEventListener('focusin', () => clearTimeout(timer));
    box.onmouseleave = resume;
    box.addEventListener('focusout', resume);
    resume();
  }
  return {
    clear() { deferred.clear(); reset(); },
    pause(value) {
      host.classList.toggle('quiet', value);
    },
    add(notices) {
      if (!notices.length) return;
      if (document.hidden) return remember(notices);
      waiting.push(...notices);
      flush();
    },
  };
}

export function notificationTargets(graph, records) {
  const ids = new Set();
  for (const row of records) {
    const node = graph.nodes.get(row.id);
    if (!node) continue;
    ids.add(node.id);
    if (row.connectionId) {
      const agent = graph.nodes.get(row.connectionId);
      if (agent?.owner) {
        ids.add(agent.id);
        ids.add(agent.owner.id);
      }
      continue;
    }
    for (const edge of node.links || []) {
      if (edge.a === node && (edge.b.person || edge.b.hub || edge.b.id.startsWith('preset:')))
        ids.add(edge.b.id);
    }
  }
  return ids;
}

// Inspection can show every connection. A pulse belongs only to the source
// of the event. Never infer work from a message, file link or related check.
export function firingSources(graph, records) {
  const result = new Set();
  for (const row of records) {
    if (!graph.nodes.has(row.id)) continue;
    if (row.source === 'Shared chat' || row.source === 'AI handoff') {
      // Queued notifications can outlive a revocation. Check the current
      // graph instead of sending a stale signal to a replacement AI.
      const agent = graph.nodes.get(row.connectionId);
      if (agent?.owner && agent.item.agent === row.agent && agent.owner.title === row.credit)
        result.add(agent.id);
      continue;
    }
    if (row.id.startsWith('process:') || row.id.startsWith('preset:') ||
        row.source === 'Discord' || row.source === 'Discord discussion') continue;
    if (row.preset) {
      if (['running','passed','failed'].includes(row.status))
        result.add('preset:' + row.preset);
      continue;
    }
    if (row.related) continue;
    if (graph.routes.has(row.topic)) result.add(row.topic);
    for (const edge of graph.nodes.get(row.id).links || [])
      if (edge.a.id === row.id && edge.b.person) result.add(edge.b.id);
  }
  return result;
}

// Several saves can share one route to the orb. Mark each original record
// separately, without ever turning a related node into another firing route.
export function startPulses(graph, records, pulses, until) {
  const sources = new Set();
  for (const row of records) {
    const keys = firingSources(graph, [row]);
    if (!keys.size) continue;
    if (!graph.routes.has(row.id)) pulses.set(row.id, until);
    for (const key of keys) sources.add(key);
  }
  for (const key of sources) pulses.set(key, until);
  return sources;
}
