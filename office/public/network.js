// Topic anchors and their records live in 3D. The smaller vertices, edges and
// signal paths give the map depth. Only the indexed records participate in picking.
const tau = Math.PI * 2;
const { sin, cos, min, max, hypot } = Math;
const clamp = (v, lo, hi) => max(lo, min(hi, v));
const layout = {
  ids: [-0.46, -0.45, -0.24, '#4edbff'],
  ml: [0.22, -0.56, 0.31, '#bd82ff'],
  atlas: [0.78, -0.21, -0.35, '#40fcb7'],
  genes: [0.55, 0.32, 0.34, '#ff4e80'],
  grid: [-0.12, 0.67, -0.18, '#ff9e3a'],
  team: [-0.56, 0.28, 0.36, '#ff79db'],
  release: [-0.92, -0.02, -0.47, '#748dff'],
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
  const [x, y, z, color] = layout[topic.id];
  const rand = random(691 + i * 197);
  const radius = hypot(x, y);
  const angle = Math.atan2(y, x);
  const layers = [];
  // Irregular, overlapping fans of connections, with a sparse fringe.
  for (let row = 0; row < 15; row++) {
    const u = (row + 1) / 15;
    const layer = [];
    const width = 14 + Math.floor(20 * sin(u * 2.3));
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
  return { topic, i, z, color, radius, angle, layers, nodes, paths };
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
  root.append(canvas, hint);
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
  let running = new Map(),
    connected = 0;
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
  function updateActivity() {
    for (const g of groups) {
      const count = running.get(g.topic.id);
      const suffix = count
        ? count + ' running'
        : g.topic.id === 'team' && connected
          ? connected + ' online'
          : '';
      g.status.textContent = suffix;
      g.status.hidden = !suffix;
      g.running = !!count;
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
      count.textContent = topic.items.length;
      const status = document.createElement('small');
      label.append(count, status);
      label.onclick = () => choose(topic);
      root.append(label);
      return { ...g, label, status };
    });
    updateActivity();
  }
  function choose(topic, item) {
    chosen = topic?.id || '';
    picked = item;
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
    if (!paused || Math.abs(goal - zoom) > 0.0001) frame = requestAnimationFrame(draw);
    if (!dirty && now - last < 15) return;
    dirty = false;
    const dt = last ? min(0.06, (now - last) * 0.001) : 0;
    last = now;
    if (!paused) t += dt;
    zoom += (goal - zoom) * (paused ? 1 : 1 - Math.exp(-13 * dt));
    const X = w * 0.5,
      Y = h * 0.506;
    // Expand the depth field in landscape and keep the focal point visible in portrait.
    const sx = zoom * min(w * 0.56, h * 1.16),
      sy = zoom * min(h * 0.626, w * 1.37);
    const S = Math.sqrt(sx * sy);
    const halo = min(S, Math.sqrt(w * h) * 0.83);
    const yaw = spin + 0.29 * sin(t * 0.33),
      pitch = tilt + 0.17 * sin(t * 0.41),
      roll = 0.08 * sin(t * 0.25);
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
    c.fillStyle = '#05080e';
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    glow(X * 0.72, Y * 0.65, halo * 1.54, '#193554', 0.56);
    glow(X * 1.22, Y * 1.24, halo * 1.26, '#2f4752', 0.36);
    glow(X, Y, halo * 0.91, '#a45241', 0.25);
    for (const [x, y, z, a] of dust) {
      const px = x * w + z * 40 * sa,
        py = y * h + z * 40 * sb;
      dot(px, py, 0.21 + z * 0.94, '#acc5fa', 0.06 + 0.34 * a);
      if (z > 0.975) glow(px, py, 6, '#7a96dd', 0.22);
    }
    // A bright packet sweeps each sampled orbital path, fading toward the tail.
    for (const [i, angle] of [0.48, -0.82, 0.21, -0.27].entries()) {
      const r = [1.27, 1.09, 1.37, 0.96][i],
        a = angle + 0.09 * sin(0.23 * t);
      const hue = ['#b9caff', '#8699ec', '#ff8656', '#a6ff67'][i];
      function orbit(u) {
        return project(
          r * (cos(u) * cos(a) - sin(u) * sin(a) * 0.56),
          r * (cos(u) * sin(a) + sin(u) * cos(a) * 0.56),
          r * sin(u) * 0.64,
        );
      }
      for (let k = 0; k < 225; k++) {
        const u = (k * tau) / 225 + 0.024 * t;
        if (i === 3 && k > 49) continue;
        const q = orbit(u);
        dot(q.x, q.y, q.p * 1.1, hue, 0.105 + 0.19 * cos(u) ** 2);
      }
      if (i >= 2) {
        for (let j = 0; j < 44; j++) {
          const q = orbit((i === 3 ? 2.6 : -1.1) + 0.61 * t - j * 0.021),
            e = 1 - j / 44;
          glow(q.x, q.y, 19 * q.p, hue, 0.78 * e);
          dot(q.x, q.y, (1.4 + e) * q.p, hue, e);
        }
      }
    }
    let closest = 12;
    hover = null;
    for (const g of groups) {
      const a = g.angle + 0.037 * sin(g.i * 7.4 + t * 0.68),
        radius = g.radius + 0.052 * sin(t * 0.6 + g.i),
        x = cos(a) * radius,
        y = sin(a) * radius,
        z = g.z + 0.098 * cos(a * 3 + 0.48 * t);
      const color = g.color,
        power = !chosen || chosen === g.topic.id ? 1 : 0.32;
      const hub = (g.hub = project(x, y, z));
      glow(hub.x, hub.y, halo * 0.49, color, 0.205 * power);
      const wave = (t * (g.running ? 0.68 : 0.31) + g.i * 0.39) % 1;
      for (let row = 0; row < g.layers.length; row++) {
        const layer = g.layers[row],
          prev = g.layers[row - 1];
        const energy = Math.exp(-(((row / 15 - wave) * 10) ** 2));
        c.beginPath();
        for (let j = 0; j < layer.length; j++) {
          const m = layer[j];
          const v =
            m.spread + 0.026 * sin(m.phase + t * 0.95) + 0.038 * sin(7 * m.u - t * 1.55 + g.i);
          const u = m.distance + 0.023 * sin(t * 0.81 + g.i + m.v * 8);
          const q = (m.xy = project(
            u * cos(a) - v * sin(a),
            u * sin(a) + v * cos(a),
            m.height + 0.045 * sin(4 * m.v + t * 0.82),
          ));
          if (prev) {
            const idx = m.parent,
              neighbor = idx + (j % 2 ? 1 : -1);
            line(q, prev[idx].xy);
            if (prev[neighbor] && j % 4) line(q, prev[neighbor].xy);
          }
          if (j && j % 3) line(q, layer[j - 1].xy);
        }
        stroke(color, 0.7, power * (0.128 + 0.076 * hub.p + 0.105 * energy));
        for (const m of layer) {
          if (m.brightness < 0.45) continue;
          const p = m.xy;
          dot(
            p.x,
            p.y,
            (0.36 + m.brightness ** 4 * 0.84) * p.p,
            color,
            power * (0.32 + 0.5 * energy),
          );
          if (energy > 0.35 && m.brightness > 0.82)
            glow(p.x, p.y, 9 * p.p, color, energy * power * 0.5);
        }
      }
      // Follow actual edges from one layer to the next. Neighboring pulses
      // stagger in time, with faster propagation during a running check.
      for (const [j, path] of g.paths.entries()) {
        const pos = ((wave + j * 0.127) % 1) * (path.length - 1),
          row = Math.floor(pos);
        trace(path[row].xy, path[row + 1].xy, pos - row, color, power);
      }
      for (const n of g.nodes) {
        const phase = t * 0.32 + n.phase * 0.1;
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
        if (n.sz > 0.68) {
          const u = (t * 0.34 + n.phase) % 1,
            v = 1 - u;
          const px = X * v * v + 2 * v * u * mx + p.x * u * u,
            py = Y * v * v + 2 * v * u * my + p.y * u * u;
          glow(px, py, 10, color, 0.88 * power);
          dot(px, py, 1.2, color, power);
        }
      }
      for (const n of g.nodes) {
        const { x: px, y: py, p } = n.xy,
          b = (1.05 + n.sz ** 2 * 2.4) * p;
        glow(px, py, b * 7.7, color, (0.53 + 0.26 * sin(t * 2 + n.phase)) * power);
        dot(px, py, b, color, power);
        dot(px, py, b * 0.52, '#fffefd', power);
        if (n.item === picked) {
          c.beginPath();
          c.arc(px, py, 9, 0, tau);
          stroke('#ffffff', 1, 1);
        }
      }
    }
    // Long connections and wandering impulses between different topic clouds.
    for (let k = 0; k < 68 && groups.length; k++) {
      const g = groups[k % groups.length],
        other = groups[(k + 2 + (k % 4)) % groups.length];
      const a = g.nodes[k % g.nodes.length]?.xy,
        b = other.nodes[(k * 3) % other.nodes.length]?.xy;
      if (!a || !b) continue;
      const mx = X + sin(k * 6.6 + t * 0.11) * sx * 0.61,
        my = Y + cos(k * 3.1 + t * 0.074) * sy * 0.55;
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.quadraticCurveTo(mx, my, b.x, b.y);
      stroke(g.color, 0.68, 0.19);
      const u = (k * 0.372 + t * 0.25) % 1,
        v = 1 - u;
      const px = a.x * v * v + 2 * v * u * mx + b.x * u * u,
        py = a.y * v * v + 2 * v * u * my + b.y * u * u;
      if (k % 3 === 0) {
        // Draw the tail on the same curve as its leading point.
        for (let j = 1; j <= 9; j++) {
          const jx = u - 0.0055 * j;
          if (jx < 0) break;
          const jy = 1 - jx;
          dot(
            a.x * jy * jy + 2 * jy * jx * mx + b.x * jx * jx,
            a.y * jy * jy + 2 * jy * jx * my + b.y * jx * jx,
            1.65 - j * 0.1,
            g.color,
            0.96 - j * 0.09,
          );
        }
      }
      glow(px, py, 11, g.color, 0.65);
      dot(px, py, 1.19, '#fff5dc', 0.94);
    }
    // Keep light concentrated around the core so nearby nodes stay readable.
    for (const [a, r, z] of rays) {
      const size = (0.065 + 1.31 * r ** 5) * S,
        theta = a + 0.095 * sin(t * 0.7 + z * 8);
      c.beginPath();
      c.moveTo(X, Y);
      c.lineTo(X + size * cos(theta), Y + size * sin(theta));
      stroke('#ffe2cf', 0.42 + 0.32 * z, 0.04 + 0.095 * z);
    }
    const radius = halo * (1 + 0.085 * sin(t * 2.5));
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
    activity(jobs, devices) {
      running = new Map();
      for (const j of jobs)
        if (j.status === 'running') running.set(j.station, (running.get(j.station) || 0) + 1);
      connected = devices.length;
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
