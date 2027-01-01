import { ease } from './radiance.js';

// Seconds since the end of the solo orb shot. Each record has a stable
// arrival time, independent of frame rate, camera rotation and replay.
export function prepareFormation(scene) {
  const bounds = scene.canvas.getBoundingClientRect();
  const cx = bounds.width / 2;
  const cy = bounds.height / 2;
  for (const p of scene.dots) {
    p.x -= cx;
    p.y -= cy;
    const phase = (p.seed * 137) % 1;
    p.delay = 2.18 * p.seed;
    p.travel = 1.55 + 0.52 * phase;
    p.arrive = p.record ? p.delay + p.travel : 1.55 + 0.32 * phase;
    p.angle = Math.atan2(p.y, p.x) + p.depth;
    p.distance = 0.52 + 0.56 * ((p.seed * 83) % 1);
    p.weight = ((p.seed * 557) % 1) ** 4;
  }
  for (const link of scene.links) {
    // Unroll a connection only after both of its records have arrived.
    link.at = Math.max(link.from.arrive, link.to?.arrive ?? 0);
  }
  return { ...scene, bounds, cx, cy };
}

// Project a shrinking orbit. The outer particles start at different
// inclinations and settle into a common tilted plane as they speed up.
function orbit(p, u, size, radius, point) {
  const a = p.angle - 2.5 * Math.log(1 - 0.97 * u);
  const r = p.distance * (1 - u) * size + 0.72 * radius;
  const sin = Math.sin(a);
  const tilt = 0.28 + p.depth * 0.57 * (1 - u);
  const z = sin * r * Math.sqrt(1 - tilt * tilt);
  const perspective = 1 / (1 - z / (2.6 * size));
  point.x = r * Math.cos(a) * perspective;
  point.y = r * (sin * tilt + p.depth * 0.62 * (1 - u)) * perspective;
  point.scale = perspective;
}

function accrete(c, dots, t, size, radius, alpha) {
  c.save();
  c.rotate(-0.27 + 0.13 * Math.sin(t * 0.86));
  c.lineCap = 'round';
  const head = {};
  for (const p of dots) {
    if (!p.record || t < p.delay || t >= p.arrive) continue;
    const u = (t - p.delay) / p.travel;
    const brightness = alpha * ease(u, 0, 0.14) * (0.34 + 0.63 * p.weight);
    const wake = Math.min(u, 0.035 + 0.096 * u);
    c.beginPath();
    for (let i = 0; i <= 10; i++) {
      orbit(p, u - wake * (1 - i / 10), size, radius, head);
      c.lineTo(head.x, head.y);
    }
    const width = head.scale * (0.55 + p.weight * 1.1);
    c.strokeStyle = p.color;
    c.lineWidth = width;
    c.globalAlpha = brightness * (0.2 + 0.55 * u);
    c.stroke();
    if (p.weight > 0.55) {
      c.globalAlpha = brightness * 0.075;
      c.lineWidth = width * 5;
      c.stroke();
    }
    c.fillStyle = u > 0.7 || p.weight > 0.35 ? '#fff1cc' : '#ff9660';
    c.globalAlpha = Math.min(1, brightness * (1.3 + u));
    c.beginPath();
    c.arc(head.x, head.y, width * 1.35, 0, 2 * Math.PI);
    c.fill();
  }
  c.restore();
}

// Follow the same sampled curves used for hit testing on the map, starting
// at the hub end. No new edges, bot runs or notification pulses are created.
function weave(c, scene, t, progress, alpha) {
  c.save();
  const scale = 0.83 + 0.17 * progress;
  c.scale(scale, scale);
  c.translate(-scene.cx, -scene.cy);
  for (const edge of scene.links) {
    if (t <= edge.at) continue;
    const u = ease(t, edge.at, edge.at + 0.61);
    const pts = edge.points;
    const last = pts.length / 2 - 1;
    const end = (1 - u) * last;
    c.beginPath();
    for (let i = last; i >= end; i--) c.lineTo(pts[2 * i], pts[2 * i + 1]);
    if (end > 0) {
      const i = Math.floor(end) * 2, f = end % 1;
      c.lineTo(pts[i] + (pts[i + 2] - pts[i]) * f, pts[i + 1] + (pts[i + 3] - pts[i + 1]) * f);
    }
    c.globalAlpha = alpha * (edge.trunk ? 0.63 : 0.1 + 0.27 * (1 - u));
    c.strokeStyle = edge.from.color;
    c.lineWidth = edge.trunk ? 1.25 : 0.8;
    c.stroke();
  }
  c.translate(scene.cx, scene.cy);
  for (const p of scene.dots) {
    if (t <= p.arrive + 0.44) continue;
    const a = ease(t, p.arrive + 0.44, p.arrive + 0.64);
    const heat = 1 - ease(t, p.arrive + 0.64, p.arrive + 0.94);
    c.fillStyle = heat > 0.6 ? '#fff5cc' : p.color;
    c.globalAlpha = a * alpha;
    c.beginPath();
    c.arc(p.x, p.y, (p.record ? 1.65 + p.depth : 3.8) + heat, 0, 2 * Math.PI);
    c.fill();
  }
  c.restore();
}

export function assemble(c, scene, age, size, radius, handoff, alpha) {
  if (age > 1.55) weave(c, scene, age, handoff, alpha);
  if (age < 4.25) accrete(c, scene.dots, age, size, radius, alpha);
}
