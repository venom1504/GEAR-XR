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
      s.e < 0.8 ? ice : mint,
      intensity,
    );
  }
  c.restore();
}

// Normalized by the projected brain's diameter. The same junctions drive
// the surface emission texture and the beams that escape into space.
export const vents = [
  [-0.328, -0.043, 0.2, -2.91],
  [0.316, -0.078, 0.25, -0.38],
  [-0.244, 0.134, 0.39, 2.57],
  [0.224, 0.104, 0.46, 0.47],
  [0.171, -0.169, 0.58, -0.98],
  [-0.117, -0.15, 0.68, -2.04],
  [-0.112, 0.079, 0.76, 2.12],
  [0.08, 0.058, 0.84, 1.24],
];

export function fissures(packed = true) {
  const sheet = document.createElement('canvas');
  const side = (sheet.width = sheet.height = 1024);
  const c = sheet.getContext('2d');
  if (packed) {
    c.fillStyle = 'black';
    c.fillRect(0, 0, side, side);
  }
  const [a, b, d, e, f, g, h, j] = vents;
  const root = [0, 0],
    l = [-0.208, -0.066],
    r = [0.132, -0.047];
  // Paths are in the plane of the camera at the end of the turn. A second
  // set of fine branches joins the main fractures at their bends.
  const faults = [
    [[-0.48, -0.025], a, l, [-0.158, 0.005], h, root, r, [0.207, -0.021], b, [0.46, -0.15]],
    [[-0.429, 0.204], d, [-0.16, 0.14], h, [-0.08, 0.235], [-0.14, 0.36]],
    [l, g, [-0.155, -0.23], [-0.099, -0.375]],
    [[-0.338, -0.25], [-0.304, -0.135], a, [-0.292, 0.052], d],
    [g, [-0.048, -0.09], root, j, [0.139, 0.143], [0.064, 0.37]],
    [[0.058, -0.378], f, r, e, [0.437, 0.148]],
    [[0.284, -0.313], [0.225, -0.151], f],
    [j, e, [0.259, 0.227], [0.217, 0.346]],
    [b, [0.305, 0.023], [0.46, 0.086]],
  ];
  c.translate(side / 2, side / 2);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  let n = 14;
  function split(path, x, y, u, v, depth) {
    if (!depth) return path.lineTo(u, v);
    const bend = (rand(n++) - 0.5) * 0.53;
    const bx = (x + u) / 2 + (v - y) * bend,
      by = (y + v) / 2 - (u - x) * bend;
    split(path, x, y, bx, by, depth - 1);
    split(path, bx, by, u, v, depth - 1);
  }
  const trunks = new Path2D(),
    twigs = new Path2D();
  for (const fault of faults) {
    trunks.moveTo(fault[0][0] * side, fault[0][1] * side);
    for (let i = 1; i < fault.length; i++) {
      const [x, y] = fault[i - 1],
        [u, v] = fault[i];
      split(trunks, x * side, y * side, u * side, v * side, 5);
      for (let k = 0; k < 3; k++) {
        const angle = rand(n++) * tau,
          len = 18 + rand(n++) * 92;
        twigs.moveTo(u * side, v * side);
        split(
          twigs,
          u * side,
          v * side,
          u * side + len * Math.cos(angle),
          v * side + len * Math.sin(angle),
          4,
        );
      }
    }
  }
  // The shader reads glow from red. The 2D fallback needs the actual light color.
  c.globalCompositeOperation = 'lighter';
  for (const [line, weight, color] of [
    [twigs, 1.2, '#353941'],
    [trunks, 3.1, '#646f75'],
  ]) {
    c.shadowColor = packed ? '#ff0000' : '#1789ff';
    c.shadowBlur = 18;
    c.strokeStyle = color;
    c.lineWidth = weight;
    c.stroke(line);
    c.shadowBlur = 5;
    c.stroke(line);
    c.shadowBlur = 0;
    c.lineWidth = weight * 0.42;
    c.strokeStyle = '#8298ff';
    c.stroke(line);
  }
  return sheet;
}

