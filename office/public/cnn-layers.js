import { layerModel, featureTensor } from './layer-model.js';

const colors = ['#51e6d0', '#55bdff', '#9986ff', '#ee89df', '#ff976a'];
const color = (i) => colors[i] || '#ffbc77';
const number = (n) => n.toLocaleString();
const ordinal = (i) => String(i + 1).padStart(2, '0');
const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

// Use only the records given to this view. Topic hubs, people and the brain
// are routing vertices. Counting them again would inflate the totals.
export function layerIndex(graph, rows) {
  const layers = layerModel(rows);
  const groups = new Map(),
    byRecord = new Map(),
    bands = new Map();
  layers.forEach((layer, i) => {
    layer.groups.forEach((group, j) => {
      const slot = { group, layer, i, j };
      groups.set(group.id, slot);
      for (const r of group.rows) byRecord.set(r.id, slot);
    });
  });
  for (const { a, b } of graph.links) {
    const left = byRecord.get(a.id),
      right = byRecord.get(b.id);
    if (!left || !right || left.i === right.i) continue;
    const [from, to] = left.i < right.i ? [left, right] : [right, left];
    const key = from.group.id + '/' + to.group.id;
    if (!bands.has(key)) bands.set(key, { from, to, count: 0 });
    bands.get(key).count++;
  }
  function source(id) {
    if (byRecord.has(id)) return byRecord.get(id);
    const node = graph.nodes.get(id);
    if (!node) return;
    // Topic hubs may contain other topics' records, e.g. commits linked
    // to Code updates. Only an actual record of that topic can light it.
    if (node.person) return groups.get('team').group.rows.length ? groups.get('team') : undefined;
    const item = node.items?.find((r) => r.topic === id);
    if (item) return byRecord.get(item.id);
  }
  return { layers, groups, byRecord, bands, source };
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(cls, label, action) {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = action;
  return b;
}

// A secondary filter distinguishes definitions, outcomes and source files
// without letting an arbitrary record title create a new model feature.
function kind(row) {
  if (row.id.startsWith('preset:')) return 'Bot definition';
  if (row.topic === 'files') {
    if (row.assets) return 'Asset bundle';
    if (row.path?.includes('.test.')) return 'Test source';
    const ext = row.path?.split('.').at(-1)?.toLowerCase();
    const types = {
      js: 'JavaScript',
      mjs: 'JavaScript',
      cjs: 'JavaScript',
      ts: 'TypeScript',
      py: 'Python',
      html: 'HTML',
      css: 'CSS',
      json: 'JSON',
      md: 'Documentation',
      yml: 'Configuration',
    };
    return Object.hasOwn(types, ext) ? types[ext] : 'Other files';
  }
  if (row.id.startsWith('commit:')) return 'Commit';
  if (row.id.startsWith('push:')) return 'Push';
  if (row.preset) return 'Bot run';
  if (row.topic === 'tests') return row.runner + ' test';
  return row.source;
}

// Each translucent plane has one band per category. Illuminated cells
// encode log-scaled counts so both one-off checks and file batches are legible.
function plate(ctx, p, layer, tint, emphasized, highlight) {
  const { x, y, dx, dy, slope, step } = p;
  const count = layer.groups.length;
  ctx.save();
  ctx.translate(x - dx / 2, y - dy / 2 + slope / 2);
  ctx.transform(1, -slope / dx, 0, 1, 0, 0);
  const shade = ctx.createLinearGradient(0, 0, dx, dy);
  shade.addColorStop(0, tint + '45');
  shade.addColorStop(0.46, tint + '14');
  shade.addColorStop(1, tint + '37');
  for (let depth = 2; depth >= 0; depth--) {
    ctx.save();
    ctx.translate(-step * depth, -step * depth);
    ctx.fillStyle = '#050b16';
    ctx.globalAlpha = depth ? 0.4 : 0.93;
    ctx.fillRect(0, 0, dx, dy);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, dx, dy);
    ctx.strokeStyle = tint;
    ctx.lineWidth = depth ? 0.85 : 1.1;
    ctx.globalAlpha = depth ? 0.32 : emphasized ? 1 : 0.8;
    ctx.strokeRect(0, 0, dx, dy);
    ctx.restore();
  }
  const height = dy / count,
    cols = dx < 44 ? 4 : 8;
  const size = Math.min(2.05, (dx / cols) * 0.19, height / 10);
  ctx.fillStyle = ctx.strokeStyle = tint;
  ctx.lineWidth = 0.65;
  layer.groups.forEach((g, j) => {
    const hot = highlight.has(g.id);
    const n = g.rows.length,
      level = Math.min(2 * cols, Math.ceil((2 * cols * Math.log1p(n)) / Math.log1p(250)));
    const top = j * height;
    if (hot) {
      ctx.globalAlpha = 0.32;
      ctx.fillRect(0, top, dx, height);
    }
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(0, top);
    ctx.lineTo(dx, top);
    ctx.stroke();
    for (let k = 0; k < 2 * cols; k++) {
      const lit = k < level;
      ctx.globalAlpha = lit ? (hot || emphasized ? 1 : 0.84) : 0.17;
      ctx.beginPath();
      ctx.arc(
        ((0.5 + Math.floor(k / 2)) * dx) / cols,
        top + height * (0.32 + (k % 2) * 0.36),
        size * (lit ? 1 : 0.62),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    if (n) {
      ctx.globalAlpha = hot ? 1 : 0.74;
      ctx.fillRect(dx - 1.2, top + height * 0.2, 2.4, height * 0.6);
      ctx.save();
      ctx.shadowColor = tint;
      ctx.shadowBlur = hot ? 11 : 5;
      ctx.fillStyle = hot ? '#ffffff' : tint;
      ctx.beginPath();
      ctx.arc(dx, top + height / 2, size * (hot ? 1.7 : 1.2), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });
  ctx.restore();
}

function curve(ctx, a, b, tint, alpha, width) {
  const span = (b.x - a.x) * 0.43;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.strokeStyle = tint;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.bezierCurveTo(a.x + span, a.y, b.x - span, b.y, b.x, b.y);
  ctx.stroke();
}

function spark(ctx, a, b, t, tint) {
  const span = (b.x - a.x) * 0.43;
  const point = (u) => {
    const z = u * u * (3 - 2 * u);
    return {
      x: a.x + (b.x - a.x) * z + 3 * span * u * (1 - u) * (1 - 2 * u),
      y: a.y + (b.y - a.y) * z,
    };
  };
  ctx.save();
  ctx.shadowBlur = 9;
  ctx.shadowColor = tint;
  let pt = point(t);
  for (let j = 1; j <= 15; j++) {
    const end = point(Math.max(0, t - j / 85));
    ctx.globalAlpha = 1 - j / 16;
    ctx.lineWidth = 3 - j / 7;
    ctx.strokeStyle = j < 5 ? '#fff' : tint;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    pt = end;
  }
  ctx.restore();
}

function diagram(canvas, model, highlight, lights, drawOrb) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(2, window.devicePixelRatio);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const unit = w / 6;
  const center = { x: unit * 5.5, y: h * 0.51 };
  const planes = model.layers.map((l, i) => {
    const dx = Math.min(unit * 0.44, h * 0.32, 118) * (1 - i * 0.045);
    const slope = dx * 0.44,
      step = dx * 0.14;
    const dy = Math.min(h * 0.82 - slope - 2 * step, 325) * (1 - i * 0.054);
    return { x: unit * (i + 0.5) + step, y: center.y + step, dx, dy, slope, step };
  });
  function port(slot, right = true) {
    const p = planes[slot.i];
    return {
      x: p.x + ((right ? 1 : -1) * p.dx) / 2,
      y:
        p.y +
        ((slot.j + 0.5) / slot.layer.groups.length - 0.5) * p.dy +
        ((right ? -1 : 1) * p.slope) / 2,
    };
  }
  // Thin threads are index membership, one per occupied category. The
  // weighted bands connect only pairs with actual cross-layer evidence.
  for (const slot of model.groups.values()) {
    if (!slot.group.rows.length) continue;
    const from = port(slot);
    const bright = highlight.has(slot.group.id);
    curve(
      ctx,
      from,
      center,
      color(slot.i),
      bright ? 0.76 : highlight.size ? 0.08 : 0.27,
      bright ? 1.45 : 0.8,
    );
  }
  for (const { from, to, count } of model.bands.values()) {
    const hot = highlight.has(from.group.id) || highlight.has(to.group.id);
    const a = port(from),
      b = port(to, false);
    const gradient = ctx.createLinearGradient(a.x, 0, b.x, 0);
    gradient.addColorStop(0, color(from.i));
    gradient.addColorStop(1, color(to.i));
    curve(
      ctx,
      a,
      b,
      gradient,
      hot ? 0.9 : highlight.size ? 0.08 : 0.45,
      0.6 + Math.min(Math.log1p(count) * 0.31, 2.1),
    );
  }
  planes.forEach((p, i) => {
    const layer = model.layers[i],
      focused = layer.groups.some((g) => highlight.has(g.id));
    const radius = Math.min(unit * 0.76, h * 0.62);
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
    glow.addColorStop(0, color(i));
    glow.addColorStop(1, color(i) + '00');
    ctx.globalAlpha = focused ? 0.22 : 0.1;
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = 1;
    plate(ctx, p, layer, color(i), focused, highlight);
  });
  let glow = 0;
  for (const [slot, state] of lights) {
    const from = port(slot);
    curve(ctx, from, center, color(slot.i), 0.67, 1.5);
    if (state.incoming !== null) spark(ctx, from, center, state.incoming, color(slot.i));
    glow = Math.max(glow, state.glow);
  }
  ctx.globalAlpha = 1;
  drawOrb(ctx, center.x, center.y, Math.min(h * 0.11, unit * 0.17, 40), glow);
  return { center, port };
}

export function cnnLayers(parent, inspect, journal, drawOrb) {
  const root = el('section', 'cnnMap');
  root.setAttribute('aria-label', 'CNN Layers');
  root.innerHTML = `
    <div class="cnnTools">
      <h2>Project architecture</h2>
      <span class="cnnInfo"></span>
      <button class="cnnGuide" aria-expanded="false" aria-controls="cnnGuideText" aria-label="How to read CNN Layers">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/></svg>
        <span>Map guide</span>
      </button>
      <button class="cnnExport" title="Download daily counts for all visible categories as JSON">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>
        <span>Export <span>features</span></span>
      </button>
    </div>
    <div id="cnnGuideText" hidden>
      <p>Each stack represents a project layer. Each band is one category, in the order listed below.
        More lit dots mean more records on a logarithmic scale. A file bundle counts as one record.</p>
      <p>Thin threads lead to the journal. Thicker lines group links between records in different layers.
        Pulses mark incoming activity. Choose a category, then a record, to inspect the evidence.</p>
      <p>This is a project map inspired by convolutional networks. No model has been trained here.
        Export features downloads daily record, pass and failure counts across all visible layers
        for up to 365 days ending on the latest visible date (UTC). An empty day means no observations.</p>
    </div>
    <div class="cnnChart"><canvas aria-hidden="true"></canvas></div>
    <div class="cnnOverview"></div>
    <div class="cnnDetail" hidden>
      <div class="cnnFilters">
        <button class="cnnBack">← All layers</button>
        <strong></strong>
        <select aria-label="Category"></select>
        <select class="cnnKind" aria-label="Record type"></select>
        <input type="search" aria-label="Filter records in this category" placeholder="Filter records">
        <output></output>
      </div>
      <div class="cnnResults" aria-label="Matching project records"></div>
    </div>`;
  parent.append(root);
  const find = (selector) => root.querySelector(selector);
  const chart = find('.cnnChart'),
    canvas = find('canvas'),
    guide = find('.cnnGuide'),
    detail = find('.cnnDetail'),
    overview = find('.cnnOverview'),
    results = find('.cnnResults'),
    back = find('.cnnBack'),
    filter = find('input'),
    dropdown = find('select'),
    type = find('.cnnKind'),
    save = find('.cnnExport');
  const stations = new Map(),
    counters = new Map(),
    categories = new Map();
  let rows = [],
    graph,
    model,
    drill,
    category = '',
    hover = '',
    focus = '',
    signals = new Map();
  let pageSize = 60,
    matches = [],
    restore,
    lastActive = '';
  let geometry;

  function paint() {
    if (!model) return;
    const lights = new Map(),
      litLayers = new Set(),
      marks = new Set();
    for (const [id, state] of signals) {
      const slot = model.source(id);
      if (!slot) continue;
      lights.set(slot, state);
      litLayers.add(slot.layer.id);
      marks.add(slot.group.id);
    }
    const caption = [...lights.keys()].map((slot) => slot.group.title).join(' · ');
    if (lastActive !== caption) {
      lastActive = caption;
      find('.cnnInfo').textContent = caption || summary();
      for (const [id, b] of stations) b.dataset.active = String(litLayers.has(id));
      for (const [id, b] of categories) b.dataset.active = String(marks.has(id));
    }
    const target = hover || model.byRecord.get(focus)?.group.id || category || drill?.id;
    if (model.groups.has(target)) marks.add(target);
    const chosen = model.layers.find((l) => l.id === target);
    if (chosen) for (const g of chosen.groups) marks.add(g.id);
    geometry = diagram(canvas, model, marks, lights, drawOrb);
  }
  const summary = () => model.layers.length + ' layers  ·  ' + model.groups.size + ' categories';

  function track(b, id) {
    b.onpointerenter = b.onfocus = () => {
      hover = id;
      paint();
    };
    b.onpointerleave = b.onblur = () => {
      hover = '';
      paint();
    };
  }
  function prepare() {
    for (const [i, l] of model.layers.entries()) {
      // Event handlers retain only static IDs. Snapshots are replaced on a
      // timeline change, including any change in the viewer's access.
      const id = l.id;
      const b = button('cnnStation', '', () => open(id, '', b));
      b.dataset.layer = id;
      const count = el('small');
      b.append(el('span', 'cnnNum', ordinal(i)), el('b', '', l.title), count);
      counters.set(id, count);
      stations.set(id, b);
      b.style.setProperty('--tone', color(i));
      chart.append(b);
      track(b, id);
      const column = el('div', 'cnnColumn');
      column.style.setProperty('--tone', color(i));
      const mobileTitle = button('cnnMobileTitle', ordinal(i) + '   ' + l.title, () =>
        open(id, '', mobileTitle),
      );
      column.append(mobileTitle);
      for (const g of l.groups) {
        const key = g.id;
        const entry = button('cnnGroup', '', () => open(id, key, entry));
        entry.dataset.category = key;
        entry.append(el('span', '', g.title), el('small'));
        categories.set(key, entry);
        column.append(entry);
        track(entry, key);
      }
      overview.append(column);
    }
    const orb = button('cnnStation cnnOrb', '', journal);
    orb.append(el('b', '', 'Second Brain'));
    orb.setAttribute('aria-label', 'Open Second Brain journal');
    chart.append(orb);
    const total = el('div', 'cnnTotals');
    total.innerHTML = '<b></b>records<strong></strong>links';
    total.append(button('cnnJournal', 'Journal ↗', journal));
    overview.append(total);
  }

  function refreshKinds(previous = '') {
    const kinds = new Map();
    for (const r of (category ? model.groups.get(category).group : drill).rows) {
      const name = kind(r);
      kinds.set(name, (kinds.get(name) || 0) + 1);
    }
    type.replaceChildren(
      new Option('All types', ''),
      ...[...kinds.keys()].sort().map((k) => new Option(k + ' (' + number(kinds.get(k)) + ')', k)),
    );
    type.value = kinds.has(previous) ? previous : '';
    type.hidden = kinds.size < 2;
  }
  function renderRows() {
    const term = filter.value.trim().toLowerCase();
    const selection = category ? model.groups.get(category).group : drill;
    matches = selection.rows
      .filter(
        (r) =>
          (!type.value || type.value === kind(r)) &&
          (!term ||
            [
              r.title,
              r.status,
              r.area,
              r.source,
              r.path,
              r.preset,
              r.credit,
              r.author,
              kind(r),
              r.assets?.join(' '),
            ]
              .join(' ')
              .toLowerCase()
              .includes(term)),
      )
      .reverse();
    find('.cnnFilters output').textContent =
      number(matches.length) + (matches.length === 1 ? ' record' : ' records');
    const list = document.createDocumentFragment();
    if (!matches.length)
      list.append(
        el('p', 'cnnEmpty', term ? 'No matching records.' : 'No records at this point in history.'),
      );
    for (const r of matches.slice(0, pageSize)) {
      const id = r.id,
        row = button('cnnRow', '', () => inspect(id));
      row.dataset.openRecord = id;
      const group = model.byRecord.get(id).group;
      const name = el('span', 'cnnName', r.title);
      name.title = r.title;
      const status = el('small', '', r.status || kind(r));
      status.title = r.source;
      if (['passed', 'success', 'failed', 'failure'].includes(r.status))
        status.dataset.result = r.status;
      row.append(
        name,
        el(
          'span',
          'cnnType',
          category ? r.area || r.branch || r.credit || group.title : group.title,
        ),
        status,
        el('time', '', Number.isFinite(r.at) ? date.format(r.at) : ''),
        el('span', 'cnnArrow', '›'),
      );
      track(row, group.id);
      list.append(row);
    }
    if (matches.length > pageSize)
      list.append(
        button('cnnMore', 'Show more records', () => {
          pageSize += 60;
          renderRows();
          results.children[pageSize - 60]?.focus();
        }),
      );
    results.replaceChildren(list);
  }
  function refreshDetail() {
    for (const [id, b] of stations) b.setAttribute('aria-pressed', String(id === drill?.id));
    overview.hidden = !!drill;
    detail.hidden = !drill;
    root.classList.toggle('drilled', !!drill);
    if (!drill) {
      results.replaceChildren();
      dropdown.replaceChildren();
      type.replaceChildren();
      matches = [];
      return;
    }
    detail.style.setProperty('--tone', color(model.layers.indexOf(drill)));
    find('.cnnFilters strong').textContent = drill.title;
    dropdown.replaceChildren(
      new Option('All categories', ''),
      ...drill.groups.map((g) => new Option(g.title + ' (' + number(g.rows.length) + ')', g.id)),
    );
    dropdown.value = category;
    refreshKinds(type.value);
    renderRows();
  }
  function open(id, key, origin) {
    drill = model.layers.find((l) => l.id === id);
    restore = origin;
    category = key;
    hover = filter.value = '';
    type.value = '';
    pageSize = 60;
    refreshDetail();
    results.scrollTop = root.scrollTop = 0;
    paint();
    if (origin) back.focus({ preventScroll: true });
  }
  function reset() {
    category = hover = focus = filter.value = '';
    drill = restore = null;
    signals = new Map();
    refreshDetail();
    root.scrollTop = 0;
    paint();
  }
  back.onclick = () => {
    const prev = restore;
    reset();
    (prev && !prev.disabled ? prev : stations.values().next().value)?.focus();
  };
  dropdown.onchange = () => {
    category = dropdown.value;
    refreshKinds();
    filter.value = '';
    pageSize = 60;
    results.scrollTop = 0;
    renderRows();
    paint();
  };
  type.onchange = filter.oninput = () => {
    pageSize = 60;
    results.scrollTop = 0;
    renderRows();
  };
  guide.onclick = () => {
    const help = find('#cnnGuideText');
    help.hidden = !help.hidden;
    guide.setAttribute('aria-expanded', String(!help.hidden));
  };
  save.onclick = () => {
    const data = featureTensor(rows);
    const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = el('a');
    a.href = URL.createObjectURL(file);
    a.download = 'gear-xr-features-' + data.days.at(-1) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const resize = new ResizeObserver(paint);
  resize.observe(chart);
  return {
    update(nextGraph, nextRows, show) {
      root.classList.toggle('minimal', !show);
      if (nextGraph === graph) return;
      graph = nextGraph;
      rows = nextRows;
      model = layerIndex(graph, rows);
      if (!stations.size) prepare();
      hover = '';
      save.disabled = !rows.length;
      find('.cnnInfo').textContent = lastActive || summary();
      for (const l of model.layers) {
        counters.get(l.id).textContent = number(l.rows.length);
        stations
          .get(l.id)
          .setAttribute('aria-label', l.title + ' · ' + number(l.rows.length) + ' records');
        for (const g of l.groups) {
          const b = categories.get(g.id);
          b.lastChild.textContent = number(g.rows.length);
          b.disabled = !g.rows.length;
        }
      }
      find('.cnnTotals b').textContent = number(rows.length);
      find('.cnnTotals strong').textContent = number(graph.links.length);
      if (drill) drill = model.layers.find((l) => l.id === drill.id);
      refreshDetail();
    },
    draw(id, activity) {
      focus = id;
      signals = activity;
      paint();
    },
    reveal(id) {
      const slot = model?.byRecord.get(id);
      if (!slot) return;
      if (slot.layer !== drill || !matches.some((r) => r.id === id))
        open(slot.layer.id, slot.group.id, null);
      const index = matches.findIndex((r) => r.id === id);
      if (index >= pageSize) {
        pageSize = index + 1;
        renderRows();
      }
      results.children[index]?.scrollIntoView({ block: 'nearest' });
    },
    welcome(target) {
      // The welcome overlay has its own canvas and never creates map activity.
      if (!geometry) return;
      const { center, port } = geometry;
      const start = performance.now(),
        from = port(model.groups.get('agents'));
      target.width = canvas.width;
      target.height = canvas.height;
      const ctx = target.getContext('2d');
      ctx.scale(canvas.width / canvas.clientWidth, canvas.height / canvas.clientHeight);
      function tick(now) {
        if (!target.isConnected || target.closest('.leaving')) return;
        ctx.clearRect(0, 0, target.width, target.height);
        const t = (now - start) / 1800;
        if (t >= 4) return;
        spark(ctx, from, center, t % 1, '#ff9966');
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    },
    reset,
    remove() {
      resize.disconnect();
      root.remove();
    },
  };
}
