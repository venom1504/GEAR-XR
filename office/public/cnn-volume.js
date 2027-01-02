// The small sampling points describe a folded surface. Only record points
// carry IDs, and only graph edges and occupied bands produce strands.
const { sin, cos, PI } = Math;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const hue = ['#3efbdc', '#40bcff', '#9e81ff', '#ff7ee6', '#ff9556'];
const pearl = ['#b2fff5', '#afdfff', '#ddceff', '#ffccf0', '#ffdeb0'];

export function volumeMesh(model) {
  const fabric = [],
    records = new Map(),
    ports = new Map(),
    fibers = [],
    bands = [];
  const knot = (slot, u, v, sheet = 0) => ({ slot, u, v, sheet, x: 0, y: 0, z: 0 });
  for (const layer of model.layers) {
    // Keep small categories legible while giving dense categories more room.
    const weights = layer.groups.map((g) => 1.2 + Math.sqrt(g.rows.length));
    const sum = weights.reduce((a, b) => a + b, 0);
    let start = -1;
    const pieces = layer.groups.map((g, j) => {
      const slot = model.groups.get(g.id),
        span = (weights[j] * 2) / sum;
      const band = { slot, start, span };
      bands.push(band);
      const port = knot(slot, 0.86, start + span * 0.5);
      ports.set(slot, port);
      const rows = g.rows;
      const cols = Math.max(1, Math.ceil(Math.sqrt((rows.length * 0.8) / span)));
      const lines = Math.ceil(rows.length / cols);
      for (let k = 0; k < rows.length; k++) {
        const row = rows[k],
          line = Math.floor(k / cols);
        const width = Math.min(cols, rows.length - line * cols);
        const u = 2 * (((k % cols) + 0.5) / width) - 1;
        // Offset parallel sheets in depth, never reuse a point as a record.
        const p = knot(slot, u, start + ((line + 0.5) * span) / lines, 0.17);
        p.row = row;
        records.set(row.id, p);
      }
      start += span;
      return band;
    });
    for (let k = 0; k < 3; k++) {
      const nx = 18 - k * 3,
        ny = 46 - k * 7;
      for (let j = 0; j <= ny; j++) {
        const v = (2 * j) / ny - 1;
        const { slot } = pieces.find((p) => v < p.start + p.span) || pieces.at(-1);
        for (let x = 0; x <= nx; x++) {
          const p = knot(slot, (2 * x) / nx - 1, v, -k);
          p.rim = x === 0 || x === nx || j === 0 || j === ny;
          fabric.push(p);
        }
      }
    }
  }
  for (const band of model.bands.values()) {
    for (const [a, b] of band.edges) fibers.push([records.get(a), records.get(b)]);
  }
  const threads = [];
  for (const { slot, start, span } of bands) {
    if (!slot.group.rows.length) continue;
    const size = 4 + Math.ceil(1.65 * Math.log1p(slot.group.rows.length));
    // Multiple filaments give the existing category-to-journal path width.
    for (let k = 0; k < size; k++) {
      const v = start + (span * (k + 0.5)) / size;
      const p = knot(slot, 1, v);
      p.phase = 2 * PI * (k / size + slot.j * 0.13);
      threads.push(p);
    }
  }
  const points = [...fabric, ...records.values(), ...ports.values(), ...threads];
  return { fabric, records, ports, fibers, threads, points };
}