export function beams(c, x, y, size, charge, burst) {
  c.save();
  c.globalCompositeOperation = 'lighter';
  const decay = (1 - ease(burst, 0.01, 0.36)) * (1 - 0.7 * ease(charge, 0.96, 1));
  for (const [u, v, start, angle] of vents) {
    const open = ease(charge, start, start + 0.16);
    if (!open) continue;
    const strength = decay * open;
    const reach = size * (0.22 + 0.59 * open + 0.25 * charge);
    const color = '#399cff';
    c.save();
    c.translate(x + u * size, y + v * size);
    c.rotate(angle + 0.026 * Math.sin((charge - start) * 6) * open);
    // A fork of lightning escapes each opening and runs along its beam.
    const bolt = new Path2D();
    const length = size * (0.1 + 0.25 * open);
    for (let i = 0; i <= 36; i++) {
      const k = i / 36;
      const offset =
        Math.sin(k * Math.PI) *
        size *
        (0.046 * Math.sin(9 * k + 12 * charge + angle) + 0.049 * (rand(i + angle) - 0.5));
      bolt.lineTo(k * length, offset);
      if (i === 13 || i === 21) {
        const side = i === 13 ? -1 : 1;
        for (let j = 1; j <= 7; j++) {
          bolt.lineTo(
            (k + j * 0.023) * length,
            offset + side * size * (0.01 * j + 0.022 * (rand(i * j) - 0.5)),
          );
        }
        bolt.moveTo(k * length, offset);
      }
    }
    c.globalAlpha = strength * (1 - ease(charge, start + 0.14, start + 0.35));
    c.lineWidth = Math.max(0.9, size / 630);
    c.strokeStyle = '#b3edff';
    c.shadowColor = '#168dff';
    c.shadowBlur = 8;
    c.stroke(bolt);
    c.shadowBlur = 0;
    const fan = c.createLinearGradient(0, 0, reach, 0);
    fan.addColorStop(0, '#fffef9');
    fan.addColorStop(0.22, color + 'af');
    fan.addColorStop(0.67, color + '24');
    fan.addColorStop(1, color + '00');
    c.fillStyle = fan;
    for (let i = 0; i < 14; i++) {
      c.save();
      const w = (i === 0 ? 0.095 : i === 1 ? 0.026 : 0.002 + 0.006 * rand(i)) * (0.5 + open);
      if (i > 1) c.rotate((rand(i * 3) - 0.5) * 0.185);
      c.globalAlpha = strength * (i === 0 ? 0.16 : i === 1 ? 0.57 : 0.39 * rand(i + 1));
      c.beginPath();
      c.moveTo(-2, 0);
      c.lineTo(reach, -w * reach);
      c.lineTo(reach, w * reach);
      c.fill();
      c.restore();
    }
    bloom(c, 0, 0, size * 0.103, color, strength * 0.72);
    bloom(c, 0, 0, size * 0.028, '#e4faff', strength);
    // Flecks break away from each junction before the final release.
    for (let i = 0; i < 22; i++) {
      const d = dust[i + Math.floor(start * 1000)];
      const f = (charge - start) * (1 + d.b * 2) - d.a * 0.5;
      if (f <= 0 || f >= 1) continue;
      spark(
        c,
        size * f * 0.46,
        size * f * (d.c - 0.5) * 0.15,
        0.6 + d.e * 1.3,
        color,
        strength * Math.sin(Math.PI * f) * 0.85,
      );
    }
    c.restore();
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
  const a = ease(t, 0.13, 0.8) * (1 - ease(t, 1.78, 2.78));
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

export function ignition(c, x, y, size, age, burst) {
  const charge = ease(age, -0.68, 0.06),
    wave = 1 - Math.exp(-Math.max(0, age) * 1.83),
    decay = 1 - ease(age, 0.22, 1.48);
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.translate(x, y);
  // A thin, fast front leads the slower, heavier fragments.
  if (age > 0 && age < 1.55) {
    const radius = size * (0.025 + 0.91 * wave);
    const front = c.createRadialGradient(0, 0, 0, 0, 0, radius);
    front.addColorStop(0, '#ffb46500');
    front.addColorStop(0.74, '#ff932600');
    front.addColorStop(0.95, '#398aff49');
    front.addColorStop(0.986, '#bdeeffb0');
    front.addColorStop(1, '#fffde500');
    c.globalAlpha = 0.65 * ease(age, 0, 0.12) * (1 - ease(age, 0.15, 1.55));
    c.fillStyle = front;
    c.fillRect(-radius, -radius, 2 * radius, 2 * radius);
  }
  for (let i = 0; i < 470; i++) {
    const d = dust[i];
    const angle = d.a * tau,
      dx = Math.cos(angle),
      dy = Math.sin(angle);
    const stroke = i < 95;
    const radius = size * (0.18 + 0.95 * d.c) * (0.095 * charge * charge + wave);
    const r = radius * (0.54 + 0.46 * d.e);
    const color = d.d > 0.66 ? ice : d.d > 0.3 ? gold : '#fff9de';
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
  const flash = charge * (1 - ease(age, 0.05, 0.56));
  bloom(c, 0, 0, size * (0.18 + 0.64 * wave), '#146aff', flash);
  bloom(c, 0, 0, size * (0.045 + 0.29 * wave), '#ddf9ff', flash);
  const heat = ease(age, -0.02, 0.23) * decay * (1 - burst) * 1.35;
  bloom(c, 0, 0, size * 0.56, '#ff5817', heat);
  bloom(c, 0, 0, size * (0.17 + 0.43 * burst), '#ff9936', heat);
  bloom(c, 0, 0, size * (0.085 + 0.21 * burst), '#fff7cf', heat);
  bloom(c, 0, 0, size * (0.044 + 0.14 * burst), '#f4ffff', heat);
  c.scale(1, 0.021);
  bloom(c, 0, 0, size * 0.94, '#ffdb9d', heat * 0.9);
  c.restore();
}
