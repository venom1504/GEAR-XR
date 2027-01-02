import { groups } from './network.js';
import { networkCurve, recordPositions } from './network-geometry.js';
import { atlas } from './cortical-surface.js';

export const layouts = [
  'brain-shape',
  'clusters',
  'grid',
  'brain',
  'edge-labels',
  'organic-network',
];

// The key and the original Network use the same palette.
const atlasNodes = {
  checks: atlas.sky,
  tests: '#c4d3da',
  release: '#96aebc',
  files: atlas.cortex,
  ids: '#bbd7de',
  ml: '#a2c5d4',
  people: atlas.sky,
};
const palette = [
  ['GitHub', atlasNodes.release, 'release'],
  ['Project files', atlasNodes.files, 'files'],
  ['Automated tests', atlasNodes.tests, 'tests'],
  ['Research viewer checks', atlasNodes.checks, 'checks'],
  ['ML validation', atlasNodes.ml, 'ml'],
  ['Cell ID checks', atlasNodes.ids, 'ids'],
  ['Discord bots', '#97b7c7', 'journalBot', 'statusBot', 'updatesBot'],
  ['Team and AI', '#e6f5ff', 'people', 'team', 'codex'],
  ['Failed check', '#ff1948'],
];
const sourceColors = new Map(
  palette.flatMap(([, color, ...keys]) => keys.map((key) => [key, color])),
);
export function colorKey(panel) {
  for (const [title, color] of palette) {
    const row = document.createElement('div');
    row.style.setProperty('--source', color);
    row.textContent = title;
    panel.append(row);
  }
  for (const el of document.querySelectorAll('.rail button[data-do]'))
    el.style.setProperty('--source', sourceColors.get(el.dataset.do));
}

const amber = {
  tests: '#ffbc75',
  checks: '#ff9e76',
  files: '#ff8557',
  ml: '#ff8052',
  ids: '#ffbc74',
};

const warmLight = {
  center: '#ff2a09', anchor: '#fff1cd', fork: '#ffca78',
  focus: '#ffcf8e', ring: '#ffe29c', pulse: '#ffbe61',
  trace: '#ffae56', spark: '#ff6033', tip: '#ffffdd',
  outer: '#ff360b', inner: '#ff7624', halo: ['#ffbb5500', '#ffad56', '#ff680000'],
};
const atlasLight = {
  center: '#365469', anchor: '#f2fbff', fork: atlas.sky,
  focus: atlas.selected, ring: atlas.sky, pulse: atlas.rim,
  trace: atlas.selected, spark: atlas.rim, tip: '#ffffff',
  outer: '#316483', inner: atlas.rim, halo: ['#c6eeff00', atlas.selected, '#67c6ce00'],
  contributions: { commit: atlas.sky, push: atlas.selected },
};
const networkLight = {
  ...atlasLight, focus: atlas.sky, trace: '#e4f7ff', spark: '#98dcff',
  pulse: '#a2e0ff', halo: ['#c6eeff00', atlas.sky, '#7fceff00'],
  contributions: { commit: atlas.sky, push: '#8fb9d9' },
};
export function mapLighting(form) {
  if (form === 3) return networkLight;
  return form === 4 ? atlasLight : warmLight;
}
export function viewColor(form, node) {
  const topic = node.topic || node.id;
  if (form === 3) return sourceColors.get(topic);
  if (form === 4) return atlasNodes[topic] ?? atlas.cortex;
  if (form === 5 && amber[topic]) return amber[topic];
  return groups[topic][3];
}

