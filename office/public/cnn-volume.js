// One neuron per project category. The fine mesh between neighboring layers
// is a diagram, separate from the recorded links in model.bands.
const { sin, cos, PI } = Math;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const tones = ['#62efaa', '#81a2ff', '#9992ff', '#a18aff', '#ff8489'];

export function volumeMesh(model) {
  const ports = new Map(),
    columns = [],
    wires = [];
  for (const layer of model.layers) {
    const column = layer.groups.map((group) => {
      const slot = model.groups.get(group.id);
      const p = { slot, x: 0, y: 0, z: 0 };
      ports.set(slot, p);
      return p;
    });
    const prev = columns.at(-1);
    if (prev) {
      for (const a of prev) for (const b of column) wires.push([a, b]);
    }
    columns.push(column);
  }
  return { columns, wires, ports, points: [...ports.values()], bands: model.bands };
}

// The default camera is exactly head-on. Perspective is applied only when
// the user rotates the diagram. Nodes do not bob or change size over time.
export function projectVolume(mesh, w, h, view, vertical = h > w * 1.1) {
  const wide = vertical ? h : w,
    narrow = vertical ? w : h;
  const unit = wide / (mesh.columns.length + 1);
  const extent = Math.min(narrow * 0.423, unit * 1.55);
  const dot = clamp(Math.min(unit * 0.078, extent * 0.064), 3, 20);
  const radius = dot * 1.42;
  const cy = cos(view.yaw),
    sy = sin(view.yaw),
    cp = cos(view.pitch),
    sp = sin(view.pitch);
  const ox = w * (0.5 + view.x),
    oy = h * (0.5 + view.y);
  let fit = 1;
  function project(p, x, y, r) {
    const z = y * sp - x * sy * cp;
    const k = 1 / (1 - z / (unit * 11));
    const dx = x * cy * k,
      dy = (y * cp + x * sy * sp) * k;
    p.x = vertical ? dy : dx;
    p.y = vertical ? dx : dy;
    p.z = z / unit;
    p.r = r * k;
    fit = Math.min(fit, (w * 0.49) / (Math.abs(p.x) + p.r), (h * 0.49) / (Math.abs(p.y) + p.r));
    return p;
  }
  const center = project({}, unit * 2.5, 0, radius);
  for (const [i, column] of mesh.columns.entries()) {
    // Taper the inputs and outputs while keeping each stack evenly spaced.
    const height = extent * [0.62, 0.81, 1, 0.81, 0.62][i];
    for (const [j, p] of column.entries()) {
      project(p, unit * (i - 2.5), height * ((2 * j) / (column.length - 1) - 1), dot);
    }
  }
  const scale = fit * view.scale;
  for (const p of [...mesh.points, center]) {
    p.x = ox + p.x * scale;
    p.y = oy + p.y * scale;
    p.r *= scale;
  }
  return { center, radius: center.r, unit, vertical, scale };
}

// Only the control points flex. No traveling particles, intensity changes
// or shifts at either endpoint are used to suggest flow in the idle mesh.
function curve(a, b, vertical, flex = 0) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const x = vertical ? dx * 0.08 + flex : dx * 0.37;
  const y = vertical ? dy * 0.37 : dy * 0.08 + flex;
  return [a.x, a.y, a.x + x, a.y + y, b.x - x, b.y - y, b.x, b.y];
}

function cubic(c, t) {
  const s = 1 - t,
    a = s ** 3,
    b = 3 * s * s * t,
    d = 3 * s * t * t,
    e = t ** 3;
  return {
    x: a * c[0] + b * c[2] + d * c[4] + e * c[6],
    y: a * c[1] + b * c[3] + d * c[5] + e * c[7],
  };
}

// Aim for the nearest clear bend so a direct signal does not appear to
// activate another layer on the way. Keep the best gap in a foreshortened view.
export function signalRoute(mesh, scene, slot) {
  const origin = mesh.ports.get(slot);
  if (!origin) return;
  const path = curve(origin, scene.center, scene.vertical);
  if (slot.i === mesh.columns.length - 1) return path;
  const axis = scene.vertical ? 2 : 3;
  let best = path,
    mostSpace = -Infinity;
  for (let k = 0; k <= 32; ++k) {
    const candidate = path.slice();
    const bend = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * origin.r;
    candidate[axis] += bend * 0.825;
    let gap = Infinity;
    for (let i = 1; i < 64 && gap > mostSpace; i++) {
      const { x, y } = cubic(candidate, i / 64);
      for (const q of mesh.points) {
        if (q.slot.i <= slot.i) continue;
        const dx = q.x - x,
          dy = q.y - y;
        gap = Math.min(gap, (dx * dx + dy * dy) / (q.r * q.r));
      }
    }
    if (gap > mostSpace) {
      best = candidate;
      mostSpace = gap;
      if (gap > 2.1) break;
    }
  }
  return best;
}

function stroke(ctx, path, style, alpha, width) {
  ctx.strokeStyle = style;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(path[0], path[1]);
  ctx.bezierCurveTo(...path.slice(2));
  ctx.stroke();
}

