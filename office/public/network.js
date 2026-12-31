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
    scale = Math.min(w * 0.41, h * 0.425);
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
      const angle = (tau * i) / data.length - 1.57;
      const nodes = topic.items.map((item, n) => {
        const a = rand() * tau,
          r = n === 0 ? 0 : Math.pow(rand(), 0.55) * 0.31;
        return {
          item,
          dx: r * cos(a),
          dy: r * sin(a) * 0.85,
          dz: (rand() - 0.5) * 0.35,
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
      for (let row = 0; row < 7; row++) {
        const u = (row + 1) / 7;
        const layer = Array.from({ length: 10 + row * 3 }, (_, col) => {
          const v = col / (9 + row * 3);
          const bias = (rand() - 0.5) * 0.17;
          const depth = (rand() - 0.5) * 0.39;
          return {
            u: u + (rand() - 0.5) * 0.21,
            span: (v - 0.5) * (0.35 + 0.4 * u) + bias,
            depth,
            phase: rand() * tau,
            v,
          };
        });
        layers.push(layer);
      }
      return { topic, color, label, nodes, layers, angle, i };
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
    c.fillStyle = '#060a15';
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    for (const [x, y, z, a] of dust) {
      dot(x * w, y * h, 0.24 + z * 0.73, '#b3caff', 0.1 + 0.36 * a);
      if (z > 0.968) glow(x * w, y * h, 5, '#638ced', 0.38);
    }
    glow(X, Y, S * 1.32, '#872d39', 0.33);
    const roll = spin + sin(t * 0.14) * 0.045,
      pitch = tilt + sin(t * 0.22) * 0.045;
    const project = (x, y, z) => {
      const v = y * cos(pitch) - z * sin(pitch),
        depth = z * cos(pitch) + y * sin(pitch),
        p = 3.8 / (3.8 - depth);
      return {
        x: X + S * p * (x * cos(roll) - v * sin(roll)) * (mobile ? 1 : 1.12),
        y: Y + S * p * (v * cos(roll) + x * sin(roll)),
        p,
      };
    };
    for (let i = 0; i < 6; i++) {
      const a = i * 0.62 + 0.07 * t,
        r = i < 3 ? 0.3 + i * 0.084 : 1.1 + (i - 3) * 0.21;
      let point;
      const orbit = (u) =>
        project(
          r * (cos(u) * cos(a) - sin(u) * sin(a) * 0.42),
          r * (cos(u) * sin(a) + sin(u) * cos(a) * 0.42),
          r * sin(u) * 0.85,
        );
      const color = ['#ff9340', '#ff4499', '#ffc670', '#839cea', '#ff8477', '#7aaaff'][i];
      c.beginPath();
      for (let j = 0; j <= 180; j++) {
        point = orbit((tau * j) / 180);
        c.lineTo(point.x, point.y);
      }
      if (i >= 3) c.setLineDash([1, 7]);
      stroke(color, i < 3 ? 1.15 : 1.4, i < 3 ? 0.27 : 0.4);
      if (i < 3) {
        stroke(color, 6, 0.03);
        stroke(color, 2.8, 0.13);
      }
      c.setLineDash([]);
      for (let j = 0; j < (i < 3 ? 2 : 1); j++) {
        point = orbit(t * (0.23 + i * 0.04) + i + j * 3.4);
        glow(point.x, point.y, i < 3 ? 19 : 9, color, 0.8);
        dot(point.x, point.y, i < 3 ? 2.4 : 1.6, '#fff7e3');
      }
    }
    let closest = mobile ? 16 : 10;
    hover = null;
    const rects = [];
    for (const g of groups) {
      const a = g.angle + 0.064 * sin(g.i * 7.4),
        rad = 0.648 + 0.037 * sin(t * 0.33 + g.i);
      const x = cos(a) * rad,
        y = sin(a) * rad,
        z = 0.15 * cos(a * 3 + 0.3 * t);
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
          const lateral = m.span + wiggle + sin(u * 3.28 + g.i * 3.1) * 0.075;
          const along = u * (rad + 0.187);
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
          if (i && i % 4) {
            c.moveTo(q.x, q.y);
            c.lineTo(layer[i - 1].xy.x, layer[i - 1].xy.y);
          }
        }
        stroke(color, 0.75, power * (0.18 + 0.08 * sin(t * 0.9 + g.i)));
        previous = layer;
      }
      // Dotted signal traces sweep through each topic at a different phase.
      for (let i = 0; i < 34; i++) {
        const u = (t * 0.085 + g.i * 0.23 + i * 0.0045) % 1,
          b = a + 0.11 + 0.54 * sin(u * 2.7 + g.i) * (0.85 - u);
        const q = project(u * cos(b) * 0.99, u * sin(b) * 0.99, z * u + 0.23 * cos(u * 4));
        const energy = power * (1 - i / 34);
        glow(q.x, q.y, 9, color, 0.52 * energy);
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
          b = 1.1 + n.sz * 1.65;
        glow(px, py, b * 4.8 * p, color, (0.43 + 0.22 * sin(t + n.phase)) * power);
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
      const lx = Math.max(6, Math.min(w - lw - 6, X + (hub.x - X) * 1.37 - lw / 2));
      let ly = Math.max(mobile ? 51 : 74, Math.min(h - lh - 42, Y + (hub.y - Y) * 1.38 - lh / 2));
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
    for (const [a, r, z] of rays) {
      const size = (0.09 + 1.53 * r ** 5) * S;
      c.beginPath();
      c.moveTo(X, Y);
      c.lineTo(X + size * cos(a), Y + size * sin(a));
      stroke('#ffe5af', 0.37 + z * 0.37, 0.05 + 0.135 * z);
    }
    const radius = S * (1 + 0.038 * sin(t * 2));
    glow(X, Y, radius * 0.57, '#ff7131', 0.55);
    glow(X, Y, radius * 0.31, '#ffbc52', 0.87);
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
