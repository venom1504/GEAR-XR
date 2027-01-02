import { volumeRenderer, spark, tones } from './cnn-volume.js';
import { layerModel, featureTensor } from './layer-model.js';

const color = (i) => tones[i] || '#ffbc77';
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
    if (!bands.has(key))
      bands.set(key, {
        from,
        to,
        edges: [],
        get count() {
          return this.edges.length;
        },
      });
    bands.get(key).edges.push(left.i < right.i ? [a.id, b.id] : [b.id, a.id]);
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

export function cnnLayers(parent, inspect, journal, drawOrb) {
  const root = el('section', 'cnnMap');
  root.setAttribute('aria-label', 'CNN Layers');
  root.innerHTML = `
    <div class="cnnTools">
      <h2>Neural layers</h2>
      <span class="cnnInfo"></span>
      <button class="cnnCategories" aria-expanded="false" aria-controls="cnnGroups">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/></svg>
        <span>Categories</span>
      </button>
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
      <p>Each dot is one project category. Select it to browse records. Hollow dots have no
        records in this view. Drag to rotate, scroll or pinch to zoom, and press 0 to reset.</p>
      <p>The fine curves illustrate the layer layout. Select a category to see its recorded links
        in white. A gold signal travels to the Second Brain only for a new event or running job.</p>
      <p>This is a project map inspired by convolutional networks. No model has been trained here.
        Export features downloads daily record, pass and failure counts across all visible layers
        for up to 365 days ending on the latest visible date (UTC). An empty day means no observations.</p>
    </div>
    <div class="cnnChart">
      <canvas tabindex="0" aria-label="Project categories. Use arrows to rotate, plus or minus to zoom, and 0 to reset. Tab to browse layers."></canvas>
      <div class="cnnHover" hidden></div>
    </div>
    <div class="cnnOverview" id="cnnGroups" hidden></div>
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
    tip = find('.cnnHover'),
    browse = find('.cnnCategories'),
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
  const volume = volumeRenderer(canvas, drawOrb);
  let motionTime = 0,
    previousTime,
    lastPaint = 0,
    moving = false,
    hit,
    expanded = false;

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
    }
    const caption = [...lights.keys()].map((slot) => slot.group.title).join(' · ');
    if (lastActive !== caption) {
      lastActive = caption;
      find('.cnnInfo').textContent = caption || summary();
      for (const [id, b] of stations) b.dataset.active = String(litLayers.has(id));
      for (const [id, b] of categories) b.dataset.active = String(lights.has(model.groups.get(id)));
    }
    const target = hover || model.byRecord.get(focus)?.group.id || category || drill?.id;
    if (model.groups.has(target)) marks.add(target);
    const chosen = model.layers.find((l) => l.id === target);
    if (chosen) for (const g of chosen.groups) marks.add(g.id);
    volume.draw(motionTime, marks, lights, hover || category ? null : focus);
    if (hit && !hit.core && !tip.hidden) {
      tip.style.left =
        Math.max(0, Math.min(canvas.clientWidth - tip.offsetWidth, hit.x + 13)) +
        canvas.offsetLeft +
        'px';
      tip.style.top =
        Math.max(
          0,
          Math.min(canvas.clientHeight - tip.offsetHeight, hit.y - tip.offsetHeight - 12),
        ) +
        canvas.offsetTop +
        'px';
    }
  }
  const summary = () => model.layers.length + ' layers  ·  ' + model.groups.size + ' categories';

  function clearHit() {
    hit = null;
    hover = '';
    tip.hidden = true;
    tip.replaceChildren();
    canvas.classList.remove('picking');
  }
  function point(e) {
    const box = canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }
  function probe(e, p) {
    const target = volume.pick(p.x, p.y, e.pointerType !== 'mouse');
    if (target === hit) return;
    clearHit();
    hit = target;
    if (hit) {
      canvas.classList.add('picking');
      if (!hit.core) {
        const { layer, group, i } = hit.slot;
        hover = group.id;
        tip.style.setProperty('--tone', color(i));
        tip.append(
          el(
            'small',
            '',
            layer.title +
              ' · ' +
              number(group.rows.length) +
              (group.rows.length === 1 ? ' record' : ' records'),
          ),
          el('b', '', group.title),
        );
        tip.hidden = false;
      }
    }
    paint();
  }
  function orbit(x, y) {
    const v = volume.view;
    v.yaw = Math.max(-1.15, Math.min(1.15, v.yaw + (volume.vertical ? y : x) * 0.006));
    v.pitch = Math.max(-1.15, Math.min(1.15, v.pitch + (volume.vertical ? x : y) * 0.006));
  }
  function magnify(factor, p, previous = p) {
    const v = volume.view;
    const next = Math.max(0.65, Math.min(4.5, v.scale * factor));
    for (const key of ['x', 'y']) {
      const dim = key === 'x' ? canvas.clientWidth : canvas.clientHeight;
      const offset = ((previous[key] / dim - 0.5 - v[key]) * next) / v.scale;
      const limit = next * 0.46;
      v[key] = Math.max(-limit, Math.min(limit, p[key] / dim - 0.5 - offset));
    }
    v.scale = next;
  }
  const fingers = new Map();
  let dragged = false,
    origin;
  const gesture = () => {
    const [p, q] = fingers.values();
    return {
      x: (p.x + q.x) / 2,
      y: (p.y + q.y) / 2,
      d: Math.max(1, Math.hypot(p.x - q.x, p.y - q.y)),
    };
  };
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    origin = point(e);
    fingers.set(e.pointerId, origin);
    dragged = fingers.size > 1;
  };
  canvas.onpointermove = (e) => {
    const last = fingers.get(e.pointerId),
      p = point(e);
    if (!last) {
      if (!fingers.size && e.pointerType === 'mouse') probe(e, p);
      return;
    }
    if (!dragged && Math.hypot(p.x - origin.x, p.y - origin.y) < 4) return;
    dragged = true;
    if (hit) clearHit();
    const pinch = fingers.size > 1 && gesture();
    fingers.set(e.pointerId, p);
    if (pinch) {
      const next = gesture();
      magnify(next.d / pinch.d, next, pinch);
    } else if (e.shiftKey) magnify(1, p, last);
    else orbit(p.x - last.x, p.y - last.y);
    paint();
  };
  canvas.onpointerup = (e) => {
    if (!fingers.delete(e.pointerId) || dragged) return;
    const p = point(e);
    const choice = hit || volume.pick(p.x, p.y, e.pointerType !== 'mouse');
    clearHit();
    if (choice?.core) journal();
    else if (choice?.slot) open(choice.slot.layer.id, choice.slot.group.id, canvas);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
    fingers.delete(e.pointerId);
  };
  canvas.onpointerleave = () => {
    if (hit) {
      clearHit();
      paint();
    }
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    clearHit();
    magnify(Math.exp(-e.deltaY * (e.deltaMode ? 0.035 : 0.0013)), point(e));
    paint();
  };
  canvas.onkeydown = (e) => {
    const arrows = {
      ArrowUp: [0, -16],
      ArrowDown: [0, 16],
      ArrowLeft: [-16, 0],
      ArrowRight: [16, 0],
    };
    if (Object.hasOwn(arrows, e.key)) orbit(...arrows[e.key]);
    else if (['+', '=', '-'].includes(e.key))
      magnify(e.key === '-' ? 0.83 : 1.2, {
        x: canvas.clientWidth / 2,
        y: canvas.clientHeight / 2,
      });
    else if (e.key === '0') volume.reset();
    else return;
    e.preventDefault();
    clearHit();
    paint();
  };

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
      b.append(el('span', 'cnnNum', 'L' + (i + 1)), el('b', '', l.title), count);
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
    overview.hidden = !!drill || !expanded;
    browse.setAttribute('aria-expanded', String(!overview.hidden));
    root.classList.toggle('listing', !overview.hidden);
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
    clearHit();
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
    clearHit();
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
  browse.onclick = () => {
    expanded = overview.hidden;
    reset();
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
  resize.observe(canvas);
  resize.observe(chart);
  return {
    update(nextGraph, nextRows, show) {
      root.classList.toggle('minimal', !show);
      if (nextGraph === graph) return;
      graph = nextGraph;
      rows = nextRows;
      model = layerIndex(graph, rows);
      clearHit();
      volume.update(model);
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
    draw(id, activity, flowing, now) {
      // Use a monotonic scene clock, separate from real job timestamps.
      // No ongoing render loop is needed when paused or viewing history.
      if (flowing && previousTime != null)
        motionTime += Math.min(0.08, (now - previousTime) / 1000);
      previousTime = flowing ? now : null;
      const skip =
        flowing &&
        moving &&
        focus === id &&
        !signals.size &&
        !activity.size &&
        now - lastPaint < 48;
      focus = id;
      signals = activity;
      moving = flowing;
      if (skip) return;
      lastPaint = now;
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
      const path = volume.path(model.groups.get('agents'));
      if (!path) return;
      const start = performance.now(),
        tint = '#ff9966';
      target.width = canvas.width;
      target.height = canvas.height;
      const ctx = target.getContext('2d');
      ctx.scale(canvas.width / canvas.clientWidth, canvas.height / canvas.clientHeight);
      function tick(now) {
        if (!target.isConnected || target.closest('.leaving')) return;
        ctx.clearRect(0, 0, target.width, target.height);
        const t = (now - start) / 1800;
        if (t >= 4) return;
        spark(ctx, path, t % 1, tint);
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    },
    reset() {
      expanded = false;
      volume.reset();
      motionTime = 0;
      previousTime = null;
      reset();
    },
    remove() {
      resize.disconnect();
      root.remove();
    },
  };
}
