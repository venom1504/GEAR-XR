// Centers, radii and tilt in the Organic view's 1296 × 720 design space.
// These are placement preferences only. The graph supplies every actual edge.
const clouds = {
  tests: [222, -119, 303, 174, 0.14],
  files: [216, 119, 344, 190, -0.21],
  checks: [-259, -140, 258, 128, 0.30],
  release: [-244, 112, 319, 195, -0.25],
  statusBot: [-459, -31, 72, 59, 0.4],
  journalBot: [-44, 293, 85, 38, -0.32],
  updatesBot: [-286, 240, 85, 86, 0.6],
  ml: [90, -175, 272, 120, 0.1],
  ids: [110, 174, 230, 124, -0.1],
  team: [-50, -210, 235, 90, 0],
  codex: [-165, 173, 150, 92, 0.18],
  people: [0, 201, 180, 78, 0],
};

// Each record has its own sequence so a new record cannot reshuffle the map.
function randomFor(id) {
  let seed = 2166136261;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619);
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Score only neighbors in the surrounding nine cells. A larger gap than the
// cell size already earns the full score, so no distant points can affect it.
function spacing(width, height, size) {
  const stride = Math.ceil(width / size) + 3, cells = new Map();
  const index = (x, y) =>
    Math.floor((x + width / 2) / size) + stride * Math.floor((y + height / 2) / size);
  return {
    gap(x, y) {
      let squared = size * size;
      const key = index(x, y);
      for (let j = key - stride; j <= key + stride; j += stride) {
        for (let i = j - 1; i <= j + 1; i++) {
          const bucket = cells.get(i);
          if (!bucket) continue;
          for (const p of bucket) {
            const dx = x - p.x, dy = y - p.y;
            squared = Math.min(squared, dx * dx + dy * dy);
          }
        }
      }
      return Math.sqrt(squared);
    },
    add(p) {
      const key = index(p.x, p.y);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(p);
    },
  };
}

// Returns center-relative pixels for unpinned records. The caller caches these
// positions across camera changes. Only a new graph or label layout needs a fit.
export function recordPositions(graph, { edge, width, height, blocked = [], anchors = new Set() }) {
  const points = new Map();
  const sx = width / (edge ? 940 : 1296), sy = height / 720;
  const unit = Math.max(0.25, Math.min(1, Math.sqrt(sx * sy)));
  const spacingGrid = spacing(width, height, (edge ? 15 : 21.8) * unit);
  const clearance = Math.min(Math.max(37, (edge ? 57 : 61) * unit), width / 5, height / 5);
  const pad = (edge ? 6 : 5) * unit;
  const obstacles = blocked.map(({ x, y, w, h }) => ({
    left: x - pad, top: y - pad, right: x + w + pad, bottom: y + h + pad,
  }));
  for (const n of graph.nodes.values()) {
    if (anchors.has(n.id)) continue;
    const random = randomFor(n.id);
    const z = random() - 0.5;
    const [mx, my, rx, ry, angle] = clouds[n.topic] || clouds.team;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    let best = -Infinity, point;
    // If labels cover a whole local cloud, try the wider map instead. Both
    // passes are bounded, even in a temporarily collapsed or occluded panel.
    for (let i = 0; i < 16 || (!point && i < 48); i++) {
      const a = random() * 2 * Math.PI, r = random() ** (edge ? 0.65 : 0.63);
      let x, y;
      if (i >= 16) {
        x = (edge ? 405 : 580) * r * Math.cos(a);
        y = (edge ? 283 : 330) * r * Math.sin(a);
      } else if (edge) {
        x = Math.sign(mx || 1) * 180 + 243 * r * Math.cos(a);
        y = Math.sign(my) * 108 + 175 * r * Math.sin(a) + 19 * Math.sin(x / 75);
        const f = Math.atan2(y / 295, x / 420);
        const rim = 1 + 0.035 * Math.sin(f * 5) + 0.04 * Math.sin(f * 7 + 1.33);
        if ((x / 418) ** 2 + (y / 294) ** 2 > rim * rim) continue;
      } else {
        const radius = r * (0.96 + 0.13 * Math.sin(3 * a + 0.5) +
          0.096 * Math.sin(7 * a + 2.1) + 0.08 * Math.sin(5 * a - 0.1));
        const u = rx * radius * Math.cos(a), v = ry * radius * Math.sin(a);
        x = mx + u * cos - v * sin;
        y = my + v * cos + u * sin;
        if (!n.topic?.endsWith('Bot')) {
          y += 13 * Math.sin(x / 75 + 3 * (1 - Math.abs(y) / 360)) + 9 * Math.sin(x / 28 - 0.2);
          x += 10 * Math.sin(y / 43);
        }
        if ((x / 596) ** 2 + (y / 343) ** 2 > 1.01) continue;
      }
      x *= sx;
      y *= sy;
      if (x * x + y * y < clearance * clearance) continue;
      if (obstacles.some(b => x > b.left && x < b.right && y > b.top && y < b.bottom)) continue;
      const score = spacingGrid.gap(x, y) + unit * (random() * (edge ? 2.3 : 2.5) - 0.17 * r);
      if (score > best) {
        best = score;
        point = { x, y, z };
      }
    }
    if (!point) point = { x: (random() - 0.5) * width * 0.9, y: (random() - 0.5) * height * 0.9, z };
    points.set(n.id, point);
    spacingGrid.add(point);
  }
  return points;
}

