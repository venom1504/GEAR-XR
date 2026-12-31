// Topic anchors and their records live in 3D. The smaller vertices, edges and
// signal paths give the map depth. Only the indexed records participate in picking.
const tau = Math.PI * 2;
const { sin, cos, min, max, hypot } = Math;
const clamp = (v, lo, hi) => max(lo, min(hi, v));
const layout = {
  statusBot: [-0.68, 0.29, 0.18, ['#ffad82', '#e35645', '#b33539']],
  updatesBot: [0.68, 0.29, -0.18, ['#f47b5c', '#ffad82', '#c94e32']],
  ids: [-0.62, -0.33, -0.14, ['#f47b5c', '#ffad82', '#c73e32']],
  ml: [0.56, -0.36, 0.13, ['#e35645', '#b33539', '#ff9074']],
  release: [0.04, 0.58, 0.05, ['#ffad82', '#ffdab9', '#f47b5c']],
};

// Reuse soft point sprites instead of making gradients for thousands of
// individual sparks on every frame.
const sprites = new Map();
function sprite(color) {
  if (!sprites.has(color)) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 128;
    const ctx = tile.getContext('2d');
    const ramp = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [p, alpha] of [
      [0, 'ff'],
      [0.1, 'bb'],
      [0.28, '59'],
      [0.58, '1e'],
      [1, '00'],
    ])
      ramp.addColorStop(p, color + alpha);
    ctx.fillStyle = ramp;
    ctx.fillRect(0, 0, 128, 128);
    sprites.set(color, tile);
  }
  return sprites.get(color);
}
function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function buildGroup(topic, i) {
  const [x, y, z, palette] = layout[topic.id];
  const color = palette[1];
  const rand = random(691 + i * 197);
  const radius = hypot(x, y);
  const angle = Math.atan2(y, x);
  const layers = [];
  // Irregular, overlapping fans of connections, with a sparse fringe.
  for (let row = 0; row < 15; row++) {
    const u = (row + 1) / 15;
    const layer = [];
    const width = 13 + Math.floor(19 * sin(u * 2.3));
    for (let j = 0; j < width; j++) {
      const v = j / (width - 1);
      const phase = rand() * tau;
      const arm = sin(13 * v + i * 2.1);
      const distance =
        u * (radius + 0.09 + 0.18 * arm) + 0.135 * (rand() - 0.5) + 0.065 * sin(8 * v + 2 * i);
      const spread =
        (0.1 + 0.62 * sin(u * 2.05)) * (v - 0.5) +
        0.13 * (rand() - 0.5) +
        0.09 * sin(6 * u + 3 * i);
      layer.push({
        u,
        v,
        phase,
        distance,
        spread,
        height: z * u + (0.14 + 0.35 * u) * (rand() - 0.5) + 0.13 * sin(8 * v + 2 * u + i),
        brightness: rand(),
        parent: row ? Math.round(v * (layers[row - 1].length - 1)) : 0,
      });
    }
    layers.push(layer);
  }
  const nodes = topic.items.map((item, j) => {
    const a = rand() * tau,
      r = j ? Math.pow(rand(), 0.67) * (0.33 + 0.13 * cos(a * 3 + i)) : 0;
    return {
      item,
      dx: r * cos(a),
      dy: r * sin(a) * 0.89,
      dz: (rand() - 0.5) * 0.56,
      phase: rand() * tau,
      sz: rand(),
      links: [],
    };
  });
  for (const [j, n] of nodes.entries()) {
    const dist = (p) => (p.dx - n.dx) ** 2 + (p.dy - n.dy) ** 2 + (p.dz - n.dz) ** 2;
    n.links = nodes
      .slice(0, j)
      .sort((a, b) => dist(a) - dist(b))
      .slice(0, 3);
  }
  // Trace each path backwards so a moving pulse arrives exactly where
  // its next segment starts, even when the layers have different widths.
  const paths = Array.from({ length: 10 }, (_, j) => {
    let index = Math.floor(((j * 0.38197 + 0.035) % 1) * layers.at(-1).length);
    const path = [];
    for (let row = layers.length - 1; row >= 0; row--) {
      const vertex = layers[row][index];
      path[row] = vertex;
      index = vertex.parent;
    }
    return path;
  });
  // Give every cluster a broad, multi-strand fan, with just one selectable label.
  const fans = palette.map((hue, k) => ({
    hue,
    angle: angle + (k - 1) * 0.665,
    depth: z + (k - 1) * 0.29,
    length: k === 1 ? 1 : 1.18,
  }));
  return { topic, i, z, color, radius, angle, layers, nodes, paths, fans };
}
export function knowledgeMap(root, select) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute(
    'aria-label',
    'GEAR-XR project network. Select a topic or a bright record. Drag to rotate, scroll or pinch to zoom.',
  );
  const c = canvas.getContext('2d', { alpha: false });
  const hint = document.createElement('span');
  hint.className = 'pointTip';
  hint.hidden = true;
  const core = document.createElement('button');
  core.className = 'memoryCore';
  core.innerHTML = '<span>Second Brain</span>';
  core.onclick = () => choose(null);
  root.append(canvas, hint, core);
  const rand = random(70);
  const dust = Array.from({ length: 740 }, () => [rand(), rand(), rand(), rand()]);
  const rays = Array.from({ length: 140 }, () => [rand() * tau, rand(), rand()]);
  let w = 0,
    h = 0,
    zoom = 1,
    goal = 1,
    spin = 0,
    tilt = 0,
    groups = [],
    chosen = '',
    picked = null,
    showLabels = true,
    paused = false,
    mouse,
    hover,
    drag,
    pinch,
    frame,
    last = 0,
    t = 0,
    dirty = true;
  let running = [],
    commit = '',
    activityKey = '',
    busy = false;
  function schedule() {
    dirty = true;
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function resize() {
    w = root.clientWidth;
    h = root.clientHeight;
    // Cap the backing buffer on high-DPI monitors while retaining CSS detail.
    const d = min(2, devicePixelRatio, Math.sqrt(3000000 / max(1, w * h)));
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
    c.setTransform(d, 0, 0, d, 0, 0);
    schedule();
  }
  new ResizeObserver(resize).observe(root);
  document.addEventListener('visibilitychange', () => {
    last = 0;
    schedule();
  });
  const botPulses = new Map(),
    lastReports = new Map();
  function updateActivity() {
    busy = !!(running.length || commit || botPulses.size);
    for (const g of groups) {
      const github = g.topic.id === 'release';
      const jobs = running.filter((job) => job.station === g.topic.id);
      g.running = github ? !!commit : jobs.length > 0 || botPulses.has(g.topic.id);
      g.label.dataset.active = String(g.running);
      const suffix = botPulses.has(g.topic.id)
        ? 'Updated'
        : github
          ? 'New commit'
          : jobs.length + ' running';
      g.status.textContent = g.running ? suffix : '';
      g.status.hidden = !g.running;
      for (const n of g.nodes) {
        n.active = github
          ? !!commit && n.item.sha === commit
          : jobs.some((j) => n.item.id === 'run:' + j.id || n.item.id === 'preset:' + j.preset);
      }
    }
    schedule();
  }
  function load(data) {
    groups.forEach((g) => g.label.remove());
    groups = data.map((topic, i) => {
      const g = buildGroup(topic, i);
      const label = document.createElement('button');
      label.className = 'constellation';
      label.style.setProperty('--hue', g.color);
      label.textContent = topic.title;
      label.hidden = !showLabels;
      const count = document.createElement('span');
      count.textContent =
        topic.id === 'release'
          ? topic.items.length
          : topic.items.filter((item) => item.id?.startsWith('preset:')).length;
      label.dataset.topic = topic.id;
      const status = document.createElement('small');
      count.hidden = topic.id.endsWith('Bot');
      label.append(count, status);
      label.onclick = () => choose(topic);
      root.append(label);
      return { ...g, label, status };
    });
    updateActivity();
  }
  function choose(topic, item) {
    chosen = topic?.id || '';
    picked = item?.id;
    schedule();
    select(topic, item);
  }
  function glow(x, y, r, color, power = 1) {
    if (x + r < 0 || y + r < 0 || x - r > w || y - r > h) return;
    c.globalAlpha = power;
    c.drawImage(sprite(color), x - r, y - r, 2 * r, 2 * r);
  }
  function dot(x, y, r, color, power = 1) {
    c.globalAlpha = power;
    c.fillStyle = color;
    if (r < 1.25) {
      c.fillRect(x - r * 0.89, y - r * 0.89, r * 1.78, r * 1.78);
      return;
    }
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.fill();
  }
  function stroke(color, width, power) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.globalAlpha = power;
    c.stroke();
  }
  function line(a, b) {
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
  }
  function trace(a, b, u, color, power) {
    const x = a.x + (b.x - a.x) * u,
      y = a.y + (b.y - a.y) * u;
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(x, y);
    stroke(color, 1.2, 0.7 * power);
    glow(x, y, 16, color, power);
    dot(x, y, 1.65, '#ffffff', power);
  }
  function draw(now) {
    frame = 0;
    if (!w || !h || document.hidden) return;
    const moving = busy && !paused;
    if (moving || Math.abs(goal - zoom) > 0.0001) frame = requestAnimationFrame(draw);
    if (!dirty && now - last < 15) return;
    dirty = false;
    const dt = last ? min(0.06, (now - last) * 0.001) : 0;
    last = now;
    if (moving) t += dt;
    zoom += (goal - zoom) * (paused ? 1 : 1 - Math.exp(-13 * dt));
    const X = w * 0.5,
      Y = h * 0.506;
    // Expand the depth field in landscape and keep the focal point visible in portrait.
    const sx = zoom * min(w * 0.56, h * 1.16),
      sy = zoom * min(h * 0.626, w * 1.37);
    const S = Math.sqrt(sx * sy);
    const halo = min(S, Math.sqrt(w * h) * 0.83);
    // The camera never moves on its own. Only an active fan carries signals.
    const yaw = spin,
      pitch = tilt,
      roll = 0;
    const ca = cos(yaw),
      sa = sin(yaw),
      cb = cos(pitch),
      sb = sin(pitch),
      cr = cos(roll),
      sr = sin(roll);
    function project(x, y, z) {
      const a = x * ca + z * sa,
        b = z * ca - x * sa,
        v = y * cb - b * sb,
        depth = b * cb + y * sb,
        p = 3.2 / (3.2 - depth);
      return { x: X + sx * p * (a * cr - v * sr), y: Y + sy * p * (v * cr + a * sr), p };
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = '#020203';
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    glow(X * 0.72, Y * 0.65, halo * 1.54, '#260909', 0.56);
    glow(X * 1.22, Y * 1.24, halo * 1.26, '#270f08', 0.36);
    glow(X, Y, halo * 0.91, '#732412', 0.25);
    for (const [x, y, z, a] of dust) {
      const px = x * w + z * 40 * sa,
        py = y * h + z * 40 * sb;
      dot(px, py, 0.18 + z * 0.87, '#ffdab9', 0.06 + 0.34 * a);
      if (z > 0.975) glow(px, py, 6, '#ffad82', 0.22);
    }
    // Static points mark depth without implying background activity.
    for (const [i, a] of [0.48, -0.82, 0.21].entries()) {
      const r = [1.27, 1.09, 1.37][i];
      for (let k = 0; k < 225; k++) {
        const u = (k * tau) / 225;
        const q = project(
          r * (cos(u) * cos(a) - sin(u) * sin(a) * 0.56),
          r * (cos(u) * sin(a) + sin(u) * cos(a) * 0.56),
          r * sin(u) * 0.64,
        );
        dot(q.x, q.y, q.p * 1.1, '#f47b5c', 0.105 + 0.19 * cos(u) ** 2);
      }
    }
    let closest = 12;
    hover = null;
    for (const g of groups) {
      const x = cos(g.angle) * g.radius,
        y = sin(g.angle) * g.radius,
        z = g.z;
      const color = g.color,
        power = !chosen || chosen === g.topic.id || g.running ? 1 : 0.32;
      const hub = (g.hub = project(x, y, z));
      glow(hub.x, hub.y, halo * 0.52, color, (g.running ? 0.39 : 0.18) * power);
      for (const [index, fan] of g.fans.entries()) {
        const a = fan.angle;
        const wave = (t * 0.69 + index * 0.315) % 1;
        for (let row = 0; row < g.layers.length; row++) {
          const layer = g.layers[row],
            prev = g.layers[row - 1];
          const energy = g.running ? Math.exp(-(((row / 15 - wave) * 9) ** 2)) : 0;
          c.beginPath();
          for (let j = 0; j < layer.length; j++) {
            const m = layer[j];
            const v =
              m.spread + 0.057 * sin(6 * m.u + fan.angle * 3) + 0.016 * sin(m.phase + index * 3);
            const u = m.distance * fan.length + 0.038 * sin(index * 4 + 9 * m.v);
            const q = (m.xy = project(
              u * cos(a) - v * sin(a),
              u * sin(a) + v * cos(a),
              m.height + (fan.depth - z) * m.u + 0.036 * cos(8 * m.v + index),
            ));
            if (prev) {
              const idx = m.parent,
                neighbor = idx + (j % 2 ? 1 : -1);
              line(q, prev[idx].xy);
              if (prev[neighbor] && j % 4) line(q, prev[neighbor].xy);
            }
            if (j && j % 3) line(q, layer[j - 1].xy);
          }
          stroke(fan.hue, 0.72, power * (0.074 + 0.045 * hub.p + 0.22 * energy));
          for (const m of layer) {
            if (m.brightness < 0.45) continue;
            const q = m.xy;
            dot(
              q.x,
              q.y,
              (0.36 + m.brightness ** 4 * 1.12) * q.p,
              fan.hue,
              power * (0.34 + 0.56 * energy),
            );
            if (m.brightness > 0.944)
              glow(q.x, q.y, 9 * q.p, fan.hue, (0.34 + 0.6 * energy) * power);
          }
        }
        if (!g.running) continue;
        // Follow the active branch's edges back to the core.
        for (const [j, path] of g.paths.entries()) {
          const pos = (1 - ((wave + j * 0.127) % 1)) * (path.length - 1),
            row = Math.max(0, Math.ceil(pos) - 1);
          trace(path[row + 1].xy, path[row].xy, row + 1 - pos, fan.hue, power);
        }
      }
      for (const n of g.nodes) {
        const phase = n.phase * 0.1;
        const p = (n.xy = project(
          x + n.dx * cos(phase) + n.dz * sin(phase),
          y + n.dy + 0.023 * sin(phase * 2 + n.phase),
          z + n.dz * cos(phase) - n.dx * sin(phase),
        ));
        if (mouse) {
          const d = hypot(p.x - mouse.x, p.y - mouse.y);
          if (d < closest) {
            closest = d;
            hover = { g, n };
          }
        }
        c.beginPath();
        for (const other of n.links) line(p, other.xy);
        stroke(color, 0.76, 0.46 * power);
        const mx = X + (p.x - X) * 0.54 + n.dz * S * 0.53,
          my = Y + (p.y - Y) * 0.54 + n.dx * S * 0.5;
        // Tapered bundles tie highlighted records to the shared center.
        c.beginPath();
        c.moveTo(X, Y);
        c.quadraticCurveTo(mx, my, p.x, p.y);
        stroke(color, 0.69, (0.05 + n.sz * 0.15) * power);
        if (n.active) {
          const u = (t * 0.34 + n.phase) % 1,
            v = 1 - u;
          const px = X * v * v + 2 * v * u * mx + p.x * u * u,
            py = Y * v * v + 2 * v * u * my + p.y * u * u;
          for (let j = 1; j <= 20; j++) {
            const a = u - j * 0.009;
            if (a < 0) break;
            const b = 1 - a;
            dot(
              X * b * b + 2 * b * a * mx + p.x * a * a,
              Y * b * b + 2 * b * a * my + p.y * a * a,
              2 - j * 0.06,
              color,
              (1 - j / 20) * power,
            );
          }
          glow(px, py, 24, color, power);
          dot(px, py, 2.4, '#ffffff', power);
        }
      }
      for (const n of g.nodes) {
        const { x: px, y: py, p } = n.xy,
          b = (1.6 + n.sz ** 2 * 2.65) * p;
        glow(
          px,
          py,
          b * 7.7,
          color,
          (n.active ? 0.86 + 0.14 * sin(t * 4 + n.phase) : 0.68) * power,
        );
        dot(px, py, b, color, power);
        dot(px, py, b * 0.52, '#fffefd', power);
        if (n.active) {
          const u = (t * 0.9 + n.phase) % 1;
          c.beginPath();
          c.arc(px, py, 7 + 20 * u, 0, tau);
          stroke(color, 1.65, 1 - u);
          glow(px, py, 44, color, 0.82);
        }
        if (n.item.id === picked) {
          c.beginPath();
          c.arc(px, py, 9, 0, tau);
          stroke('#ffffff', 1, 1);
        }
      }
    }
    // These supporting lines stay still, even when another branch lights up.
    for (let k = 0; k < 74 && groups.length; k++) {
      const g = groups[k % groups.length],
        other = groups[(k + 1) % groups.length];
      const a = g.nodes[k % g.nodes.length]?.xy,
        b = other.nodes[(k * 5) % other.nodes.length]?.xy;
      if (!a || !b) continue;
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.quadraticCurveTo(X + sin(k * 6.6) * sx * 0.61, Y + cos(k * 3.1) * sy * 0.55, b.x, b.y);
      stroke(g.color, 0.72, 0.21);
    }
    // Keep light concentrated around the core so nearby nodes stay readable.
    for (const [a, r, z] of rays) {
      const size = (0.065 + 1.31 * r ** 5) * S,
        theta = a + 0.095 * sin(z * 8);
      c.beginPath();
      c.moveTo(X, Y);
      c.lineTo(X + size * cos(theta), Y + size * sin(theta));
      stroke('#ffe2cf', 0.42 + 0.32 * z, 0.04 + 0.095 * z);
    }
    const radius = halo * (busy ? 1.1 + 0.11 * sin(t * 4.2) : 0.69);
    glow(X, Y, radius * 0.53, '#ff8b70', 0.57);
    glow(X, Y, radius * 0.26, '#ffb18a', 0.86);
    glow(X, Y, radius * 0.153, '#fff4db', 1);
    glow(X, Y, radius * 0.106, '#ffffff', 1);
    c.save();
    c.translate(X, Y);
    c.scale(1, 0.012);
    glow(0, 0, S * 0.75, '#ffdeb6', 0.77);
    c.restore();
    if (showLabels) placeLabels(X, Y);
    hint.hidden = !hover || !!drag || !!pinch;
    if (!hint.hidden) {
      const { x, y } = hover.n.xy;
      dot(x, y, 4, '#ffffff');
      hint.textContent = hover.n.item.title;
      hint.style.left = clamp(x + 12, 5, w - hint.offsetWidth - 8) + 'px';
      hint.style.top = max(4, y - 52) + 'px';
    }
    canvas.style.cursor = drag ? 'grabbing' : hover ? 'pointer' : 'grab';
  }
  function placeLabels(X, Y) {
    // Resolve collisions in screen space after rotation, including when
    // multiple topic anchors move beyond the same edge of a phone screen.
    const boxes = groups.map((g) => ({
      g,
      width: g.label.offsetWidth,
      height: g.label.offsetHeight,
    }));
    const placed = [];
    for (const { g, width, height } of boxes) {
      const x = clamp(X + (g.hub.x - X) * 1.14 - width / 2, 10, w - width - 10);
      const y0 = clamp(Y + (g.hub.y - Y) * 1.18 - height / 2, 68, h - height - 62);
      let y = y0;
      for (let k = 1; k < 18; k++) {
        if (
          !placed.some(
            (b) =>
              x < b.right + 6 &&
              x + width > b.left - 6 &&
              y < b.bottom + 5 &&
              y + height > b.top - 5,
          )
        )
          break;
        y = clamp(y0 + Math.ceil(k / 2) * (height + 7) * (k % 2 ? -1 : 1), 68, h - height - 62);
      }
      placed.push({ left: x, top: y, right: x + width, bottom: y + height });
      g.label.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      g.label.setAttribute('aria-pressed', String(chosen === g.topic.id));
      c.beginPath();
      c.moveTo(x + width / 2, y + height / 2);
      c.lineTo(g.hub.x, g.hub.y);
      stroke(g.color, 0.8, 0.7);
    }
  }
  function pick(x, y) {
    let d = 17,
      hit;
    for (const g of groups)
      for (const n of g.nodes) {
        if (!n.xy) continue;
        const r = hypot(x - n.xy.x, y - n.xy.y);
        if (r < d) {
          hit = { g, n };
          d = r;
        }
      }
    if (hit) choose(hit.g.topic, hit.n.item);
    else if (hypot(w * 0.5 - x, h * 0.506 - y) < min(w, h) * 0.08) choose(null);
  }
  const pointers = new Map();
  const span = () => {
    const [a, b] = pointers.values();
    return max(1, hypot(a.x - b.x, a.y - b.y));
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    mouse = { x: e.offsetX, y: e.offsetY };
    pointers.set(e.pointerId, mouse);
    if (pointers.size === 1) drag = { ...mouse, spin, tilt };
    else {
      drag = null;
      pinch = { span: span(), zoom: goal };
    }
    schedule();
  };
  canvas.onpointermove = (e) => {
    mouse = { x: e.offsetX, y: e.offsetY };
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, mouse);
    if (pinch && pointers.size >= 2) goal = clamp((pinch.zoom * span()) / pinch.span, 0.5, 3);
    else if (drag) {
      spin = drag.spin + (mouse.x - drag.x) * 0.005;
      tilt = clamp(drag.tilt - (mouse.y - drag.y) * 0.005, -1.4, 1.4);
    }
    schedule();
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    if (e.type === 'pointerup' && drag && hypot(e.offsetX - drag.x, e.offsetY - drag.y) < 6)
      pick(e.offsetX, e.offsetY);
    if (e.pointerType === 'touch') mouse = null;
    drag = pinch = null;
    schedule();
  };
  canvas.onpointerleave = () => {
    mouse = null;
    schedule();
  };
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1;
      goal = clamp(goal * Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.006 : 0.0012)), 0.5, 3);
      schedule();
    },
    { passive: false },
  );
  return {
    load,
    activity(jobs, sha, bots) {
      for (const name of ['status', 'updates']) {
        const id = name + 'Bot',
          stamp = bots?.[name]?.changed;
        if (stamp && lastReports.get(id) && stamp !== lastReports.get(id)) {
          clearTimeout(botPulses.get(id));
          botPulses.set(
            id,
            setTimeout(() => {
              botPulses.delete(id);
              updateActivity();
            }, 4500),
          );
          updateActivity();
        }
        lastReports.set(id, stamp);
      }
      const next = jobs.filter(
        (j) => j.status === 'running' && !j.cancel && (j.station === 'ml' || j.station === 'ids'),
      );
      const key = JSON.stringify([sha, ...next.map((j) => [j.station, j.preset, j.id])]);
      if (key === activityKey) return;
      activityKey = key;
      running = next;
      commit = sha;
      updateActivity();
    },
    deselect() {
      chosen = '';
      picked = null;
      schedule();
    },
    reset() {
      spin = tilt = 0;
      zoom = goal = 1;
      mouse = null;
      schedule();
    },
    labels(show) {
      showLabels = show;
      for (const g of groups) g.label.hidden = !show;
      schedule();
    },
    pause(on) {
      paused = on;
      last = 0;
      schedule();
    },
  };
}
