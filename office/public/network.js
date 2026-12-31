// Each colored satellite is an indexed excerpt, check, commit or team result.
// Constellation lines are visual grouping aids, not scientific relationships.
export function knowledgeMap(root, select) {
  const canvas = document.createElement('canvas'),
    c = canvas.getContext('2d');
  canvas.setAttribute(
    'aria-label',
    'Project topics in 3D. Choose a topic or a luminous point to read its records.',
  );
  const hint = document.createElement('span');
  hint.className = 'pointTip';
  hint.hidden = true;
  root.append(canvas, hint);
  const colors = {
    ml: '#c084ff',
    ids: '#53c5ff',
    atlas: '#6affb5',
    genes: '#ff5182',
    grid: '#ffae43',
    team: '#ff82df',
    release: '#74e8ff',
  };
  const tau = Math.PI * 2,
    cos = Math.cos,
    sin = Math.sin;
  let seed = 37;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const dust = Array.from({ length: 680 }, () => [rand(), rand(), rand(), rand()]);
  const rays = Array.from({ length: 256 }, () => [rand() * tau, rand(), rand()]);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w,
    h,
    scale,
    zoom = 1,
    spin = 0,
    tilt = 0,
    groups = [],
    frame,
    chosen = '',
    drag,
    last = 0,
    mouse,
    hover,
    picked = null;
  function resize() {
    const d = Math.min(2, devicePixelRatio);
    w = root.clientWidth;
    h = root.clientHeight;
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
    c.setTransform(d, 0, 0, d, 0, 0);
    scale = Math.min(w * 0.438, h * 0.48);
  }
  new ResizeObserver(resize).observe(root);
  function load(data) {
    groups.forEach((g) => g.label.remove());
    seed = 91;
    groups = data.map((topic, i) => {
      const label = document.createElement('button');
      label.className = 'constellation';
      const color = colors[topic.id] || '#ffd886';
      label.style.setProperty('--hue', color);
      label.textContent = topic.title;
      const count = document.createElement('span');
      count.textContent = topic.items.length;
      const detail = document.createElement('small');
      detail.textContent = {
        ids: 'mappings · audits',
        ml: 'models · validation',
        genes: 'RNA · patterns',
        atlas: 'mouse · anatomy',
        grid: 'heatmaps · scores',
        team: 'workers · alerts',
        release: 'code · commits',
      }[topic.id];
      label.append(count, detail);
      label.onclick = () => choose(topic);
      root.append(label);
      // Uneven centers and depths keep the topics distinct as the camera moves.
      const [cx, cy, cz] = [
        [-0.32, -0.42, -0.21],
        [0.24, -0.64, 0.27],
        [0.78, -0.19, -0.58],
        [0.5, 0.34, 0.44],
        [-0.07, 0.65, -0.22],
        [-0.67, 0.24, 0.53],
        [-0.94, -0.07, -0.48],
      ][i];
      const angle = Math.atan2(cy, cx);
      const nodes = topic.items.map((item, n) => {
        const a = rand() * tau,
          r = n === 0 ? 0 : Math.pow(rand(), 0.6) * (0.28 + 0.15 * cos(a * 3 + i));
        return {
          item,
          dx: r * cos(a),
          dy: r * sin(a) * 0.85,
          dz: (rand() - 0.5) * 0.53,
          phase: rand() * tau,
          sz: rand(),
          links: [],
        };
      });
      nodes.forEach((n, j) => {
        n.links = nodes
          .slice(0, j)
          .sort((a, b) => dist(n, a) - dist(n, b))
          .slice(0, 3);
      });
      // Build a narrowing layered mesh between each record and the shared core.
      // Mesh vertices only guide the links. Only records have selectable points.
      const layers = [];
      for (let row = 0; row < 10; row++) {
        const u = (row + 1) / 10;
        const layer = Array.from({ length: 13 + row * 2 }, (_, col) => {
          const v = col / (12 + row * 2);
          const bias = (rand() - 0.5) * 0.17;
          const depth = (rand() - 0.5) * 0.39;
          return {
            u: u + (rand() - 0.5) * 0.21,
            span: (v - 0.5) * (0.09 + 0.63 * Math.sin(u * 2.28)) + bias,
            depth,
            phase: rand() * tau,
            v,
          };
        });
        layers.push(layer);
      }
      return { topic, color, label, nodes, layers, angle, i, cx, cy, cz };
    });
  }
  function dist(a, b) {
    return (a.dx - b.dx) ** 2 + (a.dy - b.dy) ** 2 + (a.dz - b.dz) ** 2;
  }
  function choose(t, item) {
    chosen = t?.id || '';
    picked = item;
    select(t, item);
  }
  function glow(x, y, r, color, power = 1) {
    const gradient = c.createRadialGradient(x, y, 0, x, y, Math.max(0.01, r));
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.19, color + '9a');
    gradient.addColorStop(0.5, color + '38');
    gradient.addColorStop(1, color + '00');
    c.globalAlpha = power;
    c.fillStyle = gradient;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function dot(x, y, r, color, power = 1) {
    c.globalAlpha = power;
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.fill();
  }
  function stroke(color, width, power) {
    c.globalAlpha = power;
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function draw(now) {
    frame = requestAnimationFrame(draw);
    if (now - last < 32 || !w || !h) return;
    last = now;
    const t = reduce ? 0 : now * 0.001,
      S = scale * zoom,
      X = w * 0.5,
      Y = h * 0.51,
      mobile = w < 545;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = '#070c16';
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    for (const [x, y, z, a] of dust) {
      dot(x * w, y * h, 0.24 + z * 0.73, '#b3caff', 0.1 + 0.36 * a);
      if (z > 0.968) glow(x * w, y * h, 5, '#638ced', 0.38);
    }
    glow(w * 0.38, h * 0.39, S * 1.54, '#1e3860', 0.42);
    glow(w * 0.64, h * 0.66, S * 1.24, '#456257', 0.29);
    glow(X, Y, S * 0.97, '#d6715b', 0.24);
    const roll = spin + sin(t * 0.14) * 0.06,
      pitch = tilt + sin(t * 0.18) * 0.09;
    const project = (x, y, z) => {
      const v = y * cos(pitch) - z * sin(pitch),
        depth = z * cos(pitch) + y * sin(pitch),
        p = 3.8 / (3.8 - depth);
      return {
        x:
          X +
          S *
            p *
            (x * cos(roll) - v * sin(roll)) *
            (mobile ? 0.91 : Math.max(1, Math.min(1.5, (w / h) * 0.85))),
        y:
          Y + S * p * (v * cos(roll) + x * sin(roll)) * Math.min(1.58, Math.max(1, (h / w) * 0.82)),
        p,
      };
    };
    // Sparse depth contours, with packets sweeping opposite faces.
    for (let i = 0; i < 4; i++) {
      const r = [1.4, 1.26, 1.48, 1.18][i],
        a = [0.54, -0.84, 0.17, -0.31][i] + 0.065 * sin(0.27 * t);
      const color = ['#b9caff', '#819be9', '#eb9563', '#9ef861'][i];
      const seg = (u) =>
        project(
          r * (cos(u) * cos(a) - sin(u) * sin(a) * 0.6),
          r * (cos(u) * sin(a) + sin(u) * cos(a) * 0.6),
          r * sin(u) * 0.76,
        );
      for (let k = 0; k < 200; k++) {
        const u = (k * tau) / 200 + t * 0.009;
        if (i === 3 && k > 41) continue;
        const q = seg(u);
        dot(q.x, q.y, 1.18 * q.p, color, 0.16 + 0.19 * cos(u) ** 2);
      }
      if (i === 3) {
        for (let j = 0; j < 37; j++) {
          const q = seg((t * 0.29 - j * 0.022) % tau),
            energy = 1 - j / 37;
          glow(q.x, q.y, 12 * q.p, color, 0.45 * energy);
          dot(q.x, q.y, 2 * q.p, color, energy);
        }
      }
    }
    let closest = mobile ? 16 : 10;
    hover = null;
    const rects = [];
    for (const g of groups) {
      const a = g.angle + 0.016 * sin(g.i * 7.4 + t * 0.37),
        rad = Math.hypot(g.cx, g.cy) + 0.039 * sin(t * 0.33 + g.i);
      const x = cos(a) * rad,
        y = sin(a) * rad,
        z = g.cz + 0.12 * cos(a * 3 + 0.24 * t);
      const hub = project(x, y, z);
      const active = !chosen || chosen === g.topic.id,
        power = active ? 1 : 0.38;
      const color = g.color;
      glow(hub.x, hub.y, S * 0.49, color, 0.23 * power);
      let previous = null;
      for (const layer of g.layers) {
        c.beginPath();
        for (let i = 0; i < layer.length; i++) {
          const m = layer[i],
            u = m.u;
          const wiggle = sin(m.phase + t * 0.5) * 0.016;
          const lateral =
            m.span +
            wiggle +
            sin(u * 4.67 + g.i * 3.1) * 0.124 +
            (0.65 - m.v) * sin(m.phase) * 0.075;
          const along = u * (rad + 0.15 + 0.11 * sin(m.phase + g.i)) + 0.08 * sin(m.v * 7.9);
          const q = project(
            along * cos(a) - lateral * sin(a),
            along * sin(a) + lateral * cos(a),
            z * u + m.depth + wiggle,
          );
          m.xy = q;
          if (previous) {
            const idx = Math.round(m.v * (previous.length - 1));
            for (const j of [idx, idx + (i % 2 ? -1 : 1)]) {
              if (!previous[j]) continue;
              c.moveTo(q.x, q.y);
              c.lineTo(previous[j].xy.x, previous[j].xy.y);
            }
          }
          if (i && i % 3) {
            c.moveTo(q.x, q.y);
            c.lineTo(layer[i - 1].xy.x, layer[i - 1].xy.y);
          }
        }
        stroke(color, 0.75, power * (0.238 + 0.061 * sin(t * 0.6 + g.i)));
        previous = layer;
      }
      // Dotted signal traces sweep through each topic at a different phase.
      for (let i = 0; i < 24; i++) {
        const u = (t * 0.085 + g.i * 0.23 + i * 0.016) % 1,
          b = a + 0.11 + 0.54 * sin(u * 2.7 + g.i) * (0.85 - u);
        const q = project(u * cos(b) * 0.99, u * sin(b) * 0.99, z * u + 0.23 * cos(u * 4));
        const energy = power * (1 - i / 24);
        glow(q.x, q.y, 8 * q.p, color, 0.43 * energy);
        dot(q.x, q.y, 1.85, color, energy);
      }
      for (const n of g.nodes) {
        const phase = t * 0.16 + n.phase * 0.05;
        n.xy = project(
          x + n.dx * cos(phase) + n.dz * sin(phase),
          y + n.dy,
          z + n.dz * cos(phase) - n.dx * sin(phase),
        );
        const p = n.xy;
        if (mouse) {
          const d = Math.hypot(p.x - mouse.x, p.y - mouse.y);
          if (d < closest) {
            closest = d;
            hover = { g, n };
          }
        }
        c.beginPath();
        for (const link of n.links) {
          c.moveTo(p.x, p.y);
          c.lineTo(link.xy.x, link.xy.y);
        }
        stroke(color, 0.75, 0.42 * power);
        c.beginPath();
        c.moveTo(X, Y);
        c.quadraticCurveTo(
          X + (p.x - X) * 0.54 + n.dz * S * 0.62,
          Y + (p.y - Y) * 0.54 + n.dx * S * 0.5,
          p.x,
          p.y,
        );
        stroke(color, 0.68, (0.064 + n.sz * 0.15) * power);
        if (n.sz > 0.76) {
          const u = (t * 0.19 + n.phase) % 1;
          const px = X + (p.x - X) * u + 2 * u * (1 - u) * ((p.x - X) * 0.04 + n.dz * S * 0.62),
            py = Y + (p.y - Y) * u + 2 * u * (1 - u) * ((p.y - Y) * 0.04 + n.dx * S * 0.5);
          glow(px, py, 6, color, 0.62 * power);
          dot(px, py, 1, color, power);
        }
      }
      for (const n of g.nodes) {
        const { x: px, y: py, p } = n.xy,
          b = 0.66 + n.sz ** 2 * 2.48;
        glow(px, py, b * 6.6 * p, color, (0.43 + 0.22 * sin(t + n.phase)) * power);
        dot(px, py, b * p * (mobile ? 0.76 : 1), color, power);
        if (n.item === picked) {
          c.beginPath();
          c.arc(px, py, 8, 0, tau);
          stroke('#ffffff', 1, 1);
        }
      }
      const l = g.label,
        lw = l.offsetWidth,
        lh = l.offsetHeight;
      const lx = Math.max(6, Math.min(w - lw - 6, X + (hub.x - X) * 1.23 - lw / 2));
      let ly = Math.max(mobile ? 51 : 74, Math.min(h - lh - 42, Y + (hub.y - Y) * 1.26 - lh / 2));
      for (const box of rects)
        if (Math.abs(ly - box.y) < lh + 4 && lx < box.x + box.w + 4 && lx + lw + 4 > box.x)
          ly += ly < Y ? lh + 5 : -lh - 5;
      rects.push({ x: lx, y: ly, w: lw });
      l.style.transform = 'translate(' + Math.round(lx) + 'px,' + Math.round(ly) + 'px)';
      l.setAttribute('aria-pressed', String(chosen === g.topic.id));
      c.beginPath();
      c.moveTo(lx + lw / 2, ly + lh / 2);
      c.lineTo(hub.x, hub.y);
      stroke(color, 0.85, 0.72);
    }
    // Long, fine bridges run across the field at differing depths.
    for (let k = 0; k < 48 && groups.length; k++) {
      const g = groups[k % groups.length],
        other = groups[(k + 2 + (k % 4)) % groups.length];
      const first = g.nodes[k % g.nodes.length]?.xy,
        second = other.nodes[(k * 3) % other.nodes.length]?.xy;
      if (!first || !second) continue;
      const mx = X + sin(k * 6.6 + t * 0.044) * S * 0.65,
        my = Y + cos(k * 3.1) * S * 0.43;
      c.beginPath();
      c.moveTo(first.x, first.y);
      c.quadraticCurveTo(mx, my, second.x, second.y);
      stroke(g.color, 0.65, 0.22);
      const u = (k * 0.372 + t * 0.18) % 1,
        v = 1 - u;
      const px = first.x * v * v + 2 * v * u * mx + second.x * u * u,
        py = first.y * v * v + 2 * v * u * my + second.y * u * u;
      glow(px, py, 8, g.color, 0.54);
      dot(px, py, 1.24, '#fff5cc', 0.9);
    }
    for (const [a, r, z] of rays) {
      const size = (0.09 + 1.53 * r ** 5) * S;
      c.beginPath();
      c.moveTo(X, Y);
      c.lineTo(X + size * cos(a), Y + size * sin(a));
      stroke('#ffe5d9', 0.37 + z * 0.37, 0.05 + 0.135 * z);
    }
    const radius = S * (1 + 0.038 * sin(t * 2));
    glow(X, Y, radius * 0.57, '#ff8b70', 0.51);
    glow(X, Y, radius * 0.31, '#ffb595', 0.74);
    glow(X, Y, radius * 0.232, '#ffe6a2', 1);
    glow(X, Y, radius * 0.15, '#ffffff', 1);
    c.save();
    c.translate(X, Y);
    c.scale(1, 0.014);
    glow(0, 0, S * 0.69, '#ffdeb6', 0.65);
    c.restore();
    hint.hidden = !hover || !!drag;
    if (!hint.hidden) {
      const { x, y } = hover.n.xy;
      dot(x, y, 3.5, '#ffffff');
      hint.textContent = hover.n.item.title;
      hint.style.left = Math.min(w - hint.offsetWidth - 8, Math.max(5, x + 12)) + 'px';
      hint.style.top = Math.max(4, y - 52) + 'px';
    }
    canvas.style.cursor = hover ? 'pointer' : drag ? 'grabbing' : 'grab';
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.offsetX, y: e.offsetY, spin, tilt };
    mouse = { x: e.offsetX, y: e.offsetY };
  };
  canvas.onpointermove = (e) => {
    mouse = { x: e.offsetX, y: e.offsetY };
    if (drag) {
      spin = drag.spin + (mouse.x - drag.x) * 0.006;
      tilt = Math.max(-0.85, Math.min(0.85, drag.tilt + (mouse.y - drag.y) * 0.005));
    }
  };
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(e.offsetX - drag.x, e.offsetY - drag.y) < 6) {
      let d = 18,
        hit;
      for (const g of groups)
        for (const n of g.nodes)
          if (n.xy) {
            const r = Math.hypot(e.offsetX - n.xy.x, e.offsetY - n.xy.y);
            if (r < d) {
              hit = { g, n };
              d = r;
            }
          }
      if (hit) choose(hit.g.topic, hit.n.item);
      else if (Math.hypot(w / 2 - e.offsetX, h * 0.51 - e.offsetY) < scale * 0.25) choose(null);
    }
    drag = null;
  };
  canvas.onpointerleave = () => (mouse = null);
  canvas.onpointercancel = () => (drag = null);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom = Math.max(0.68, Math.min(2.2, zoom * Math.exp(-e.deltaY * 0.001)));
    },
    { passive: false },
  );
  return {
    load,
    reset() {
      spin = tilt = 0;
      zoom = 1;
      choose(null);
    },
    visible(on) {
      cancelAnimationFrame(frame);
      root.hidden = !on;
      if (on) {
        resize();
        frame = requestAnimationFrame(draw);
      }
    },
  };
}