// Order is a placement preference only. Unlisted checks, workers, sources and
// AI accounts use the shorter side. Never create a node from this list.
const sides = [
  [
    'checks',
    'ids-grid-1',
    'ids-grid-2',
    'ids-live-1',
    'ids-live-main',
    'ids-live-prototype',
    'ids-local-1',
    'ids-local-2',
    'ids-coordinates',
    'ids-picking',
    'ids-projection',
    'ids-test',
    'statusBot',
    'release',
    'ml-panel-test',
    'ml-test',
    'ml-smoke',
    'ml-live-main',
    'ml-live-1',
    'ml-live-2',
    'ml-knn',
    'journalBot',
  ],
  [
    'tests',
    'ml-random-1',
    'ml-random-2',
    'ml-block-1',
    'ml-block-2',
    'ml-sections-1',
    'ml-sections-2',
    'ml-excluded-1',
    'ml-excluded-2',
    'ml-labels-1',
    'ml-labels-2',
    'ml-gaussian',
    'files',
    'ml-trees',
    'ml-sage',
    'ml-gat',
    'ml-graph',
    'ml-hybrid',
    'ml-hurdle',
    'ml-transfer',
    'ml-seeds',
    'updatesBot',
  ],
];
export function edgeColumns(ids) {
  const remaining = new Set(ids);
  const columns = sides.map((entries) =>
    entries
      .map((id) => (remaining.has(id) ? id : 'preset:' + id))
      .filter((id) => remaining.delete(id)),
  );
  for (const id of remaining) columns[columns[0].length > columns[1].length ? 1 : 0].push(id);
  return columns;
}

// Fractions of the initial viewport, measured from the orb.
const organic = new Map([
  ['release', [-0.25, 0.15]],
  ['tests', [0.24, -0.19]],
  ['files', [0.26, 0.16]],
  ['checks', [-0.23, -0.21]],
  ['updatesBot', [-0.2, 0.36]],
  ['journalBot', [-0.04, 0.41, 1]],
  ['statusBot', [-0.35, -0.04]],
  ['preset:ml-transfer', [-0.05, -0.34]],
  ['preset:ml-knn', [0.003, -0.42]],
  ['preset:ml-sage', [0.09, -0.16]],
  ['preset:ml-graph', [-0.14, 0]],
  ['preset:ids-test', [0.2, 0.35]],
  ['preset:ids-projection', [0.15, 0.06]],
  ['preset:ml-trees', [-0.077, 0.19]],
  ['preset:ml-gat', [0.35, -0.04]],
]);
const phone = new Map([
  ['release', [-0.22, 0.19]],
  ['checks', [-0.06, -0.37]],
  ['tests', [0.1, -0.25]],
  ['files', [0.19, 0.25]],
  ['updatesBot', [-0.11, 0.4]],
  ['journalBot', [0.11, 0.35]],
  ['statusBot', [-0.25, -0.07]],
]);
const touches = (a, b, gap) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
const box = (x, y, r) => ({ x: x - r, y: y - r, w: 2 * r, h: 2 * r });

// Text belongs to the same button as in the other layouts. Leaders are drawn
// separately from graph.links so they can't be counted, picked or fired.
function place(button, x, y, east) {
  button.classList.toggle('east', east);
  button.style.transform = 'translate(' + x + 'px,' + y + 'px)';
}