export function spark(ctx, path, t, tint) {
  ctx.save();
  ctx.shadowColor = tint;
  ctx.shadowBlur = 9;
  ctx.lineCap = 'round';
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

function circle(ctx, x, y, r, fill, border, width = 1) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * PI);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function neuron(ctx, p, selected, active) {
  const { x, y, r, slot } = p;
  const color = active ? '#ffbd60' : tones[slot.i];
  const filled = slot.group.rows.length > 0;
  ctx.globalAlpha = 1;
  if (filled) {
    const outer = r * (active ? 3.2 : 2.5);
    const halo = ctx.createRadialGradient(x, y, r * 0.85, x, y, outer);
    halo.addColorStop(0, color + (active ? 'bc' : '48'));
    halo.addColorStop(0.4, color + (active ? '46' : '14'));
    halo.addColorStop(1, color + '00');
    ctx.fillStyle = halo;
    ctx.fillRect(x - outer, y - outer, outer * 2, outer * 2);
    const surface = ctx.createRadialGradient(x - r * 0.26, y - r * 0.33, 0, x, y, r * 1.2);
    surface.addColorStop(0, active ? '#fffbdc' : '#ffffff90');
    surface.addColorStop(0.74, '#ffffff00');
    surface.addColorStop(1, '#09112850');
    circle(ctx, x, y, r, color);
    circle(ctx, x, y, r, surface, '#ffffff75');
  } else {
    circle(ctx, x, y, r, '#0d1321', color + 'be', Math.max(1, r * 0.12));
    circle(ctx, x, y, r * 0.8, color + '24');
  }
  if (selected || active)
    circle(ctx, x, y, r + Math.max(3, r * 0.32), null, active ? color : '#e7efff', 1.4);
}

export function volumeRenderer(canvas, drawOrb) {
  const ctx = canvas.getContext('2d');
  const view = { yaw: 0, pitch: 0, scale: 1, x: 0, y: 0 };
  let scene, mesh;
  function path(slot) {
    return scene && signalRoute(mesh, scene, slot);
  }
  function draw(t, marks, lights, focus) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h || !mesh) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1, Math.sqrt(3300000 / (w * h)));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    scene = projectVolume(mesh, w, h, view, canvas.offsetLeft > 0);
    const { unit, scale, vertical, center, radius } = scene;
    const size = clamp(unit / 175, 0.68, 1.24) * Math.sqrt(scale);
    const flex = Math.min(9, unit * 0.051) * scale;
    const colors = mesh.columns.map(([a], i) => {
      const b = mesh.columns[i + 1]?.[0] || center;
      const tone = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      tone.addColorStop(0, tones[i]);
      tone.addColorStop(1, tones[i + 1] || '#ffbe89');
      return tone;
    });
    const muted = marks.size || lights.size;
    for (const [a, b] of mesh.wires) {
      const { i, j } = a.slot;
      const bend = flex * sin(t * 0.68 + i * 1.38 + j * 0.66 - b.slot.j * 0.54);
      const occupied = a.slot.group.rows.length && b.slot.group.rows.length;
      const alpha = (occupied ? 0.37 : 0.14) * (muted ? 0.42 : 1);
      stroke(ctx, curve(a, b, vertical, bend), colors[i], alpha, size);
    }
    for (const p of mesh.columns.at(-1)) {
      stroke(ctx, path(p.slot), colors.at(-1), muted ? 0.13 : 0.34, size);
    }
    // When inspecting, only emphasize links backed by visible records.
    for (const { from, to, edges } of mesh.bands.values()) {
      if (!marks.has(from.group.id) && !marks.has(to.group.id)) continue;
      if (focus && !edges.some((pair) => pair.includes(focus))) continue;
      stroke(ctx, curve(mesh.ports.get(from), mesh.ports.get(to), vertical), '#d2e1ff', 0.72, size);
    }
    let glow = 0;
    for (const [slot, state] of lights) {
      const route = path(slot);
      if (!route) continue;
      stroke(ctx, route, '#ffb65c', 0.84, 1.6 * size);
      if (state.incoming !== null) spark(ctx, route, state.incoming, '#ff9b44');
      glow = Math.max(glow, state.glow);
    }
    for (const p of mesh.points) neuron(ctx, p, marks.has(p.slot.group.id), lights.has(p.slot));
    ctx.globalAlpha = 1;
    drawOrb(ctx, center.x, center.y, radius, glow);
  }
  function pick(x, y, touch = false) {
    if (!scene) return;
    if (Math.hypot(scene.center.x - x, scene.center.y - y) < scene.radius + 6)
      return { core: true };
    let best,
      nearest = Infinity;
    for (const p of mesh.points) {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d <= Math.max(p.r + 5, touch ? 19 : 9) && d < nearest) {
        best = p;
        nearest = d;
      }
    }
    return best;
  }
  return {
    draw,
    view,
    pick,
    path,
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
  };
}
