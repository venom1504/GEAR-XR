import { groups, projectGraph, hitTest } from './network.js';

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
function curve(e) {
  const { xp: x, yp: y } = e.a,
    { xp: u, yp: v } = e.b;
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
function stroke(ctx, e, color, width, opacity) {
  const p = e.points;
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
function light(ctx, x, y, r, color, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(0.26, color + '65');
  g.addColorStop(1, color + '00');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function signal(ctx, e, t) {
  const f = t * 12,
    i = Math.min(11, Math.floor(f)),
    q = f - i,
    p = e.points;
  const x = p[2 * i] * (1 - q) + p[2 * i + 2] * q,
    y = p[2 * i + 1] * (1 - q) + p[2 * i + 3] * q;
  light(ctx, x, y, 13, '#ff6033');
  light(ctx, x, y, 4, '#ffffdd');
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
  const labels = new Map(),
    pulses = new Map();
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
    active = new Set();
  function inspect(hit) {
    if (!hit) return;
    selected = hit.item?.id || hit.id;
    selectedEdge = hit.reason ? hit.id : '';
    leave();
    if (hit.item) {
      const item = hit.item;
      select(graph.topics.get(item.topic), { ...item, connection: hit.reason || item.source });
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
        layer.append(b);
        labels.set(id, b);
      }
      const b = labels.get(id);
      b.textContent = g.title;
      const small = document.createElement('span');
      small.textContent = g.names?.size ?? g.items.length;
      b.append(small);
      b.hidden = !show;
    }
    for (const e of graph.links) {
      e.bend = (fraction(e.id) - 0.5) * 0.65;
      e.points = new Float32Array(26);
    }
    hover = null;
    tip.hidden = true;
    layout();
  }
  function layout() {
    w = layer.clientWidth;
    h = layer.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let i = 0;
    for (const n of graph.nodes.values()) {
      if (n.hub) {
        const b = labels.get(n.id),
          px = w * (0.5 + 0.46 * n.x),
          py = h * (0.5 + 0.455 * n.y);
        n.xp = Math.max(b.offsetWidth / 2 + 5, Math.min(w - b.offsetWidth / 2 - 5, px));
        n.yp = py;
        b.style.transform = 'translate(' + n.xp + 'px,' + n.yp + 'px) translate(-50%,-50%)';
        continue;
      }
      const [x, y, z] = position(n, form, i++, graph.nodes.size - graph.topics.size);
      const tx = x * Math.cos(yaw) + z * Math.sin(yaw),
        tz = z * Math.cos(yaw) - x * Math.sin(yaw);
      n.depth = y * Math.sin(tilt) + tz * Math.cos(tilt);
      const zoom = (scale * 0.475) / (1 - n.depth * 0.19);
      n.xp = w * (0.5 + tx * zoom);
      n.yp = h * (0.5 + (y * Math.cos(tilt) - tz * Math.sin(tilt)) * zoom);
    }
    graph.links.forEach(curve);
    draw();
  }
  function draw() {
    cancelAnimationFrame(frame);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const now = performance.now(),
      focus = hover?.item?.id || hover?.id || selected;
    const edge = hover?.reason ? hover.id : !hover && selectedEdge;
    const center = Math.min(w, h) * 0.37;
    light(ctx, w / 2, h / 2, center, '#ff2a09', 0.18);
    let moving = false;
    for (const [id, b] of labels) {
      b.setAttribute('aria-pressed', String(id === focus));
      b.dataset.active = String(!cut && graph.topics.get(id).items.some((r) => active.has(r.id)));
    }
    for (const e of graph.links) {
      const match = edge
        ? e.id === edge
        : e.a.id === focus ||
          e.b.id === focus ||
          e.a.topic === focus ||
          (focus === 'people' && e.b.person);
      const color = groups[e.a.topic][3];
      const alpha = e.b.hub ? 0.12 : e.b.person ? 0.23 : 0.31;
      stroke(
        ctx,
        e,
        match ? '#ffcf8e' : color,
        match ? 1.9 : 0.77,
        match ? 0.98 : focus ? alpha * 0.27 : alpha,
      );
      if (!paused && !cut && (active.has(e.item.id) || pulses.get(e.item.id) > now)) {
        signal(ctx, e, (now / 1800 + e.bend + 1) % 1);
        moving = true;
      }
    }
    for (const n of graph.nodes.values()) {
      const match = n.id === focus || n.id === hover?.b?.id;
      const color = groups[n.topic || n.id][3],
        r = match ? 5 : n.hub || n.person ? 3.8 : 1.65 + n.depth;
      light(ctx, n.xp, n.yp, r * 6, color, match ? 1 : 0.46);
      ctx.fillStyle = match
        ? '#ffffff'
        : n.item?.status === 'failure'
          ? '#ff1948'
          : n.person
            ? '#ffffc7'
            : color;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(n.xp, n.yp, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [r, c] of [
      [85, '#f52f08'],
      [46, '#ff6416'],
      [31, '#ffb847'],
      [23, '#fffcd5'],
    ])
      light(ctx, w / 2, h / 2, r, c);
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
      hit: hitTest(graph.nodes.values(), graph.links, x, y, e.pointerType === 'touch' ? 10 : 5),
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
      const r = hit.item;
      tip.textContent = r
        ? [
            r.title,
            hit.reason || groups[r.topic][0] + ' · ' + r.source,
            [r.author, stamp(r.at)].filter(Boolean).join(' · '),
          ].join('\n')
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
  for (const b of document.querySelectorAll('[data-form]'))
    b.onclick = () => {
      form = Number(b.dataset.form);
      for (const button of document.querySelectorAll('[data-form]'))
        button.setAttribute('aria-pressed', String(button === b));
      yaw = tilt = 0;
      scale = 1;
      layout();
    };
  new ResizeObserver(layout).observe(layer);
  return {
    load(data) {
      const old = new Map(rows.map((r) => [r.id, r]));
      if (data.length && rows.length)
        for (const r of data) {
          const prev = old.get(r.id);
          if (
            (!prev || prev.status !== r.status) &&
            Math.abs(Date.now() - r.at) < (r.journal ? 30000 : 960000)
          )
            pulses.set(r.id, performance.now() + 4800);
        }
      for (const [id, end] of pulses) if (end < performance.now()) pulses.delete(id);
      if (!data.length) {
        cut = null;
        pulses.clear();
        selected = selectedEdge = '';
      }
      rows = data;
      rebuild();
      return graph.topics;
    },
    node(id) {
      return graph.nodes.get(id);
    },
    inspect(id) {
      inspect(graph.nodes.get(id));
    },
    search(q) {
      return visible
        .filter((r) =>
          [r.title, r.author, r.participant, r.source, r.worker, r.text, groups[r.topic][0]]
            .join(' ')
            .toLowerCase()
            .includes(q.toLowerCase()),
        )
        .reverse();
    },
    activity(runs, sha) {
      const next = new Set(runs.map((j) => 'run:' + j.id + ':running'));
      if (sha) next.add('commit:' + sha);
      if (next.size !== active.size || [...next].some((id) => !active.has(id))) {
        active = next;
        draw();
      }
    },
    deselect() {
      selected = selectedEdge = '';
      leave();
    },
    reset() {
      yaw = tilt = 0;
      scale = 1;
      cut = null;
      rebuild();
    },
    labels(on) {
      show = on;
      for (const b of labels.values()) b.hidden = !show;
      layout();
    },
    pause(on) {
      paused = on;
      draw();
    },
    fire(target) {
      if (paused || !w || !h) return;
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
        if (!target.isConnected || paused) return;
        c.clearRect(0, 0, w, h);
        const t = (now - start) / 2400;
        for (const e of paths) signal(c, e, (t + e.bend + 1) % 1);
        if (t < 3) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    },
  };
}