export function labelPlan({ columns, dimensions, w, h, bottom, compact, zoom, edge, priority }) {
  const rows = new Map(),
    blocked = [box(0, 0, w < 560 ? 37 : 50), { x: -78, y: 24, w: 156, h: 44 }];
  const all = columns.flat();
  const half = Math.min(h / 2 - 9, h / 2 - bottom - 6);
  if (edge && !compact) {
    const maxWidth = Math.max(0, ...all.map((id) => dimensions.get(id).w));
    const width = w - 2 * Math.max(maxWidth + 39, w * 0.187);
    for (const [col, ids] of columns.entries()) {
      const dir = col ? 1 : -1;
      const rowHeight = (h - bottom - 20) / ids.length;
      ids.forEach((id, i) => {
        const d = dimensions.get(id);
        const angle = ((i + 0.7) / (ids.length + 0.4) - 0.5) * Math.PI;
        const y = Math.sin(angle) * Math.max(0, half - 7) * 0.94;
        const x = dir * width * (0.46 * Math.cos(0.93 * angle) + 0.01);
        const ly = (i + 0.5) * rowHeight + 10 - h / 2;
        const lx = dir * (width / 2 + 29);
        rows.set(id, {
          x,
          y,
          east: !!col,
          rect: { x: lx - (col ? 0 : d.w), y: ly - d.h / 2, ...d },
          leader: { x: lx - dir * 9, y: ly },
        });
        blocked.push(box(x, y, d.hub ? 10 : 6));
      });
    }
    return { rows, blocked, width };
  }
  const small = w < 630;
  const template = small ? phone : organic;
  const order = [...new Set([...template.keys(), ...priority, ...all])].filter((id) =>
    dimensions.has(id),
  );
  const extra = Math.min(all.length, Math.floor(Math.max(0, zoom - 1) * (small ? 6 : 16)));
  let remaining = extra;
  const available = (r, gap) =>
    r.x >= -w / 2 + 6 &&
    r.x + r.w <= w / 2 - 6 &&
    r.y >= -h / 2 + 6 &&
    r.y + r.h <= h / 2 - bottom - 6 &&
    !blocked.some((b) => touches(r, b, gap));
  // Distribute unpinned definitions on their own ellipse. They remain
  // individually selectable even when the caption would cover another one.
  for (const [i, id] of order.entries()) {
    const d = dimensions.get(id);
    const theta = (2 * Math.PI * (i + 0.25)) / order.length;
    const r = 0.24 + (0.16 * ((i * 7) % 11)) / 10;
    const [fx, fy, dir] = template.get(id) || [Math.cos(theta) * r, Math.sin(theta) * r];
    let x = fx * w,
      y = fy * h;
    if (edge && !d.hub) {
      x = Math.cos(theta) * w * 0.42;
      y = Math.sin(theta) * Math.max(0, half - 6) * 0.9;
    }
    const east = dir ? dir > 0 : x >= 0;
    const wanted =
      priority.has(id) ||
      !id.startsWith('preset:') ||
      d.hub ||
      (!edge && (template.has(id) || remaining > 0));
    const row = { x, y, east };
    const gap = small ? 7 : 13;
    if (wanted && !(edge && !d.hub)) {
      // Try both sides at each height. Search nearby free rows if another
      // label or the orb has already claimed this space.
      for (let j = 0; j < 22 && !row.rect; j++) {
        const py = y + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * (d.h + 6);
        for (const right of [east, !east]) {
          const px = right
            ? Math.min(x, w / 2 - gap - d.w - 9)
            : Math.max(x, -w / 2 + gap + d.w + 9);
          const rect = { x: px + (right ? gap : -gap - d.w), y: py - d.h / 2, ...d };
          const anchor = box(px, py, 5);
          if (!available(rect, small ? 4 : 8) || !available(anchor, 2)) continue;
          Object.assign(row, { x: px, y: py, east: right, rect });
          blocked.push(rect);
          if (!template.has(id) && !d.hub && !priority.has(id)) remaining--;
          break;
        }
      }
    }
    if (!row.rect) {
      for (let j = 0; j < 60 && !available(box(row.x, row.y, 4), 2); j++) {
        const a = theta + j * 2.4,
          r = 0.21 + (0.23 * (j % 13)) / 13;
        row.x = Math.cos(a) * r * w;
        row.y = Math.sin(a) * r * Math.max(h - 2 * bottom, 80);
      }
    }
    rows.set(id, row);
    blocked.push(box(row.x, row.y, d.hub ? 9 : 5));
  }
  return { rows, blocked, width: w };
}