// Sample exactly the path used by the canvas, pointer hit tests, AI forks,
// entrance and activity animation. Keep both endpoints exact on every frame.
export function networkCurve(e, { edge, cx, cy, width, height, radius = 0 }) {
  const p = e.points;
  const x = e.a.xp - cx, y = e.a.yp - cy;
  const end = e.b.fork || e.b;
  const u = end.xp - cx, v = end.yp - cy;
  const dx = u - x, dy = v - y, length = Math.hypot(dx, dy);
  const jitter = e.bend || 0;
  p[0] = e.a.xp;
  p[1] = e.a.yp;
  p[24] = end.xp;
  p[25] = end.yp;
  if (e.trunk) {
    // Gradually turn the radius vector as it shortens. This preserves the
    // spiral but finishes on the near rim, even for very short signal paths.
    const turn = ((edge ? 0.258 : 0.142) + 0.21 * jitter) * (edge || x > 0 ? 1 : -1);
    const travel = Math.max(0, 1 - Math.max(0, radius - 0.5) / (length || 1));
    for (let i = 1; i <= 12; i++) {
      const t = (i / 12) * travel, k = 3 * turn * t;
      const scale = (1 - t) / Math.sqrt(1 + k * k);
      p[2 * i] = end.xp - scale * (dx - k * dy);
      p[2 * i + 1] = end.yp - scale * (dy + k * dx);
    }
  } else if (edge && width > 0 && height > 0) {
    // Follow the shorter arc around the origin. Hub links turn outward near
    // their destination, leaving a dark center for the incoming signals.
    const rx = width * 355 / 940, ry = height * 258 / 720;
    const start = Math.atan2((y + 0.079 * x) / ry, x / rx);
    const turn = Math.atan2((v + 0.079 * u) / ry, u / rx) - start;
    const delta = Math.atan2(Math.sin(turn), Math.cos(turn));
    const r1 = Math.hypot(x / rx, (y + 0.079 * x) / ry);
    const r2 = Math.hypot(u / rx, (v + 0.079 * u) / ry);
    for (let i = 1; i < 12; i++) {
      const t = i / 12, a = start + delta * t;
      const r = r1 + (r2 - r1) * t ** (e.b.hub ? 2.8 : 1.25);
      const xx = rx * r * Math.cos(a);
      p[i * 2] = cx + xx;
      p[i * 2 + 1] = cy + ry * r * Math.sin(a) - 0.079 * xx;
    }
  } else {
    const bias = e.b.hub ? 0.14 * Math.sin(x / 160 + y / 170) + 0.085 * jitter : 0.16 * jitter;
    let lift = 0;
    if (!e.b.hub && e.a.topic !== e.b.topic && length > 220) {
      lift = e.a.topic === 'checks' || (e.a.topic === 'tests' && e.b.topic === 'files')
        ? 0.06 : Math.sign(y + v) * 0.08;
      if (x * u < 0 && Math.abs(y + v) < 225) lift = Math.sign(y + v || 1) * 0.19;
    } else if (e.b.hub && length > 280 && x * u < 0) {
      lift = Math.sign(y + v || 1) * 0.15;
    }
    const ax = x + 0.32 * dx - bias * dy, ay = y + 0.32 * dy + bias * dx + lift * length;
    const bx = x + 0.68 * dx - bias * dy, by = y + 0.68 * dy + bias * dx + lift * length;
    for (let i = 1; i < 12; i++) {
      const t = i / 12, s = 1 - t;
      p[2 * i] = cx + s ** 3 * x + 3 * s * t * (s * ax + t * bx) + t ** 3 * u;
      p[2 * i + 1] = cy + s ** 3 * y + 3 * s * t * (s * ay + t * by) + t ** 3 * v;
    }
  }
  e.left = e.right = p[0];
  e.top = e.bottom = p[1];
  for (let i = 2; i <= 24; i += 2) {
    e.left = Math.min(e.left, p[i]);
    e.right = Math.max(e.right, p[i]);
    e.top = Math.min(e.top, p[i + 1]);
    e.bottom = Math.max(e.bottom, p[i + 1]);
  }
}
