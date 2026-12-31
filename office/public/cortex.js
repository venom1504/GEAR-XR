import { knowledgeMap } from './network.js';
const { sin, cos, abs, min, max, sqrt, pow, hypot } = Math,
  tau = 2 * Math.PI;
const clamp = (x, a, b) => max(a, min(b, x));
const groups = [
  ['ml', 'ML bots', -0.62, -0.42],
  ['ids', 'Cell ID bots', 0.6, -0.49],
  ['release', 'GitHub', 0.07, -0.15],
  ['statusBot', 'Site status', -0.54, 0.23],
  ['updatesBot', 'Code updates', 0.48, 0.28],
];
function seedCloud() {
  let seed = 631;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const points = [];
  function add(x, y, z, light, part) {
    const g = part ?? (x < -0.23 ? 0 : x > 0.23 ? 1 : y < 0 ? 2 : x < 0 ? 3 : 4);
    const a = rand() * tau,
      u = rand() * 2 - 1,
      r = Math.cbrt(rand()) * (g === 2 ? 0.3 : 0.24),
      b = r * sqrt(1 - u * u);
    const [, , gx, gy] = groups[g];
    const side = rand() < 0.5 ? -1 : 1;
    const gridX = ((points.length % 61) / 60 - 0.5) * 1.65;
    const gridY = ((Math.floor(points.length / 61) % 45) / 44 - 0.5) * 1.24;
    points.push({
      g,
      light,
      visible: rand(),
      coords: [
        [x, y, z],
        [gx + b * cos(a), gy + r * u, b * sin(a)],
        [gridX, gridY - 0.06, side * rand() * 0.45],
      ],
    });
  }
  // Two folded hemispheres. Valley depth and particle brightness share the same field.
  for (let i = 0; i < 35500; i++) {
    const t = tau * rand(),
      v = rand() * 2 - 1,
      k = sqrt(1 - v * v),
      s = rand() < 0.5 ? -1 : 1;
    let x = k * cos(t),
      y = v,
      z = abs(k * sin(t));
    const ridge = abs(
      sin(8 * x + 3 * sin(3 * y + 1.6 * z) + 2 * cos(6 * z)) +
        0.56 * cos(14 * y + 3 * sin(5 * x)) +
        0.24 * sin(19 * z - 4 * y),
    );
    const groove = Math.exp(-ridge * ridge * 8);
    const depth =
      1 - 0.15 * groove + 0.028 * sin(12 * x + 5 * z) * cos(9 * y) - 0.045 * pow(rand(), 6);
    const fissure =
      0.13 * Math.exp(-pow((y - 0.22 + 0.26 * x) * 10, 2)) * max(0, x + 0.45) * abs(z);
    add(
      0.97 * x * depth - 0.035 * y,
      0.61 * y * depth -
        0.28 -
        0.055 * x +
        0.06 * x * x -
        max(y, 0) * (0.18 * max(x, 0) + 0.16 * Math.exp(-((x + 0.48) ** 2) * 38)),
      s * (0.016 + 0.64 * pow(abs(z), 0.75) * depth - fissure),
      (0.21 + rand() ** 2) * (1.04 - groove) * (1 - 0.21 * y),
      x < -0.29 ? 0 : x > 0.29 ? 1 : 2,
    );
  }
  for (let i = 0; i < 5500; i++) {
    const a = tau * rand(),
      v = 2 * rand() - 1,
      r = sqrt(1 - v * v) * (0.94 + 0.06 * cos(50 * v));
    add(0.42 + 0.375 * r * cos(a), 0.261 + 0.226 * v, 0.43 * r * sin(a), rand() * 0.92, 4);
  }
  // Tapering brainstem and branching fibres.
  for (let j = 0; j < 145; j++) {
    const a = rand() * tau,
      reach = 0.45 + rand() * 0.78,
      side = rand() < 0.5 ? -1 : 1;
    for (let i = 0; i < 66; i++) {
      const u = (i / 66) * reach,
        branch = max(0, u - 0.51);
      const r = 0.035 + 0.088 * (1 - min(1, u)) + 0.009 * sin(28 * u);
      add(
        0.025 +
          0.12 * sin(3 * u) +
          r * cos(a + u * 2) +
          branch * side * (1.3 + 0.7 * sin(a)) +
          0.007 * rand(),
        0.07 + u * 1.24 - branch * 0.49 + branch * 0.28 * cos(a * 3),
        0.05 + r * sin(a + u * 2) + branch * cos(a) * 0.7,
        rand() ** 2 * 1.04 * (1 - u * 0.48),
        side < 0 ? 3 : 4,
      );
    }
  }
  return points;
}
export function cortex(root, select) {
  const stage = document.createElement('div'),
    old = document.createElement('div');
  stage.className = old.className = 'mapLayer';
  stage.hidden = true;
  root.append(stage, old);
  const legacy = knowledgeMap(old, select);
  const canvas = document.createElement('canvas');
  stage.append(canvas);
  canvas.setAttribute(
    'aria-label',
    'Project activity in a stylized brain. Drag to rotate, scroll or pinch to zoom.',
  );
  const ctx = canvas.getContext('2d', { alpha: false }),
    points = seedCloud();
  let w = 0,
    h = 0,
    zoom = 1,
    yaw = 0.42,
    tilt = -0.14,
    layout = 0,
    previous = 0,
    start = -2000,
    paused = false,
    frame = 0,
    density = 0.9;
  let topics = [],
    active = new Set(),
    last = {},
    pulse = [0, 0, 0, 0, 0],
    hits = [],
    show = true;
  const pins = groups.map(([id, title], i) => {
    const btn = document.createElement('button');
    btn.className = 'pin';
    btn.textContent = title;
    btn.onclick = () => select(topics.find((t) => t.id === id) || { id, title, items: [] });
    stage.append(btn);
    return btn;
  });
  function schedule() {
    if (!frame && !stage.hidden) frame = requestAnimationFrame(draw);
  }
  function resize() {
    w = root.clientWidth;
    h = root.clientHeight;
    const ratio = min(devicePixelRatio, 2);
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    schedule();
  }
  new ResizeObserver(resize).observe(root);
  const colors = ['#77232e', '#b33539', '#e35645', '#f47b5c', '#ffad82', '#ffdab9', '#fff4da'];
  function draw(now) {
    frame = 0;
    if (stage.hidden || !w || !h) return;
    const scale = min(w * 0.42, h * 0.44) * zoom,
      cy = h * (layout === 0 ? 0.475 : 0.535);
    const a = cos(yaw),
      b = sin(yaw),
      c = cos(tilt),
      d = sin(tilt);
    const f = paused ? 1 : clamp((now - start) / 950, 0, 1),
      mix = f * f * (3 - 2 * f);
    function project(x, y, z, out) {
      const v = z * a - x * b,
        depth = v * c + y * d,
        S = (scale * 3.8) / (3.8 - depth);
      out.x = w / 2 + S * (a * x + z * b);
      out.y = cy + S * (y * c - v * d);
      out.z = depth;
    }
    ctx.fillStyle = '#020203';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const hot = pulse.map((p, i) => !paused && (p > now || active.has(i)));
    if (f < 1 || hot.some(Boolean)) schedule();
    const anchors = groups.map(([, , x, y], i) => {
      const q = {};
      project(x, layout === 0 && i === 3 ? 0.035 : y, layout === 0 ? 0.41 : 0, q);
      const g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, max(1, scale * 0.54));
      g.addColorStop(0, hot[i] ? '#b643283d' : '#a521161c');
      g.addColorStop(1, '#50000000');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      return q;
    });
    const unit = clamp(scale / 340, 0.68, 2);
    for (const p of points) {
      if (p.visible > density) continue;
      const A = p.coords[previous],
        B = p.coords[layout];
      project(
        A[0] + (B[0] - A[0]) * mix,
        A[1] + (B[1] - A[1]) * mix,
        A[2] + (B[2] - A[2]) * mix,
        p,
      );
      const wave = hot[p.g] ? max(0, cos(p.y / 38 + p.x / 66 - now * 0.004)) ** 9 : 0;
      const lum = p.light * (0.72 + 0.55 * p.z) + wave * 0.37;
      const size = (0.68 + lum * 1.16) * unit;
      ctx.fillStyle = colors[clamp(Math.floor(lum * 6.4), 0, 6)];
      ctx.globalAlpha = clamp(0.19 + lum * 0.86, 0.05, 1);
      ctx.fillRect(p.x, p.y, size, size);
    }
    ctx.globalAlpha = 1;
    hits = [];
    const boxes = [];
    for (let i = 0; i < 5; i++) {
      const q = anchors[i],
        items = topics.find((t) => t.id === groups[i][0])?.items || [];
      for (let j = 0; j < items.length; j++) {
        const radius = scale * (0.09 + (0.13 * ((j * 19) % 23)) / 23),
          theta = j * 2.4 + i;
        const x = q.x + cos(theta) * radius,
          y = q.y + sin(theta) * radius;
        ctx.strokeStyle = '#e884644e';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(q.x, q.y);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.fillStyle = '#ffd5af';
        ctx.beginPath();
        ctx.arc(x, y, 1.9, 0, tau);
        ctx.fill();
        hits.push({ x, y, i, item: items[j] });
      }
      const r = hot[i] ? 22 + 6 * sin(now * 0.006) : 14;
      const glow = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
      glow.addColorStop(0, '#fff4cf');
      glow.addColorStop(0.22, '#ff935cbd');
      glow.addColorStop(1, '#e0331700');
      ctx.fillStyle = glow;
      ctx.fillRect(q.x - r, q.y - r, r * 2, r * 2);
      const btn = pins[i];
      btn.hidden = !show || q.x < 0 || q.x > w || q.y < 0 || q.y > h;
      if (btn.hidden) continue;
      const half = btn.offsetWidth / 2 + 5,
        x = clamp(q.x + (i === 2 ? 0 : (i % 2 ? 1 : -1) * min(74, w * 0.07)), half, w - half);
      let y = clamp(q.y + (i > 2 ? 38 : -36), 18, h - 18);
      for (
        let k = 0;
        k < 6 && boxes.some((v) => abs(v.x - x) < half + v.half && abs(v.y - y) < 31);
        k++
      )
        y += y < h - 50 ? 32 : -96;
      boxes.push({ x, y, half });
      btn.style.left = x + 'px';
      btn.style.top = y + 'px';
      ctx.strokeStyle = '#ffb39082';
      ctx.beginPath();
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const fingers = new Map();
  let drag, span;
  const distance = () => {
    const [a, b] = [...fingers.values()];
    return hypot(a.x - b.x, a.y - b.y);
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, e);
    drag = { x: e.x, y: e.y, yaw, tilt };
    if (fingers.size === 2) {
      span = distance();
      drag = null;
    }
  };
  canvas.onpointermove = (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
    if (fingers.size === 2) {
      let dist = distance();
      zoom = clamp((zoom * dist) / max(1, span), 0.4, 4);
      span = dist;
      schedule();
    } else if (drag) {
      yaw = drag.yaw + (e.x - drag.x) * 0.007;
      tilt = clamp(drag.tilt - (e.y - drag.y) * 0.007, -1.55, 1.55);
      schedule();
    } else {
      const hit = hits.find((p) => hypot(p.x - e.offsetX, p.y - e.offsetY) < 7);
      canvas.title = hit?.item.title || '';
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    }
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    if (e.type === 'pointerup' && drag && hypot(e.x - drag.x, e.y - drag.y) < 5) {
      const hit = hits.find((p) => hypot(p.x - e.offsetX, p.y - e.offsetY) < 7);
      if (hit)
        select(
          topics.find((t) => t.id === groups[hit.i][0]),
          hit.item,
        );
    }
    fingers.delete(e.pointerId);
    drag = null;
  };
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom = clamp(zoom * Math.exp(-e.deltaY * (e.deltaMode ? 16 : 1) * 0.0015), 0.4, 4);
      schedule();
    },
    { passive: false },
  );
  const choices = document.querySelectorAll('[data-form]');
  function reset() {
    zoom = 1;
    yaw = layout === 0 ? 0.42 : 0;
    tilt = layout === 0 ? -0.14 : 0;
    schedule();
  }
  choices.forEach(
    (button) =>
      (button.onclick = () => {
        const i = Number(button.dataset.form);
        choices.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
        stage.hidden = i === 3;
        old.hidden = !stage.hidden;
        document.querySelector('.density').hidden = stage.hidden;
        if (i !== 3) {
          previous = layout;
          layout = i;
          start = performance.now();
          reset();
        }
      }),
  );
  document.querySelector('#density').oninput = (e) => {
    density = e.target.value / 100;
    schedule();
  };
  return {
    load(data) {
      topics = data;
      legacy.load(
        data.length
          ? [
              ...data,
              ...groups.slice(3).map(([id, title]) => ({ id, title, items: [{ id, title }] })),
            ]
          : [],
      );
      schedule();
    },
    activity(jobs, sha, bots) {
      legacy.activity(jobs, sha, bots);
      const next = new Set(
        jobs
          .filter((j) => !j.cancel && j.status === 'running')
          .map((j) => (j.station === 'ml' ? 0 : 1)),
      );
      const events = [null, null, sha, bots?.status?.changed, bots?.updates?.changed];
      let changed = next.size !== active.size || [...next].some((i) => !active.has(i));
      events.forEach((value, i) => {
        if (value && value !== last[i] && (i === 2 || last[i])) {
          pulse[i] = performance.now() + 4500;
          changed = true;
        }
      });
      active = next;
      last = events;
      if (changed) schedule();
    },
    deselect() {
      legacy.deselect();
    },
    reset() {
      legacy.reset();
      reset();
    },
    labels(v) {
      show = v;
      legacy.labels(v);
      schedule();
    },
    pause(v) {
      paused = v;
      legacy.pause(v);
      schedule();
    },
  };
}
