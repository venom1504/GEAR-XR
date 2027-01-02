// Draws a trained network with its live values: node brightness is the value, line strength is weight × value.
const GROUPS = ['Itself', 'Next door', 'Nearby', 'Farther', 'Whole chip'];
const AHEAD = ['0–10 ms', '10–20 ms', '20–50 ms', '50–100 ms', '100–200 ms'];
const WEEK = [
  ['Rate here', (v) => (10 ** v).toFixed(2)],
  ['Patches beside it', (v) => (10 ** v).toFixed(2)],
  ['Patches 2 away', (v) => (10 ** v).toFixed(2)],
  ['Whole organoid', (v) => (10 ** v).toFixed(2)],
  ['Electrodes active', (v) => Math.round(v * 100) + '%'],
  ['Synchrony', (v) => v.toFixed(2)],
  ['Early day', (v) => String(v)],
  ['Days ahead', (v) => String(v)],
];

export function drawNetwork(canvas, view) {
  const width = canvas.clientWidth;
  if (!width) return;
  const moments = view.kind === 'moments';
  const height = Math.max(340, Math.min(460, width * 0.95));
  const ratio = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.height = height + 'px';
  }
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, width, height);
  const small = width < 520;
  const left = moments ? (small ? 84 : 110) : small ? 128 : 160;
  const right = moments ? (small ? 92 : 130) : 70;
  const top = 34;
  const bottom = height - 16;
  const count = view.layers.length;
  const cell = moments ? (small ? 9 : 13) : 0;
  const inputEnd = left + cell * 6;
  const spot = view.layers.map((layer, d) => {
    if (d === 0 && moments)
      return layer.map((_, i) => {
        // 30 recent-activity inputs (five areas × six time windows), then five usual-rate inputs.
        const area = i < 30 ? Math.floor(i / 6) : i - 30;
        const when = i < 30 ? 5 - (i % 6) : 6;
        const y = top + 22 + ((area + 0.5) * (bottom - top - 22)) / 5;
        return [left - cell * 2 + when * cell, y + (when === 6 ? 0 : 0)];
      });
    const x0 = d === 0 ? left : inputEnd;
    const x = d === 0 ? x0 : x0 + ((width - right - x0) * d) / (count - 1);
    return layer.map((_, i) => [x, top + ((i + 0.5) * (bottom - top)) / layer.length]);
  });
  for (let d = 1; d < count; d++) {
    const w = view.net.layers[d - 1].w;
    const before = view.layers[d - 1];
    const flow = [];
    let peak = 1e-6;
    w.forEach((row, j) =>
      row.forEach((v, i) => {
        const f = v * before[i];
        peak = Math.max(peak, Math.abs(f));
        flow.push([f, i, j]);
      }),
    );
    for (const [f, i, j] of flow) {
      const a = Math.abs(f) / peak;
      if (a < 0.06) continue;
      g.strokeStyle =
        f > 0 ? `rgba(88,180,255,${0.08 + 0.75 * a})` : `rgba(190,190,190,${0.05 + 0.4 * a})`;
      g.lineWidth = 0.4 + 1.8 * a;
      g.beginPath();
      const [x1, y1] = spot[d - 1][i];
      const [x2, y2] = spot[d][j];
      g.moveTo(x1, y1);
      g.bezierCurveTo((x1 + x2) / 2, y1, (x1 + x2) / 2, y2, x2, y2);
      g.stroke();
    }
  }
  view.layers.forEach((layer, d) => {
    const peak = Math.max(1e-6, ...layer.map(Math.abs));
    layer.forEach((v, i) => {
      const a = Math.abs(v) / peak;
      const [x, y] = spot[d][i];
      g.fillStyle = v >= 0 ? `rgb(${70 + 185 * a},${70 + 185 * a},${70 + 185 * a})` : '#4d4d4d';
      g.beginPath();
      if (d === 0 && moments) g.rect(x - cell * 0.4, y - 7, cell * 0.8, 14);
      else g.arc(x, y, d === 0 || d === count - 1 ? 6 : 4.5, 0, 7);
      g.fill();
    });
  });
  g.font = '12px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillStyle = '#a6a6a6';
  const heading = (text, x, align) => {
    g.textAlign = align;
    g.fillText(text, x, 12);
  };
  heading(moments ? 'Last 500 ms' : 'Early recording', 0, 'left');
  heading(moments ? 'Forecast' : `Day ${view.day}`, width, 'right');
  g.fillStyle = '#e4e4e4';
  g.textAlign = 'left';
  if (moments) GROUPS.forEach((t, k) => g.fillText(t, 0, spot[0][k * 6][1] - (small ? 16 : 0)));
  else
    WEEK.forEach(([t, f], i) => {
      const y = spot[0][i][1];
      g.fillStyle = '#e4e4e4';
      g.fillText(t, 0, y - 7);
      g.fillStyle = '#a6a6a6';
      g.fillText(f(view.inputs[i]), 0, y + 8);
    });
  const end = spot[count - 1];
  view.outputs.forEach((v, i) => {
    g.fillStyle = '#58b4ff';
    g.textAlign = 'left';
    const x = end[i][0] + 12;
    g.font = '600 13px system-ui, sans-serif';
    g.fillText(v.toFixed(v < 10 ? 1 : 0) + ' /s', x, end[i][1] - (moments ? 8 : 0));
    g.font = '12px system-ui, sans-serif';
    g.fillStyle = '#a6a6a6';
    if (moments) g.fillText(AHEAD[i], x, end[i][1] + 8);
  });
}
