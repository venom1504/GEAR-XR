import { tracker, achievements, notificationTargets, firingSources } from './achievements.js';
import { growTree, projectTree, paintTree, branchLabels } from './life-tree.js';
import { cnnLayers } from './cnn-layers.js';
import { groups, projectGraph, contributionLines, hitTest, recordLabel } from './network.js';

// Use the stable record ID only for placement. Offsets survive updates and timeline scrubbing.
function fraction(id) {
  let h = 0;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function position(n, form, index, count) {
  const [, hx, hy] = groups[n.topic],
    a = fraction(n.id + 'x') * Math.PI * 2,
    r = 0.18 + 0.82 * Math.sqrt(fraction(n.id + 'y')),
    z = fraction(n.id + 'z') - 0.5;
  let x = Math.cos(a) * r,
    y = Math.sin(a) * r;
  if (form === 1) {
    x = hx * 0.82 + x * 0.29;
    y = hy * 0.83 + y * 0.29;
  } else if (form === 2) {
    const cols = Math.ceil(Math.sqrt(count * 1.65)),
      rows = Math.ceil(count / cols);
    x = (((index % cols) + 0.5) / cols - 0.5) * 1.8;
    y = ((Math.floor(index / cols) + 0.5) / rows - 0.5) * 1.8;
  } else if (form === 0) {
    x = x * 0.77 + 0.08 * Math.sign(x);
    y = y * (0.86 - 0.24 * Math.abs(x)) + 0.1 * Math.abs(x);
  } else if (n.person) {
    x = 0.19 * Math.cos(a);
    y = 0.25 * Math.sin(a);
  } else if (n.topic === 'release' || n.topic === 'checks') {
    x = x * 0.87 + hx * 0.13;
    y = y * 0.83 + hy * 0.15;
  } else {
    x = hx * 0.76 + x * 0.38;
    y = hy * 0.76 + y * 0.37;
  }
  return [x, y, z];
}
function curve(e, radius = 0) {
  if (e.points.length !== 26) e.points = new Float32Array(26);
  const { xp: x, yp: y } = e.a;
  // Activity branches meet the person's line at its rendered midpoint.
  let { xp: u, yp: v } = e.b.fork || e.b;
  // End the visible path at the near rim so the arrival matches the head.
  if (radius) {
    const length = Math.hypot(u - x, v - y);
    const fraction = Math.min(1, (radius - 0.5) / (length || 1));
    u += (x - u) * fraction;
    v += (y - v) * fraction;
  }
  const k = e.bend,
    dx = u - x,
    dy = v - y,
    p = e.points;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12,
      w = t * (1 - t) * k;
    p[i * 2] = x + t * dx - w * dy;
    p[i * 2 + 1] = y + t * dy + w * dx;
  }
  e.left = Math.min(x, u) - Math.abs((dy * k) / 4);
  e.right = Math.max(x, u) + Math.abs((dy * k) / 4);
  e.top = Math.min(y, v) - Math.abs((dx * k) / 4);
  e.bottom = Math.max(y, v) + Math.abs((dx * k) / 4);
}
function stroke(ctx, e, color, width, opacity, progress = 1) {
  const p = e.points;
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  const end = progress * (p.length / 2 - 1);
  for (let i = 1; i <= Math.floor(end); i++) ctx.lineTo(p[2 * i], p[2 * i + 1]);
  if (progress < 1) {
    const i = Math.floor(end) * 2,
      t = end % 1;
    ctx.lineTo(p[i] + (p[i + 2] - p[i]) * t, p[i + 1] + (p[i + 3] - p[i + 1]) * t);
  }
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
export function light(ctx, x, y, r, color, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(0.26, color + '65');
  g.addColorStop(1, color + '00');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function signal(ctx, e, t, life = false) {
  const segments = e.points.length / 2 - 1,
    f = t * segments,
    i = Math.min(segments - 1, Math.floor(f)),
    q = f - i,
    p = e.points;
  const x = p[2 * i] * (1 - q) + p[2 * i + 2] * q,
    y = p[2 * i + 1] * (1 - q) + p[2 * i + 3] * q;
  if (life) {
    // A dark rim keeps the travelling spark legible across white branches.
    ctx.globalCompositeOperation = 'source-over';
    light(ctx, x, y, 15, '#0359be');
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.strokeStyle = '#034795';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ecffff';
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    return;
  }
  light(ctx, x, y, 13, '#ff6033');
  light(ctx, x, y, 4, '#ffffdd');
}

const burstMs = 5100, fadeMs = 450, singleArrivalMs = 780;
// The incoming leg and the halo share one clock. A dropped frame cannot
// lose the arrival, including the last one after the AI relay has finished.
export function signalFrame(elapsed, viaAI, running) {
  const period = running ? 1800 : burstMs / 3;
  const arrival = viaAI ? period : running ? 1500 : singleArrivalMs;
  const transfer = viaAI ? arrival / 2 : 0;
  const phase = elapsed % period;
  const inFlight = elapsed >= 0 && (running || elapsed < burstMs);
  const cycle = Math.min(running ? Infinity : 2, Math.floor((elapsed - arrival) / period));
  const age = elapsed - (cycle * period + arrival);
  const glow = cycle < 0 || age >= fadeMs ? 0 : (1 - age / fadeMs) ** 2;
  return {
    relay: inFlight && phase < transfer ? phase / transfer : null,
    incoming: inFlight && phase >= transfer && phase < arrival
      ? (phase - transfer) / (arrival - transfer) : null,
    glow,
  };
}

// The intro settles on the same stroke density as the interactive view.
function lineOpacity(e) {
  if (e.trunk) return e.a.person ? 0.92 : e.a.hub ? 0.6 : 0.23;
  if (['tests', 'files'].includes(e.a.topic)) return e.b.hub ? 0.065 : 0.075;
  return e.b.hub ? 0.12 : e.b.person ? 0.28 : 0.31;
}

// Only projected geometry goes to the intro. It can assemble the current view
// without replaying any activity, mutating the graph or copying journal text.
export function formationGeometry(graph) {
  const nodes = new Map();
  for (const n of graph.nodes.values()) {
    if (n.core) continue;
    nodes.set(n, {
      x: n.xp, y: n.yp, depth: n.depth ?? 0,
      record: !!n.item,
      seed: fraction(n.id),
      color: groups[n.topic || n.id][3],
      indexed: n.topic === 'files' || n.topic === 'tests',
      failed: ['failure', 'failed'].includes(n.item?.status),
      person: !!n.person,
    });
  }
  return {
    dots: [...nodes.values()],
    links: graph.links.map(e => ({
      from: nodes.get(e.a), to: nodes.get(e.b), points: e.points.slice(), trunk: !!e.trunk,
      opacity: lineOpacity(e),
    })),
  };
}

const coreRadius = 28;
// Paint once at the map's maximum pixel density. The filaments stay still
// when the network moves, so only real signal arrivals change the light.
function orbTexture(doc) {
  const sprite = doc.createElement('canvas');
  sprite.width = sprite.height = 4 * coreRadius * 2;
  const context = sprite.getContext('2d');
  const image = context.createImageData(sprite.width, sprite.height);
  fillOrbTexture(image);
  context.putImageData(image, 0, 0);
  return sprite;
}

export function fillOrbTexture({ width, data: rgba }) {
  const radius = width / 4;
  const noise = Array.from({ length: 256 }, (_, i) => fraction('orb-' + i) - 0.5);
  const mix = (a, b, t) => a + (b - a) * t;
  // A circular noise field has no seam where the angle wraps around.
  function band(turn, count) {
    const t = (turn + 1) * count, i = Math.floor(t);
    return mix(noise[i % count], noise[(i + 1) % count], t - i);
  }
  // Add small irregular patches of light between filaments.
  function mottling(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    const u = x - i, v = y - j;
    const k = i + j * 37;
    const top = mix(noise[k & 255], noise[(k + 1) & 255], u);
    const bottom = mix(noise[(k + 37) & 255], noise[(k + 38) & 255], u);
    return mix(top, bottom, v);
  }
  for (let p = 0; p < rgba.length; p += 4) {
    const col = (p / 4) % width, row = Math.floor(p / 4 / width);
    const x = (col + 0.5) / radius - 2, y = (row + 0.5) / radius - 2;
    const d = Math.hypot(x, y);
    if (d >= 2) continue;
    const a = Math.atan2(y, x) / (2 * Math.PI);
    const flecks = mottling(x * 14, y * 14);
    const warp = mottling(x * 6, y * 6) * 0.018;
    const rays = band(a + warp, 39) * 0.27 + band(a - warp, 143) * 0.31;
    const grain = noise[(col + row * 73) & 255];
    const heat = 1 - d + (band(a, 9) * 0.18 + rays) * Math.min(1, d * 1.8)
      + flecks * 0.33 + grain * 0.14;
    // From a nearly white heart through yellow and copper into a feathered edge.
    rgba[p] = 255 - Math.max(0, heat - 0.66) * 227;
    rgba[p + 1] = 83 + heat * 303;
    rgba[p + 2] = 19 + Math.max(0, heat - 0.32) * 645;
    // Guarantee full coverage inside 85% of the radius, even in darker patches.
    rgba[p + 3] = 255 * Math.max((1.27 - d) / 0.42, 0.64 + heat * 1.7);
  }
}

let orbSprite;
export function paintOrb(ctx, x, y, r, glow, opacity = 1) {
  orbSprite ??= orbTexture(ctx.canvas.ownerDocument);
  ctx.save();
  light(ctx, x, y, r * 3.2, '#ff360b', 0.8 * opacity);
  light(ctx, x, y, r * 1.9, '#ff7624', 0.95 * opacity);
  // Draw over the links so even a selected path stays behind the core.
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = opacity;
  ctx.drawImage(orbSprite, x - 2 * r, y - 2 * r, 4 * r, 4 * r);
  if (glow > 0) {
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(x, y, 0, x, y, r + 32);
    halo.addColorStop(0, '#ffbb5500');
    halo.addColorStop(r / (r + 32), '#ffad56');
    halo.addColorStop(1, '#ff680000');
    ctx.globalAlpha = glow * 0.7 * opacity;
    ctx.fillStyle = halo;
    ctx.fillRect(x - r - 32, y - r - 32, 2 * r + 64, 2 * r + 64);
  }
  ctx.restore();
}
const stamp = (at) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
export function cortex(root, select) {
  root.innerHTML =
    '<div class="mapLayer"><canvas aria-label="Project connections. Drag to rotate, scroll to zoom, or search records to browse by keyboard."></canvas><button class="memoryCore"><span>Second Brain</span></button><div class="pointTip" hidden></div></div><div class="historyBar"><output></output><input aria-label="Project history" type="range" min="1" value="1" max="1"><button>Latest</button></div>';
  const layer = root.firstElementChild,
    canvas = layer.querySelector('canvas'),
    ctx = canvas.getContext('2d'),
    tip = layer.querySelector('.pointTip'),
    core = layer.querySelector('button'),
    slider = root.querySelector('input'),
    output = root.querySelector('output'),
    latest = root.querySelector('.historyBar button');
  core.onclick = () => select(null);
  const selectedName = document.createElement('div');
  selectedName.className = 'pointTip selectedName';
  selectedName.hidden = true;
  layer.append(selectedName);
  const labels = new Map(),
    pulses = new Map(),
    // Only the live notice callback can add these. Clicking an old notice
    // or running a local replay must never trigger a CNN event.
    layerEvents = new Map();
  const mapView = document.getElementById('mapView');
  const hint = document.getElementById('hint'), orbitHint = hint.textContent;
  let layers;
  const groupsBar = document.createElement('div');
  groupsBar.className = 'mapGroups';
  layer.append(groupsBar);
  const treeCanvas = document.createElement('canvas');
  const treeTag = document.createElement('button');
  treeTag.className = 'treeTag';
  treeTag.hidden = true;
  treeTag.onclick = () => inspect(graph.nodes.get(treeTag.dataset.record));
  layer.append(treeTag);
  let tree, view, picking = [];
  let rows = [],
    visible = [],
    graph = projectGraph([]),
    cut = null,
    form = 3,
    show = true,
    paused = false,
    yaw = 0,
    tilt = 0,
    scale = 1,
    w = 0,
    h = 0,
    hover = null,
    selected = '',
    selectedEdge = '',
    frame,
    active = new Map(),
    orbRadius = coreRadius;
  const changes = tracker(),
    alerts = achievements(
      (id, records) => {
        if (cut) { cut = null; rebuild(); }
        const targets = notificationTargets(graph, records);
        const hit = graph.nodes.get(id) || graph.nodes.get([...targets][0]);
        if (!hit) return;
        scale = 1;
        layout();
        for (const key of firingSources(graph, records)) pulses.set(key, performance.now() + burstMs);
        inspect(hit);
        for (const key of targets) {
          const pin = pins.get(key) || people.get(key);
          if (pin) pin.scrollIntoView({block:'nearest',inline:'nearest'});
        }
        draw();
      },
      (records) => {
        if (cut || paused) return;
        for (const row of records) {
          if (firingSources(graph, [row]).size) layerEvents.set(row.id, performance.now());
        }
        for (const key of firingSources(graph, records)) {
          const owner = graph.nodes.get(key)?.owner;
          if (show && (owner || form === 4)) {
            // On narrow displays the selected provider may be offscreen
            // in the scroll strip. Reveal both ends of the first segment.
            pins.get(key)?.scrollIntoView({block:'nearest', inline:'nearest'});
            if (owner) people.get(owner.id)?.scrollIntoView({block:'nearest', inline:'nearest'});
          }
          pulses.set(key, performance.now() + burstMs);
        }
        draw();
      },
    );
  const pins = new Map(),
    directory = document.createElement('div');
  directory.className = 'botPins';
  directory.setAttribute('role', 'group');
  directory.setAttribute('aria-label', 'Individual bots');
  directory.onscroll = () => { if (form !== 4) layout(); };
  layer.append(directory);
  const names = document.createElement('div'),
    people = new Map();
  names.className = 'memberPins';
  layer.append(names);
  names.onscroll = directory.onscroll;
  for (const row of [directory, names, groupsBar]) {
    row.onwheel = (e) => {
      if (form !== 4 || e.deltaX || e.ctrlKey || row.scrollWidth <= row.clientWidth) return;
      e.preventDefault();
      row.scrollLeft += e.deltaY;
    };
  }
  new ResizeObserver(() => {
    names.style.pointerEvents = names.scrollWidth > names.clientWidth ? 'auto' : 'none';
  }).observe(names);
  let audience;
  function syncPeople() {
    for (const [id, b] of people)
      if (!graph.nodes.has(id)) {
        b.remove();
        people.delete(id);
      }
    for (const n of graph.people.values()) {
      const description =
        n.title + ' · ' + n.commits + ' commits · ' + n.pushes + ' pushes · Open activity';
      if (people.has(n.id)) {
        people.get(n.id).title = description;
        continue;
      }
      const b = document.createElement('button');
      b.className = 'memberPin';
      b.textContent = n.title;
      b.title = description;
      b.onclick = () => inspect(graph.nodes.get(n.id));
      b.onpointerenter = b.onfocus = () => {
        hover = graph.nodes.get(n.id);
        draw();
      };
      b.onpointerleave = b.onblur = leave;
      people.set(n.id, b);
      names.append(b);
    }
    names.hidden = !show || !people.size;
    names.style.pointerEvents = names.scrollWidth > names.clientWidth ? 'auto' : 'none';
  }
  function recordTopic(item) {
    const definition = graph.nodes.get('preset:' + (item.preset || item.related));
    return definition
      ? { id: definition.id, title: definition.item.title }
      : graph.topics.get(item.topic);
  }
  function syncPins() {
    const definitions = visible.filter((r) => r.id.startsWith('preset:'));
    const clients = new Map();
    for (const row of visible) {
      if (row.source === 'AI connection' && row.authorized) clients.set('agent:' + row.agent, row);
      if (row.source === 'Connections' && row.participant) {
        if (/ connected · (worker|compute enabled)$/.test(row.title))
          clients.set(row.participant, row);
        else if (row.title.endsWith(' disconnected')) clients.delete(row.participant);
      }
    }
    definitions.push(...clients.values());
    definitions.sort((a, b) => a.title.localeCompare(b.title));
    const ids = new Set(definitions.map((d) => d.id));
    for (const [id, b] of pins)
      if (!ids.has(id)) {
        b.remove();
        pins.delete(id);
      }
    definitions.forEach((r, index) => {
      if (!pins.has(r.id)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'botPin';
        b.dataset.bot = r.preset || r.id;
        b.dataset.record = r.id;
        b.onclick = () => {
          inspect(graph.nodes.get(r.id));
        };
        b.onpointerenter = b.onfocus = () => {
          hover = graph.nodes.get(r.id);
          draw();
        };
        b.onpointerleave = b.onblur = leave;
        directory.insertBefore(b, directory.children[index] || null);
        pins.set(r.id, b);
      }
      const b = pins.get(r.id);
      b.textContent = r.preset
        ? r.title
        : r.participant ||
          [r.credit || 'Unassigned', r.title.replace(/ connected$/, ''), r.agent?.slice(0, 4)]
            .filter(Boolean)
            .join(' · ');
      b.title = r.title + ' · ' + r.text;
    });
    directory.hidden = !show || !pins.size;
  }
  function inspect(hit) {
    if (!hit) return;
    if (hit.trunk) hit = hit.a;
    selected = hit.item?.id || hit.id;
    selectedEdge = hit.reason ? hit.id : '';
    if (form === 5 && hit.item) layers.reveal(hit.item.id);
    leave();
    if (hit.item) {
      const item = hit.item;
      select(recordTopic(item), { ...item, connection: hit.reason || item.source });
    } else select(hit);
  }
  function rebuild() {
    const end =
      cut == null
        ? rows.length
        : rows.findLastIndex(
            (r) => r.at < cut.at || (r.at === cut.at && r.id.localeCompare(cut.id) <= 0),
          ) + 1;
    visible = rows.slice(0, end);
    graph = projectGraph(visible);
    tree = null;
    syncPins();
    syncPeople();
    slider.max = Math.max(1, rows.length);
    slider.value = Math.max(1, end);
    slider.disabled = !rows.length;
    const last = visible.at(-1);
    output.textContent = last
      ? (cut ? stamp(last.at) + ' · ' : '') +
        end +
        (end === 1 ? ' record · ' : ' records · ') +
        graph.links.length +
        ' links'
      : 'No records';
    slider.setAttribute(
      'aria-valuetext',
      last ? stamp(last.at) + ' · ' + last.title : 'No records',
    );
    latest.disabled = !cut;
    latest.textContent = cut ? 'Latest' : 'Now';
    for (const [id, label] of labels)
      if (!graph.topics.has(id)) {
        label.remove();
        labels.delete(id);
      }
    for (const [id, g] of graph.topics) {
      if (!labels.has(id)) {
        const b = document.createElement('button');
        b.className = 'constellation';
        b.style.setProperty('--hue', g.color);
        b.onclick = () => inspect(graph.topics.get(id));
        b.onpointerenter = b.onfocus = () => {
          if (form === 4) { hover = graph.topics.get(id); draw(); }
        };
        b.onpointerleave = b.onblur = () => { if (form === 4) leave(); };
        groupsBar.append(b);
        labels.set(id, b);
      }
      const b = labels.get(id);
      b.dataset.topic = id;
      b.textContent = g.title;
      const small = document.createElement('span');
      small.textContent = g.names?.size ?? g.items.length;
      b.append(small);
      b.hidden = !show;
    }
    for (const e of graph.links) {
      e.bend = (fraction(e.id) - 0.5) * (e.trunk ? 0.22 : 0.65);
      e.points = new Float32Array(26);
    }
    hover = hover?.person ? graph.nodes.get(hover.id) : null;
    tip.hidden = true;
    layout();
  }
  // Keep named nodes anchored like the source hubs. Pack their actual text
  // bounds around the network, leaving space for the core and team names.
  function placeBots(bounds) {
    if (!show || !pins.size) return;
    const boxes = [...labels.values(), core, core.firstElementChild];

    const reserved = boxes.map((b) => {
      const r = b.getBoundingClientRect();
      return [
        r.left - bounds.left,
        r.top - bounds.top,
        r.right - bounds.left,
        r.bottom - bounds.top,
      ];
    });
    if (people.size) reserved.push([0, h - names.offsetHeight - h * 0.04, w, h]);
    const bots = [...directory.children]
      .map((b) => ({
        b,
        node: graph.nodes.get(b.dataset.record),
        width: b.offsetWidth,
        height: b.offsetHeight,
      }))
      .sort((a, b) => b.width - a.width);
    function pack(gap) {
      const used = reserved.slice();
      for (const bot of bots) {
        const { node, width, height } = bot;
        const tx = (w - width) * fraction(node.id + 'left');
        const ty = (h - height) * fraction(node.id + 'top');
        let best = Infinity;
        for (let y = 4; y + height <= h - 4; y += height + gap) {
          if ((y - ty) ** 2 >= best) continue;
          const spans = used
            .filter(([, top, , bottom]) => y + height + gap > top && y < bottom + gap)
            .sort((a, b) => a[0] - b[0]);
          let start = 4;
          for (const [left, , right] of [...spans, [w - 4 + gap]]) {
            const end = left - gap - width;
            if (start <= end) {
              const x = Math.max(start, Math.min(tx, end));
              const score = (x - tx) ** 2 + (y - ty) ** 2;
              if (score < best) {
                best = score;
                bot.x = x;
                bot.y = y;
              }
            }
            start = Math.max(start, right + gap);
          }
        }
        if (!Number.isFinite(best)) return false;
        used.push([bot.x, bot.y, bot.x + width, bot.y + height]);
      }
      return true;
    }
    const fits = [16, 8, 4, 1].some(pack);
    directory.classList.toggle('strip', !fits);
    for (const { b, node, x, y, width, height } of bots) {
      if (!fits) {
        const r = b.getBoundingClientRect();
        node.xp = Math.max(
          0,
          Math.min(w, r.left - bounds.left + (b.classList.contains('east') ? 5 : r.width - 5)),
        );
        node.yp = r.top - bounds.top + r.height / 2;
      } else {
        const east = x + width / 2 > w / 2;
        b.classList.toggle('east', east);
        b.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        node.xp = x + (east ? 5 : width - 5);
        node.yp = y + height / 2;
      }
      node.depth = 0;
    }
  }
  function placeBranches() {
    const entries = show ? [...pins,...labels].map(([id,button]) => ({
      node: graph.nodes.get(id), button, width: button.offsetWidth + 4,
    })) : [];
    view.tags = branchLabels(entries,w,h,people.size ? names.offsetHeight + 12 : 0);
    const pinned = !!view.tags.length;
    layer.classList.toggle('canopy',pinned);
    layer.classList.toggle('compactCrown',pinned && view.tags[0].step < 22);
    directory.classList.toggle('strip',!pinned);
    for (const {button,x,y,east} of view.tags) {
      button.classList.toggle('east',east);
      button.style.setProperty('--anchor-x',x+'px');
      button.style.setProperty('--anchor-y',y+'px');
    }
  }
  function treeLeaders(focus,firing) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    let tags = view.tags;
    // On small screens keep all names available in the scroll strips and
    // pin the running or inspected bot to its limb as well.
    const id = show && !tags.length && ([...pins.keys()].find(firing) ||
      (pins.has(focus) && focus));
    treeTag.hidden = !id;
    if (!id && treeTag.dataset.record) {
      delete treeTag.dataset.record;
      treeTag.textContent = '';
    }
    if (id) {
      const node = graph.nodes.get(id);
      const name = pins.get(id).textContent;
      if (treeTag.dataset.record !== id || treeTag.textContent !== name) {
        treeTag.dataset.record = id;
        treeTag.textContent = name;
      }
      const east = node.xp >= w/2;
      const y = Math.max(50, Math.min(h-92,node.yp-30));
      const x = east ? w-treeTag.offsetWidth-8 : treeTag.offsetWidth+8;
      treeTag.style.left = (east ? x : 8)+'px';
      treeTag.style.top = y+'px';
      tags = [{node,x,y}];
    }
    for (const {node,x,y} of tags) {
      const on = firing(node.id), strong = on || node.id === focus;
      const dx = (node.xp-x)*0.44;
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.bezierCurveTo(x+dx,y,node.xp-dx,node.yp,node.xp,node.yp);
      ctx.lineWidth = strong ? 1.8 : 0.8;
      ctx.strokeStyle = on ? '#ffca72' : strong ? '#7cecff' : '#9cdfff';
      ctx.globalAlpha = strong ? 1 : 0.38;
      ctx.stroke();
    }
    ctx.restore();
  }
  function layout() {
    w = layer.clientWidth;
    h = layer.clientHeight;
    if (!w || !h) return;
    if (form === 5) {
      layers.update(graph, visible, show);
      draw();
      return;
    }
    const dpr = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (form === 4) {
      tree ??= growTree(graph);
      view = projectTree(tree, graph, w, h, yaw, tilt, scale);
      layer.style.setProperty('--tree-offset', view.base - view.horizon + 'px');
      layer.style.setProperty('--tree-zoom', Math.max(1,scale));
      placeBranches();
      paintTree(treeCanvas, tree, view, w, h, dpr);
      draw();
      return;
    }
    graph.core.xp = w / 2;
    graph.core.yp = h / 2;
    orbRadius = core.offsetWidth / 2 || coreRadius;
    const bounds = layer.getBoundingClientRect();
    const count = graph.nodes.size - graph.topics.size - people.size - 1;
    let i = 0,
      j = 0;
    for (const n of graph.nodes.values()) {
      if (n.core) continue;
      if (n.person) continue;
      if (n.hub) {
        const b = labels.get(n.id),
          px = w * (0.5 + 0.46 * n.x),
          py = h * (0.5 + 0.455 * n.y);
        n.xp = Math.max(b.offsetWidth / 2 + 5, Math.min(w - b.offsetWidth / 2 - 5, px));
        n.yp = py;
        b.style.transform = 'translate(' + n.xp + 'px,' + n.yp + 'px) translate(-50%,-50%)';
        continue;
      }
      const [x, y, z] = position(n, form, i++, count);
      const tx = x * Math.cos(yaw) + z * Math.sin(yaw),
        tz = z * Math.cos(yaw) - x * Math.sin(yaw);
      n.depth = y * Math.sin(tilt) + tz * Math.cos(tilt);
      const zoom = (scale * 0.475) / (1 - n.depth * 0.19);
      n.xp = w * (0.5 + tx * zoom);
      n.yp = h * (0.5 + (y * Math.cos(tilt) - tz * Math.sin(tilt)) * zoom);
    }
    placeBots(bounds);
    for (const n of graph.people.values()) {
      const rect = people.get(n.id).getBoundingClientRect();
      n.xp = show
        ? Math.max(8, Math.min(w - 8, rect.left - bounds.left + rect.width / 2))
        : (w * (j + 1)) / (people.size + 1);
      n.yp = show ? rect.top - bounds.top : h * 0.9;
      n.depth = 0;
      j++;
    }

    for (const e of graph.routes.values()) {
      curve(e, orbRadius);
      if (e.a.person) e.a.fork = { xp: e.points[12], yp: e.points[13] };
    }
    for (const e of graph.links) {
      if (e.trunk) continue;
      // Keep the join point on the other arm of the Y in the default view.
      if (
        form === 3 &&
        e.b.person &&
        e.item.source === 'Connections' &&
        e.item.title.endsWith(' connected · browser')
      ) {
        const { xp, yp } = e.b.fork;
        const inward = e.b.xp < w / 2 ? 1 : -1;
        const distance = Math.min(w * 0.135, h * 0.2);
        e.a.xp = xp + inward * distance * (0.45 + fraction(e.item.id) * 0.55);
        e.a.yp = yp + distance * (0.4 + fraction(e.item.id + 'y') * 0.44);
      }
    }
    for (const e of graph.links) if (!e.trunk) curve(e);
    draw();
  }
  function draw() {
    if (!w || !h) return;
    cancelAnimationFrame(frame);
    if (form === 5) {
      const signals = new Map(), now = performance.now();
      if (!paused && !cut) {
        for (const [id, start] of layerEvents) {
          const elapsed = now - start;
          if (elapsed >= singleArrivalMs + fadeMs || !graph.nodes.has(id)) layerEvents.delete(id);
          else signals.set(id, signalFrame(elapsed, false, false));
        }
        for (const [id, start] of active) {
          if (graph.routes.has(id)) signals.set(id, signalFrame(now - start, false, true));
        }
      }
      const flowing = !paused && !cut && visible.length > 0;
      layers.draw(hover?.item?.id || selected, signals, flowing, now);
      if (flowing) frame = requestAnimationFrame(draw);
      return;
    }
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const now = performance.now(),
      focus = hover?.trunk ? hover.a.id : hover?.item?.id || hover?.id || selected;
    const edge = hover?.reason ? hover.id : !hover && selectedEdge;
    const pointLabel = graph.nodes.get(focus);
    const item = pointLabel?.item;
    selectedName.hidden = !show || !item || !['files','tests'].includes(item.topic) ||
      (hover && !hover.fromList);
    if (!selectedName.hidden) {
      const text = item.title + '\n' + [item.area, item.status, item.path].filter(Boolean).join(' · ');
      if (text !== selectedName.textContent) selectedName.textContent = text;
      const left = pointLabel.xp - selectedName.offsetWidth / 2;
      const top = pointLabel.yp - selectedName.offsetHeight - 19;
      selectedName.style.left = Math.max(5,Math.min(w-selectedName.offsetWidth-5,left))+'px';
      selectedName.style.top = Math.max(5,Math.min(h-selectedName.offsetHeight-5,top<5 ? pointLabel.yp+19 : top))+'px';
    }
    const life = form === 4;
    const cy = graph.core.yp;
    if (life) {
      ctx.drawImage(treeCanvas,0,0,w,h);
      picking = view.visible.slice();
    }
    const contributions = contributionLines(graph.nodes.get(focus));
    const routes = new Set([focus]);
    const speaking = new Set();
    const signalEnd = id => active.has(id) ? Infinity : pulses.get(id);
    const firing = id => !paused && !cut && signalEnd(id) > now;
    if (life) treeLeaders(focus,firing);
    for (const e of graph.links) {
      if (e.trunk) continue;
      if (e.relay && firing(e.b.id)) speaking.add(e.a.id);
      if (edge ? e.id === edge : e.a.id === focus || e.b.id === focus) {
        routes.add(e.a.id);
        routes.add(e.b.id);
      }
    }
    for (const [id, b] of people) {
      b.setAttribute('aria-pressed', String(routes.has(id)));
      b.dataset.active = String(speaking.has(id));
    }
    const center = Math.min(w, h) * 0.37;
    if (!life) light(ctx, w / 2, cy, center, '#ff2a09', 0.18);
    for (const [id, b] of pins) {
      b.setAttribute('aria-pressed', String(routes.has(id)));
      b.dataset.active = String(firing(id));
    }
    let moving = false, glow = 0;
    for (const [id, b] of labels) {
      b.setAttribute('aria-pressed', String(routes.has(id)));
      b.dataset.active = String(firing(id));
    }
    for (const e of graph.links) {
      const contribution = e.b.id === focus && contributions.get(e.a.id);
      const match = e.trunk
        ? routes.has(e.a.id)
        : contributions.size && e.b.id === focus && e.item.source !== 'AI connection'
          ? !!contribution
          : edge
            ? e.id === edge
            : e.a.id === focus || e.b.id === focus || e.a.topic === focus;
      const color = groups[e.a.topic || e.a.id][3];
      const alpha = lineOpacity(e);
      if (life) {
        if (match || contribution) {
          if (!tree.paths.has(e)) picking.push(e);
          ctx.globalCompositeOperation = 'source-over';
          stroke(ctx,e,'#037cb5',2.9,0.77);
          stroke(ctx,e,'#ceffff',1.15,0.94);
          ctx.globalCompositeOperation = 'lighter';
        }
      } else stroke(
        ctx,
        e,
        contribution || (match ? '#ffcf8e' : color),
        contribution
          ? Math.max(0.9, 2.3 - contributions.size / 100)
          : match
            ? 1.9
            : e.trunk && e.a.person
              ? 1.6
              : e.trunk
                ? 1
                : 0.77,
        contribution
          ? Math.max(0.28, Math.min(1, 22 / contributions.size))
          : match
            ? 0.98
            : focus
              ? alpha * 0.27
              : alpha,
      );
      if (paused || cut || !(e.relay || e.trunk)) continue;
      const source = e.relay ? e.b : e.a;
      const running = active.has(source.id);
      const end = pulses.get(source.id);
      if (!running && (!end || now >= end + fadeMs)) continue;
      const elapsed = running ? now - active.get(source.id) : now - end + burstMs;
      const state = signalFrame(elapsed, source.id === 'codex' || !!source.owner, running);
      const t = e.relay ? state.relay : state.incoming;
      if (t !== null) {
        if (life) {
          ctx.globalCompositeOperation = 'source-over';
          stroke(ctx,e,'#0981cf',6,0.85,t);
        }
        stroke(ctx, e, life ? '#dbffff' : '#ffae56', 2.4, 0.92, t);
        ctx.globalCompositeOperation = 'lighter';
        signal(ctx, e, t, life);
      }
      // Concurrent arrivals share one bounded flash. The person-to-AI
      // handoff can never light the brain on its own.
      if (e.trunk) glow = Math.max(glow, state.glow);
      if (running || now < end || state.glow) moving = true;
    }
    for (const n of graph.nodes.values()) {
      if (n.core) continue;
      if (!life && n.fork) light(ctx, n.fork.xp, n.fork.yp, 8, '#ffca78');
      const lit = life ? firing(n.id) : !paused && !cut && pulses.get(n.id) > now;
      const point = contributions.get(n.id);
      const match = lit || n.id === focus || n.id === hover?.b?.id;
      if (life) {
        if (match || point || (selected && routes.has(n.id) && !hover)) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(n.xp,n.yp,match ? 6 : 3,0,Math.PI*2);
          ctx.strokeStyle = '#062852';
          ctx.lineWidth = 2;
          ctx.fillStyle = lit ? '#ffbe72' : '#b1fcff';
          ctx.fill();
          ctx.stroke();
          ctx.globalCompositeOperation = 'lighter';
          light(ctx,n.xp,n.yp,22,lit ? '#ffd081' : '#54ecff',0.42);
        }
        continue;
      }
      if (selected && routes.has(n.id) && !hover) {
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(n.xp,n.yp,n.id === selected ? 13 : 9,0,2*Math.PI);
        ctx.strokeStyle = '#ffe29c';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (lit) {
        const phase = ((1 - (pulses.get(n.id) - now) / burstMs) * 3) % 1;
        ctx.beginPath();
        ctx.arc(n.xp, n.yp, 7 + 28 * phase, 0, 2 * Math.PI);
        ctx.strokeStyle = '#ffbe61';
        ctx.globalAlpha = 1 - phase;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        moving = true;
      }
      const color = point || groups[n.topic || n.id][3],
        r = match ? 5 : point ? 3.25 : n.hub || n.person ? 3.8 : 1.65 + n.depth;
      const indexed = n.item && (n.topic === 'files' || n.topic === 'tests');
      light(ctx, n.xp, n.yp, r * (indexed && !match ? 4 : 6), color, match ? 1 : indexed ? 0.27 : 0.46);
      ctx.fillStyle = match
        ? '#ffffff'
        : ['failure','failed'].includes(n.item?.status)
          ? '#ff1948'
          : n.person
            ? '#ffffc7'
            : color;
      ctx.globalAlpha = contributions.size && !match && !point ? 0.25 : 1;
      ctx.beginPath();
      ctx.arc(n.xp, n.yp, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (life) {
      if (glow) light(ctx, w/2, cy, 0.28*view.height, '#74eaff', glow);
    } else paintOrb(ctx, w / 2, cy, orbRadius, glow);
    if (moving) frame = requestAnimationFrame(draw);
  }
  function leave() {
    tip.hidden = true;
    hover = null;
    draw();
  }
  function point(e) {
    const rect = canvas.getBoundingClientRect(),
      x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    return {
      x,
      y,
      hit: hitTest(graph.nodes.values(), form === 4 ? picking : graph.links, x, y, e.pointerType === 'touch' ? 10 : 5),
    };
  }
  const pointers = new Map();
  let dragged = false;
  const gap = () => {
    const [a, b] = pointers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const zoom = (f) => (scale = Math.max(0.55, Math.min(4, scale * f)));
  canvas.onpointerdown = (e) => {
    if (!pointers.size) dragged = false;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    const p = pointers.get(e.pointerId);
    if (p) {
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      dragged = true;
      tip.hidden = true;
      hover = null;
      const dist = pointers.size > 1 ? gap() : 0;
      p.x = e.clientX;
      p.y = e.clientY;
      if (dist) zoom(gap() / dist);
      else {
        yaw += dx * 0.007;
        tilt += dy * 0.007;
      }
      layout();
      return;
    }
    const { x, y, hit } = point(e);
    canvas.style.cursor = hit ? 'pointer' : 'grab';
    if (hit !== hover) {
      hover = hit;
      draw();
    }
    tip.hidden = !hit;
    if (hit) {
      const r = hit.trunk ? hit.a.item : hit.item;
      tip.textContent = r
        ? [
            r.title,
            hit.reason || recordTopic(r).title + ' · ' + r.source,
            [recordLabel(r), stamp(r.at)].filter(Boolean).join(' · '),
          ].join('\n')
        : hit.trunk
          ? hit.reason + ' · ' + hit.a.items.length + ' records'
          : hit.title + ' · ' + hit.items.length + ' records';
      tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth - 4, x + 14)) + 'px';
      tip.style.top =
        Math.max(0, y + tip.offsetHeight + 18 < h ? y + 14 : y - tip.offsetHeight - 14) + 'px';
    }
  };
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    if (!dragged) inspect(point(e).hit);
  };
  canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    leave();
  };
  canvas.onpointerleave = leave;
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.001));
    leave();
    layout();
  };
  slider.oninput = () => {
    alerts.clear();
    pulses.clear();
    layerEvents.clear();
    cut = +slider.value === rows.length ? null : rows[+slider.value - 1];
    selected = selectedEdge = '';
    rebuild();
    root.dispatchEvent(new Event('scrub'));
  };
  latest.onclick = () => {
    cut = null;
    rebuild();
    root.dispatchEvent(new Event('scrub'));
  };
  function arrange(next) {
    form = next;
    mapView.value = String(form);
    root.classList.toggle('lifeTree', form === 4);
    root.classList.toggle('cnn', form === 5);
    hint.textContent = form === 5 ? 'Select a dot for records  ·  Drag to rotate  ·  Scroll to zoom' : orbitHint;
    if (form === 5) {
      layers ??= cnnLayers(layer, id => inspect(graph.nodes.get(id)), () => select(null), paintOrb);
    } else if (layers) {
      layers.remove();
      layers = null;
    }
    directory.classList.toggle('strip', form === 4);
    if (form !== 4) {
      layer.classList.remove('canopy','compactCrown');
      treeTag.hidden = true;
      delete treeTag.dataset.record;
      treeTag.textContent = '';
      treeCanvas.width = treeCanvas.height = 0;
      tree = view = null;
      picking = [];
    }
    hover = null;
    tip.hidden = true;
    yaw = tilt = 0;
    scale = 1;
    layout();
  }
  mapView.onchange = () => {
    arrange(Number(mapView.value));
    if (['', '#brain', '#tree', '#cnn'].includes(location.hash)) {
      const hash = form === 5 ? '#cnn' : form === 4 ? '#tree' : '#brain';
      history.replaceState(null, '', location.pathname + location.search + hash);
    }
  };
  if (location.hash === '#tree') arrange(4);
  if (location.hash === '#cnn') arrange(5);
  window.addEventListener('hashchange', () => {
    if (location.hash === '#cnn') arrange(5);
    if (location.hash === '#tree') arrange(4);
    if (location.hash === '#brain') arrange(3);
  });
  new ResizeObserver(layout).observe(layer);
  return {
    useNetwork() { if (form === 4 || form === 5) arrange(3); },
    introLayout() {
      return { canvas, radius: orbRadius, ...formationGeometry(graph) };
    },
    recordTopic,
    load(data, role, serverTime = Date.now()) {
      if (audience !== role || !data.length) {
        layers?.reset();
        alerts.clear();
        pulses.clear();
        layerEvents.clear();
        audience = role;
      }
      const notices = changes(data, role, serverTime);

      for (const [id, end] of pulses) if (end + fadeMs < performance.now()) pulses.delete(id);
      for (const [id, start] of layerEvents) if (performance.now() - start > singleArrivalMs + fadeMs) layerEvents.delete(id);
      if (!data.length) {
        cut = null;
        pulses.clear();
        selected = selectedEdge = '';
      }
      rows = data;
      rebuild();
      // Local visual replay only. Never create a run or expose private history.
      if (!cut && location.hash === '#replay-ml-smoke' && graph.routes.has('preset:ml-smoke')) {
        history.replaceState(null, '', location.pathname + location.search);
        const id = 'preset:ml-smoke';
        const row = graph.nodes.get(id).item;
        alerts.add([{row, label:'Local replay', detail:'KNN quick check', replay() {
          if (cut || paused) return;
          pulses.set(id, performance.now() + burstMs);
          pins.get(id)?.scrollIntoView({block:'nearest',inline:'nearest'});
          draw();
        }}]);
      }
      if (!cut) alerts.add(notices);
      return graph.topics;
    },
    node(id) {
      return graph.nodes.get(id);
    },
    inspect(id) {
      inspect(graph.nodes.get(id));
    },
    preview(id) {
      const node = graph.nodes.get(id);
      if (node?.item) { hover = {item:node.item,fromList:true}; draw(); }
      else if (hover?.fromList) leave();
    },
    search(q) {
      return visible
        .filter((r) =>
          [
            r.title,
            recordLabel(r),
            r.login,
            r.author,
            r.participant,
            r.source,
            r.worker,
            r.text,
            r.area,
            r.assets?.join(' '),
            groups[r.topic][0],
          ]
            .join(' ')
            .toLowerCase()
            .includes(q.toLowerCase()),
        )
        .reverse();
    },
    activity(runs, sha) {
      const next = new Map();
      const keep = id => next.set(id, active.get(id) ?? performance.now());
      for (const j of runs) keep('preset:' + j.preset);
      if (sha) keep('release');
      if (next.size !== active.size || [...next.keys()].some((id) => !active.has(id))) {
        active = next;
        draw();
      }
    },
    deselect() {
      selected = selectedEdge = '';
      leave();
    },
    reset() {
      layers?.reset();
      yaw = tilt = 0;
      scale = 1;
      cut = null;
      rebuild();
    },
    labels(on) {
      show = on;
      directory.hidden = !on || !pins.size;
      names.hidden = !on || !people.size;
      for (const b of labels.values()) b.hidden = !show;
      layout();
    },
    pause(on) {
      paused = on;
      alerts.pause(on);
      draw();
    },
    fire(target) {
      if (!w || !h) layout();
      if (!w || !h) return;
      if (form === 5) return layers.welcome(target);
      target.width = canvas.width;
      target.height = canvas.height;
      const c = target.getContext('2d'),
        start = performance.now();
      c.scale(target.width / w, target.height / h);
      c.globalCompositeOperation = 'lighter';
      const paths = graph.links.filter(
        (_, i) => i % Math.max(1, Math.ceil(graph.links.length / 150)) === 0,
      );
      function tick(now) {
        if (!target.isConnected || target.closest('.leaving')) return;
        c.clearRect(0, 0, w, h);
        const t = (now - start) / 2400;
        for (const e of paths) {
          const phase = (t + fraction(e.id) * 0.65) % 1;
          stroke(c, e, '#ff642a', 1.4, 0.65 * (1-phase), phase);
          signal(c, e, phase);
        }
        light(c, w/2, h/2, 65 + 24 * Math.sin(t * Math.PI * 4), '#ff7a32', 0.85);
        if (t < 3) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    },
  };
}