export function networkView(layer, directory, names) {
  let cache,
    leaders = [];
  function project({ graph, pins, labels, w, h, show, edge, scale, yaw, tilt, priority }) {
    const buttons = new Map([...labels, ...pins]);
    const columns = edgeColumns(buttons.keys());
    const memberSpace = names.hidden ? 0 : names.offsetHeight + 11;
    const rowHeight = (h - memberSpace - 20) / Math.max(1, ...columns.map((c) => c.length));
    const compact = edge && (w < 820 || rowHeight < 18);
    const bottom = memberSpace + (compact && show ? 41 : 0);
    // Reuse the projection during rotation, resize it only when necessary.
    const boundsKey = [w, h, show, edge, bottom].join('/');
    const key = edge
      ? boundsKey
      : [boundsKey, Math.floor(Math.max(scale - 1, 0) * (w < 630 ? 6 : 16)), ...priority].join('/');
    if (cache?.graph !== graph || cache.key !== key) {
      directory.classList.toggle('strip', compact);
      layer.classList.toggle('edgeColumns', edge && !compact);
      layer.classList.toggle('tightColumns', edge && !compact && rowHeight < 25);
      const dimensions = new Map();
      for (const [id, b] of buttons) {
        b.hidden = !show;
        b.classList.remove('east');
        dimensions.set(id, { w: b.offsetWidth, h: b.offsetHeight, hub: labels.has(id) });
      }
      const plan = labelPlan({
        columns,
        dimensions,
        w,
        h,
        bottom,
        compact,
        zoom: scale,
        edge,
        priority,
      });
      leaders = [];
      for (const [id, p] of plan.rows) {
        const b = buttons.get(id);
        const n = graph.nodes.get(id);
        n.xp = w / 2 + p.x;
        n.yp = h / 2 + p.y;
        n.depth = 0;
        b.hidden = !show || (!p.rect && !(compact && pins.has(id)));
        if (b.hidden || !p.rect) continue;
        place(b, w / 2 + p.rect.x, h / 2 + p.rect.y, p.east);
        if (p.leader)
          leaders.push({ n, x: w / 2 + p.leader.x, y: h / 2 + p.leader.y, east: p.east });
      }
      const anchors = new Set([...buttons.keys(), ...graph.people.keys(), graph.core.id]);
      const area = { edge, width: plan.width, height: Math.max(80, h - 2 * bottom) };
      // Revealing a caption or starting a run must not reshuffle the records.
      const positions =
        cache?.graph === graph && boundsKey === cache.boundsKey
          ? cache.positions
          : recordPositions(graph, { ...area, blocked: plan.blocked, anchors });
      cache = { key, boundsKey, graph, positions, area };
    }
    const { width, height } = cache.area;
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      ct = Math.cos(tilt),
      st = Math.sin(tilt);
    for (const [id, { x, y, z }] of cache.positions) {
      const n = graph.nodes.get(id);
      const u = x / width,
        v = y / height,
        depth = z * 0.62;
      const t = depth * c - u * s;
      n.xp = w / 2 + width * scale * (u * c + depth * s);
      n.yp = h / 2 + height * scale * (v * ct - t * st);
      n.depth = z * ct + v * st;
    }
    return cache.area;
  }
  function drawLeaders(ctx, focus, firing) {
    ctx.save();
    for (const { n, x, y, east } of leaders) {
      const lit = n.id === focus || firing(n.id);
      const mid = (x + n.xp) / 2;
      ctx.strokeStyle = lit ? atlasLight.focus : viewColor(4, n);
      ctx.globalAlpha = lit ? 1 : n.hub ? 0.79 : 0.49;
      ctx.lineWidth = lit ? 1.65 : n.hub ? 1.1 : 0.8;
      ctx.beginPath();
      ctx.moveTo(n.xp + (east ? 1 : -1) * (n.hub ? 9 : 4), n.yp);
      ctx.bezierCurveTo(mid, n.yp, mid, y, x, y);
      ctx.stroke();
    }
    ctx.restore();
  }
  function clear() {
    cache = null;
    leaders = [];
    layer.classList.remove('edgeColumns', 'tightColumns');
    directory.classList.remove('strip');
  }
  return { project, drawLeaders, clear };
}
export { networkCurve };