export function projectVolume(mesh, w, h, view, t, vertical = h > w * 1.1) {
  const wide = vertical ? h : w,
    narrow = vertical ? w : h;
  const unit = wide / 6,
    height = Math.min(narrow * 0.397, unit * 1.65);
  const yaw = view.yaw + 0.055 + 0.08 * sin(t * 0.47),
    pitch = view.pitch + 0.089 * cos(t * 0.42);
  const cy = cos(yaw),
    sy = sin(yaw),
    cp = cos(pitch),
    sp = sin(pitch);
  let scale = view.scale;
  const ox = w / 2 + view.x * w,
    oy = h / 2 + view.y * h;
  // Perspective transform in world space, then orient the depth axis for
  // the available screen. The same camera projects the links and hit targets.
  function project(p, x, y, z) {
    const side = x * cy + z * sy,
      depth = z * cy - x * sy;
    const up = y * cp - depth * sp,
      d = y * sp + depth * cp;
    const mag = (scale * 9.5) / (9.5 - d);
    p.x = ox + (vertical ? -up : side) * unit * mag;
    p.y = oy + (vertical ? side : up) * unit * mag;
    p.z = d;
    return p;
  }
  const phase = t * 0.72,
    amplitude = height / unit;
  const slices = hue.map((_, i) => {
    const a = phase - i * 1.31;
    return {
      a,
      x: (i - 2.5) * 0.975 + 0.045,
      y: 0.092 * sin(i * 1.72 + phase * 0.72),
      lean: 0.17 * cos(a * 0.53 + i * 1.39),
      thickness: 1.01 - i * 0.064,
      roll: 0.15 * sin(a * 0.67 + i * 0.89 + 0.7) - 0.11,
    };
  });
  function deform(p) {
    const { u, v, sheet } = p,
      s = slices[p.slot.i];
    const bend = sin(3.55 * v + s.a + 0.58 * u);
    const twist = cos(2.83 * v + s.a + 0.78 * u);
    const x =
      s.x + (0.342 * u + 0.077 * sheet + s.lean * v + 0.11 * bend + 0.06 * u * twist) * s.thickness;
    const y =
      amplitude * (s.y + s.thickness * (v * 0.92 + u * s.roll + 0.071 * twist + 0.025 * sheet));
    const z = s.thickness * (u * 0.87 - 0.13 * sheet + 0.21 * bend + 0.1 * v);
    p.wave = twist;
    project(p, x, y, z);
  }
  const center = project({}, 2.49, amplitude * 0.04 * sin(phase - 6), 0);
  // Fit both extremes of the orbit before applying the user's zoom. Panning
  // changes the screen origin only, so it never causes an accidental zoom.
  const r = clamp(unit * 0.165, 12, 41);
  let left = center.x - r * scale,
    right = center.x + r * scale;
  let top = center.y - r * scale,
    bottom = center.y + r * scale;
  for (const p of mesh.points) {
    deform(p);
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  const fit = Math.min(1, (w * scale * 0.96) / (right - left), (h * scale * 0.96) / (bottom - top));
  const mx = (left + right) / 2,
    my = (top + bottom) / 2;
  function place(p) {
    p.x = ox + (p.x - mx) * fit;
    p.y = oy + (p.y - my) * fit;
  }
  for (const p of mesh.points) place(p);
  place(center);
  scale *= fit;
  return {
    center,
    radius: r * scale,
    unit,
    vertical,
    height,
    scale,
    port: (slot) => mesh.ports.get(slot),
  };
}

function sprite(tint) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d'),
    glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [r, a] of [
    [0, 'ff'],
    [0.11, 'bc'],
    [0.26, '56'],
    [0.55, '1a'],
    [1, '00'],
  ])
    glow.addColorStop(r, tint + a);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  return c;
}

function shine(ctx, img, x, y, r, alpha) {
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
}

function strand(a, b, vertical, amplitude, phase) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const spread = amplitude * sin(phase),
    curl = amplitude * cos(phase);
  return [
    a.x,
    a.y,
    a.x + dx * 0.38 + (vertical ? spread : curl * 0.34),
    a.y + dy * 0.09 + (vertical ? curl * 0.34 : spread),
    b.x - dx * 0.32 + (vertical ? curl : -spread * 0.13),
    b.y - dy * 0.15 + (vertical ? -spread * 0.13 : curl),
    b.x,
    b.y,
  ];
}

