import { ease } from './radiance.js';
import { light } from './cortex.js';
import { mapLighting } from './network-views.js';

const highlights = mapLighting(3);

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

function flight(i, count) {
  if (i < opening.length) return opening[i];
  const rank = i - opening.length;
  const last = Math.max(1, count - opening.length - 1);
  const span = Math.log1p(last);
  // Spread the work through the middle of the shot. Even on a large map
  // hundreds of branches are in place before the last second.
  const fraction = 0.28 * Math.log1p(rank) / span + 0.72 * Math.sqrt(rank / last);
  const elapsed = Math.min(ramp, 0.6 * span) * fraction;
  return { delay: rushAt + elapsed, travel: 0.46 - (0.46 - lastFlight) * elapsed / ramp };
}

// Open with three real spokes in different directions. A report whose
// only route is through a test definition follows that definition.
function arrivalOrder(dots, links, cx, cy) {
  const records = dots.filter(p => p.record).sort((a, b) => a.seed - b.seed);
  const spokes = new Set(links.filter(e => e.trunk && e.from.record).map(e => e.from));
  const anchors = new Set(spokes);
  const parent = new Map();
  for (const { from, to } of links) {
    if (!to || !to.record) anchors.add(from);
    else if (spokes.has(to)) parent.set(from, to);
  }
  const ordered = new Set();
  for (const angle of [0.5, 2.86, -1.1]) {
    let best, score = -Infinity;
    for (const p of spokes) {
      if (ordered.has(p)) continue;
      // Prefer a long visible branch outside the orb's halo.
      const s = p.x / (cx || 1) * Math.cos(angle) + p.y / (cy || 1) * Math.sin(angle);
      if (s > score) { score = s; best = p; }
    }
    if (best) ordered.add(best);
  }
  for (const p of records) {
    if (!anchors.has(p) && parent.has(p)) ordered.add(parent.get(p));
    ordered.add(p);
  }
  return [...ordered];
}

export function prepareFormation(scene) {
  const bounds = scene.canvas.getBoundingClientRect();
  const cx = bounds.width / 2;
  const cy = bounds.height / 2;
  for (const p of scene.dots) {
    p.x -= cx;
    p.y -= cy;
    p.arrive = Infinity;
    // Each incoming piece starts beyond its own final position. Stagger
    // the launch distance to avoid drawing a ring around the web.
    const angle = Math.atan2(p.y / (cy || 1), p.x / (cx || 1));
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const distance = (0.85 + 0.34 * (p.seed * 83 % 1)) / Math.max(Math.abs(dx), Math.abs(dy));
    p.dx = dx * distance;
    p.dy = dy * distance;
    p.bend = 0.19 * (p.seed * 557 % 1 - 0.5);
  }
  const records = arrivalOrder(scene.dots, scene.links, cx, cy);
  records.forEach((p, i) => {
    Object.assign(p, flight(i, records.length));
    p.arrive = p.delay + p.travel;
    p.weight = 1 - ease(p.delay, 0.75, 5);
    if (i < opening.length) {
      const inset = Math.max(Math.abs(p.dx), Math.abs(p.dy)) / 0.91;
      p.dx /= inset;
      p.dy /= inset;
    }
  });

  // Build the trunk partway through the first flight to its hub. The next
  // segment can then grow from that junction to meet the incoming piece.
  const finish = records.at(-1)?.arrive ?? 0;
  for (const { from, to } of scene.links) {
    if (!to || from.record === to.record) continue;
    const hub = from.record ? to : from;
    const piece = from.record ? from : to;
    const junction = piece.delay + 0.46 * piece.travel;
    if (junction < hub.arrive) {
      hub.delay = piece.delay;
      hub.arrive = junction;
    }
  }
  for (const p of scene.dots) {
    if (!Number.isFinite(p.arrive)) {
      p.delay = Math.max(0, finish - 0.22);
      p.arrive = finish;
    }
  }
  for (const link of scene.links) {
    // Draw from the already mounted end. Cross-links between simultaneous
    // flights wait for the first end, then take a minimum time to trace.
    link.reverse = !link.to || link.from.arrive >= link.to.arrive;
    const later = link.reverse ? link.from : link.to;
    const earlier = link.reverse ? link.to : link.from;
    link.start = Math.max(earlier?.arrive ?? 0, later.delay);
    link.at = Math.max(later.arrive, link.start + 0.095);
  }
  return { ...scene, records, bounds, cx, cy, finish };
}

// Approach along a shallow arc, picking up speed right to the joint.
function pull(p, u, x, y, scale, point) {
  const s = u * (0.09 + 0.91 * u * u);
  const bend = p.bend * 4 * s * (1 - s);
  const tx = p.x * scale, ty = p.y * scale;
  point.x = x + (tx - x) * s - (y - ty) * bend;
  point.y = y + (ty - y) * s + (x - tx) * bend;
}

