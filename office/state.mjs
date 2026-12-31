import { randomUUID } from 'node:crypto';
export function makeQueue(
  catalog,
  emit,
  notify,
  now = Date.now,
  runningChanged = () => {},
  onJob = () => {},
) {
  const devices = new Map(),
    jobs = [];
  const presets = new Map(catalog.map((p) => [p.id, p]));
  const active = (j) => ['queued', 'running'].includes(j.status);
  const running = (j) => j.status === 'running' && !j.cancel;
  const snapshot = () =>
    jobs.filter(running).map(({ id, station, preset }) => ({ id, station, preset }));
  const fail = (status, message) => {
    throw Object.assign(new Error(message), { status });
  };
  function change(j, status, summary = '') {
    const wasRunning = running(j);
    Object.assign(j, { status, summary, updatedAt: now() });
    if (wasRunning !== running(j)) runningChanged(snapshot());
    const text =
      j.title +
      ' · ' +
      status +
      (j.worker ? ' on ' + j.worker : '') +
      (summary ? ' · ' + summary : '');
    onJob(j);
    emit({ station: j.station, text });
    Promise.resolve(notify(j.station, text)).catch(() => {});
  }
  // Collapse tabs for display only. Each tab still needs its own authorized device ID.
  const browserKey = (d) => d.owner + ':' + d.name;
  function hasOtherTab(d) {
    return (
      d.kind === 'browser' &&
      [...devices.values()].some(
        (other) =>
          other !== d &&
          other.online &&
          other.kind === 'browser' &&
          browserKey(d) === browserKey(other),
      )
    );
  }
  function disconnected(d) {
    if (!hasOtherTab(d)) emit({ station: 'team', text: d.name + ' disconnected' });
  }
  function expire() {
    const t = now();
    for (const [key, d] of devices) {
      if (d.online && t - d.seen > (d.kind === 'browser' ? 150000 : 45000)) {
        d.online = false;
        disconnected(d);
      }
      if (t - d.seen > 300000) devices.delete(key);
    }
    for (const j of jobs) {
      if (
        j.target &&
        j.status === 'queued' &&
        (!devices.get(j.target)?.online ||
          !devices.get(j.target).team ||
          !devices.get(j.target).allowed.includes(j.preset) ||
          t - j.createdAt > 45000)
      )
        change(j, 'cancelled', 'Sharing window closed.');
      if (j.status === 'running' && t - j.beat > 90000)
        change(j, 'failed', 'Worker lost contact. Check the computer before retrying.');
      if (j.status === 'queued' && t - j.createdAt > 1800000)
        change(j, 'cancelled', 'No matching computer accepted within 30 minutes.');
    }
  }
  function queue(preset, target, requestedBy, adminName) {
    expire();
    const p = presets.get(preset);
    if (!p) fail(400, 'Unknown preset');
    if (requestedBy) {
      const d = devices.get(target);
      if (!d?.online || !d.team || !d.allowed.includes(preset))
        fail(403, 'That computer is not sharing this check.');
      if (jobs.some((j) => active(j) && (j.target === target || j.device === target)))
        fail(409, 'Computer busy.');
    }
    if (jobs.some((j) => j.preset === preset && active(j)))
      fail(409, 'This check is already queued or running.');
    if (jobs.filter(active).length >= 24) fail(409, 'Queue full');
    const j = { id: randomUUID(), station: p.station, preset, title: p.title, createdAt: now() };
    if (requestedBy) Object.assign(j, { target, requestedBy });
    else if (adminName) j.requestedBy = adminName;
    jobs.unshift(j);
    change(j, 'queued');
    if (jobs.length > 100)
      jobs.splice(
        jobs.findLastIndex((x) => !active(x)),
        1,
      );
    return j;
  }
  function cancel(id) {
    const j = jobs.find((j) => j.id === id);
    if (!j || !active(j)) fail(409, 'Job already finished');
    if (j.status === 'queued') change(j, 'cancelled');
    else if (!j.cancel) {
      j.cancel = true;
      onJob({ ...j, status: 'cancellation requested', updatedAt: now() });
      runningChanged(snapshot());
    }
  }
  function presence(body, owner, kind) {
    expire();
    const { id, name } = body;
    if (
      typeof id !== 'string' ||
      !/^[-a-z0-9]{8,100}$/i.test(id) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 60
    )
      fail(400, 'Invalid device details');
    const prev = devices.get(id);
    if (prev && (prev.owner !== owner || prev.kind !== kind)) fail(403, 'Device mismatch');
    if (!prev && devices.size >= 80) fail(429, 'Device limit reached');
    const allowed =
      kind === 'worker' && body.compute === true && Array.isArray(body.allowed)
        ? catalog.filter((p) => body.allowed.includes(p.id)).map((p) => p.id)
        : [];
    const d = {
      name: name.trim(),
      owner,
      id,
      kind,
      allowed,
      online: true,
      seen: now(),
      team: allowed.length > 0 && body.team === true,
      compute: allowed.length > 0,
      cores: kind === 'worker' ? Number(body.cores) || 0 : 0,
      memoryGB: kind === 'worker' ? Number(body.memoryGB) || 0 : 0,
    };
    devices.set(id, d);
    expire();
    if (!prev?.online && !hasOtherTab(d)) {
      const text = d.name + ' connected · ' + (d.compute ? 'compute enabled' : kind);
      emit({ station: 'team', text });
      Promise.resolve(notify('team', text)).catch(() => {});
    }
    if (kind !== 'worker') return {};
    let j = jobs.find((j) => j.status === 'running' && j.device === id && j.owner === owner);
    if (body.jobId) {
      if (j?.id !== body.jobId) return { job: null, cancel: true };
      j.beat = now();
      return {
        job: null,
        cancel: !!j.cancel || !allowed.includes(j.preset) || (!!j.target && !d.team),
      };
    }
    if (j)
      return {
        job: { id: j.id, preset: j.preset },
        cancel: !!j.cancel || !allowed.includes(j.preset) || (!!j.target && !d.team),
      };
    j = jobs.findLast(
      (j) =>
        j.status === 'queued' &&
        (!j.target || (j.target === id && d.team)) &&
        allowed.includes(j.preset),
    );
    if (!j) return { job: null, cancel: false };
    Object.assign(j, { device: id, owner, worker: d.name, beat: now() });
    change(j, 'running');
    return { job: { id: j.id, preset: j.preset }, cancel: false };
  }
  function result({ id, jobId, status, summary }, owner) {
    const j = jobs.find((j) => j.id === jobId);
    if (!j || j.owner !== owner || j.device !== id) fail(403, 'No matching assignment');
    if (!['passed', 'failed', 'cancelled'].includes(status)) fail(400, 'Invalid result');
    if (j.status !== 'running') {
      if (j.status === status) return;
      fail(409, 'Job closed');
    }
    change(j, status, typeof summary === 'string' ? summary.slice(0, 320) : '');
  }
  function view() {
    expire();
    const online = new Map();
    for (const d of devices.values()) {
      if (!d.online) continue;
      const key = d.kind === 'browser' ? browserKey(d) : d.id;
      if (!online.has(key) || online.get(key).seen < d.seen) online.set(key, d);
    }
    return {
      devices: [...online.values()].map(({ owner, ...d }) => d),
      jobs: jobs.map(({ owner, beat, ...j }) => j),
    };
  }
  return {
    renameOwner(owner, name) {
      for (const device of devices.values())
        if (device.owner === owner && device.kind === 'browser') device.name = name;
    },
    removeOwner(owner) {
      for (const [id, device] of devices) if (device.owner === owner) devices.delete(id);
    },
    browserName(id, owner) {
      expire();
      const d = devices.get(id);
      return d?.owner === owner && d.kind === 'browser' && d.online ? d.name : null;
    },
    snapshot,
    queue,
    cancel,
    result,
    presence,
    view,
    expire,
    leave(id, owner) {
      if (devices.get(id)?.owner === owner && devices.get(id).kind === 'browser') {
        const device = devices.get(id);
        devices.delete(id);
        if (device.online) disconnected(device);
      }
    },
  };
}
