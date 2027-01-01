import { ease } from './radiance.js';

// Three isolated pulls, then compress the gaps between successive launches.
// Use elapsed time rather than frame count so a busy frame loses no records.
const opening = [
  { delay: 0, travel: 0.84 },
  { delay: 0.88, travel: 0.67 },
  { delay: 1.58, travel: 0.54 },
];
const rushAt = 2.14;
const lastFlight = 0.22;
export const captureDuration = 6.4;
const ramp = captureDuration - rushAt - lastFlight;
const goldenAngle = Math.PI * (3 - Math.sqrt(5));

function flight(i, count) {
  if (i < opening.length) return opening[i];
  const rank = i - opening.length;
  const last = Math.max(1, count - opening.length - 1);
  const span = Math.log1p(last);
  // The linear component spreads out the final rush so the last few
  // hundred records don't all appear in the same handful of frames.
  const fraction = 0.84 * Math.log1p(rank) / span + 0.16 * rank / last;
  const elapsed = Math.min(ramp, 0.6 * span) * fraction;
  return { delay: rushAt + elapsed, travel: 0.46 - (0.46 - lastFlight) * elapsed / ramp };
}

export function prepareFormation(scene) {
  const bounds = scene.canvas.getBoundingClientRect();
  const cx = bounds.width / 2;
  const cy = bounds.height / 2;
  const records = scene.dots.filter(p => p.record).sort((a, b) => a.seed - b.seed);
  for (const p of scene.dots) {
    p.x -= cx;
    p.y -= cy;
    p.arrive = Infinity;
  }
  records.forEach((p, i) => {
    Object.assign(p, flight(i, records.length));
    p.arrive = p.delay + p.travel;
    // Launch from alternating sides of the viewport, independent of camera
    // rotation. Keep the first few sparks large enough to follow individually.
    const angle = 0.49 + i * goldenAngle + (p.seed * 137 % 1 - 0.5) * 0.35;
    const distance = 0.78 + 0.13 * (p.seed * 83 % 1);
    p.dx = Math.cos(angle) * distance;
    p.dy = Math.sin(angle) * distance;
    p.bend = 0.16 * (p.seed * 557 % 1 - 0.5);
    p.weight = 1 - ease(p.delay, 0.75, 5.85);
  });

  // People and groups don't create extra sparks. They appear with the
  // first record that connects to them, then stay on the map.
  const finish = records.at(-1)?.arrive ?? 0;
  for (const { from, to } of scene.links) {
    if (!to || from.record === to.record) continue;
    const hub = from.record ? to : from;
    hub.arrive = Math.min(hub.arrive, from.record ? from.arrive : to.arrive);
  }
  for (const p of scene.dots) if (!Number.isFinite(p.arrive)) p.arrive = finish;
  for (const link of scene.links) {
    link.at = Math.max(link.from.arrive, link.to?.arrive ?? 0);
  }
  return { ...scene, records, bounds, cx, cy, finish };
}

// A shallow bend into the core, accelerating from almost stationary.
// Sample the same path for the trailing light and the leading bead.
function pull(p, u, x, y, point) {
  const s = u * (0.09 + 0.91 * u * u);
  const bend = p.bend * 4 * s * (1 - s);
  point.x = x * (1 - s) - y * bend;
  point.y = y * (1 - s) + x * bend;
}

function attract(c, records, t, halfWidth, halfHeight, alpha) {
  c.save();
  c.lineCap = 'round';
  const head = {}, tail = {}, point = {};
  const scale = Math.min(1, Math.min(halfWidth, halfHeight) / 260);
  let glow = 0;
  for (const p of records) {
    if (t <= p.delay) break;
    if (t >= p.arrive) {
      const age = t - p.arrive;
      if (age < 0.38) glow += (1 - age / 0.38) ** 2;
      continue;
    }
    const u = (t - p.delay) / p.travel;
    const x = p.dx * halfWidth, y = p.dy * halfHeight;
    const start = Math.max(0, u - 0.24);
    pull(p, start, x, y, tail);
    pull(p, u, x, y, head);
    const size = (1.3 + 3.7 * p.weight + 0.65 * p.depth) * scale;
    const light = alpha * ease(u, 0, 0.13) * (0.48 + 0.52 * p.weight);
    const trail = c.createLinearGradient(tail.x, tail.y, head.x, head.y);
    trail.addColorStop(0, '#ff500000');
    trail.addColorStop(0.65, p.color);
    trail.addColorStop(1, '#fff2c5');
    c.strokeStyle = trail;
    c.beginPath();
    c.moveTo(tail.x, tail.y);
    for (let i = 1; i <= 6; i++) {
      pull(p, start + (u - start) * i / 6, x, y, point);
      c.lineTo(point.x, point.y);
    }
    c.lineWidth = size * 2.6;
    c.globalAlpha = light * 0.15;
    c.stroke();
    c.lineWidth = size * 0.66;
    c.globalAlpha = light;
    c.stroke();
    const halo = c.createRadialGradient(head.x, head.y, 0, head.x, head.y, size * 6);
    halo.addColorStop(0, '#ffd28a');
    halo.addColorStop(0.23, '#ff803686');
    halo.addColorStop(1, '#ff450000');
    c.fillStyle = halo;
    c.fillRect(head.x - size * 6, head.y - size * 6, size * 12, size * 12);
    c.fillStyle = '#fff9df';
    c.beginPath();
    c.arc(head.x, head.y, size, 0, 2 * Math.PI);
    c.fill();
  }
  c.restore();
  return Math.min(1, 0.54 * Math.log1p(2 * glow));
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
    const u = ease(t, edge.at, edge.at + 0.38);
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
    if (t <= p.arrive + 0.26) continue;
    const a = ease(t, p.arrive + 0.26, p.arrive + 0.42);
    const heat = 1 - ease(t, p.arrive + 0.42, p.arrive + 0.79);
    c.fillStyle = heat > 0.6 ? '#fff5cc' : p.color;
    c.globalAlpha = a * alpha;
    c.beginPath();
    c.arc(p.x, p.y, (p.record ? 1.65 + p.depth : 3.8) + heat, 0, 2 * Math.PI);
    c.fill();
  }
  c.restore();
}

export function assemble(c, scene, age, halfWidth, halfHeight, handoff, alpha) {
  if (!scene.records.length || age < 0) return 0;
  if (age > scene.records[0].arrive) weave(c, scene, age, handoff, alpha);
  if (age > scene.finish + 0.38) return 0;
  return attract(c, scene.records, age, halfWidth, halfHeight, alpha);
}
