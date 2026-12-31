import { knowledgeMap } from './network.js';
const $ = (s) => document.querySelector(s);
const stations = {
  home: ['Overview', '#71e3ff', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  brain: [
    'Brain',
    '#56e5ff',
    'M12 5C9 0 4 4 5 8C0 10 2 15 5 16C4 21 10 23 12 19C15 23 21 20 19 16C24 14 22 8 19 8C20 3 14 1 12 5V19 M5 8l3 2 M19 16l-3-2 M16 9l3-1 M5 16l3-2',
  ],
  sites: ['Uptime', '#61f4b2', 'M2 12h5l3-9 4 18 3-9h5'],
  release: [
    'Releases',
    '#ffbd62',
    'M6 8v8 M6 12c12 0 12-2 12-5 M3 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M3 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M15 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  ],
  ids: ['Cell IDs', '#62a9ff', 'M12 2l9 4v6q0 6-9 10Q3 18 3 12V6z M8 12l3 3 5-6'],
  ml: ['ML lab', '#c196ff', 'M8 3h8 M10 3v7l-7 10q0 1 2 1h14q2 0 2-1l-7-10V3 M7 15h10'],
  team: [
    'Team',
    '#ff8980',
    'M4 21v-2a6 6 0 0 1 12 0v2 M6 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M17 4q5 4 0 7 M18 14q4 1 3 7',
  ],
  discord: ['Discord', '#a1afff', 'M4 5h16v13H9l-5 4z M8 11h1 M15 11h1'],
};
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const time = (s) =>
  s
    ? new Date(s).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Pending';
const btn = (id, text, cls = '') =>
  '<button class="' + cls + '" data-do="' + esc(id) + '">' + esc(text) + '</button>';
const heading = (title, action = '') => '<div class="section">' + title + action + '</div>';
const pill = (status) => '<span class="pill ' + esc(status) + '">' + esc(status) + '</span>';
const link = (url, t) =>
  '<a target="_blank" rel="noopener" href="' + esc(url) + '">' + esc(t) + ' ↗</a>';
const docs = 'https://github.com/venom1504/GEAR-XR/blob/gear-office/office/';
const panel = $('#panel');
let token = sessionStorage.getItem('office') || '',
  name = sessionStorage.getItem('alias') || '',
  view = 'home',
  scene,
  st,
  selected = {},
  lastBeat = 0,
  results = '',
  query = '',
  searchSeq = 0,
  online = false,
  refreshing = false;
const id = crypto.randomUUID();
let recordCount = 0,
  mapVersion = '',
  mapSeq = 0;
const network = knowledgeMap($('#network'), (topic, item) => {
  if (topic) expandMap(false);
  if (!topic) {
    query = '';
    search().catch((e) => message(e.message));
    return;
  }
  searchSeq++;
  query = '';
  showHits(item ? [item] : topic.items, topic.title);
  $('aside').scrollTop = 0;
});
async function refreshMap() {
  const version = [
    st.role,
    st.changes[0]?.sha,
    st.jobs.length,
    ...st.jobs.map((j) => j.updatedAt),
  ].join('-');
  if (version === mapVersion) return;
  mapVersion = version;
  const seq = ++mapSeq;
  try {
    const data = await api('network');
    if (seq !== mapSeq) return;
    network.load(data);
    recordCount = data.reduce((n, g) => n + g.items.length, 0);
    $('#counts').textContent = recordCount + ' records · ' + data.length + ' topics';
  } catch (e) {
    mapVersion = '';
    message(e.message);
  }
}
const roles = () => st?.role === 'admin' || st?.role === 'member';
const admin = () => st?.role === 'admin';
const nav = $('nav');
nav.innerHTML = Object.entries(stations)
  .map(
    ([id, [name, tint, path]]) =>
      '<button data-do="' +
      id +
      '" style="--tint:' +
      tint +
      '"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      path +
      '"/></svg>' +
      name +
      '</button>',
  )
  .join('');
async function api(path, data, key = token) {
  const headers = {};
  if (key) headers.Authorization = 'Bearer ' + key;
  if (data) headers['Content-Type'] = 'application/json';
  const r = await fetch('/api/' + path, {
    headers,
    method: data ? 'POST' : 'GET',
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const obj = await r.json();
  if (!r.ok) throw Object.assign(new Error(obj.error || 'Request failed'), { status: r.status });
  return obj;
}
const active = (j) => ['running', 'queued'].includes(j.status);
function siteList(detail = false) {
  return st.sites
    .map(
      (s) =>
        '<a class="site" href="' +
        esc(s.url) +
        '#mouse" target="_blank" rel="noopener"><div class="grow"><b>' +
        esc(s.name) +
        ' ↗</b><br><small>' +
        esc(new URL(s.url).host) +
        (detail ? '<br>' + time(s.checkedAt) + ' · ' + (s.latencyMs ?? '—') + ' ms' : '') +
        '</small></div><span class="' +
        s.status +
        '"><i class="dot"></i>' +
        s.status +
        '</span></a>',
    )
    .join('');
}
function changes(n = 12) {
  return (
    st.changes
      .slice(0, n)
      .map(
        (c) =>
          '<a class="feed" target="_blank" rel="noopener" href="' +
          esc(c.url) +
          '">' +
          esc(c.title.replace(/\[skip render\]/gi, '').trim()) +
          ' ↗<small>' +
          esc(c.author) +
          ' · ' +
          esc(c.scope) +
          ' · ' +
          time(c.date) +
          '</small></a>',
      )
      .join('') || '<p>Waiting for GitHub data.</p>'
  );
}
function jobs(list) {
  return (
    list
      .map(
        (j) =>
          '<div class="feed"><div class="row"><b class="grow">' +
          esc(j.title) +
          '</b>' +
          pill(j.status) +
          '</div><small>' +
          time(j.createdAt) +
          ' · ' +
          esc(j.worker || 'No assignment') +
          '</small>' +
          (j.summary ? '<p>' + esc(j.summary) + '</p>' : '') +
          (j.cancel && active(j)
            ? 'Stopping…'
            : admin() && active(j)
              ? btn('cancel/' + j.id, 'Cancel')
              : '') +
          '</div>',
      )
      .join('') || '<p>No runs this session.</p>'
  );
}
const locked = () =>
  '<div class="card"><h3>Team access</h3><p>Join to see people, computers, recommendations and check results.</p>' +
  btn('login', 'Connect to office') +
  '</div>';
function overview() {
  const x = st.advice;
  return (
    '<h2>Office overview</h2>' +
    heading('Websites', btn('sites', 'Details →')) +
    siteList() +
    (x
      ? '<div class="card"><div class="tiny">Second brain · Suggested check</div><p>' +
        esc(x.text) +
        '</p>' +
        btn(x.preset ? 'pick/' + x.preset : x.station, 'Review suggestion →') +
        '</div>'
      : locked()) +
    (roles()
      ? heading('Validation queue') +
        jobs(
          st.jobs
            .filter(active)
            .concat(st.jobs.filter((j) => !active(j)))
            .slice(0, 4),
        )
      : '') +
    heading('Latest commits', btn('release', 'View all →')) +
    changes(3) +
    (roles()
      ? heading('Activity') +
        st.events
          .slice(0, 10)
          .map(
            (e) => '<div class="feed">' + esc(e.text) + '<small>' + time(e.at) + '</small></div>',
          )
          .join('')
      : '')
  );
}
function checks() {
  const group = st.catalog.filter((p) => p.station === view);
  const p = group.find((p) => p.id === selected[view]) || group[0];
  selected[view] = p.id;
  const workers = st.devices.filter((d) => d.allowed.includes(p.id));
  const command =
    'python3 office/worker.py --url ' + location.origin + ' --name "My computer" --allow ' + p.id;
  return (
    '<h2>' +
    (view === 'ml' ? 'ML validation' : 'Cell ID checks') +
    '</h2><p>' +
    group.length +
    ' checks · Mouse MERFISH</p><label>Choose a check<select id="preset">' +
    group
      .map(
        (x) =>
          '<option value="' +
          x.id +
          '" ' +
          (p === x ? 'selected' : '') +
          '>' +
          esc(x.title) +
          '</option>',
      )
      .join('') +
    '</select></label><div class="card"><div class="tiny">' +
    (p.network ? 'Uses network · bandwidth applies' : 'Local data') +
    '</div><p>' +
    esc(p.description) +
    '</p>' +
    (roles()
      ? '<p>' +
        esc(
          workers.length
            ? 'Eligible computers · ' + workers.map((d) => d.name).join(', ')
            : 'No eligible computer connected. Queued checks expire in 30 minutes.',
        ) +
        '</p>'
      : '') +
    (admin()
      ? btn('queue/' + p.id, 'Queue check', 'primary')
      : roles()
        ? '<p>Only the owner can queue checks.</p>'
        : btn('login', 'Connect')) +
    '</div>' +
    heading('Allow on your computer') +
    '<code>' +
    esc(command) +
    '</code>' +
    btn('copy', 'Copy command') +
    ' &nbsp; ' +
    link(docs + 'WORKER.md', 'Install guide') +
    (roles() ? heading('Recent runs') + jobs(st.jobs.filter((j) => j.station === view)) : '')
  );
}
function team() {
  return (
    '<h2>Team & compute</h2><p>Joining shows your presence. A worker can accept one approved check at a time. Several workers can run separate checks in parallel.</p>' +
    (roles()
      ? heading('Connected · ' + st.devices.length) +
        st.devices
          .map(
            (d) =>
              '<div class="feed"><div class="row"><b class="grow">' +
              esc(d.name) +
              '</b>' +
              pill(d.compute ? 'compute' : d.kind) +
              '</div><small>' +
              esc(
                d.compute
                  ? (d.cores || '—') +
                      ' logical cores · ' +
                      (d.memoryGB ? d.memoryGB + ' GiB RAM · ' : '') +
                      d.allowed.join(', ')
                  : 'Presence only',
              ) +
              '</small></div>',
          )
          .join('')
      : locked()) +
    (admin()
      ? heading('Private invites') +
        '<p>Copy one key per person or worker. They expire in 24 hours or when the service restarts.</p><div class="row">' +
        btn('member', 'Copy team key') +
        btn('worker', 'Copy worker key') +
        '</div>' +
        btn('revoke', 'Revoke temporary keys')
      : '') +
    heading('Connect a computer') +
    '<p>From the office checkout, run the command below. Use the worker key at the prompt. Stop sharing with Ctrl+C.</p><code>' +
    esc(
      'python3 office/worker.py --url ' +
        location.origin +
        ' --name "My computer" --allow ml-smoke,ids-projection',
    ) +
    '</code>' +
    btn('copy', 'Copy command') +
    ' &nbsp; ' +
    link(docs + 'WORKER.md', 'Install guide') +
    (roles() ? heading('Session') + btn('logout', 'Disconnect ' + name) : '')
  );
}
function render() {
  if (!st) return;
  for (const b of nav.children) b.setAttribute('aria-pressed', String(b.dataset.do === view));
  $('#connect').textContent = roles() ? name : 'Connect';
  $('#counts').textContent = roles()
    ? st.devices.length +
      ' connected · ' +
      st.jobs.filter((j) => j.status === 'running').length +
      ' running · ' +
      st.jobs.filter((j) => j.status === 'queued').length +
      ' queued'
    : st.catalog.length + ' checks · Public view';
  if (view === 'brain') {
    $('#counts').textContent = recordCount + ' records · 7 topics';
    refreshMap();
  }
  scene?.update(st, view);
  let html = '';
  if (view === 'home') html = overview();
  if (view === 'sites')
    html =
      '<h2>Website uptime</h2><p>Checks the two viewer pages about every 90 seconds while the office is awake. This checks reachability only.</p>' +
      siteList(true) +
      (admin() ? heading('Monitoring') + btn('check', 'Check now') : '') +
      '<p>The free server can sleep when idle. Monitoring and alerts pause during sleep.</p>';
  if (view === 'release')
    html =
      '<h2>Releases</h2><p>GitHub commits on main. Author and scope come from the repository. Deployment is unconfirmed.</p>' +
      changes();
  if (view === 'ml' || view === 'ids') html = checks();
  if (view === 'team') html = team();
  if (view === 'brain')
    html =
      '<h2>Project knowledge</h2><p>Choose a cluster to browse a topic or a point to read a record. The moving connections illustrate topics, not model activity.</p><form id="search"><input aria-label="Search project knowledge" id="query" type="search" placeholder="Search ABCA-2, leakage…" value="' +
      esc(query) +
      '"><button>Search</button></form><div id="results">' +
      results +
      '</div>';
  if (view === 'discord')
    html =
      '<h2>Discord channels</h2><p>Each channel receives a separate stream of updates. Connect webhooks in Render to activate delivery.</p>' +
      Object.entries({
        sites: 'Website availability changes',
        release: 'Commits, authors and links',
        ids: 'Cell checks and outcomes',
        ml: 'ML runs and results',
        team: 'New connections',
      })
        .map(
          ([k, t]) =>
            '<div class="feed"><div class="row"><b class="grow">#' +
            {
              ml: 'ml-validation',
              ids: 'cell-id-checks',
              team: 'office-arrivals',
              sites: 'site-status',
              release: 'code-updates',
            }[k] +
            '</b>' +
            (roles() ? pill(st.channels[k] ? 'configured' : 'unlinked') : '') +
            '</div><small>' +
            t +
            '</small></div>',
        )
        .join('') +
      '<p>' +
      link(docs + 'DISCORD.md', 'Discord setup') +
      '</p>';
  if (panel.dataset.html !== html) {
    panel.innerHTML = html;
    panel.dataset.html = html;
  }
}
function message(t) {
  $('#activity').textContent = t;
}
async function search() {
  const seq = ++searchSeq;
  const hits = await api('search?q=' + encodeURIComponent(query));
  if (seq !== searchSeq) return;
  showHits(hits, query ? 'Search results' : 'Project decisions');
}
function showHits(hits, title) {
  results =
    heading(esc(title) + ' · ' + hits.length) +
    hits
      .map(
        (h) =>
          '<div class="card"><h3>' +
          esc(h.title) +
          '</h3><p>' +
          esc(h.text) +
          '</p><small>' +
          (h.url ? link(h.url, h.source) : esc(h.source)) +
          '</small>' +
          (h.preset ? btn('pick/' + h.preset, 'Inspect check') : '') +
          '</div>',
      )
      .join('');
  if (!hits.length) results = '<p>No matching records.</p>';
  render();
}
function go(next) {
  view = next;
  const expanded = view === 'brain';
  $('#scene').hidden = expanded;
  scene?.pause(expanded);
  expandMap(expanded);
  $('#wideMap').hidden = !expanded;
  $('#floorLink').hidden = !expanded;
  network.visible(expanded);
  $('.top h1').textContent = expanded ? 'Second brain' : 'Operations floor';
  $('.top .tiny').textContent = expanded ? 'SHARED MEMORY  /  02' : 'MOUSE ATLAS  /  01';
  if (expanded || location.hash === '#brain')
    history.replaceState(null, '', expanded ? '#brain' : location.pathname);

  render();
  $('aside').scrollTop = 0;
  if (view === 'brain') search().catch((e) => message(e.message));
  if (view === 'home' || view === 'discord') scene?.reset();
  else scene?.focus(view);
}
function clear() {
  mapSeq++;
  mapVersion = '';
  recordCount = 0;
  network.load([]);
  token = '';
  name = '';
  sessionStorage.clear();
  lastBeat = 0;
  query = '';
  results = '';
  searchSeq++;
  if (st) {
    st = {
      sites: st.sites,
      changes: st.changes,
      catalog: st.catalog,
      jobs: [],
      devices: [],
      role: 'visitor',
    };
    go('home');
  }
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  const key = token;
  try {
    if (key && Date.now() - lastBeat > 10000) {
      await api('join', { id, name });
      lastBeat = Date.now();
    }
    const next = await api('state');
    if (token !== key) return;
    const first = !st;
    st = next;
    if (first && location.hash === '#brain') go('brain');
    online = true;
    $('#sync').innerHTML = '<span class="up"><i class="dot"></i>Live</span>';
    render();
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      clear();
      message('Reconnect with a valid team key.');
    } else {
      online = false;
      $('#sync').textContent = 'Offline';
      message('Connection lost · showing last known state. Retrying…');
    }
  } finally {
    refreshing = false;
  }
}
function login() {
  $('#loginError').textContent = '';
  $('#modal').showModal();
}
$('#login').onsubmit = async (e) => {
  e.preventDefault();
  const k = $('#key').value.trim(),
    n = $('#name').value.trim();
  try {
    if (!n || !k) throw Error('Enter a name and key.');
    await api('join', { id, name: n }, k);
    token = k;
    name = n;
    sessionStorage.setItem('office', token);
    sessionStorage.setItem('alias', name);
    lastBeat = Date.now();
    $('#key').value = '';
    $('#modal').close();
    await refresh();
    message('Connected as ' + name);
    if (view === 'brain') await search();
  } catch (err) {
    $('#loginError').textContent = err.message;
  }
};
$('.close').onclick = () => $('#modal').close();
$('#connect').onclick = () => (roles() ? go('team') : login());
function expandMap(on) {
  document.body.classList.toggle('wide-map', on);
  $('#wideMap').textContent = on ? 'Browse' : '⛶ Expand';
  $('#wideMap').setAttribute('aria-pressed', String(on));
}
$('#floorLink').onclick = () => go('home');
$('#wideMap').onclick = () => expandMap(!document.body.classList.contains('wide-map'));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') expandMap(false);
});
$('#reset').onclick = () => (view === 'brain' ? network.reset() : scene?.reset());
panel.onchange = (e) => {
  if (e.target.id === 'preset') {
    selected[view] = e.target.value;
    render();
  }
};
panel.onsubmit = (e) => {
  e.preventDefault();
  query = $('#query').value.trim();
  search().catch((err) => message(err.message));
};
document.addEventListener('click', async (e) => {
  const cmd = e.target.closest('button[data-do]')?.dataset.do;
  if (!cmd) return;
  const [act, arg] = cmd.split('/');
  try {
    if (stations[act]) return go(act);
    if (act === 'login') return login();
    if (act === 'logout') {
      try {
        await api('leave', { id });
      } finally {
        clear();
        message('Disconnected');
      }
      return;
    }
    if (act === 'copy') {
      await navigator.clipboard.writeText(panel.querySelector('code').textContent);
      message('Command copied');
      return;
    }
    if (act === 'pick') {
      const p = st.catalog.find((x) => x.id === arg);
      selected[p.station] = p.id;
      return go(p.station);
    }
    if (!online) throw Error('Wait for the office to reconnect.');
    if (act === 'queue') {
      const p = st.catalog.find((x) => x.id === arg);
      if (
        !confirm(
          'Queue ' +
            p.title +
            ' on the next eligible computer? ' +
            (p.network ? 'This uses network bandwidth. ' : '') +
            'The check can start within 30 minutes.',
        )
      )
        return;
      await api('queue', { preset: arg });
      message('Queued · ' + p.title);
    }
    if (act === 'cancel') await api('cancel', { id: arg });
    if (act === 'check') {
      await api('check', {});
      message('Refreshing website status · limited to once per 15 seconds');
    }
    if (act === 'member' || act === 'worker') {
      const { key } = await api('invite', { role: act });
      await navigator.clipboard.writeText(key);
      message('Private ' + act + ' key copied. Send only to your teammate.');
    }
    if (
      act === 'revoke' &&
      confirm('Disconnect all invited members and workers? Their jobs will stop.')
    ) {
      await api('revoke', {});
      message('Temporary keys revoked');
    }
    await refresh();
  } catch (err) {
    message(err.message);
  }
});
message('Select a station to explore · site monitoring pauses during server sleep');
refresh();
setInterval(refresh, 4000);
import('./scene.js')
  .then(({ createOffice }) => {
    scene = createOffice($('#scene'), go);
    scene.pause(view === 'brain');
    render();
  })
  .catch(() => {
    $('#scene').innerHTML =
      '<p style="text-align:center;padding:125px 15px">3D requires WebGL 2. Use the station menu to access every tool.</p>';
  });
