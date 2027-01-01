// Fixed seeds keep the same filament paths across frames and screen sizes.
export function ease(value, start, end) {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}
const tau = Math.PI * 2;
const mint = '#87e8dc',
  ice = '#73bfff',
  gold = '#ffb465';
const mix = (a, b, t) => a + (b - a) * t;
const rand = (n) => {
  const f = Math.sin(n * 31.375 + 1.1) * 31415.19;
  return f - Math.floor(f);
};
const dust = Array.from({ length: 1080 }, (_, i) => ({
  a: rand(i * 7),
  b: rand(i * 7 + 1),
  c: rand(i * 7 + 2),
  d: rand(i * 7 + 3),
  e: rand(i * 7 + 4),
}));

function bloom(c, x, y, r, color, alpha) {
  if (alpha <= 0 || r <= 0) return;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(0.24, color + '69');
  g.addColorStop(0.61, color + '19');
  g.addColorStop(1, color + '00');
  c.fillStyle = g;
  c.globalAlpha = Math.min(1, alpha);
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}

function spark(c, x, y, r, color, a) {
  if (r > 1.25) bloom(c, x, y, r * 6, color, a * 0.65);
  c.fillStyle = color;
  c.globalAlpha = a;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}

export function sky(c, x, y, size, time, alpha) {
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.translate(x, y);
  bloom(c, 0, 0, size * 0.95, '#164354', alpha * 0.7);
  bloom(c, -size * 0.15, -size * 0.03, size * 0.6, '#217579', alpha * 0.72);
  bloom(c, size * 0.25, size * 0.06, size * 0.46, '#164263', alpha * 0.7);
  for (const s of dust) {
    const angle = s.a * tau + time * 0.009 * (s.e - 0.5),
      r = 0.27 + s.b * s.b;
    const px = Math.cos(angle) * r,
      py = Math.sin(angle) * r * 0.9;
    const intensity = alpha * (1 - ease(r, 0.49, 1.29)) * (0.15 + s.d * 0.53);
    spark(
      c,
      size * px,
      size * py,
      0.32 + Math.pow(s.c, 6) * 1.33,
      s.e < 0.3 ? ice : mint,
      intensity,
    );
  }
  // Rear half of the orbit, disappearing behind the solid surface.
  c.rotate(-0.32);
  for (let i = 0; i < 24; i++) {
    const d = dust[i];
    c.beginPath();
    c.ellipse(
      0,
      0,
      size * (0.63 + d.b * 0.19),
      size * (0.137 + d.d * 0.086),
      0.13 * (d.c - 0.5),
      Math.PI,
      tau,
    );
    c.strokeStyle = d.a < 0.3 ? ice : mint;
    c.lineWidth = 0.4 + d.c * 0.55;
    c.globalAlpha = alpha * (0.038 + d.a * 0.11);
    c.stroke();
  }
  c.restore();
}

export function orbit(c, x, y, size, time, alpha) {
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.translate(x, y);
  c.rotate(-0.32);
  const scale = size * 0.74;
  const color = c.createLinearGradient(-scale, 0, scale, 0);
  color.addColorStop(0, mint + '00');
  color.addColorStop(0.17, mint);
  color.addColorStop(0.32, mint + '55');
  color.addColorStop(0.53, ice + '21');
  color.addColorStop(0.82, ice + '99');
  color.addColorStop(0.97, mint);
  color.addColorStop(1, mint + '00');
  for (let i = 0; i < 24; i++) {
    const d = dust[i];
    c.beginPath();
    c.ellipse(
      0,
      0,
      size * (0.63 + d.b * 0.19),
      size * (0.137 + d.d * 0.086),
      0.13 * (d.c - 0.5),
      0,
      Math.PI,
    );
    c.strokeStyle = color;
    c.lineWidth = i === 1 ? 1.6 : 0.4 + d.c * 0.55;
    c.globalAlpha = alpha * (i === 1 ? 0.83 : 0.12 + d.a * 0.24);
    c.stroke();
  }
  for (let i = 0; i < 620; i++) {
    const d = dust[i],
      angle = (d.a * Math.PI + time * (0.023 + 0.017 * d.e)) % Math.PI;
    const dist = (d.b - 0.5) * 0.13;
    const px = Math.cos(angle) * (0.715 + dist),
      py = Math.sin(angle) * (0.18 + dist * 0.63) + 0.033 * (d.d - 0.5);
    const k =
      alpha * (0.1 + d.c * 0.85) * (1 - 0.7 * Math.sin(angle)) * Math.min(1, Math.sin(angle) * 6);
    spark(c, size * px, size * py, 0.35 + Math.pow(d.c, 9) * 1.45, d.e < 0.36 ? ice : mint, k);
  }
  c.restore();
}