function attract(c, records, t, halfWidth, halfHeight, scale, alpha) {
  c.save();
  c.lineCap = 'round';
  const head = {}, tail = {}, point = {};
  const pixel = Math.min(1, Math.min(halfWidth, halfHeight) / 250);
  let glow = 0;
  for (const p of records) {
    if (t <= p.delay) break;
    if (t >= p.arrive) {
      const age = t - p.arrive;
      if (age < 0.32) glow += (1 - age / 0.32) ** 2;
      continue;
    }
    const u = (t - p.delay) / p.travel;
    const x = p.dx * halfWidth, y = p.dy * halfHeight;
    const start = Math.max(0, u - 0.26);
    pull(p, start, x, y, scale, tail);
    pull(p, u, x, y, scale, head);
    const size = (1.3 + 2.75 * p.weight + 0.5 * p.depth) * pixel;
    const brightness = alpha * ease(u, 0, 0.15) * (0.38 + 0.62 * p.weight);
    const trail = c.createLinearGradient(tail.x, tail.y, head.x, head.y);
    trail.addColorStop(0, highlights.spark + '00');
    trail.addColorStop(0.65, p.color);
    trail.addColorStop(1, highlights.trace);
    c.strokeStyle = trail;
    c.beginPath();
    c.moveTo(tail.x, tail.y);
    for (let i = 1; i <= 6; i++) {
      pull(p, start + (u - start) * i / 6, x, y, scale, point);
      c.lineTo(point.x, point.y);
    }
    c.lineWidth = size * 2.6;
    c.globalAlpha = brightness * 0.12;
    c.stroke();
    c.lineWidth = size * 0.62;
    c.globalAlpha = brightness;
    c.stroke();
    light(c, head.x, head.y, size * 6, highlights.spark, brightness);
    c.globalAlpha = brightness;
    c.fillStyle = highlights.tip;
    c.beginPath();
    c.arc(head.x, head.y, size, 0, 2 * Math.PI);
    c.fill();
  }
  c.restore();
  return Math.min(1, 0.48 * Math.log1p(2 * glow));
}

// Sample the map's own curves in either direction. Return the tip of the
// growing line so the leading glint and the endpoint cannot drift apart.
function trace(c, link, u, tip) {
  const pts = link.points;
  const last = pts.length / 2 - 1;
  const step = link.reverse ? -2 : 2;
  let i = link.reverse ? 2 * last : 0;
  c.beginPath();
  c.moveTo(pts[i], pts[i + 1]);
  const end = u * last;
  for (let k = 1; k <= end; k++) {
    i += step;
    c.lineTo(pts[i], pts[i + 1]);
  }
  if (u < 1) {
    tip.x = pts[i] + (pts[i + step] - pts[i]) * (end % 1);
    tip.y = pts[i + 1] + (pts[i + 1 + step] - pts[i + 1]) * (end % 1);
    c.lineTo(tip.x, tip.y);
  }
}

function weave(c, scene, t, scale, alpha) {
  c.save();
  c.scale(scale, scale);
  c.translate(-scene.cx, -scene.cy);
  const tip = {};
  // As the web thickens, settle to exactly the live map's line weights.
  const sparse = 1 - ease(t, 2.7, captureDuration);
  for (const edge of scene.links) {
    if (t <= edge.start) continue;
    const u = ease(t, edge.start, edge.at);
    const heat = (1 - ease(t, edge.at, edge.at + 0.33)) * (0.19 + 0.81 * sparse);
    trace(c, edge, u, tip);
    c.strokeStyle = edge.from.color;
    c.lineWidth = ((edge.width ?? 1) + 0.65 * heat) / scale;
    c.globalAlpha = alpha * Math.min(1, edge.opacity + 0.34 * sparse + heat * 0.39);
    c.stroke();
    if (u < 1) light(c, tip.x, tip.y, (5 + 6 * sparse) / scale, highlights.pulse, alpha * heat);
  }
  c.translate(scene.cx, scene.cy);
  for (const p of scene.dots) {
    if (t < p.arrive) continue;
    const heat = 1 - ease(t, p.arrive, p.arrive + 0.27);
    const r = p.record ? 1.65 + p.depth : 3.8;
    const flare = heat * (0.24 + 0.76 * sparse);
    const radius = (r + 1.75 * flare) / scale;
    const hue = p.failed ? '#ff1948' : p.person ? highlights.anchor : p.color;
    light(c, p.x, p.y, radius * (p.indexed ? 4 : 6), p.color,
      alpha * (p.indexed ? 0.27 : 0.46));
    if (flare > 0.15) light(c, p.x, p.y, 22 / scale, highlights.spark, flare * alpha);
    c.fillStyle = flare > 0.38 ? highlights.tip : hue;
    c.globalAlpha = alpha;
    c.beginPath();
    c.arc(p.x, p.y, radius, 0, 2 * Math.PI);
    c.fill();
  }
  c.restore();
}

export function assemble(c, scene, age, halfWidth, halfHeight, handoff, alpha) {
  if (!scene.records.length || age <= 0) return 0;
  const scale = 0.68 + 0.19 * ease(age, 0, 4.6) + 0.13 * handoff;
  weave(c, scene, age, scale, alpha);
  if (age > scene.finish + 0.32) return 0;
  return attract(c, scene.records, age, halfWidth, halfHeight, scale, alpha);
}
