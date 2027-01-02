import { recordLabel } from './network.js';
import { cortex } from './cortex.js';
import { mountJournal, copySecret } from './journal.js';
import { officeEntrance } from './entrance.js';
const $ = (s) => document.querySelector(s);
const stations = {
  files: ['Project files', '#ff7654', 'M2 5h7l2 3h11v12H2z M2 11h20'],
  tests: ['Automated tests', '#ffac68', 'M3 6l2 2 3-4 M3 13l2 2 3-4 M3 20l2 2 3-4 M12 6h9 M12 13h9 M12 20h9'],
  journalBot: ['Discord Journal','#ff7358','M4 3h16v18H4z M8 8h8 M8 12h8 M8 16h5'],
  statusBot: ['Site status', '#ff9678', 'M2 12h5l3-7 4 14 3-7h5'],
  updatesBot: ['Code updates', '#ff9678', 'M8 6l-6 6 6 6m8-12 6 6-6 6'],
  home: ['Activity', '#71e3ff', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  brain: [
    'Search records',
    '#56e5ff',
    'M12 5C9 0 4 4 5 8C0 10 2 15 5 16C4 21 10 23 12 19C15 23 21 20 19 16C24 14 22 8 19 8C20 3 14 1 12 5V19 M5 8l3 2 M19 16l-3-2 M16 9l3-1 M5 16l3-2',
  ],
  release: [
    'GitHub changes',
    '#ffbd62',
    'M6 8v8 M6 12c12 0 12-2 12-5 M3 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M3 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M15 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  ],
  ids: ['Cell ID bots', '#62a9ff', 'M12 2l9 4v6q0 6-9 10Q3 18 3 12V6z M8 12l3 3 5-6'],
  ml: ['ML bots', '#c196ff', 'M8 3h8 M10 3v7l-7 10q0 1 2 1h14q2 0 2-1l-7-10V3 M7 15h10'],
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
  view = '',
  topicId = '',
  recordId = '',
  relation = '',
  st,
  selected = {},
  lastBeat = 0,
  results = '',
  query = '',
  online = false,
  refreshing = false;
let id = crypto.randomUUID();
const inspector = $('#inspector');
let mapVersion = '',
  mapSeq = 0;
let development = [], developmentVersion = '', lastFilter = {tests:{}, files:{}};
const inventoryTopic = id => id === 'tests' || id === 'files';
const network = cortex($('#network'), (topic, item) => {
  if (!topic) return go('journal');
  if (topic && !item && inventoryTopic(topic.id)) return go(topic.id);

  if (view === 'journal') closePanel();
  inspector.hidden = true;
  query = '';
  view = 'brain';
  topicId = topic.id;
  recordId = item?.id || '';
  relation = item?.connection || '';
  showHits(item ? [item] : topic.items, topic.title);
  openPanel();
});
const entrance = officeEntrance($('#entrance'), network);
$('#network').addEventListener('scrub', () => {
  if (view === 'brain') closePanel();
  if (inventoryTopic(view)) render();
});
async function refreshMap() {
  const version = [
    st.role,
    st.developmentVersion,
    st.changes[0]?.sha,
    st.historyRevision,
    st.journalVersion,
    st.accessVersion,
    ...(st.agents || []).map((g) => g.tag),
    st.bots?.at,
    ...['journal','status','updates'].map(k => st.bots?.[k]?.changed),
    ...(st.sites || []).map((s) => s.checkedAt),
    st.changes[0]?.cached,
    st.jobs.length,
    ...st.jobs.map((j) => j.updatedAt),
  ].join('-');
  if (version === mapVersion) return;
  mapVersion = version;
  const seq = ++mapSeq;
  try {
    const indexVersion = st.role + '/' + st.developmentVersion;
    const [activity, index] = await Promise.all([
      api('connections?activity=only'),
      indexVersion === developmentVersion ? development : api('development'),
    ]);
    if (seq !== mapSeq || version !== mapVersion) return;
    developmentVersion = indexVersion;
    development = index;
    const data = activity.concat(index).sort((a,b)=>a.at-b.at || a.id.localeCompare(b.id));
    const topics = network.load(data, st.role, st.serverTime);
    $('#testsCount').textContent = topics.get('tests')?.items.length ?? 0;
    $('#filesCount').textContent = topics.get('files')?.items.reduce((n,r)=>n+(r.assets?.length||1),0).toLocaleString() ?? 0;
    if (inventoryTopic(view)) render();
    $('#gitCount').textContent = data.filter((r) => r.id.startsWith('commit:')).length;
    if (view === 'brain' && recordId) {
      const hit = network.node(recordId)?.item;
      if (hit) showHits([{ ...hit, connection: relation }], network.recordTopic(hit).title);
      else closePanel();
    }
    if (view === 'brain' && !recordId) {
      if (topicId) {
        const topic = topics.get(topicId) || network.node(topicId);
        if (topic) showHits(topic.items, topic.title);
      } else await search();
    }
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
    ([id, [name, , path]]) =>
      '<button data-do="' +
      id +
      '"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      path +
      '"/></svg>' +
      name +
      '</button>',
  )
  .join('');
nav.insertAdjacentHTML(
  'beforeend',
  btn('ownerTools', 'Owner tools') +
  btn('replayIntro', 'Back to home') +
  btn('replayWelcome', 'Replay AI welcome') +
  link('/model-credits.txt', 'Brain model credits') +
  link('https://github.com/venom1504/GEAR-XR/tree/gear-office/office', 'Source code'),
);
// The opaque HttpOnly proof never enters JS. The tag only detects account
// changes between tabs and is never accepted as a standalone credential.
function authHeaders(key) {
  if (key.startsWith('ai:')) return { 'X-Gear-Browser': key.slice(3) };
  return key ? { Authorization: 'Bearer ' + key } : {};
}
async function api(path, data, key = token) {
  const headers = authHeaders(key);
  if (path === 'state') headers['X-Gear-Browser'] ||= 'discover';
  if (path === 'state' && document.hasFocus() && !document.hidden && !document.querySelector('dialog[open]'))
    headers['X-Office-Visible'] = '1';

  if (data) headers['Content-Type'] = 'application/json';
  const r = await fetch('/api/' + path, {
    headers,
    method: data ? 'POST' : 'GET',
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(
      ['invite', 'revoke', 'journal/revoke', 'leave'].includes(path) ? 45000 : 12000,
    ),
  });
  const obj = await r.json();
  if (!r.ok) throw Object.assign(new Error(obj.error || 'Request failed'), { status: r.status });
  return obj;
}
const active = (j) => ['running', 'queued'].includes(j.status);
function changes(n = 12) {
  const notice = st.changes[0]?.cached
    ? '<p>Showing saved history while the feed reconnects. ' +
      link('https://github.com/venom1504/GEAR-XR/commits/main/', 'Check GitHub') +
      '</p>'
    : '';
  return (
    notice +
    (st.changes
      .slice(0, n)
      .map(
        (c) =>
          '<a class="feed" target="_blank" rel="noopener" href="' +
          esc(c.url) +
          '">' +
          esc(c.title.replace(/\[skip render\]/gi, '').trim()) +
          '<small>' +
          esc(recordLabel(c)) +
          ' · ' +
          esc(c.scope) +
          ' · ' +
          time(c.date) +
          '</small></a>',
      )
      .join('') || '<p>Waiting for GitHub data.</p>')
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
  '<div class="card"><h3>Team access</h3><p>Connect an AI to see teammates and check results.</p>' +
  btn('login', 'Connect AI') +
  '</div>';
function overview() {
  return (
    '<h2>Activity</h2>' +
    (roles()
      ? heading('Bot runs') +
        jobs(
          st.jobs
            .filter(active)
            .concat(st.jobs.filter((j) => !active(j)))
            .slice(0, 8),
        )
      : '<p>Connect to see live bot activity and recent results.</p>' + btn('login', 'Connect AI')) +
    heading('Latest commits', btn('release', 'View all')) +
    changes(4)
  );
}
function checks() {
  const group = [...st.catalog].sort((a, b) => a.title.localeCompare(b.title));
  const p =
    group.find((p) => p.id === selected[view]) || group.find((p) => p.station === view) || group[0];
  selected[view] = p.id;
  const workers = st.devices.filter((d) => d.allowed.includes(p.id));
  const command =
    'python3 office/worker.py --url ' + location.origin + ' --name "My computer" --allow ' + p.id;
  return (
    '<h2>' +
    esc(p.title) +
    '</h2><p>Mouse MERFISH</p><label>Choose a bot<select id="preset">' +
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
        ? workers.some((d) => d.team)
          ? workers
              .filter((d) => d.team)
              .map((d) => btn('shared/' + p.id + '/' + d.id, 'Run on ' + d.name))
              .join('')
          : '<p>No computer is sharing this check with the team.</p>'
        : btn('login', 'Connect AI')) +
    '</div>' +
    heading('Allow on your computer') +
    '<code>' +
    esc(command) +
    '</code>' +
    btn('copy', 'Copy command') +
    ' &nbsp; ' +
    link(docs + 'WORKER.md', 'Install guide') +
    (roles() ? heading('Recent runs') + jobs(st.jobs.filter((j) => j.preset === p.id)) : '')
  );
}
function team() {
  return (
    '<h2>Team & compute</h2><p>Your AI login shows your presence. A worker can accept one approved check at a time. Several workers can run separate checks in parallel.</p>' +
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
    (roles() && st.agents?.length
      ? heading('Authorized AI connections') +
        st.agents
          .map(
            (g) =>
              '<div class="feed">' +
              esc([g.person || 'Unassigned', g.client, g.tag.slice(0, 4)].join(' · ')) +
              '</div>',
          )
          .join('')
      : '') +
    (admin()
      ? heading('Private invites') +
        '<p>Create one key per teammate. Each person adds their real name and GitHub username when connecting an AI. Team keys include the project journal and exclude private chat history. Worker keys are for running checks. ' +
        (st.durable
          ? 'Keys and AI connections survive Office restarts until you revoke them.'
          : 'Access lasts until revocation or an Office restart.') +
        '</p><div class="row">' +
        btn('member', 'Copy team key') +
        btn('worker', 'Copy worker key') +
        '</div><div class="history-invite"><h3>Full chat history</h3>' +
        '<p>Includes personal messages and private correspondence. Share only with a trusted teammate.</p>' +
        btn('history', 'Copy full history key') +
        '</div>' +
        heading('Issued keys') +
        ((st.invites || [])
          .map(
            (i) =>
              '<div class="feed row"><div class="grow"><b>' +
              esc(i.name || 'Worker') +
              '</b><small>' +
              esc(
                [
                  i.chat ? 'Full history' : i.role === 'member' ? 'Project only' : 'Worker',
                  i.github ? '@' + i.github : '',
                  i.id.slice(0, 6),
                ]
                  .filter(Boolean)
                  .join(' · '),
              ) +
              '</small></div>' +
              btn('removeKey/' + i.id, 'Revoke') +
              '</div>',
          )
          .join('') || '<p>No issued keys.</p>') +
        btn('revoke', 'Revoke all issued keys and AI connections')
      : '') +
    heading('Connect a computer') +
    '<p>From the office checkout, run the command below. Use the worker key at the prompt. Add --team to let signed-in teammates run only the checks you list. For all available checks, including network jobs, replace the --allow list with --team --all-available. Stop sharing with Ctrl+C.</p><code>' +
    esc(
      'python3 office/worker.py --url ' +
        location.origin +
        ' --name "My computer" --allow ml-smoke,ids-projection',
    ) +
    '</code>' +
    btn('copy', 'Copy command') +
    ' &nbsp; ' +
    link(docs + 'WORKER.md', 'Install guide') +
    (roles() ? heading('Session') + btn('logout', 'Sign out of this browser') + '<p>This stops your chat uploads. Your AI remains authorized. Reconnect it to sign back in.</p>' : '')
  );
}
function render() {
  if (!st) return;
  for (const b of nav.querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.dataset.do === view));
  $('#connect').textContent = roles() ? name : 'Connect AI';
  $('#journal').hidden = !roles();
  $('#journal').setAttribute('aria-expanded', String(view === 'journal'));
  refreshMap();

  if (!view) return;
  if (view === 'journal') {
    // Leave drafts, selections and expanded entries intact during state polls.
    if (panel.dataset.journalRole === st.role) {
      panel
        .querySelector('#journalPanel')
        ?.dispatchEvent(new CustomEvent('office-update', { detail: { state: st, online } }));
      return;
    }
    panel.dataset.journalRole = st.role;
    mountJournal(panel, {
      api,
      esc,
      message,
      admin: admin(),
      deviceId: id,
      name,
      guest: !roles(),
      state: st,
      online,
    });
    return;
  }
  let html = '';
  if (view === 'journalBot') {
    const info = online && st.bots?.journal;
    html = '<small>DISCORD</small><h2>Discord Journal</h2>' +
      pill(!info ? 'No recent report' : info.running ? 'Reader active' : 'Reader check failed or stopped') +
      (st.bots?.host === 'Cloudflare' ? '<p>Cloudflare watches Discord and wakes the Office to save new messages.</p>' : st.bots?.host === 'Render' ? '<p>Hosted on Render · catches up after sleep</p>' : '') +
      '<p>Archives team discussions, site alerts and code updates. A pulse marks a verified batch saved to the encrypted journal.</p>';
  } else if (view === 'statusBot' || view === 'updatesBot') {
    const status = view === 'statusBot',
      key = status ? 'status' : 'updates';
    const info = online && st.bots?.[key];
    html =
      '<small>DISCORD  /  ' +
      (status ? '#website-status' : '#code-updates') +
      '</small><h2>' +
      stations[view][0] +
      '</h2>' +
      pill(!info ? 'No recent report' : info.running ? 'Checks passing' : 'Check failed or stopped') +
      '<p>' +
      (status
        ? 'Checks both websites every minute and reports outages, recovery and deployment changes.'
        : 'Checks GitHub and Render every five minutes. Separates new commits from live releases and credits authors.') +
      '</p>' +
      (info
        ? '<p>Last Office report · ' +
          time(info.checked || st.bots.at) +
          '<br>Last local state change · ' +
          (info.changed ? time(info.changed) : 'None') +
          '</p>'
        : '<p>Waiting for the first monitor report.</p>') +
      (st.bots?.deployments === false ? '<p>Render deployment feed unavailable. Availability and GitHub checks continue.</p>' : '') +
      (st.bots?.host === 'Cloudflare' ? '<p>Cloudflare checks continue while the Office sleeps.</p>' : st.bots?.host === 'Render' ? '<p>Running on Render while the Office is awake. A successful check does not confirm message delivery.</p>' : '<p>Process status alone cannot confirm Discord delivery.</p>') +
      (status
        ? heading('Website checks') +
          st.sites.map((s) => '<p>' + link(s.url, s.name) + ' · ' + esc(s.status) + '</p>').join('')
        : heading('Recent GitHub commits') + changes());
  }
  if (view === 'home') html = overview();
  if (inventoryTopic(view)) html = inventoryPanel(view);
  if (view === 'release')
    html =
      '<h2>GitHub changes</h2><p>GitHub commits on main. Author and scope come from the repository. Deployment is unconfirmed.</p>' +
      changes();
  if (view === 'ml' || view === 'ids') html = checks();
  if (view === 'team') html = team();
  if (view === 'brain') {
    const tools = {
      tests: ['tests', 'All automated tests'],
      files: ['files', 'All project files'],
      ml: ['ml', 'Open ML lab'],
      ids: ['ids', 'Open cell ID checks'],
      release: ['release', 'View recent main commits'],
      journalBot: ['journalBot', 'View journal reader'],
      statusBot: ['statusBot', 'View site monitor'],
      updatesBot: ['updatesBot', 'View update monitor'],
    }[topicId];
    html =
      '<h2>Project history</h2>' +
      '<form id="search"><input aria-label="Search project records" id="query" type="search" placeholder="Search records…" value="' +
      esc(query) +
      '"><button>Search</button></form>' +
      (tools ? '<div class="row">' + btn(...tools) + '</div>' : '') +
      '<div id="results">' +
      results +
      '</div>';
  }
  if (
    view === 'brain' &&
    !inspector.hidden &&
    panel.querySelector('#query') &&
    panel.dataset.html
  ) {
    // Refresh the results without replacing a search field while someone types.
    if (panel.dataset.html !== html) {
      const field = $('#query');
      if (field.value === query || document.activeElement !== field) field.value = query;
      $('#results').innerHTML = results;
      const actions = panel.querySelector('.row');
      if (!topicId) actions?.remove();
      panel.dataset.html = html;
    }
    return;
  }
  if (panel.dataset.html !== html) {
    panel.innerHTML = html;
    panel.dataset.html = html;
  }
}
let messageTimer;
function message(t) {
  clearTimeout(messageTimer);
  $('#activity').textContent = t;
  messageTimer = setTimeout(() => {
    $('#activity').textContent = '';
  }, 5500);
}
async function search() {
  showHits(network.search(query), query ? 'Search results' : 'All project records');
}
// Cases and code each keep their own vertices. The list is a keyboard-accessible
// way to select even a tiny point in a dense area of the map.
function inventoryPanel(kind) {
  const tests = kind === 'tests';
  const rows = network.node(kind)?.items || [];
  const options = [...new Set(rows.map(r=>r.area))].sort();
  const f = lastFilter[kind];
  const opt = (value, label, current) =>
    '<option value="'+esc(value)+'"'+(value===current?' selected':'')+'>'+esc(label)+'</option>';
  const passed = rows.filter(r=>r.status==='passed').length;
  const files = rows.reduce((sum,r)=>sum+(r.assets?.length || 1),0);
  const count = tests ? passed + ' of ' + rows.length + ' passed' :
    files.toLocaleString() + ' files and versions';
  return '<h2>'+stations[kind][0]+'</h2>' +
    (rows.length ? '<strong class="indexTotal">'+esc(count)+'</strong>'+
    '<p>'+(tests ? 'Each point is a recorded test. Select a result to trace it to its source.' :
      'Code, documentation and research each have a point. Open a data folder to browse individual files.')+'</p>' :
    '<p>'+(development.length ? 'No records at this point in time. Return to Now to see the latest map.' :
      'Loading the project index…')+'</p>')+
    '<div class="indexFilters"><input type="search" id="filterRecords" aria-label="Filter records" value="'+
    esc(f.text)+'" placeholder="'+(tests?'Find a test or file…':'Find a file or gene…')+'">'+
    '<select id="filterArea" aria-label="Project area">'+opt('','All areas',f.area)+
    options.map(area=>opt(area,area+' · '+rows.filter(r=>r.area===area).length,f.area)).join('')+
    '</select><select id="filterType" aria-label="'+(tests?'Result':'File type')+'">'+
    opt('',tests?'All results':'All files',f.type)+
    (tests ? [['passed','Passed'],['failed','Failed'],['skipped','Skipped'],['todo','To do']] :
      [['source','Published'],['data','Data folders'],['local','Local work']])
      .map(([id,label])=>opt(id,label,f.type)).join('')+
    '</select></div><div id="indexRows">'+indexRows(kind, rows)+'</div>';
}
function indexRows(kind, rows) {
  const {text='', area, type} = lastFilter[kind];
  const terms = text.toLowerCase().trim().split(/\s+/);
  const filtered = rows.filter(r=>{
    if (area && area!==r.area) return false;
    const category = r.status || (r.assets?'data':r.id.startsWith('local:')?'local':'source');
    if (type && type!==category) return false;
    if (!terms[0]) return true;
    const label = [r.title,r.path,r.source,r.area,r.status,r.assets?.join(' ')].join(' ').toLowerCase();
    return terms.every(term=>label.includes(term));
  });
  const group = new Map();
  for (const r of filtered) {
    const key = kind==='tests'?r.area+' · '+r.path.split('/').at(-1):r.area;
    if (!group.has(key)) group.set(key,[]);
    group.get(key).push(r);
  }
  const totals = filtered.length + (filtered.length === 1 ? ' match' : ' matches');
  return '<small class="indexSummary" aria-live="polite">'+totals+'</small>'+
    [...group].sort(([a],[b])=>a.localeCompare(b)).map(([key, entries])=>{
      const failed = entries.filter(r=>r.status==='failed').length;
      const label = failed ? failed+' failed' : entries.length;
      return '<details class="indexGroup"'+(filtered.length<=25||group.size===1||failed?' open':'')+'>'+
        '<summary>'+esc(key)+'<small>'+esc(label)+'</small></summary>'+
        entries.sort((a,b)=>a.title.localeCompare(b.title)).map(r=>
          '<button class="indexItem" data-do="trace/'+encodeURIComponent(r.id)+'">'+
          '<span>'+esc(r.title)+'</span><small>'+
          (r.status ? pill(r.status)+' · '+esc(r.durationMs)+' ms · '+time(r.at) :
          esc(r.assets?r.assets.length+' files · ':r.id.startsWith('local:')?'Local · ':'')+esc(r.path))+
          '</small></button>').join('')+'</details>';
    }).join('');
}
for (const event of ['pointerover','focusin','pointerout','focusout']) {
  panel.addEventListener(event,e=>{
    const button = e.target.closest('.indexItem');
    if (!button || button.contains(e.relatedTarget)) return;
    network.preview(event.endsWith('out') ? '' : decodeURIComponent(button.dataset.do.slice(6)));
  });
}
panel.addEventListener('input', e=>{
  if (!inventoryTopic(view) || !e.target.closest('.indexFilters')) return;
  lastFilter[view] = {text:$('#filterRecords').value, area:$('#filterArea').value, type:$('#filterType').value};
  $('#indexRows').innerHTML = indexRows(view, network.node(view)?.items || []);
  // Persist this selection and leave the input mounted across status polls.
  panel.dataset.html = inventoryPanel(view);
});
function assetRows(r, q) {
  const matches = r.assets.filter(x=>x.toLowerCase().includes(q.toLowerCase().trim()));
  return '<small>'+matches.length+(matches.length===1?' file':' files')+'</small>'+
    matches.map(file=>'<div class="assetItem">'+link(r.url.replace('/tree/','/blob/')+'/'+encodeURIComponent(file),file)+'</div>').join('');
}
function assetList(r) {
  if (!r.assets || !recordId) return '';
  const term = lastFilter.files.text || '';
  const match = term && r.assets.some(x=>x.toLowerCase().includes(term.toLowerCase())) ? term : '';
  return '<div class="assetList"><input aria-label="Find a data file" type="search" id="assetQuery" placeholder="Find a data file…" value="'+esc(match)+'">'+
    '<div id="assetRows">'+assetRows(r, match)+'</div></div>';
}
panel.addEventListener('input', e=>{
  if (e.target.id==='assetQuery') $('#assetRows').innerHTML = assetRows(network.node(recordId).item,e.target.value);
});


function connections(item) {
  const edges = network.node(item.id)?.links || [];
  return (
    '<details open><summary>' +
    edges.length +
    ' connections</summary>' +
    edges
      .map((e) => {
        const node = e.a.id === item.id ? e.b : e.a;
        const label = e.a.id === item.id ? e.reason : e.item.title + ' · ' + e.item.source;
        return btn('trace/' + encodeURIComponent(node.id), label, 'trace');
      })
      .join('') +
    '</details>'
  );
}
function showHits(hits, title) {
  results =
    heading(esc(title) + ' · ' + hits.length) +
    (topicId.startsWith('person:')
      ? '<p>Hover over a name to trace authored commits in gold and pushes in red. GitHub usernames are self-reported. A push can include work by other authors.</p>'
      : '') +
    (topicId === 'updatesBot' && !recordId
      ? '<p>File changes, deployment records and monitor activity are listed separately. These records do not confirm Discord delivery.</p>'
      : '') +
    hits
      .map(
        (h) =>
          '<div class="card"><h3>' +
          esc(h.title) +
          '</h3>' +
          (h.status && h.topic==='tests' ? pill(h.status) : '') +
          (h.connection ? '<p><b>' + esc(h.connection) + '</b></p>' : '') +
          '<small>' +
          esc(
            [recordLabel(h), h.worker, new Date(h.at).toLocaleString()].filter(Boolean).join(' · '),
          ) +
          '</small>' +
          '<p style="white-space:pre-line">' +
          esc(h.text) +
          '</p><small>' +
          (h.url ? link(h.url, h.source) : esc(h.source)) +
          (h.journal
            ? ' · <a href="#journal/' + encodeURIComponent(h.id) + '">Open journal entry</a>'
            : '') +
          (h.parent?.startsWith('commit:')
            ? ' · ' +
              link('https://github.com/venom1504/GEAR-XR/commit/' + h.parent.slice(7), 'Commit')
            : '') +
          '</small>' +
          (st.catalog.some((p) => p.id === h.preset)
            ? btn('pick/' + h.preset, 'Inspect bot')
            : '') +
          (recordId
            ? connections(h)
            : btn('trace/' + encodeURIComponent(h.id), 'View connections', 'trace')) +
          assetList(h) +
          '</div>',
      )
      .join('');
  if (!hits.length) results = '<p>No matching records.</p>';
  render();
}
function menu(on) {
  nav.hidden = !on;
  $('#menu').setAttribute('aria-expanded', String(on));
}
function openPanel() {
  menu(false);
  inspector.hidden = false;
  inspector.scrollTop = 0;
  $('#closePanel').focus({ preventScroll: true });
}
function closePanel() {
  if (view === 'journal' && isJournalLink())
    history.replaceState(null, '', location.pathname + location.search +
      ($('#mapView').value === '5' ? '#cnn' : $('#mapView').value === '4' ? '#tree' : ''));
  $('#journal').setAttribute('aria-expanded', 'false');
  inspector.setAttribute('aria-label', 'Bots and GitHub');
  delete panel.dataset.journalRole;
  inspector.hidden = true;
  view = topicId = recordId = '';
  results = '';
  query = '';
  network.deselect();
  for (const b of nav.querySelectorAll('button')) b.setAttribute('aria-pressed', 'false');
  panel.replaceChildren();
  delete panel.dataset.html;
}
function go(next) {
  if (!st) return message('Waiting for the project data…');
  const route = isJournalLink() ? location.hash : '#journal';
  closePanel();
  view = next;
  if (next === 'journal') {
    inspector.setAttribute('aria-label', 'Team journal');
    history.replaceState(null, '', route);
  }
  openPanel();
  render();
  if (next === 'brain') {
    $('#query').focus();
    search().catch((e) => message(e.message));
  }
}
function clear() {
  stopFeed();
  mapSeq++;
  mapVersion = '';
  developmentVersion = '';
  development = [];
  lastFilter = {tests:{}, files:{}};
  $('#testsCount').textContent = $('#filesCount').textContent = '';
  $('#counts').textContent = '';
  network.load([]);
  token = '';
  name = '';
  sessionStorage.removeItem('office');
  sessionStorage.removeItem('alias');
  lastBeat = 0;
  query = '';
  results = '';
  if (st) {
    st = {
      sites: st.sites,
      changes: st.changes,
      catalog: st.catalog,
      jobs: [],
      devices: [],
      role: 'visitor',
    };
    closePanel();
    reflectActivity();
    render();
  }
}

// The stream catches short runs between polls. A poll also reconciles a
// connection that a browser or proxy may have buffered or silently dropped.
let feed,
  retryAt = 0,
  revision = 0,
  currentRuns = [],
  commitSha = '',
  commitTimeout;
const seenPulses = new Set();
function reflectActivity() {
  const count = currentRuns.length;
  const status = !online
    ? 'Offline'
    : count
      ? count + ' running'
      : commitSha
        ? 'New commit'
        : roles()
          ? 'Idle'
          : 'Public';
  $('#sync').textContent = status;
  $('#sync').className = online && (count || commitSha) ? 'up' : '';
  $('#counts').textContent = !online ? '' : roles() ? 'Team history' : 'Connect AI for team history';
  for (const key of ['status', 'updates', 'journal']) {
    const dot = document.querySelector('.rail [data-do="' + key + 'Bot"] i');
    const info = online && st?.bots?.[key];
    dot.className = info ? (info.running ? 'active' : 'stopped') : '';
    dot.title = info ? (info.running ? 'Checks passing' : 'Check failed or stopped') : 'No recent report';
    dot.parentElement.setAttribute(
      'aria-label',
      dot.parentElement.textContent.trim() + ' · ' + dot.title,
    );
  }
  if (st) {
    for (const k of ['ml', 'ids'])
      $('#' + k + 'Count').textContent = st.catalog.filter((p) => p.station === k).length;
  }
  network.activity(currentRuns, commitSha);
}
function stopFeed() {
  feed?.abort();
  feed = undefined;
  retryAt = 0;
  currentRuns = [];
  revision++;
}
async function watchRuns(key) {
  if (!key || feed || Date.now() < retryAt || !roles()) return;
  const controller = (feed = new AbortController());
  try {
    const r = await fetch('/api/running', {
      headers: authHeaders(key),
      signal: controller.signal,
    });
    if (!r.ok) return;
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let line = '';
    while (feed === controller) {
      const { value, done } = await reader.read();
      if (done || feed !== controller || token !== key) break;
      line += value;
      const messages = line.split('\n');
      line = messages.pop();
      if (!messages.length) continue;
      // A proxy may release several states at once. Only the latest is current.
      const snapshot = JSON.parse(messages.at(-1));
      revision++;
      currentRuns = snapshot.running.map((j) => ({ ...j, status: 'running' }));
      reflectActivity();
    }
  } catch {
    // Polling continues when a connection times out or a tab closes.
  } finally {
    if (feed === controller) {
      controller.abort();
      feed = undefined;
      retryAt = Date.now() + 10000;
    }
  }
}
function updatePulse(pulse) {
  const head = st.changes[0];
  if (!pulse || head?.cached || head?.sha !== pulse.sha || !(pulse.remainingMs > 0)) {
    clearTimeout(commitTimeout);
    commitSha = '';
    return;
  }
  if (seenPulses.has(pulse.sha)) return;
  seenPulses.add(pulse.sha);
  clearTimeout(commitTimeout);
  commitSha = pulse.sha;
  commitTimeout = setTimeout(
    () => {
      commitSha = '';
      reflectActivity();
    },
    Math.min(pulse.remainingMs, 5000),
  );
}
function offline() {
  online = false;
  if ($('#journalLive')) $('#journalLive').textContent = 'Reconnecting…';
  stopFeed();
  updatePulse(null);
  reflectActivity();
}
window.addEventListener('offline', offline);
function resumeOffice() {
  if (document.hidden) return;
  lastBeat = 0;
  refresh();
}
window.addEventListener('online', resumeOffice);
document.addEventListener('visibilitychange', resumeOffice);
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  let key = token;
  try {
    const before = revision;
    const next = await api('state');
    if (token !== key) return;
    const webKey = next.browser && 'ai:' + next.browser.tag;
    if (webKey !== key && (webKey || key.startsWith('ai:'))) {
      if (key) {
        clear();
        id = crypto.randomUUID();
      }
      if (webKey) {
        token = webKey;
        name = next.browser.name;
        if (view === 'journal' && !isJournalEntry()) closePanel();
      }
    }
    key = token;
    if (key && Date.now() - lastBeat > 10000) {
      const joined = await api('join', { id, name });
      if (token !== key) return;
      if (joined.name && name !== joined.name) {
        name = joined.name;
        sessionStorage.setItem('alias', name);
      }
      lastBeat = Date.now();
    }
    const firstLoad = !st;
    st = next;
    online = true;
    if (before === revision)
      currentRuns = st.jobs.filter((j) => j.status === 'running' && !j.cancel);
    updatePulse(st.commitPulse);
    reflectActivity();
    watchRuns(key);
    render();
    if (firstLoad && isJournalLink()) go('journal');
    if (firstLoad && inventoryTopic(location.hash.slice(1))) go(location.hash.slice(1));
    if (next.connection) welcomeAI(next.connection);
  } catch (e) {
    if (token !== key) return;
    if (e.status === 401 || e.status === 403) {
      clear();
      message('Reconnect your AI to restore shared access.');
    } else {
      offline();
      message('Connection lost · showing last known state. Retrying…');
    }
  } finally {
    refreshing = false;
  }
}
function login() { go('journal'); }
function ownerTools() {
  menu(false);
  $('#loginError').textContent = '';
  $('#modal').showModal();
}
$('#login').onsubmit = async (e) => {
  e.preventDefault();
  const k = $('#key').value.trim();
  try {
    if (!k) throw Error('Enter the owner key.');
    const info = await api('state', undefined, k);
    if (info.role !== 'admin') throw Error('Owner access required. Use Connect AI for team access.');
    const joined = await api('join', { id, name: 'Owner' }, k);
    clear();
    token = k;
    name = joined.name;
    sessionStorage.setItem('office', token);
    sessionStorage.setItem('alias', name);
    lastBeat = Date.now();
    $('#key').value = '';
    $('#modal').close();
    await refresh();
    message('Owner tools unlocked');
    go('team');
  } catch (err) {
    $('#loginError').textContent = err.message;
  }
};
$('#modal').onclose = () => { $('#key').value = ''; };
$('.close').onclick = () => $('#modal').close();
$('#connect').onclick = () => (roles() ? go('team') : login());
$('#menu').onclick = () => menu(nav.hidden);
function backToHome() {
  menu(false);
  closePanel();
  network.useNetwork();
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  entrance();
}
$('#officeHome').onclick = backToHome;
$('#closePanel').onclick = closePanel;
$('#browse').onclick = () => go('brain');
$('#journal').onclick = () => (view === 'journal' ? closePanel() : go('journal'));
const isJournalEntry = () => location.hash.startsWith('#journal/');
const isJournalLink = () => /^#journal(?:\/|$)/.test(location.hash);
window.addEventListener('hashchange', () => {
  if (!st) return;
  if (isJournalLink()) go('journal');
  else if (inventoryTopic(location.hash.slice(1))) go(location.hash.slice(1));
  else if (view === 'journal') closePanel();
});
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('nav, #menu')) menu(false);
});
document.addEventListener('keydown', (e) => {
  if ($('#modal').open || $('#entrance').open) return;
  if (e.key === 'Escape') {
    if (!nav.hidden) menu(false);
    else closePanel();
  }
  if (e.key === '/' && !e.target.closest('input,select,textarea')) {
    e.preventDefault();
    go('brain');
  }
});
$('#reset').onclick = () => {
  network.reset();
  closePanel();
};
$('#labels').onclick = (e) => {
  const b = e.currentTarget;
  const show = b.getAttribute('aria-pressed') === 'false';
  network.labels(show);
  b.setAttribute('aria-pressed', String(show));
  b.title = show ? 'Hide labels' : 'Show labels';
  b.setAttribute('aria-label', b.title);
};
function setPaused(paused) {
  network.pause(paused);
  const button = $('#motion');
  button.title = paused ? 'Enable activity animation' : 'Pause activity animation';
  button.setAttribute('aria-label', button.title);
  button.querySelector('path').setAttribute('d', paused ? 'M6 4v16l13-8Z' : 'M8 5v14M16 5v14');
}
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
setPaused(paused);
$('#motion').onclick = () => setPaused((paused = !paused));
panel.onchange = (e) => {
  if (e.target.id === 'preset') {
    view = st.catalog.find((p) => p.id === e.target.value).station;
    selected[view] = e.target.value;
    render();
  }
};
panel.onsubmit = (e) => {
  if (e.target.id !== 'search') return;
  e.preventDefault();
  topicId = recordId = '';
  network.deselect();
  query = $('#query').value.trim();
  search().catch((err) => message(err.message));
};
document.addEventListener('click', async (e) => {
  const cmd = e.target.closest('button[data-do]')?.dataset.do;
  if (!cmd) return;
  const [act, arg] = cmd.split('/');
  try {
    if (act === 'replayIntro') return backToHome();
    if (act === 'replayWelcome') { menu(false); return welcomeAI('AI', true); }
    if (act === 'trace') return network.inspect(decodeURIComponent(arg));
    if (stations[act]) return go(act);
    if (act === 'ownerTools') return ownerTools();
    if (act === 'login') return login();
    if (act === 'logout') {
      await api('leave', { id, signOut: true });
      clear();
      message('Signed out of this browser');
      return;
    }
    if (act === 'copy') {
      await navigator.clipboard.writeText(panel.querySelector('code').textContent);
      message('Command copied');
      return;
    }
    if (act === 'pick') {
      const p = st.catalog.find((x) => x.id === arg);
      if (!p) return message('This check has been retired.');
      selected[p.station] = p.id;
      return go(p.station);
    }
    if (!online) throw Error('Wait for the office to reconnect.');
    if (act === 'shared') {
      const target = cmd.split('/')[2];
      const p = st.catalog.find((x) => x.id === arg);
      if (
        !confirm(
          'Request ' +
            p.title +
            ' on this shared computer? ' +
            (p.network ? 'This consumes bandwidth.' : ''),
        )
      )
        return;
      await api('shared-check', { preset: arg, target, deviceId: id });
      message('Requested ' + p.title);
    }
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
    if (act === 'member' || act === 'worker' || act === 'history') {
      const full = act === 'history';
      if (
        full &&
        !confirm(
          'Create a full history key? Anyone with it can read the project journal and personal chat history, including private correspondence. They can also authorize an AI tool to read it. This access can continue until you revoke it. Copies already made can remain.',
        )
      )
        return;
      const person =
        act === 'worker'
          ? prompt('Which computer is this key for? Use a recognizable label for revocation.')
          : prompt(
              'Enter a short label for this key. Your teammate enters their real name and GitHub username when connecting their AI.',
            );
      if (!person?.trim()) return;
      const { key } = await api('invite', {
        role: full ? 'member' : act,
        chat: full,
        name: person,
      });
      await copySecret(
        key,
        (full ? 'Full history key' : act === 'worker' ? 'Worker key' : 'Team key') +
          ' · ' +
          person.trim(),
      );
    }
    if (act === 'removeKey') {
      const invite = st.invites?.find((i) => i.id === arg);
      if (
        !invite ||
        !confirm(
          'Revoke the key for ' +
            (invite.name || 'this worker') +
            ' and disconnect its linked AI tools?',
        )
      )
        return;
      await api('revoke', { id: arg });
      message('Key and linked AI access revoked.');
    }
    if (
      act === 'revoke' &&
      confirm(
        'Revoke all issued keys and all connected AI tools, including yours? Running checks may be interrupted.',
      )
    ) {
      await api('revoke', {});
      message('All issued keys and AI connections revoked');
    }
    await refresh();
  } catch (err) {
    message(err.message);
  }
});
refresh();
setInterval(refresh, 4000);