// Give each traveling stroke a bright head, a translucent wake and a soft flare.
function trail(c, x0, y0, x1, y1, curve, color, a, thickness) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, color + '00');
  g.addColorStop(0.62, color + '67');
  g.addColorStop(0.94, color);
  g.addColorStop(1, '#f8ffff');
  c.strokeStyle = g;
  c.beginPath();
  c.moveTo(x0, y0);
  c.bezierCurveTo(mix(x0, x1, 0.43), y0 + curve, mix(x0, x1, 0.67), y1 - curve, x1, y1);
  c.globalAlpha = a;
  c.lineWidth = thickness;
  c.stroke();
  if (thickness > 1.1) {
    c.lineWidth = thickness * 5;
    c.globalAlpha = a * 0.14;
    c.stroke();
    c.lineWidth = thickness * 14;
    c.globalAlpha = a * 0.04;
    c.stroke();
    bloom(c, x1, y1, thickness * 23, color, a * 0.78);
  }
}

export function sweep(c, w, h, u, t) {
  c.save();
  c.globalCompositeOperation = 'lighter';
  const height = Math.min(h * 0.42, w * 0.46);
  const a = ease(t, 0.2, 0.61) * (1 - ease(t, 1.47, 2.22));
  // Synchronized ribbons of sky blue, mint and a thin warm highlight.
  for (let i = 0; i < 76; i++) {
    const d = dust[i],
      group = i % 4;
    const sign = group % 2 ? 1 : -1;
    const k = u * 1.24 - 0.27 * d.a;
    const x = w * (0.5 + sign * (k * 1.42 - 0.66));
    const y = h * 0.5 + height * ((group - 1.5) * 0.17 * Math.cos(k * 5.55) + 0.23 * (d.c - 0.5));
    const offset = height * ((group - 1.5) * 0.39 + 0.39 * (d.b - 0.5));
    trail(
      c,
      x - w * sign * (0.51 + 0.37 * d.e),
      y + offset,
      x,
      y,
      offset * 0.76,
      [ice, mint, '#6098ff', i % 8 === 7 ? gold : mint][group],
      a * (0.14 + 0.71 * d.d),
      0.48 + 2.85 * d.d ** 6,
    );
  }
  const crossing = a * (1 - ease(Math.abs(u - 0.47), 0.04, 0.31));
  bloom(c, w * 0.5, h * 0.5, w * 0.37, '#50818d', a * 0.35);
  c.translate(w * 0.5, h * 0.5);
  c.scale(1, 0.017);
  bloom(c, 0, 0, w * 0.68, '#affeec', crossing * 0.87);
  c.restore();
}

export function ignition(c, x, y, size, time, charge, burst) {
  const wave = ease(time, 3.95, 5.56),
    decay = 1 - ease(time, 4.23, 5.79);
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.translate(x, y);
  for (let i = 0; i < 470; i++) {
    const d = dust[i];
    const angle = d.a * tau,
      dx = Math.cos(angle),
      dy = Math.sin(angle);
    const stroke = i < 95;
    const radius = size * (0.18 + 0.95 * d.c) * (0.18 * charge * charge + wave);
    const r = radius * (0.54 + 0.46 * d.e);
    const color = d.d > 0.66 ? mint : d.d > 0.3 ? gold : '#fff9de';
    if (stroke) {
      const tail = radius * (0.88 * wave + 0.05 * d.b);
      const g = c.createLinearGradient(tail * dx, tail * dy, radius * dx, radius * dy);
      g.addColorStop(0, color + '00');
      g.addColorStop(0.33, color + '85');
      g.addColorStop(1, color + '00');
      c.strokeStyle = g;
      c.globalAlpha = decay * charge;
      c.lineWidth = (0.65 + 5 * d.b ** 5) * (1.12 - 0.83 * wave);
      c.beginPath();
      c.moveTo(tail * dx, tail * dy);
      c.lineTo(radius * dx, radius * dy);
      c.stroke();
    }
    spark(c, r * dx, r * dy, 0.45 + 2.4 * d.e ** 6, color, decay * charge * d.b);
  }
  const heat = charge * decay * (1 - burst);
  bloom(c, 0, 0, size * 0.56, '#ff5817', heat);
  bloom(c, 0, 0, size * (0.17 + 0.43 * burst), '#ff9936', heat);
  bloom(c, 0, 0, size * (0.085 + 0.21 * burst), '#fff7cf', heat);
  bloom(c, 0, 0, size * (0.044 + 0.14 * burst), '#f4ffff', heat);
  c.scale(1, 0.021);
  bloom(c, 0, 0, size * 0.94, '#ffdb9d', heat * 0.9);
  c.restore();
}