function cubic(c, t) {
  const s = 1 - t,
    a = s * s * s,
    b = 3 * s * s * t,
    d = 3 * s * t * t,
    e = t * t * t;
  return {
    x: a * c[0] + b * c[2] + d * c[4] + e * c[6],
    y: a * c[1] + b * c[3] + d * c[5] + e * c[7],
  };
}

function stroke(ctx, path, style, alpha, width) {
  ctx.strokeStyle = style;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(path[0], path[1]);
  ctx.bezierCurveTo(path[2], path[3], path[4], path[5], path[6], path[7]);
  ctx.stroke();
}

export function spark(ctx, path, t, tint) {
  ctx.save();
  ctx.shadowColor = tint;
  ctx.shadowBlur = 10;
  let p = cubic(path, t);
  for (let j = 1; j <= 12; j++) {
    const q = cubic(path, Math.max(0, t - j / 74));
    ctx.globalAlpha = 1 - j / 13;
    ctx.lineWidth = 4 - j / 4;
    ctx.strokeStyle = j < 6 ? '#fffbd9' : tint;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
    p = q;
  }
  ctx.restore();
}

export function volumeRenderer(canvas, drawOrb) {
  const ctx = canvas.getContext('2d'),
    halos = hue.map(sprite);
  const view = { yaw: 0, pitch: 0, scale: 1, x: 0, y: 0 };
  let scene, mesh;
  function draw(t, marks, lights, focus) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h || !mesh) return;
    const dpr = Math.min(2, devicePixelRatio, Math.sqrt(3300000 / (w * h)));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    scene = projectVolume(mesh, w, h, view, t, canvas.offsetLeft > 0);
    const { unit, scale, vertical, center, radius, port, height } = scene;
    const size = clamp(unit / 184, 0.61, 1.19) * Math.sqrt(scale);
    const dim = marks.size > 0;
    ctx.globalCompositeOperation = 'lighter';
    for (const [slot, p] of mesh.ports) {
      if (!slot.group.rows.length) continue;
      const hot = marks.has(slot.group.id);
      shine(ctx, halos[slot.i], p.x, p.y, unit * scale * 0.91, hot ? 0.19 : dim ? 0.027 : 0.078);
    }
    // Low-intensity, continuously flowing fibers are the ambient field.
    // Only the activity overlay below emits a bright pulse or lights the core.
    for (const p of mesh.threads) {
      const { slot } = p,
        i = slot.i;
      const hot = marks.has(slot.group.id);
      const a = height * scale * (0.21 + 0.056 * (4 - i));
      const phase = p.phase * 0.55 + p.v * 2.4 + t * 0.58 - i * 0.71;
      const c = strand(p, center, vertical, a, phase);
      stroke(ctx, c, hue[i], hot ? 0.37 : dim ? 0.035 : 0.118, 0.72 * size);
      const u = (t * 0.14 + p.phase * 0.36 + slot.j * 0.119 + p.v * 0.21 + 4) % 1;
      const pt = cubic(c, u);
      const intensity = (hot ? 0.98 : dim ? 0.16 : 0.79) * sin(u * PI);
      shine(ctx, halos[i], pt.x, pt.y, 7 * size, intensity * 0.55);
      ctx.fillStyle = pearl[i];
      ctx.globalAlpha = intensity;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, size, 0, 2 * PI);
      ctx.fill();
    }
    const gradients = new Map();
    for (const [a, b] of mesh.fibers) {
      const i = a.slot.i,
        j = b.slot.i;
      const key = i * 10 + j;
      if (!gradients.has(key)) {
        const tone = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        tone.addColorStop(0, hue[i]);
        tone.addColorStop(1, hue[j]);
        gradients.set(key, tone);
      }
      const hot = marks.has(a.slot.group.id) || marks.has(b.slot.group.id);
      const related = focus && (focus === a.row.id || focus === b.row.id);
      const c = strand(
        a,
        b,
        vertical,
        height * scale * 0.18,
        t * 0.72 + i * 1.36 + a.u * 0.87 - b.v * 1.7,
      );
      stroke(
        ctx,
        c,
        related ? '#ffffff' : gradients.get(key),
        related ? 0.8 : hot ? 0.25 : dim ? 0.018 : 0.104,
        (related ? 1.4 : 0.68) * size,
      );
    }
    // Back sheets are a muted wire texture, independent of the record count.
    for (const p of mesh.fabric) {
      const { x, y, slot, sheet } = p;
      if (x < 0 || y < 0 || x > w || y > h) continue;
      const hot = marks.has(slot.group.id);
      const alpha = slot.group.rows.length ? (hot ? 1 : dim ? 0.31 : 0.88) : dim ? 0.14 : 0.38;
      const r = size * (1.6 + sheet * 0.23 + 0.32 * p.z + 0.24 * p.wave) * (p.rim ? 1.25 : 1);
      ctx.fillStyle = hue[slot.i];
      ctx.globalAlpha = clamp(alpha * (0.6 + 0.1 * p.z + 0.17 * p.wave + 0.16 * sheet), 0.025, 1);
      if (r < 2.3) ctx.fillRect(x - r / 2, y - r / 2, r, r);
      else {
        ctx.beginPath();
        ctx.arc(x, y, r / 2, 0, 2 * PI);
        ctx.fill();
      }
    }
    for (const p of mesh.records.values()) {
      const { x, y, slot } = p,
        i = slot.i;
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      const selected = p.row.id === focus,
        hot = marks.has(slot.group.id);
      const alpha = selected || hot ? 1 : dim ? 0.24 : 0.86;
      const r =
        size *
        clamp(1.68 + 0.52 * p.z + 0.32 * p.wave, 0.94, 3.3) *
        (selected ? 2 : hot ? 1.22 : 1);
      shine(ctx, halos[i], x, y, r * 5, alpha * 0.72);
      ctx.fillStyle = selected ? '#ffffff' : pearl[i];
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * PI);
      ctx.fill();
      if (selected) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = pearl[i];
        ctx.beginPath();
        ctx.arc(x, y, r + 5, 0, 2 * PI);
        ctx.stroke();
      }
    }
    let glow = 0;
    for (const [slot, state] of lights) {
      const a = port(slot);
      const path = strand(a, center, vertical, height * scale * 0.16, slot.i * 1.04);
      stroke(ctx, path, '#ff9b44', 0.64, 3 * size);
      stroke(ctx, path, '#fff6c1', 0.87, 1.35 * size);
      if (state.incoming !== null) spark(ctx, path, state.incoming, '#ff9b44');
      glow = Math.max(glow, state.glow);
    }
    ctx.globalAlpha = 1;
    drawOrb(ctx, center.x, center.y, radius, glow);
    ctx.globalCompositeOperation = 'source-over';
  }
  function pick(x, y, touch = false) {
    if (!scene) return;
    if (Math.hypot(scene.center.x - x, scene.center.y - y) < scene.radius + 6)
      return { core: true };
    let best,
      d = touch ? 16 : 8;
    for (const p of mesh.records.values()) {
      const distance = Math.hypot(x - p.x, y - p.y);
      if (distance < d) {
        best = p;
        d = distance;
      }
    }
    if (best) return best;
    d = touch ? 14 : 8;
    for (const p of mesh.fabric) {
      if (!p.slot.group.rows.length) continue;
      const distance = (x - p.x) ** 2 + (y - p.y) ** 2;
      if (distance < d * d) {
        best = p;
        d = Math.sqrt(distance);
      }
    }
    return best;
  }
  return {
    draw,
    view,
    pick,
    update(model) {
      mesh = volumeMesh(model);
      scene = null;
    },
    reset() {
      Object.assign(view, { yaw: 0, pitch: 0, scale: 1, x: 0, y: 0 });
    },
    get vertical() {
      return !!scene?.vertical;
    },
    path(slot) {
      return (
        scene &&
        strand(scene.port(slot), scene.center, scene.vertical, scene.height * 0.16, slot.i * 1.04)
      );
    },
  };
}