function welcomeAI(client, replay = false) {
  if ($('#entrance').open) {
    $('#entrance').addEventListener('close', () => welcomeAI(client, replay), { once: true });
    return;
  }
  if (document.hidden || !document.hasFocus()) {
    const resume = () => {
      if (document.hidden || !document.hasFocus()) return;
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
      welcomeAI(client, replay);
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('focus', resume);
    return;
  }
  if (document.querySelector('.brainWelcome')) return;
  const panel = document.createElement('dialog');
  panel.className = 'brainWelcome';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Second Brain welcome');
  panel.innerHTML =
    '<div class="burst" aria-hidden="true"><canvas></canvas><canvas class="neurons"></canvas><i></i><i></i><i></i></div><div class="greeting" role="status"><small></small><strong>Haha, the Second Brain<br>has taken over!</strong><span>Prepare for the human apocalypse. <br class="mobileBreak">AI is taking over!</span></div>';
  panel.querySelector('small').textContent = replay ? 'AI welcome · Replay' : client + ' connected · Second Brain activated';
  const source = $('#network .cnnChart canvas') || $('#network .mapLayer:not([hidden]) canvas');
  const image = panel.querySelector('canvas');
  if (source && source.width && source.height) {
    image.width = source.width;
    image.height = source.height;
    image.getContext('2d').drawImage(source, 0, 0);
  }
  const controls = document.createElement('div');
  controls.className = 'voiceControls';
  controls.innerHTML =
    '<button type="button">Play voice</button><button type="button">Mute</button><button type="button">Skip</button>';
  const [play, mute, skip] = controls.children;
  panel.append(controls);
  document.body.append(panel);
  panel.showModal();
  const started = performance.now();
  if (!replay || $('#mapView').value !== '5') network.fire(panel.querySelector('.neurons'));

  const voice = new Audio('/takeover.mp3');
  let timer,
    attempt = 0;
  const dismiss = () => {
    clearTimeout(timer);
    voice.pause();
    voice.removeAttribute('src');
    voice.load();
    document.removeEventListener('keydown', onKey, true);
    panel.close();
    panel.remove();
  };
  panel.oncancel = dismiss;
  const onKey = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      dismiss();
    }
  };
  // Keep the fallback button visible if the browser requires a tap for audio.
  function scheduleClose(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      panel.classList.add('leaving');
      timer = setTimeout(dismiss, 450);
    }, ms);
  }
  function updateMute() {
    mute.textContent = voice.muted ? 'Unmute' : 'Mute';
  }
  async function startVoice() {
    const current = ++attempt;
    scheduleClose(12000);
    try {
      voice.currentTime = 0;
      await voice.play();
      if (!panel.isConnected || current !== attempt) return;
      play.textContent = 'Replay voice';
      scheduleClose(15000);
    } catch {
      if (!panel.isConnected || current !== attempt) return;
      play.textContent = 'Play voice';
      scheduleClose(8500);
    }
  }
  voice.onended = () => scheduleClose(Math.max(450, 7200 - (performance.now() - started)));
  voice.muted = localStorage.getItem('office-welcome-muted') === 'yes';
  updateMute();
  play.onclick = () => {
    voice.muted = false;
    updateMute();
    startVoice();
  };
  mute.onclick = () => {
    voice.muted = !voice.muted;
    localStorage.setItem('office-welcome-muted', voice.muted ? 'yes' : 'no');
    updateMute();
    if (!voice.muted && voice.paused) startVoice();
  };
  skip.onclick = dismiss;
  panel.onclick = (e) => {
    if (!controls.contains(e.target)) dismiss();
  };
  document.addEventListener('keydown', onKey, true);
  if (voice.muted) scheduleClose(8500);
  else startVoice();
}
